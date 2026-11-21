import { Router, type Response } from 'express';
import { productPhotoPrompt } from '../services/ai/fotoProduto';
import type { AgentId, User } from '../../src/types';
import {
  AGGREGATE_ONLY_PROVIDERS,
  agentAi,
  DEFAULT_AGENT_AI,
  IMAGE_FORMATS,
  LIVE_AGENTS,
  PROVIDER_LABEL,
  type ImageEngine,
  type ImageFormat
} from '../../src/utils/agentesIA';
import { AttemptLimiter } from '../auth/attempts';
import { readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { agentUsageCount, authorizeAgent, consumeAgentUsage } from '../services/access';
import { agentContext, agentSystem, chatTurns } from '../services/ai/agents';
import { analysisInput, ANALYSES, isAnalysisKind } from '../services/ai/analises';
import {
  AiNotConfiguredError,
  AiProviderError,
  generateImage,
  generateText,
  imageReady,
  providerReady
} from '../services/ai/providers';
import { currentBusiness } from '../services/currentBusiness';
import { reportServerError } from '../services/errorReports';
import { teamContext } from '../services/team';
import { wrap } from '../utils/asyncHandler';

/**
 * Equipe de IA: cada agente responde pela IA escolhida para ele (src/utils/agentesIA.ts).
 * Conta no limite do plano; sem limite no plano, vale um teto mensal por agente (AI_FREE_MONTHLY_LIMIT,
 * padrão 20) para a conta da IA não crescer sem controle.
 */
const router = Router();
router.use(requireAuth);

/** Até 10 pedidos por minuto por pessoa (cada um é uma chamada paga). */
const perUser = new AttemptLimiter(10, 60_000);
type LiveAgent = keyof typeof DEFAULT_AGENT_AI;
const isLive = (id: string): id is LiveAgent => (LIVE_AGENTS as string[]).includes(id);
const freeLimit = () => Math.max(1, Number(process.env.AI_FREE_MONTHLY_LIMIT) || 20);

async function allow(req: AuthenticatedRequest, res: Response, agent: AgentId) {
  const [user] = await readCollectionBy<User>('users', 'id', req.userId!);
  if (!user) return res.status(401).json({ message: 'Sessão inválida.' }) && null;
  const access = await authorizeAgent(user, agent);
  if (!access.allowed) return res.status(access.status).json({ message: access.message }) && null;
  const owner = (await teamContext(user)).owner;
  if (access.agent.limit === null && (await agentUsageCount(owner.id, agent)) >= freeLimit())
    return (
      res.status(429).json({
        message: `Você usou ${freeLimit() === 1 ? 'a conversa' : `as ${freeLimit()} conversas`} deste mês com este agente. No plano CRM AI o limite é maior.`
      }) && null
    );
  if (perUser.blockedFor(user.id))
    return res.status(429).json({ message: 'Muitos pedidos seguidos. Aguarde um minuto.' }) && null;
  perUser.record(user.id);
  return { user, owner };
}

function aiError(res: Response, error: unknown, where: string) {
  if (error instanceof AiNotConfiguredError)
    return res.status(503).json({ message: error.message, notConfigured: true });
  if (error instanceof AiProviderError) return res.status(502).json({ message: error.message });
  void reportServerError(error, where);
  return res.status(500).json({ message: 'Não foi possível falar com a IA agora. Tente de novo.' });
}

/** Qual IA cada agente usa e se a chave dela está configurada (o painel mostra no topo do chat). */
router.get(
  '/',
  wrap(async (_req, res) => {
    res.json({
      agents: Object.keys(DEFAULT_AGENT_AI).map((id) => {
        const choice = agentAi(id as LiveAgent, process.env);
        return {
          id,
          provider: choice.provider,
          providerLabel: PROVIDER_LABEL[choice.provider],
          model: choice.model,
          live: isLive(id),
          ready: providerReady(choice.provider),
          aggregateOnly: AGGREGATE_ONLY_PROVIDERS.includes(choice.provider)
        };
      }),
      images: { gpt: imageReady('gpt'), flux: imageReady('flux') }
    });
  })
);

router.post(
  '/:id/chat',
  wrap(async (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id);
    if (!isLive(id)) return res.status(404).json({ message: 'Este agente ainda está em desenvolvimento.' });
    const turns = chatTurns(req.body?.messages);
    if (!turns) return res.status(400).json({ message: 'Escreva uma pergunta para o agente.' });
    const allowed = await allow(req, res, id);
    if (!allowed) return;
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const choice = agentAi(id, process.env);
    try {
      const result = await generateText(choice, {
        system: agentSystem(id),
        context: await agentContext(id, business),
        turns
      });
      await consumeAgentUsage(allowed.owner.id, id);
      res.json({ reply: result.text, provider: choice.provider, model: choice.model });
    } catch (error) {
      aiError(res, error, `agente ${id}`);
    }
  })
);

