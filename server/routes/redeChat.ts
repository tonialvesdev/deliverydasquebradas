import { Router, type Request } from 'express';
import type { StorefrontOrder } from '../../src/types';
import { findOne } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import {
  CANAIS,
  conversasDoSuporte,
  enviarMensagem,
  PARTICIPANTES,
  resolverConversa,
  verConversa,
  type Canal,
  type Papel
} from '../services/chatRede';
import { currentBusiness } from '../services/currentBusiness';
import {
  chamadaDoPedido,
  decidirContestacao,
  provasDaEntrega,
  type DecisaoDaContestacao
} from '../services/despachoRede';
import { requireStaffArea } from '../services/equipeInterna';
import { entregadorDaSessao, entregadorPorId } from '../services/redeEntregadores';
import { requirePermission } from '../services/team';
import { wrap } from '../utils/asyncHandler';
import { findByToken } from './storefront';

/** Conversas das entregas da rede: entregador, cliente, loja e atendimento da Central. */
const router = Router();
const DIA = 86_400_000;
const primeiroNome = (nome: string) => nome.trim().split(/\s+/)[0] || nome;
const texto = (valor: unknown) => (typeof valor === 'string' ? valor : '');
const canaisDe = (papel: Papel) => CANAIS.filter((canal) => PARTICIPANTES[canal].includes(papel));

/* ---------- entregador (sessão do app) ---------- */

async function doEntregador(
  req: Request,
  pedido: string
): Promise<{ nome: string } | { erro: string; status: number }> {
  const id = entregadorDaSessao(req.header('x-rede-token'));
  if (!id) return { erro: 'Sua sessão expirou. Entre novamente.', status: 401 };
  const chamada = await chamadaDoPedido(pedido);
  // Só as entregas dele, em andamento ou das últimas 24 horas.
  if (!chamada || chamada.entregadorId !== id || Date.now() - Date.parse(chamada.atualizadaEm) > DIA)
    return { erro: 'Conversa não encontrada.', status: 404 };
  const entregador = await entregadorPorId(id);
  return { nome: primeiroNome(entregador?.nome ?? 'Entregador') };
}

router.get(
  '/entregador/:pedido',
  wrap(async (req, res) => {
    const acesso = await doEntregador(req, String(req.params.pedido));
    if ('erro' in acesso) return res.status(acesso.status).json({ message: acesso.erro });
    const canal = CANAIS.includes(req.query.canal as Canal) ? (req.query.canal as Canal) : 'cliente';
    const conversas = await Promise.all(
      canaisDe('entregador').map((item) => verConversa(String(req.params.pedido), item, 'entregador', item === canal))
    );
    res.json({ conversas });
  })
);

router.post(
  '/entregador/:pedido/:canal',
  wrap(async (req, res) => {
    const acesso = await doEntregador(req, String(req.params.pedido));
    if ('erro' in acesso) return res.status(acesso.status).json({ message: acesso.erro });
    const canal = String(req.params.canal) as Canal;
    if (!canaisDe('entregador').includes(canal)) return res.status(400).json({ message: 'Conversa inválida.' });
    const resultado = await enviarMensagem(
      String(req.params.pedido),
      canal,
      'entregador',
      acesso.nome,
      texto(req.body?.texto)
    );
    if ('erro' in resultado) return res.status(resultado.status).json({ message: resultado.erro });
    res.json(await verConversa(String(req.params.pedido), canal, 'entregador'));
  })
);

/* ---------- cliente (link do acompanhamento) ---------- */

async function doCliente(token: string) {
  const pedido = await findByToken(token);
  if (!pedido) return null;
  const chamada = await chamadaDoPedido(pedido.id);
  return chamada?.entregadorId ? { pedido, chamada } : null;
}

router.get(
  '/cliente/:token',
  wrap(async (req, res) => {
    const acesso = await doCliente(String(req.params.token));
    if (!acesso) return res.json({ disponivel: false });
    const entregador = await entregadorPorId(acesso.chamada.entregadorId!);
    res.json({
      disponivel: true,
      entregadorNome: primeiroNome(entregador?.nome ?? 'Entregador'),
      entregador: await verConversa(acesso.pedido.id, 'cliente', 'cliente', req.query.canal === 'cliente'),
      // Contestação: só quando o entregador registrou o cliente ausente.
      contestacao: acesso.pedido.clienteAusente
        ? await verConversa(acesso.pedido.id, 'contestacao', 'cliente', req.query.canal === 'contestacao')
        : undefined
    });
  })
);

router.post(
  '/cliente/:token/:canal',
  wrap(async (req, res) => {
    const acesso = await doCliente(String(req.params.token));
    if (!acesso) return res.status(404).json({ message: 'Conversa não encontrada.' });
    const canal = String(req.params.canal) as Canal;
    if (canal !== 'cliente' && !(canal === 'contestacao' && acesso.pedido.clienteAusente))
      return res.status(400).json({ message: 'Conversa inválida.' });
    const resultado = await enviarMensagem(
      acesso.pedido.id,
      canal,
      'cliente',
      primeiroNome(acesso.pedido.customerName || 'Cliente'),
      texto(req.body?.texto)
    );
    if ('erro' in resultado) return res.status(resultado.status).json({ message: resultado.erro });
    res.json(await verConversa(acesso.pedido.id, canal, 'cliente'));
  })
);

/* ---------- loja (gestor de pedidos) ---------- */

const loja = Router();
loja.use(requireAuth, requirePermission('orders'));

async function daLoja(req: AuthenticatedRequest) {
  const business = await currentBusiness(req.userId!);
  const pedido = await findOne<StorefrontOrder>('storefront-orders', String(req.params.pedido));
  if (!business || !pedido || pedido.businessId !== business.id) return null;
  return { business, pedido };
}

