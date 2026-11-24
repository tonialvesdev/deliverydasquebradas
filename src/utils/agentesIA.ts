import type { AgentId } from '../types';

/**
 * Qual IA responde por cada agente da Equipe de IA. Cada empresa é melhor numa coisa: Claude escreve e usa
 * ferramentas bem, Gemini lê muito por pouco, DeepSeek raciocina barato, e imagem vem de GPT Image (arte com
 * texto) ou FLUX (foto realista). O padrão de cada agente pode ser trocado por variável de ambiente
 * (AI_AGENT_LEO=openai:gpt-6.1-sol), sem mudar código.
 */

export type AiProvider = 'anthropic' | 'openai' | 'google' | 'deepseek';
export type ImageEngine = 'gpt' | 'flux';
export type AiChoice = { provider: AiProvider; model: string };

export const PROVIDER_LABEL: Record<AiProvider, string> = {
  anthropic: 'Claude (Anthropic)',
  openai: 'GPT (OpenAI)',
  google: 'Gemini (Google)',
  deepseek: 'DeepSeek'
};

/** Variável com a chave de cada fornecedor. */
export const PROVIDER_KEY: Record<AiProvider, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  google: 'GEMINI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY'
};

/** Escolha padrão de cada agente (ver a conversa de 03/11/2026 e docs/PUBLICAR-NO-SERVIDOR.md). */
export const DEFAULT_AGENT_AI: Record<Exclude<AgentId, 'delivery_diagnostic'>, AiChoice> = {
  bia: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
  leo: { provider: 'anthropic', model: 'claude-haiku-5-5' },
  nina: { provider: 'google', model: 'gemini-3.8-flash' },
  max: { provider: 'google', model: 'gemini-3.8-flash' },
  lia: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
  dante: { provider: 'anthropic', model: 'claude-opus-5-5' },
  bruno: { provider: 'deepseek', model: 'deepseek-v4-pro' }
};

/** Agentes que já respondem de verdade. Os outros mostram o aviso de "em desenvolvimento". */
export const LIVE_AGENTS: AgentId[] = ['leo', 'lia', 'bruno', 'nina'];

/**
 * DeepSeek processa os dados fora do Brasil (China): só recebe números agregados, nunca nome ou telefone
 * de cliente. Os agentes que mandam dado pessoal não podem ser apontados para ele.
 */
export const AGGREGATE_ONLY_PROVIDERS: AiProvider[] = ['deepseek'];

const PROVIDERS: AiProvider[] = ['anthropic', 'openai', 'google', 'deepseek'];

/** "openai:gpt-6.1-sol" → { provider, model }; inválido → null. */
export function parseAiChoice(value: string | undefined): AiChoice | null {
  const match = value?.trim().match(/^([a-z]+):([A-Za-z0-9._-]{2,80})$/);
  if (!match || !PROVIDERS.includes(match[1] as AiProvider)) return null;
  return { provider: match[1] as AiProvider, model: match[2] };
}

/** A IA do agente: a variável AI_AGENT_<ID> manda; sem ela (ou inválida), o padrão. */
export function agentAi(agent: keyof typeof DEFAULT_AGENT_AI, env: Record<string, string | undefined>): AiChoice {
  return parseAiChoice(env[`AI_AGENT_${agent.toUpperCase()}`]) ?? DEFAULT_AGENT_AI[agent];
}

export const IMAGE_FORMATS = {
  square: { label: 'Quadrado (feed)', gpt: '1024x1024', width: 1024, height: 1024 },
  story: { label: 'Vertical (stories)', gpt: '1024x1536', width: 1024, height: 1536 },
  wide: { label: 'Horizontal (banner)', gpt: '1536x1024', width: 1536, height: 1024 }
} as const;
export type ImageFormat = keyof typeof IMAGE_FORMATS;

export const IMAGE_ENGINE_LABEL: Record<ImageEngine, string> = {
  gpt: 'Arte com texto (GPT Image)',
  flux: 'Foto realista (FLUX)'
};
