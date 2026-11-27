import { Router, type Response } from 'express';
import type { User } from '../../src/types';
import { findOne } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { requirePermission, teamContext } from '../services/team';
import { currentBusiness } from '../services/currentBusiness';
import { verifyPassword } from '../auth/password';
import { AttemptLimiter, minutesText } from '../auth/attempts';
import {
  anonymizeCustomer,
  exportAccountData,
  exportCustomerData,
  privacyRequests,
  recordPrivacyRequest
} from '../services/privacy';
import { retentionSettingsFor, saveRetentionSettings } from '../services/retencaoDados';
import { wrap } from '../utils/asyncHandler';
import { recordActivity } from '../services/activity';
import { saoPauloDay } from '../../src/utils/orderStatus';

/**
 * LGPD: direitos do titular. Exportar e excluir/anonimizar os dados de um cliente da
 * loja (pela ficha do CRM), exportar os dados da própria conta e o registro das
 * solicitações atendidas.
 */
const router = Router();
router.use(requireAuth);

/** A confirmação da exclusão pede a senha de novo: no máximo 8 erros a cada 15 minutos. */
const passwordByUser = new AttemptLimiter(8, 15 * 60_000);
export const ANONYMIZE_CONFIRMATION = 'EXCLUIR';

// Dia de Brasília no nome do arquivo (o servidor roda no horário de Londres: depois das 21h já seria amanhã).
const day = (date = new Date()) => saoPauloDay(date);

function sendJsonFile(res: Response, fileName: string, data: unknown) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(JSON.stringify(data, null, 2));
}

async function requester(req: AuthenticatedRequest) {
  const user = await findOne<User>('users', req.userId!);
  return user ? { userId: user.id, name: user.name, email: user.email } : { userId: req.userId!, name: '', email: '' };
}

/** Tempo de guarda dos dados pessoais da loja. */
router.get(
  '/retention',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json(await retentionSettingsFor(business.id));
  })
);

router.put(
  '/retention',
  requirePermission('settings'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const saved = await saveRetentionSettings(business.id, req.body?.conversationDays);
    if (!saved) return res.status(400).json({ message: 'Escolha um dos prazos oferecidos.' });
    await recordActivity(req, 'privacy.retention', `Conversas guardadas por ${saved.conversationDays} dias`);
    res.json(saved);
  })
);

/** Exportação dos dados de um cliente (arquivo JSON para entregar ao titular). */
router.get(
  '/customers/:id/export',
  requirePermission('customers'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const data = await exportCustomerData(business, String(req.params.id));
    if (!data) return res.status(404).json({ message: 'Cliente não encontrado.' });
    await recordPrivacyRequest({
      businessId: business.id,
      type: 'customer_export',
      requestedBy: await requester(req),
      subject: `Cliente com ${data.pedidos.length} ${data.pedidos.length === 1 ? 'pedido' : 'pedidos'}`,
      orderNumbers: data.pedidos.map((order) => order.orderNumber)
    });
    sendJsonFile(res, `dados-do-cliente-${day()}.json`, data);
  })
);

/**
 * Exclui/anonimiza os dados do cliente. Só dono ou gerente, com a palavra de confirmação
 * e a senha de quem pede: não tem volta.
 */
router.post(
  '/customers/:id/anonymize',
  requirePermission('customers'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await findOne<User>('users', req.userId!);
    if (!user) return res.status(401).json({ message: 'Sessão inválida.' });
    const context = await teamContext(user);
    if (context.role !== 'owner' && context.role !== 'manager')
      return res
        .status(403)
        .json({ message: 'Só o dono ou um gerente pode excluir os dados de um cliente.', code: 'permission_required' });
    if (
      String(req.body?.confirmation ?? '')
        .trim()
        .toUpperCase() !== ANONYMIZE_CONFIRMATION
    )
      return res.status(400).json({ message: `Digite ${ANONYMIZE_CONFIRMATION} para confirmar.` });
    const blocked = passwordByUser.blockedFor(user.id);
    if (blocked)
      return res.status(429).json({ message: `Muitas tentativas. Aguarde ${minutesText(blocked)} e tente de novo.` });
    if (!verifyPassword(String(req.body?.password ?? ''), user.password)) {
      passwordByUser.record(user.id);
      return res.status(400).json({ message: 'A senha não confere.' });
    }
    passwordByUser.reset(user.id);
    const business = context.business;
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const result = await anonymizeCustomer(business.id, String(req.params.id));
    if ('error' in result) return res.status(result.status).json({ message: result.error });
    await recordActivity(
      req,
      'privacy.anonymize',
      `${result.orderNumbers.length} ${result.orderNumbers.length === 1 ? 'pedido anonimizado' : 'pedidos anonimizados'}`
    );
    const request = await recordPrivacyRequest({
      businessId: business.id,
      type: 'customer_anonymize',
      requestedBy: { userId: user.id, name: user.name, email: user.email },
      subject: `Cliente com ${result.orderNumbers.length} ${result.orderNumbers.length === 1 ? 'pedido' : 'pedidos'}`,
      orderNumbers: result.orderNumbers,
      counts: result.counts
    });
    res.json({
      message:
        'Dados do cliente excluídos. Os pedidos continuam nos relatórios e no caixa, sem nome, telefone nem endereço.',
      request
    });
  })
);

/** "Exportar meus dados": a conta de quem está logado e, para o dono, a loja inteira. */
router.get(
  '/account/export',
  wrap(async (req: AuthenticatedRequest, res) => {
    const user = await findOne<User>('users', req.userId!);
    if (!user) return res.status(401).json({ message: 'Sessão inválida.' });
    const context = await teamContext(user);
    const data = await exportAccountData(user, context.business ?? null, context.role === 'owner');
    if (context.business) {
      await recordPrivacyRequest({
        businessId: context.business.id,
        type: 'account_export',
        requestedBy: { userId: user.id, name: user.name, email: user.email },
        subject: context.role === 'owner' ? 'Conta e dados da loja' : 'Dados da própria conta'
      });
    }
    sendJsonFile(res, `meus-dados-maispedido-${day()}.json`, data);
  })
);

/** Solicitações atendidas (comprovação). Só o dono vê. */
router.get(
  '/requests',
  requirePermission('team'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json({ requests: (await privacyRequests(business.id)).slice(0, 100) });
  })
);

export default router;