/**
 * Análise pronta (ex.: reclamações com o Leo): o sistema separa os dados e o agente da área explica e recomenda.
 * Conta no mesmo limite de uso do agente.
 */
router.post(
  '/analysis/:kind',
  wrap(async (req: AuthenticatedRequest, res) => {
    const kind = String(req.params.kind);
    if (!isAnalysisKind(kind)) return res.status(404).json({ message: 'Análise não encontrada.' });
    const { agent, personal } = ANALYSES[kind];
    const choice = agentAi(agent, process.env);
    if (personal && AGGREGATE_ONLY_PROVIDERS.includes(choice.provider))
      return res.status(400).json({
        message: `Esta análise usa comentários de clientes, e a IA configurada para este agente (${PROVIDER_LABEL[choice.provider]}) só recebe números agregados. Troque a IA do agente para usar.`
      });
    const business = await currentBusiness(req.userId!);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const days = [7, 30, 90].includes(Number(req.body?.days)) ? Number(req.body.days) : 30;
    const input = await analysisInput(kind, business, days);
    // Sem dados, responde sem gastar a IA nem o limite.
    if ('empty' in input) return res.json({ reply: input.empty, empty: true });
    const allowed = await allow(req, res, agent);
    if (!allowed) return;
    try {
      const result = await generateText(choice, {
        system: agentSystem(agent),
        context: input.context,
        turns: [{ role: 'user', content: input.question }]
      });
      await consumeAgentUsage(allowed.owner.id, agent);
      res.json({ reply: result.text, agent, counts: input.counts, provider: choice.provider, model: choice.model });
    } catch (error) {
      aiError(res, error, `análise ${kind}`);
    }
  })
);

/** Lia: gera a imagem do anúncio. GPT Image para arte com texto; FLUX para foto realista do prato. */
router.post(
  '/lia/image',
  wrap(async (req: AuthenticatedRequest, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 1500) : '';
    const engine: ImageEngine = req.body?.engine === 'flux' ? 'flux' : 'gpt';
    const format: ImageFormat = Object.hasOwn(IMAGE_FORMATS, String(req.body?.format)) ? req.body.format : 'square';
    if (prompt.length < 10) return res.status(400).json({ message: 'Descreva a imagem com um pouco mais de detalhe.' });
    const allowed = await allow(req, res, 'lia');
    if (!allowed) return;
    try {
      const image = await generateImage({ engine, prompt, format });
      await consumeAgentUsage(allowed.owner.id, 'lia');
      res.json(image);
    } catch (error) {
      aiError(res, error, 'imagem da Lia');
    }
  })
);

/**
 * Lia: foto do produto para o cardápio (Gestor de cardápio → produto → "Gerar foto com a Lia").
 * Foto realista pelo FLUX quando estiver configurado; senão, GPT Image. O texto vem do nome e da descrição.
 */
router.post(
  '/lia/product-photo',
  wrap(async (req: AuthenticatedRequest, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 100) : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 400) : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim().slice(0, 80) : '';
    if (name.length < 2) return res.status(400).json({ message: 'Dê um nome ao produto antes de gerar a foto.' });
    const allowed = await allow(req, res, 'lia');
    if (!allowed) return;
    const engine: ImageEngine = imageReady('flux') ? 'flux' : 'gpt';
    try {
      const image = await generateImage({
        engine,
        prompt: productPhotoPrompt({ name, description, category }),
        format: 'square'
      });
      await consumeAgentUsage(allowed.owner.id, 'lia');
      res.json(image);
    } catch (error) {
      aiError(res, error, 'foto de produto da Lia');
    }
  })
);

export default router;
