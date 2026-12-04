import { Router } from 'express';
import {
  chaveDoBairro,
  DESTINO_DA_ACAO,
  NOME_ACAO,
  DOCUMENTOS_COM_VALIDADE,
  NOME_DOCUMENTO,
  problemaDaAcao,
  type AcaoCentral,
  type SituacaoRede
} from '../../src/utils/redeEntregadores';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { audit, requireStaffArea } from '../services/equipeInterna';
import {
  avisarEntregador,
  comEvento,
  entregadorPorId,
  lerDocumento,
  lerLinkDoDocumento,
  linkDoDocumento,
  mudarEntregador,
  publico,
  todosEntregadores
} from '../services/redeEntregadores';
import type { User } from '../../src/types';
import { wrap } from '../utils/asyncHandler';
import { fichaDoEntregador, operacaoAoVivo } from '../services/despachoRede';

/** Central DDQ: verificação dos entregadores da rede. */
const router = Router();
router.use(requireAuth);
router.use(wrap(requireStaffArea('couriers')));

const quem = (res: { locals: Record<string, unknown> }) => (res.locals.staff as { user: User }).user;
const SITUACOES: SituacaoRede[] = ['em_analise', 'pendente', 'aprovado', 'recusado', 'suspenso', 'rascunho'];
const ACOES: AcaoCentral[] = ['aprovar', 'pedir_correcao', 'recusar', 'suspender', 'reativar'];

/** CPF escondido no meio, como na conferência: só o necessário para bater com o documento. */
const cpfMascarado = (cpf: string) => (cpf.length === 11 ? `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**` : '');

router.get(
  '/entregadores',
  wrap(async (req: AuthenticatedRequest, res) => {
    const todos = await todosEntregadores();
    const situacao = SITUACOES.includes(req.query.situacao as SituacaoRede)
      ? (req.query.situacao as SituacaoRede)
      : 'em_analise';
    const contagem = Object.fromEntries(
      SITUACOES.map((item) => [item, todos.filter((e) => e.situacao === item).length])
    );
    const lista = todos
      .filter((item) => item.situacao === situacao)
      .sort((a, b) => (a.enviadoEm ?? a.atualizadoEm).localeCompare(b.enviadoEm ?? b.atualizadoEm))
      .map((item) => ({
        id: item.id,
        nome: item.nome,
        veiculo: item.veiculo,
        bairros: item.bairros,
        cidade: item.cidade,
        situacao: item.situacao,
        enviadoEm: item.enviadoEm,
        atualizadoEm: item.atualizadoEm,
        teste: Boolean(item.contaGestor)
      }));
    res.json({ contagem, lista });
  })
);

/** Operação ao vivo: entregadores online (com a posição recente), chamadas abertas e as de hoje. */
router.get(
  '/ao-vivo',
  wrap(async (_req: AuthenticatedRequest, res) => {
    res.json(await operacaoAoVivo());
  })
);

/** Ficha do entregador aprovado: entregas, ganhos e aceite das ofertas nos últimos 30 dias. */
router.get(
  '/entregadores/:id/ficha',
  wrap(async (req: AuthenticatedRequest, res) => {
    if (!(await entregadorPorId(String(req.params.id))))
      return res.status(404).json({ message: 'Entregador não encontrado.' });
    res.json(await fichaDoEntregador(String(req.params.id)));
  })
);

router.get(
  '/entregadores/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const entregador = await entregadorPorId(String(req.params.id));
    if (!entregador) return res.status(404).json({ message: 'Cadastro não encontrado.' });
    const { cpf, pix, ...resto } = publico(entregador);
    res.json({
      ...resto,
      cpf: cpfMascarado(cpf),
      // Chave Pix mascarada: a Central só precisa saber que existe e o tipo (o pagamento é na fase 4).
      pix: pix ? { tipo: pix.tipo, chave: `${pix.chave.slice(0, 3)}…${pix.chave.slice(-2)}` } : undefined
    });
  })
);

