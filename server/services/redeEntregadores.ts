import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GUARDA, type EntregadorRede, type EventoRede } from '../../src/utils/redeEntregadores';
import { deriveSecretKey } from '../auth/session';
import { dataDirectoryPath, mutateCollection, readCollection } from '../database/repository';
import { emailConfigured, sendEmail } from './email';

/**
 * Entregadores da rede: contas, sessão, documentos e avisos. Tudo separado das contas de loja (`users`) e dos
 * motoboys de cada loja (`couriers`).
 */

export const COLECAO_REDE = 'rede-entregadores';

/** Como fica guardado: o cadastro mais a senha (que nunca sai do servidor). */
export type EntregadorGuardado = EntregadorRede & { senha: string };

export const publico = ({ senha: _senha, ...resto }: EntregadorGuardado): EntregadorRede => resto;

export async function todosEntregadores() {
  return readCollection<EntregadorGuardado>(COLECAO_REDE);
}

export async function entregadorPorId(id: string) {
  return (await todosEntregadores()).find((item) => item.id === id);
}

/** Muda um cadastro dentro de uma transação. `mudar` devolve o novo cadastro ou uma mensagem de erro. */
export async function mudarEntregador(
  id: string,
  mudar: (atual: EntregadorGuardado) => EntregadorGuardado | { erro: string }
): Promise<EntregadorGuardado | { erro: string } | null> {
  return mutateCollection<EntregadorGuardado, EntregadorGuardado | { erro: string }>(COLECAO_REDE, (itens) => {
    const indice = itens.findIndex((item) => item.id === id);
    if (indice < 0) return null;
    const resultado = mudar(itens[indice]);
    if ('erro' in resultado) return { items: itens, result: resultado };
    const proximo = [...itens];
    proximo[indice] = { ...resultado, atualizadoEm: new Date().toISOString() };
    return { items: proximo, result: proximo[indice] };
  });
}

/** Acrescenta um evento ao histórico (guarda os 200 mais recentes). */
export const comEvento = (entregador: EntregadorGuardado, evento: Omit<EventoRede, 'em'>): EntregadorGuardado => ({
  ...entregador,
  historico: [...entregador.historico, { em: new Date().toISOString(), ...evento }].slice(-200)
});

/* ---------- sessão do entregador (token assinado, diferente do token das lojas) ---------- */

const DIAS_DA_SESSAO = 30;
const chaveSessao = () => deriveSecretKey('rede-entregador-sessao');
const assinar = (texto: string) => createHmac('sha256', chaveSessao()).update(texto).digest('base64url');

export function criarSessaoRede(entregadorId: string) {
  const carga = Buffer.from(
    JSON.stringify({ sub: entregadorId, exp: Math.floor(Date.now() / 1000) + DIAS_DA_SESSAO * 86_400 })
  ).toString('base64url');
  return `rede1.${carga}.${assinar(carga)}`;
}

/** Id do entregador do token, ou null se o token for inválido, adulterado ou vencido. */
export function entregadorDaSessao(token: string | undefined): string | null {
  const partes = (token ?? '').split('.');
  if (partes.length !== 3 || partes[0] !== 'rede1') return null;
  const esperado = Buffer.from(assinar(partes[1]));
  const recebido = Buffer.from(partes[2]);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return null;
  try {
    const dados = JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8')) as { sub?: unknown; exp?: unknown };
    if (typeof dados.sub !== 'string' || typeof dados.exp !== 'number' || dados.exp * 1000 < Date.now()) return null;
    return dados.sub;
  } catch {
    return null;
  }
}

/* ---------- documentos: JPEG sem metadados, criptografado, numa pasta privada ---------- */

export const TAMANHO_MAXIMO_DOCUMENTO = 4 * 1024 * 1024;
const pastaDocumentos = () => path.join(dataDirectoryPath(), 'privado', 'rede-documentos');
const arquivoValido = (nome: string) => /^[0-9a-f-]{36}$/.test(nome);
const pastaDoEntregador = (entregadorId: string) => {
  if (!arquivoValido(entregadorId)) throw new Error('Entregador inválido.');
  return path.join(pastaDocumentos(), entregadorId);
};
const chaveDocumentos = () => {
  const daVariavel = process.env.REDE_DOCUMENTOS_CHAVE?.trim();
  return daVariavel && /^[0-9a-f]{64}$/i.test(daVariavel)
    ? Buffer.from(daVariavel, 'hex')
    : deriveSecretKey('rede-documentos');
};

