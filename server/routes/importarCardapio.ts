import Anthropic from '@anthropic-ai/sdk';
import { Router } from 'express';
import { AttemptLimiter, minutesText } from '../auth/attempts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import {
  dailyImportLimit,
  extractMenu,
  menuImportConfigured,
  releaseImport,
  remainingImports,
  reserveImport,
  validateImportInput
} from '../services/cardapioIA';
import { currentBusiness } from '../services/currentBusiness';
import { requirePermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';
import { MenuImportError } from '../../src/utils/importarCardapio';

/**
 * Importação do cardápio com IA (Gestor de cardápio). Esta rota só LÊ o cardápio e devolve uma prévia;
 * quem grava é o painel, pela rota de sempre (PUT /api/storefront/catalog), que revalida preços e complementos.
 */
const router = Router();
// Desligada por decisão do negócio (27/11/2026): cada importação custa de R$ 1 a R$ 4 de IA e valia até no teste
// grátis. IMPORTAR_CARDAPIO_IA=1 religa (o botão no painel segue IMPORTAR_CARDAPIO_IA em src/config/recursos.ts).
router.use((_req, res, next) =>
  process.env.IMPORTAR_CARDAPIO_IA?.trim() === '1'
    ? next()
    : res.status(404).json({ message: 'A importação de cardápio com IA não está disponível.' })
);
router.use(requireAuth, requirePermission('menu'));

/** Tentativas por loja por hora, além do limite diário: freia quem fica reenviando arquivos. */
const attempts = new AttemptLimiter(8, 60 * 60 * 1000);

router.get(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json({
      configured: menuImportConfigured(),
      dailyLimit: dailyImportLimit(),
      remainingToday: await remainingImports(business.id)
    });
  })
);

router.post(
  '/',
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    if (!menuImportConfigured())
      return res.status(501).json({
        message:
          'A importação com IA ainda não foi ativada neste servidor (falta a chave ANTHROPIC_API_KEY). Fale com o suporte ou cadastre os produtos manualmente.'
      });

    const input = validateImportInput(req.body);
    if ('error' in input) return res.status(400).json({ message: input.error });

    const blocked = attempts.blockedFor(business.id);
    if (blocked)
      return res.status(429).json({ message: `Muitas tentativas seguidas. Tente de novo em ${minutesText(blocked)}.` });
    attempts.record(business.id);
    const reserved = await reserveImport(business.id);
    if (!reserved.ok)
      return res.status(429).json({
        message: `Você já usou as ${reserved.limit} importações de hoje. Amanhã você pode importar de novo, ou cadastre os produtos manualmente.`
      });

    try {
      const menu = await extractMenu(input);
      if (!menu.products.length) {
        await releaseImport(business.id);
        return res.status(422).json({
          message: menu.notes[0]
            ? `Não encontramos itens para importar. ${menu.notes[0]}`
            : 'Não encontramos itens de cardápio nesse arquivo. Tente uma foto mais nítida, de perto, ou cole o texto.'
        });
      }
      res.json(menu);
    } catch (error) {
      await releaseImport(business.id).catch(() => undefined);
      if (error instanceof MenuImportError) return res.status(422).json({ message: error.message });
      // Nunca devolve o erro cru da API ao lojista (pode citar chave, cota ou modelo).
      const detail =
        error instanceof Anthropic.APIError
          ? `${error.status} ${error.message}`
          : error instanceof Error
            ? error.message
            : String(error);
      console.error('[importar cardápio] falha na IA:', detail);
      const overloaded =
        error instanceof Anthropic.RateLimitError ||
        (error instanceof Anthropic.APIError && (error.status ?? 0) >= 500);
      res.status(424).json({
        message: overloaded
          ? 'A IA está muito ocupada agora. Tente de novo em instantes.'
          : 'Não foi possível ler o cardápio com a IA agora. Tente de novo em instantes.'
      });
    }
  })
);

export default router;