/** Link de 5 minutos para ver um documento. Fica registrado quem pediu. */
router.post(
  '/entregadores/:id/documentos/:arquivo/link',
  wrap(async (req: AuthenticatedRequest, res) => {
    const entregador = await entregadorPorId(String(req.params.id));
    const documento = entregador?.documentos.find((item) => item.arquivo === req.params.arquivo);
    if (!entregador || !documento) return res.status(404).json({ message: 'Documento não encontrado.' });
    const usuario = quem(res);
    await mudarEntregador(entregador.id, (atual) =>
      comEvento(atual, { por: usuario.email, acao: 'Abriu um documento', detalhe: NOME_DOCUMENTO[documento.tipo] })
    );
    await audit(usuario, 'rede.documento.ver', `${entregador.id} ${documento.tipo}`);
    res.json({ url: `/api/rede-docs/${linkDoDocumento(entregador.id, documento.arquivo, usuario.id)}` });
  })
);

/** Confere um documento (só com o cadastro em análise). */
router.patch(
  '/entregadores/:id/documentos/:arquivo',
  wrap(async (req: AuthenticatedRequest, res) => {
    const situacao = req.body?.situacao;
    const motivo = typeof req.body?.motivo === 'string' ? req.body.motivo.trim().slice(0, 300) : '';
    if (situacao !== 'aprovado' && situacao !== 'reprovado')
      return res.status(400).json({ message: 'Escolha se o documento confere ou não.' });
    if (situacao === 'reprovado' && motivo.length < 5)
      return res.status(400).json({ message: 'Diga o que está errado na foto.' });
    const validoAte = typeof req.body?.validoAte === 'string' ? req.body.validoAte.slice(0, 10) : '';
    const usuario = quem(res);
    const resultado = await mudarEntregador(String(req.params.id), (atual) => {
      const indice = atual.documentos.findIndex((item) => item.arquivo === req.params.arquivo);
      if (indice < 0) return { erro: 'Documento não encontrado.' };
      const tipo = atual.documentos[indice].tipo;
      // Em análise confere tudo; aprovado, só a renovação de um documento que vence.
      const renovacao = atual.situacao === 'aprovado' && DOCUMENTOS_COM_VALIDADE.includes(tipo);
      if (atual.situacao !== 'em_analise' && !renovacao)
        return { erro: 'Só dá para conferir documentos de um cadastro em análise.' };
      const comValidade = situacao === 'aprovado' && DOCUMENTOS_COM_VALIDADE.includes(tipo);
      if (comValidade && !(/^\d{4}-\d{2}-\d{2}$/.test(validoAte) && validoAte > new Date().toISOString().slice(0, 10)))
        return { erro: 'Informe até quando o documento vale (data futura).' };
      const documentos = [...atual.documentos];
      documentos[indice] = {
        ...documentos[indice],
        situacao,
        ...(situacao === 'reprovado' ? { motivo } : { motivo: undefined }),
        ...(comValidade ? { validoAte } : {})
      };
      return comEvento(
        { ...atual, documentos },
        {
          por: usuario.email,
          acao: situacao === 'aprovado' ? 'Conferiu um documento' : 'Reprovou um documento',
          detalhe: `${NOME_DOCUMENTO[documentos[indice].tipo]}${motivo ? `: ${motivo}` : ''}`
        }
      );
    });
    if (!resultado) return res.status(404).json({ message: 'Cadastro não encontrado.' });
    if ('erro' in resultado) return res.status(400).json({ message: resultado.erro });
    res.json({ ok: true });
  })
);

const AVISOS: Partial<Record<AcaoCentral, { assunto: string; texto: (motivo: string) => string }>> = {
  aprovar: {
    assunto: 'Seu cadastro de entregador foi aprovado',
    texto: () =>
      'Seu cadastro na rede do Delivery das Quebradas foi aprovado. Avisaremos quando as entregas começarem na sua região.'
  },
  pedir_correcao: {
    assunto: 'Precisamos de uma correção no seu cadastro',
    texto: (motivo) => `Para continuar a análise: ${motivo} Abra o app do entregador para corrigir.`
  },
  recusar: {
    assunto: 'Seu cadastro de entregador não foi aprovado',
    texto: (motivo) => `Seu cadastro não foi aprovado. Motivo: ${motivo}`
  },
  suspender: {
    assunto: 'Seu cadastro de entregador foi suspenso',
    texto: (motivo) => `Seu cadastro foi suspenso. Motivo: ${motivo} Fale com o suporte se tiver dúvidas.`
  }
};