/**
 * Tira os metadados de um JPEG (EXIF com a localização e o modelo do celular, XMP, IPTC, comentários): só ficam os
 * segmentos que desenham a imagem. Devolve null se o arquivo não for um JPEG bem formado.
 */
export function jpegSemMetadados(entrada: Buffer): Buffer | null {
  if (entrada.length < 4 || entrada[0] !== 0xff || entrada[1] !== 0xd8) return null;
  const partes: Buffer[] = [entrada.subarray(0, 2)];
  let posicao = 2;
  while (posicao + 4 <= entrada.length) {
    if (entrada[posicao] !== 0xff) return null;
    const marcador = entrada[posicao + 1];
    // Início dos dados da imagem: daqui em diante vai tudo como está.
    if (marcador === 0xda) {
      partes.push(entrada.subarray(posicao));
      return Buffer.concat(partes);
    }
    const tamanho = entrada.readUInt16BE(posicao + 2);
    if (tamanho < 2 || posicao + 2 + tamanho > entrada.length) return null;
    const segmento = entrada.subarray(posicao, posicao + 2 + tamanho);
    // APP1 a APP15 (0xE1–0xEF) e comentário (0xFE) saem; o APP0 (JFIF) e as tabelas da imagem ficam.
    const metadado = (marcador >= 0xe1 && marcador <= 0xef) || marcador === 0xfe;
    if (!metadado) partes.push(segmento);
    posicao += 2 + tamanho;
  }
  return null;
}

/** Lê uma imagem enviada como data URL (só JPEG). */
export function imagemDoEnvio(dataUrl: unknown): Buffer | { erro: string } {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/jpeg;base64,'))
    return { erro: 'Envie a foto em JPEG.' };
  const bruto = Buffer.from(dataUrl.slice('data:image/jpeg;base64,'.length), 'base64');
  if (bruto.length > TAMANHO_MAXIMO_DOCUMENTO)
    return { erro: 'A foto ficou grande demais. Tire de novo, um pouco mais longe.' };
  if (bruto.length < 2_000) return { erro: 'A foto ficou pequena demais para conferir. Tire de novo.' };
  const limpo = jpegSemMetadados(bruto);
  return limpo ?? { erro: 'Não foi possível ler a foto. Tire de novo.' };
}

export async function guardarDocumento(entregadorId: string, imagem: Buffer) {
  const arquivo = randomUUID();
  const pasta = pastaDoEntregador(entregadorId);
  await mkdir(pasta, { recursive: true });
  const iv = randomBytes(12);
  const cifra = createCipheriv('aes-256-gcm', chaveDocumentos(), iv);
  const conteudo = Buffer.concat([cifra.update(imagem), cifra.final()]);
  await writeFile(path.join(pasta, arquivo), Buffer.concat([iv, cifra.getAuthTag(), conteudo]), { mode: 0o600 });
  return arquivo;
}

export async function lerDocumento(entregadorId: string, arquivo: string) {
  if (!arquivoValido(arquivo)) return null;
  const caminho = path.join(pastaDoEntregador(entregadorId), arquivo);
  if (!existsSync(caminho)) return null;
  const dados = await readFile(caminho);
  const decifra = createDecipheriv('aes-256-gcm', chaveDocumentos(), dados.subarray(0, 12));
  decifra.setAuthTag(dados.subarray(12, 28));
  return Buffer.concat([decifra.update(dados.subarray(28)), decifra.final()]);
}

export async function apagarDocumento(entregadorId: string, arquivo: string) {
  if (!arquivoValido(arquivo)) return;
  await rm(path.join(pastaDoEntregador(entregadorId), arquivo), { force: true });
}

export async function apagarTodosDocumentos(entregadorId: string) {
  await rm(pastaDoEntregador(entregadorId), { recursive: true, force: true });
}

/* ---------- link temporário para a Central ver um documento ---------- */

