import Anthropic from '@anthropic-ai/sdk';
import {
  IMAGE_FORMATS,
  PROVIDER_KEY,
  PROVIDER_LABEL,
  type AiChoice,
  type AiProvider,
  type ImageEngine,
  type ImageFormat
} from '../../../src/utils/agentesIA';

/**
 * Camada única para as IAs de texto (Claude, GPT, Gemini, DeepSeek) e de imagem (GPT Image, FLUX).
 * Os agentes chamam `generateText` / `generateImage` sem saber qual empresa responde; a escolha vem de
 * src/utils/agentesIA.ts. Claude pelo SDK oficial; os outros por HTTP, no formato da documentação de cada um.
 * Nenhuma mensagem de erro carrega a chave.
 */

export type ChatTurn = { role: 'user' | 'assistant'; content: string };
export type TextResult = { text: string; inputTokens: number; outputTokens: number };

/** IA sem chave configurada no servidor: o painel mostra "API não configurada". */
export class AiNotConfiguredError extends Error {
  constructor(provider: AiProvider) {
    super(`${PROVIDER_LABEL[provider]} não está configurado no servidor (falta ${PROVIDER_KEY[provider]}).`);
    this.name = 'AiNotConfiguredError';
  }
}

/** A IA respondeu com erro ou não respondeu. A mensagem é segura para mostrar na tela. */
export class AiProviderError extends Error {
  constructor(provider: AiProvider | 'flux', detail: string) {
    super(`${provider === 'flux' ? 'FLUX' : PROVIDER_LABEL[provider]}: ${detail}`);
    this.name = 'AiProviderError';
  }
}

const TIMEOUT_MS = 90_000;
const key = (provider: AiProvider) => {
  const value = process.env[PROVIDER_KEY[provider]]?.trim();
  if (!value) throw new AiNotConfiguredError(provider);
  return value;
};
export const providerReady = (provider: AiProvider) => Boolean(process.env[PROVIDER_KEY[provider]]?.trim());
export const imageReady = (engine: ImageEngine) =>
  Boolean(engine === 'gpt' ? process.env.OPENAI_API_KEY?.trim() : process.env.BFL_API_KEY?.trim());

async function postJson(provider: AiProvider | 'flux', url: string, headers: Record<string, string>, body: unknown) {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (error) {
    throw new AiProviderError(
      provider,
      `sem resposta (${(error as Error).name === 'TimeoutError' ? 'tempo esgotado' : 'falha de rede'}).`
    );
  }
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* corpo que não é JSON: tratado abaixo */
  }
  if (!response.ok) {
    const message =
      (json as { error?: { message?: string } } | null)?.error?.message ??
      (json as { detail?: string } | null)?.detail ??
      '';
    throw new AiProviderError(
      provider,
      `erro ${response.status}${message ? ` — ${String(message).slice(0, 200)}` : ''}.`
    );
  }
  if (json === null) throw new AiProviderError(provider, 'resposta vazia ou inválida.');
  return json as Record<string, unknown>;
}

/* ---------- texto ---------- */

let anthropicClient: Anthropic | undefined;
const anthropic = () => (anthropicClient ??= new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 2 }));

async function claude(
  model: string,
  system: string,
  context: string,
  turns: ChatTurn[],
  maxTokens: number
): Promise<TextResult> {
  key('anthropic');
  const systemBlocks = [
    { type: 'text' as const, text: system },
    // Contexto da loja em cache: a próxima pergunta da mesma conversa paga ~10% por ele.
    { type: 'text' as const, text: context, cache_control: { type: 'ephemeral' as const } }
  ];
  // Haiku não tem recurso de troca de modelo em recusa; Sonnet e Opus usam o padrão da Anthropic.
  const response = model.startsWith('claude-haiku')
    ? await anthropic().messages.create({
        model,
        max_tokens: maxTokens,
        output_config: { effort: 'low' },
        system: systemBlocks,
        messages: turns
      })
    : await anthropic().beta.messages.create({
        model,
        max_tokens: maxTokens,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: systemBlocks,
        messages: turns
      });
  if (response.stop_reason === 'refusal') throw new AiProviderError('anthropic', 'a IA recusou este pedido.');
  const text = response.content
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('')
    .trim();
  if (!text) throw new AiProviderError('anthropic', 'resposta sem texto.');
  return { text, inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };
}

