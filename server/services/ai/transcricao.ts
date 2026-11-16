import { AiProviderError } from './providers';

/**
 * Transcrição de áudio (mensagens de voz do WhatsApp) pela OpenAI: POST /v1/audio/transcriptions, multipart.
 * Usa a mesma OPENAI_API_KEY das imagens da Lia. O modelo `gpt-transcribe` aceita `languages[]` (no lugar de
 * `language`) e `keywords[]`: os nomes do cardápio vão como dica para a IA acertar "calabresa", "X-tudo" etc.
 * Nenhuma mensagem de erro carrega a chave.
 */

const TIMEOUT_MS = 60_000;
/** Limite de áudio da Cloud API do WhatsApp; acima disso nem tentamos. */
export const MAX_AUDIO_BYTES = 16 * 1024 * 1024;
const MAX_KEYWORDS = 60;
const MAX_TRANSCRIPT = 2000;

export const transcriptionReady = () => Boolean(process.env.OPENAI_API_KEY?.trim());
const model = () => process.env.OPENAI_TRANSCRIBE_MODEL?.trim() || 'gpt-transcribe';

/** Palavras de dica: uma linha só, sem < >, sem repetição, curtas. */
export function transcriptionKeywords(names: string[]) {
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const raw of names) {
    const word = raw
      .replace(/[<>\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    const key = word.toLocaleLowerCase('pt-BR');
    if (!word || seen.has(key)) continue;
    seen.add(key);
    keywords.push(word);
    if (keywords.length >= MAX_KEYWORDS) break;
  }
  return keywords;
}

const EXTENSION: Record<string, string> = {
  'audio/ogg': 'ogg',
  'audio/opus': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/amr': 'amr',
  'audio/wav': 'wav',
  'audio/webm': 'webm'
};

/** Texto falado no áudio, já limpo. Devolve '' quando o áudio não tem fala. */
export async function transcribeAudio(
  audio: { bytes: Uint8Array<ArrayBuffer>; mimeType: string },
  hints: { keywords?: string[] } = {}
): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new AiProviderError('openai', 'não está configurado no servidor (falta OPENAI_API_KEY).');
  if (audio.bytes.byteLength > MAX_AUDIO_BYTES) throw new AiProviderError('openai', 'áudio grande demais.');
  const mimeType = audio.mimeType.split(';')[0].trim().toLowerCase() || 'audio/ogg';
  const form = new FormData();
  form.append('model', model());
  form.append('file', new Blob([audio.bytes], { type: mimeType }), `audio.${EXTENSION[mimeType] ?? 'ogg'}`);
  form.append('languages[]', 'pt');
  form.append('prompt', 'Cliente fazendo pedido ou tirando dúvida com um delivery pelo WhatsApp.');
  for (const keyword of transcriptionKeywords(hints.keywords ?? [])) form.append('keywords[]', keyword);

  let response: Response;
  try {
    response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (error) {
    throw new AiProviderError(
      'openai',
      `sem resposta (${(error as Error).name === 'TimeoutError' ? 'tempo esgotado' : 'falha de rede'}).`
    );
  }
  const json = (await response.json().catch(() => null)) as { text?: unknown; error?: { message?: string } } | null;
  if (!response.ok)
    throw new AiProviderError(
      'openai',
      `erro ${response.status}${json?.error?.message ? ` — ${String(json.error.message).slice(0, 200)}` : ''}.`
    );
  if (typeof json?.text !== 'string') throw new AiProviderError('openai', 'resposta sem texto.');
  return json.text.replace(/\s+/g, ' ').trim().slice(0, MAX_TRANSCRIPT);
}