router.post(
  '/entregadores/:id/acao',
  wrap(async (req: AuthenticatedRequest, res) => {
    const acao = req.body?.acao as AcaoCentral;
    if (!ACOES.includes(acao)) return res.status(400).json({ message: 'Ação inválida.' });
    const motivo = typeof req.body?.motivo === 'string' ? req.body.motivo.trim().slice(0, 500) : '';
    const usuario = quem(res);
    const resultado = await mudarEntregador(String(req.params.id), (atual) => {
      const problema = problemaDaAcao(publico(atual), acao, motivo);
      if (problema) return { erro: problema };
      const destino = DESTINO_DA_ACAO[acao];
      return comEvento(
        {
          ...atual,
          situacao: destino,
          motivo: destino === 'aprovado' ? undefined : motivo || atual.motivo,
          ...(acao === 'aprovar' ? { aprovadoEm: new Date().toISOString() } : {})
        },
        { por: usuario.email, acao: NOME_ACAO[acao], detalhe: motivo || undefined }
      );
    });
    if (!resultado) return res.status(404).json({ message: 'Cadastro não encontrado.' });
    if ('erro' in resultado) return res.status(400).json({ message: resultado.erro });
    await audit(usuario, `rede.${acao}`, resultado.id);
    const aviso = AVISOS[acao];
    if (aviso) void avisarEntregador(publico(resultado), aviso.assunto, aviso.texto(motivo));
    res.json({ situacao: resultado.situacao });
  })
);

/** Cadastros por cidade e bairro: onde já dá para abrir a rede. */
router.get(
  '/cobertura',
  wrap(async (_req, res) => {
    const todos = await todosEntregadores();
    const mapa = new Map<string, { cidade: string; bairro: string; aprovados: number; emAnalise: number }>();
    for (const entregador of todos) {
      if (!['aprovado', 'em_analise', 'pendente'].includes(entregador.situacao)) continue;
      for (const bairro of entregador.bairros) {
        const cidade = entregador.cidade ? `${entregador.cidade}${entregador.uf ? `/${entregador.uf}` : ''}` : '—';
        const chave = `${chaveDoBairro(cidade)}|${chaveDoBairro(bairro)}`;
        const linha = mapa.get(chave) ?? { cidade, bairro, aprovados: 0, emAnalise: 0 };
        if (entregador.situacao === 'aprovado') linha.aprovados += 1;
        else linha.emAnalise += 1;
        mapa.set(chave, linha);
      }
    }
    res.json({
      bairros: [...mapa.values()].sort(
        (a, b) => b.aprovados - a.aprovados || b.emAnalise - a.emAnalise || a.bairro.localeCompare(b.bairro, 'pt-BR')
      )
    });
  })
);

export default router;

/** Documento pelo link de 5 minutos (a imagem abre numa <img>, que não manda cabeçalhos). */
export const documentoPeloLink = Router();
documentoPeloLink.get(
  '/:token',
  wrap(async (req, res) => {
    const link = lerLinkDoDocumento(String(req.params.token));
    if (!link) return res.status(410).json({ message: 'Link vencido. Abra o documento de novo pela Central.' });
    const entregador = await entregadorPorId(link.entregadorId);
    const existe = entregador?.documentos.some((item) => item.arquivo === link.arquivo);
    const imagem = existe ? await lerDocumento(link.entregadorId, link.arquivo).catch(() => null) : null;
    if (!imagem) return res.status(404).json({ message: 'Documento não encontrado.' });
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', 'inline');
    res.send(imagem);
  })
);