/** OpenAI Responses API: POST /v1/responses; o texto vem nos itens "message" → "output_text". */
async function gpt(
  model: string,
  system: string,
  context: string,
  turns: ChatTurn[],
  maxTokens: number
): Promise<TextResult> {
  const json = await postJson(
    'openai',
    'https://api.openai.com/v1/responses',
    { Authorization: `Bearer ${key('openai')}` },
    {
      model,
      instructions: `${system}\n\n${context}`,
      input: turns.map((turn) => ({ role: turn.role, content: turn.content })),
      max_output_tokens: maxTokens
    }
  );
  if (json.status && json.status !== 'completed')
    throw new AiProviderError('openai', `resposta não concluída (${String(json.status)}).`);
  const output = Array.isArray(json.output) ? (json.output as { type?: string; content?: unknown[] }[]) : [];
  const text = output
    .filter((item) => item.type === 'message')
    .flatMap((item) => (Array.isArray(item.content) ? item.content : []) as { type?: string; text?: string }[])
    .filter((part) => part.type === 'output_text')
    .map((part) => part.text ?? '')
    .join('')
    .trim();
  if (!text) throw new AiProviderError('openai', 'resposta sem texto.');
  const usage = (json.usage ?? {}) as { input_tokens?: number; output_tokens?: number };
  return { text, inputTokens: usage.input_tokens ?? 0, outputTokens: usage.output_tokens ?? 0 };
}

/** Gemini: POST v1beta/models/{modelo}:generateContent, chave no cabeçalho x-goog-api-key. */
async function gemini(
  model: string,
  system: string,
  context: string,
  turns: ChatTurn[],
  maxTokens: number
): Promise<TextResult> {
  const json = await postJson(
    'google',
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { 'x-goog-api-key': key('google') },
    {
      systemInstruction: { parts: [{ text: `${system}\n\n${context}` }] },
      contents: turns.map((turn) => ({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.content }]
      })),
      generationConfig: { maxOutputTokens: maxTokens }
    }
  );
  const candidate = (
    json.candidates as { content?: { parts?: { text?: string }[] }; finishReason?: string }[] | undefined
  )?.[0];
  const text = (candidate?.content?.parts ?? [])
    .map((part) => part.text ?? '')
    .join('')
    .trim();
  if (!text)
    throw new AiProviderError(
      'google',
      candidate?.finishReason ? `sem texto (${candidate.finishReason}).` : 'resposta sem texto.'
    );
  const usage = (json.usageMetadata ?? {}) as { promptTokenCount?: number; candidatesTokenCount?: number };
  return { text, inputTokens: usage.promptTokenCount ?? 0, outputTokens: usage.candidatesTokenCount ?? 0 };
}

/** DeepSeek: formato OpenAI (POST /chat/completions); o texto vem em choices[0].message.content. */
async function deepseek(
  model: string,
  system: string,
  context: string,
  turns: ChatTurn[],
  maxTokens: number
): Promise<TextResult> {
  const json = await postJson(
    'deepseek',
    'https://api.deepseek.com/chat/completions',
    { Authorization: `Bearer ${key('deepseek')}` },
    {
      model,
      messages: [{ role: 'system', content: `${system}\n\n${context}` }, ...turns],
      max_tokens: maxTokens,
      stream: false
    }
  );
  const text = String(
    (json.choices as { message?: { content?: string } }[] | undefined)?.[0]?.message?.content ?? ''
  ).trim();
  if (!text) throw new AiProviderError('deepseek', 'resposta sem texto.');
  const usage = (json.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number };
  return { text, inputTokens: usage.prompt_tokens ?? 0, outputTokens: usage.completion_tokens ?? 0 };
}

const TEXT: Record<AiProvider, typeof claude> = { anthropic: claude, openai: gpt, google: gemini, deepseek };

