import { createPublicKey, verify, type JsonWebKey } from 'node:crypto';

/**
 * Login com o Google (Google Identity Services). O navegador recebe do Google um "ID token" (JWT
 * assinado) e o envia para cá; o servidor confere a assinatura com as chaves públicas do Google,
 * o destinatário (o nosso GOOGLE_CLIENT_ID), o emissor, a validade e se o e-mail foi verificado.
 * Nada é guardado: o token só prova qual é o e-mail de quem clicou.
 */
export const googleClientId = () => process.env.GOOGLE_CLIENT_ID?.trim() ?? '';

const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const EMISSORES = new Set(['accounts.google.com', 'https://accounts.google.com']);
/** Tolerância para relógios levemente fora de hora. */
const FOLGA_S = 60;

type Jwk = JsonWebKey & { kid?: string };
let cache: { chaves: Jwk[]; ate: number } | null = null;

async function chavesDoGoogle(buscar: typeof fetch, agora: number, forcar = false) {
  if (!forcar && cache && cache.ate > agora) return cache.chaves;
  const resposta = await buscar(CERTS_URL, { signal: AbortSignal.timeout(10_000) });
  if (!resposta.ok) throw new Error(`Google respondeu ${resposta.status} ao buscar as chaves.`);
  const corpo = (await resposta.json()) as { keys?: Jwk[] };
  // O Google troca as chaves de tempos em tempos; o Cache-Control diz por quanto tempo valem.
  const maxAge = Number(resposta.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1]) || 3600;
  cache = { chaves: corpo.keys ?? [], ate: agora + maxAge * 1000 };
  return cache.chaves;
}

/** Só para os testes: esquece as chaves guardadas. */
export function limparChavesGoogle() {
  cache = null;
}

const base64url = (texto: string) => Buffer.from(texto, 'base64url');

export interface IdentidadeGoogle {
  email: string;
  nome: string;
  foto?: string;
}

export async function verificarTokenGoogle(
  token: string,
  { clientId = googleClientId(), buscar = fetch, agora = Date.now() } = {}
): Promise<IdentidadeGoogle | { erro: string }> {
  if (!clientId) return { erro: 'O login com o Google não está ativo neste servidor.' };
  const partes = token.split('.');
  if (partes.length !== 3) return { erro: 'Resposta do Google inválida.' };
  let cabecalho: { alg?: string; kid?: string };
  let dados: Record<string, unknown>;
  try {
    cabecalho = JSON.parse(base64url(partes[0]).toString('utf8'));
    dados = JSON.parse(base64url(partes[1]).toString('utf8'));
  } catch {
    return { erro: 'Resposta do Google inválida.' };
  }
  if (cabecalho.alg !== 'RS256' || !cabecalho.kid) return { erro: 'Resposta do Google inválida.' };

  let chave = (await chavesDoGoogle(buscar, agora)).find((item) => item.kid === cabecalho.kid);
  // Chave nova que ainda não está no cache: busca de novo uma vez.
  if (!chave) chave = (await chavesDoGoogle(buscar, agora, true)).find((item) => item.kid === cabecalho.kid);
  if (!chave) return { erro: 'Não foi possível conferir a resposta do Google.' };

  const assinaturaOk = verify(
    'RSA-SHA256',
    Buffer.from(`${partes[0]}.${partes[1]}`),
    createPublicKey({ key: chave, format: 'jwk' }),
    base64url(partes[2])
  );
  if (!assinaturaOk) return { erro: 'Não foi possível conferir a resposta do Google.' };

  const agoraS = Math.floor(agora / 1000);
  const audiencia = dados.aud;
  const paraNos = Array.isArray(audiencia) ? audiencia.includes(clientId) : audiencia === clientId;
  if (!paraNos || !EMISSORES.has(String(dados.iss)))
    return { erro: 'Esta resposta do Google não é para este sistema.' };
  if (typeof dados.exp !== 'number' || dados.exp + FOLGA_S < agoraS)
    return { erro: 'O login com o Google expirou. Tente de novo.' };
  if (typeof dados.iat === 'number' && dados.iat - FOLGA_S > agoraS) return { erro: 'Resposta do Google inválida.' };
  const email = typeof dados.email === 'string' ? dados.email.trim().toLowerCase() : '';
  if (!email || dados.email_verified !== true) return { erro: 'O Google não confirmou este e-mail.' };

  return {
    email,
    nome: typeof dados.name === 'string' ? dados.name : '',
    foto: typeof dados.picture === 'string' ? dados.picture : undefined
  };
}