loja.get(
  '/:pedido',
  wrap(async (req: AuthenticatedRequest, res) => {
    const acesso = await daLoja(req);
    if (!acesso) return res.status(404).json({ message: 'Pedido não encontrado.' });
    // Só marca como lida com a conversa aberta na tela (?ler=1).
    res.json(await verConversa(acesso.pedido.id, 'loja', 'loja', req.query.ler === '1'));
  })
);

loja.post(
  '/:pedido',
  wrap(async (req: AuthenticatedRequest, res) => {
    const acesso = await daLoja(req);
    if (!acesso) return res.status(404).json({ message: 'Pedido não encontrado.' });
    const resultado = await enviarMensagem(
      acesso.pedido.id,
      'loja',
      'loja',
      acesso.business.name,
      texto(req.body?.texto)
    );
    if ('erro' in resultado) return res.status(resultado.status).json({ message: resultado.erro });
    res.json(await verConversa(acesso.pedido.id, 'loja', 'loja'));
  })
);
router.use('/loja', loja);

/* ---------- suporte (Central) ---------- */

const suporte = Router();
suporte.use(requireAuth, wrap(requireStaffArea('support')));

suporte.get(
  '/',
  wrap(async (_req, res) => {
    const conversas = await conversasDoSuporte();
    const nomes = new Map<string, string>();
    const lista = [];
    for (const conversa of conversas) {
      const pedido = await findOne<StorefrontOrder>('storefront-orders', conversa.pedido);
      let entregadorNome = '';
      if (conversa.entregadorId) {
        if (!nomes.has(conversa.entregadorId))
          nomes.set(conversa.entregadorId, (await entregadorPorId(conversa.entregadorId))?.nome ?? 'Entregador');
        entregadorNome = nomes.get(conversa.entregadorId)!;
      }
      lista.push({
        id: conversa.id,
        pedido: conversa.pedido,
        numero: pedido?.ticketNumber ?? pedido?.orderNumber,
        canal: conversa.canal,
        quem: conversa.canal === 'contestacao' ? `Cliente ${pedido?.customerName ?? ''}`.trim() : entregadorNome,
        ultimaMensagem: conversa.ultimaMensagem,
        ultimaEm: conversa.ultimaEm,
        aguardando: conversa.ultimoAutor !== 'suporte' && !conversa.resolvidaEm,
        resolvida: Boolean(conversa.resolvidaEm),
        clienteAusente: Boolean(pedido?.clienteAusente),
        publicToken: conversa.canal === 'contestacao' ? pedido?.publicToken : undefined
      });
    }
    res.json({ conversas: lista });
  })
);

const daConversa = (id: string): { pedido: string; canal: Canal } | null => {
  const [pedido, canal] = id.split(':');
  return pedido && (canal === 'suporte' || canal === 'contestacao') ? { pedido, canal } : null;
};

suporte.get(
  '/:id',
  wrap(async (req, res) => {
    const alvo = daConversa(String(req.params.id));
    if (!alvo) return res.status(404).json({ message: 'Conversa não encontrada.' });
    res.json(await verConversa(alvo.pedido, alvo.canal, 'suporte'));
  })
);

suporte.post(
  '/:id',
  wrap(async (req: AuthenticatedRequest, res) => {
    const alvo = daConversa(String(req.params.id));
    if (!alvo) return res.status(404).json({ message: 'Conversa não encontrada.' });
    const resultado = await enviarMensagem(
      alvo.pedido,
      alvo.canal,
      'suporte',
      'Atendimento DDQ',
      texto(req.body?.texto)
    );
    if ('erro' in resultado) return res.status(resultado.status).json({ message: resultado.erro });
    res.json(await verConversa(alvo.pedido, alvo.canal, 'suporte'));
  })
);

/** Contestação: as provas da entrega e a decisão (se já houver). */
suporte.get(
  '/:id/provas',
  wrap(async (req, res) => {
    const alvo = daConversa(String(req.params.id));
    if (!alvo || alvo.canal !== 'contestacao') return res.status(404).json({ message: 'Contestação não encontrada.' });
    const provas = await provasDaEntrega(alvo.pedido);
    if (!provas) return res.status(404).json({ message: 'Contestação não encontrada.' });
    res.json({ provas });
  })
);

const DECISOES: DecisaoDaContestacao[] = ['manter', 'reembolso_ddq', 'reembolso_debito'];

/** Decide a contestação: manter (com provas), reembolso pelo DDQ ou reembolso com débito do entregador. */
suporte.post(
  '/:id/decidir',
  wrap(async (req: AuthenticatedRequest, res) => {
    const alvo = daConversa(String(req.params.id));
    if (!alvo || alvo.canal !== 'contestacao') return res.status(404).json({ message: 'Contestação não encontrada.' });
    const decisao = DECISOES.find((item) => item === req.body?.decisao);
    if (!decisao) return res.status(400).json({ message: 'Escolha a decisão.' });
    const staff = res.locals.staff?.user as { name?: string; email?: string } | undefined;
    const resultado = await decidirContestacao(alvo.pedido, decisao, staff?.name || staff?.email || 'Atendimento');
    if ('erro' in resultado) return res.status(resultado.status).json({ message: resultado.erro });
    res.json(resultado);
  })
);

suporte.post(
  '/:id/resolver',
  wrap(async (req, res) => {
    if (!daConversa(String(req.params.id))) return res.status(404).json({ message: 'Conversa não encontrada.' });
    const resolvida = await resolverConversa(String(req.params.id));
    if (!resolvida) return res.status(404).json({ message: 'Conversa não encontrada.' });
    res.json({ ok: true });
  })
);
router.use('/suporte', suporte);

export default router;