/** Resposta de texto pela IA escolhida. `context` (dados da loja) fica separado das regras para o cache. */
export function generateText(
  choice: AiChoice,
  input: { system: string; context: string; turns: ChatTurn[]; maxTokens?: number }
): Promise<TextResult> {
  return TEXT[choice.provider](choice.model, input.system, input.context, input.turns, input.maxTokens ?? 2000);
}

/* ---------- imagem ---------- */

export type ImageResult = { dataUrl: string; engine: ImageEngine; model: string };

/** GPT Image: POST /v1/images/generations; a imagem vem em data[0].b64_json. */
async function gptImage(prompt: string, format: ImageFormat): Promise<ImageResult> {
  const model = process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-2.5-sunburst';
  const json = await postJson(
    'openai',
    'https://api.openai.com/v1/images/generations',
    { Authorization: `Bearer ${key('openai')}` },
    {
      model,
      prompt,
      size: IMAGE_FORMATS[format].gpt,
      quality: 'medium',
      output_format: 'jpeg',
      n: 1
    }
  );
  const b64 = (json.data as { b64_json?: string }[] | undefined)?.[0]?.b64_json;
  if (!b64) throw new AiProviderError('openai', 'a imagem não veio na resposta.');
  return { dataUrl: `data:image/jpeg;base64,${b64}`, engine: 'gpt', model };
}

/** O FLUX devolve endereços próprios (de consulta e da imagem pronta): só seguimos os do domínio bfl.ai. */
const bflUrl = (value: unknown) => {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && (url.hostname === 'bfl.ai' || url.hostname.endsWith('.bfl.ai')) ? url : null;
  } catch {
    return null;
  }
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * FLUX (Black Forest Labs): pedido assíncrono. POST no modelo → { id, polling_url }; consulta o polling_url
 * até status "Ready" e baixa result.sample (endereço assinado que vence em 10 minutos, por isso a imagem é
 * baixada aqui e devolvida pronta, como a documentação pede).
 */
async function fluxImage(prompt: string, format: ImageFormat, pollEveryMs = 800): Promise<ImageResult> {
  const apiKey = process.env.BFL_API_KEY?.trim();
  if (!apiKey) throw new AiProviderError('flux', `não está configurado no servidor (falta BFL_API_KEY).`);
  const model = process.env.BFL_IMAGE_MODEL?.trim() || 'flux-2-pro';
  const { width, height } = IMAGE_FORMATS[format];
  const started = await postJson(
    'flux',
    `https://api.bfl.ai/v1/${encodeURIComponent(model)}`,
    { 'x-key': apiKey },
    { prompt, width, height }
  );
  const polling = bflUrl(started.polling_url);
  if (!polling) throw new AiProviderError('flux', 'endereço de consulta inválido na resposta.');
  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    await wait(pollEveryMs);
    const response = await fetch(polling, { headers: { 'x-key': apiKey }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new AiProviderError('flux', `erro ${response.status} ao consultar a imagem.`);
    const status = (await response.json()) as { status?: string; result?: { sample?: string } };
    if (status.status === 'Ready') {
      const sample = bflUrl(status.result?.sample);
      if (!sample) throw new AiProviderError('flux', 'endereço da imagem inválido na resposta.');
      const image = await fetch(sample, { signal: AbortSignal.timeout(30_000) });
      if (!image.ok) throw new AiProviderError('flux', `erro ${image.status} ao baixar a imagem.`);
      const type = image.headers.get('content-type')?.split(';')[0] || 'image/jpeg';
      const bytes = Buffer.from(await image.arrayBuffer());
      return { dataUrl: `data:${type};base64,${bytes.toString('base64')}`, engine: 'flux', model };
    }
    if (status.status === 'Error' || status.status === 'Failed')
      throw new AiProviderError('flux', 'a geração falhou. Tente descrever a imagem de outro jeito.');
  }
  throw new AiProviderError('flux', 'a imagem demorou demais. Tente de novo.');
}

export function generateImage(
  input: { engine: ImageEngine; prompt: string; format: ImageFormat },
  pollEveryMs?: number
) {
  return input.engine === 'gpt'
    ? gptImage(input.prompt, input.format)
    : fluxImage(input.prompt, input.format, pollEveryMs);
}