export const MINUTOS_DO_LINK = 5;
const chaveLink = () => deriveSecretKey('rede-documentos-link');

export function linkDoDocumento(entregadorId: string, arquivo: string, quemViu: string, agora = Date.now()) {
  const carga = Buffer.from(
    JSON.stringify({ e: entregadorId, a: arquivo, q: quemViu, exp: agora + MINUTOS_DO_LINK * 60_000 })
  ).toString('base64url');
  const assinatura = createHmac('sha256', chaveLink()).update(carga).digest('base64url');
  return `${carga}.${assinatura}`;
}

export function lerLinkDoDocumento(token: string, agora = Date.now()) {
  const [carga, assinatura] = token.split('.');
  if (!carga || !assinatura) return null;
  const esperado = Buffer.from(createHmac('sha256', chaveLink()).update(carga).digest('base64url'));
  const recebido = Buffer.from(assinatura);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return null;
  try {
    const dados = JSON.parse(Buffer.from(carga, 'base64url').toString('utf8')) as {
      e: string;
      a: string;
      q: string;
      exp: number;
    };
    return dados.exp > agora ? { entregadorId: dados.e, arquivo: dados.a, quemViu: dados.q } : null;
  } catch {
    return null;
  }
}

/* ---------- avisos por e-mail (quando o entregador informou e-mail e o envio está configurado) ---------- */

export async function avisarEntregador(entregador: EntregadorRede, assunto: string, texto: string) {
  if (!entregador.email || !emailConfigured()) return;
  const html = `<p>Olá, ${entregador.nome.split(' ')[0]}!</p><p>${texto.replace(/</g, '&lt;')}</p><p>Delivery das Quebradas</p>`;
  await sendEmail({ to: entregador.email, subject: assunto, text: texto, html }).catch(() => undefined);
}

/* ---------- prazos de guarda (decisão do dono, 2026-12-04) ---------- */

const DIA = 86_400_000;

/**
 * Apaga o que passou do prazo: cadastro reprovado ou abandonado há 90 dias (tudo); conta excluída há 6 meses (fotos
 * dos documentos) e há 5 anos (o resto: nome, CPF e Pix guardados para os pagamentos).
 */
export async function limparCadastrosAntigos(agora = Date.now()) {
  const lista = await readCollection<EntregadorGuardado>(COLECAO_REDE);
  const apagar: string[] = [];
  const semFotos: string[] = [];
  for (const item of lista) {
    if (item.excluidoEm) {
      const idade = agora - Date.parse(item.excluidoEm);
      if (idade > GUARDA.pagamentosAposSairAnos * 365 * DIA) apagar.push(item.id);
      else if (idade > GUARDA.fotosAposSairDias * DIA && item.documentos.length) semFotos.push(item.id);
    } else if (
      (item.situacao === 'rascunho' || item.situacao === 'recusado' || item.situacao === 'pendente') &&
      agora - Date.parse(item.atualizadoEm) > GUARDA.abandonadoDias * DIA
    )
      apagar.push(item.id);
  }
  if (!apagar.length && !semFotos.length) return { apagados: 0, semFotos: 0 };
  await Promise.all([...apagar, ...semFotos].map((id) => apagarTodosDocumentos(id)));
  await mutateCollection<EntregadorGuardado, true>(COLECAO_REDE, (itens) => ({
    items: itens
      .filter((item) => !apagar.includes(item.id))
      .map((item) => (semFotos.includes(item.id) ? { ...item, documentos: [] } : item)),
    result: true
  }));
  return { apagados: apagar.length, semFotos: semFotos.length };
}

let relogioDaGuarda: ReturnType<typeof setInterval> | undefined;
/** Uma vez ao ligar e depois a cada 12 horas (só no servidor da nuvem). */
export function iniciarLimpezaDosCadastros() {
  if (relogioDaGuarda || process.env.DELIVERYDQ_COMPUTADOR_LOCAL === '1') return;
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
  const rodar = () => void limparCadastrosAntigos().catch(() => undefined);
  rodar();
  relogioDaGuarda = setInterval(rodar, 12 * 60 * 60 * 1000);
  relogioDaGuarda.unref();
}
