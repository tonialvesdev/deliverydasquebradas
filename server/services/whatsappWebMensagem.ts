import type { InboundContent } from './whatsappInbound';

/** Parte de uma mensagem do WhatsApp Web (Baileys) que o sistema lê. */
export type WebMessage = {
  key?: {
    id?: string | null;
    remoteJid?: string | null;
    remoteJidAlt?: string | null;
    fromMe?: boolean | null;
  } | null;
  pushName?: string | null;
  messageTimestamp?: number | string | { toNumber?: () => number } | null;
  message?: WebConteudo | null;
};

type Midia = { caption?: string | null; mimetype?: string | null };
export type WebConteudo = {
  conversation?: string | null;
  extendedTextMessage?: { text?: string | null } | null;
  imageMessage?: Midia | null;
  videoMessage?: Midia | null;
  documentMessage?: Midia | null;
  documentWithCaptionMessage?: { message?: { documentMessage?: Midia | null } | null } | null;
  stickerMessage?: Midia | null;
  audioMessage?: Midia | null;
  locationMessage?: { degreesLatitude?: number | null; degreesLongitude?: number | null } | null;
  liveLocationMessage?: { degreesLatitude?: number | null; degreesLongitude?: number | null } | null;
  buttonsResponseMessage?: { selectedButtonId?: string | null; selectedDisplayText?: string | null } | null;
  listResponseMessage?: {
    title?: string | null;
    singleSelectReply?: { selectedRowId?: string | null } | null;
  } | null;
  templateButtonReplyMessage?: { selectedId?: string | null; selectedDisplayText?: string | null } | null;
  ephemeralMessage?: { message?: WebConteudo | null } | null;
  viewOnceMessage?: { message?: WebConteudo | null } | null;
  viewOnceMessageV2?: { message?: WebConteudo | null } | null;
  reactionMessage?: unknown;
  protocolMessage?: unknown;
  senderKeyDistributionMessage?: unknown;
  messageContextInfo?: unknown;
};

const MAX_TEXT = 4096;
const limpo = (valor: unknown) => (typeof valor === 'string' ? valor.trim().slice(0, MAX_TEXT) : '');

function coordenadas(local: { degreesLatitude?: number | null; degreesLongitude?: number | null } | null | undefined) {
  const latitude = Number(local?.degreesLatitude);
  const longitude = Number(local?.degreesLongitude);
  return local &&
    Number.isFinite(latitude) &&
    Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) &&
    Math.abs(longitude) <= 180
    ? { latitude, longitude }
    : null;
}

const ROTULOS = {
  imageMessage: 'Imagem enviada pelo cliente',
  videoMessage: 'Vídeo enviado pelo cliente',
  documentMessage: 'Arquivo enviado pelo cliente',
  stickerMessage: 'Figurinha enviada pelo cliente'
} as const;

/** Chaves que não são conteúdo (vêm junto de quase toda mensagem). */
const TECNICAS = new Set(['messageContextInfo', 'senderKeyDistributionMessage']);

/**
 * Traduz o conteúdo de uma mensagem do WhatsApp Web para o mesmo formato da Meta (whatsappInbound.ts).
 * Devolve null para o que não é conversa (reação, aviso do sistema). O que o sistema não entende vira
 * "não legível": a equipe vê no painel e o cliente é avisado, como na conexão oficial.
 */
export function parseWebMessage(conteudo: WebConteudo | null | undefined): InboundContent | null {
  if (!conteudo) return null;
  // Mensagens temporárias e de "visualização única" vêm embrulhadas.
  const interno =
    conteudo.ephemeralMessage?.message ?? conteudo.viewOnceMessage?.message ?? conteudo.viewOnceMessageV2?.message;
  if (interno) return parseWebMessage(interno);

  const texto = limpo(conteudo.conversation) || limpo(conteudo.extendedTextMessage?.text);
  if (texto) return { text: texto, kind: 'text' };

  const botao = conteudo.buttonsResponseMessage;
  if (botao) {
    const replyId = limpo(botao.selectedButtonId);
    const titulo = limpo(botao.selectedDisplayText);
    return replyId && titulo ? { text: titulo, kind: 'button', replyId } : null;
  }
  const lista = conteudo.listResponseMessage;
  if (lista) {
    const replyId = limpo(lista.singleSelectReply?.selectedRowId);
    const titulo = limpo(lista.title);
    return replyId && titulo ? { text: titulo, kind: 'button', replyId } : null;
  }
  const modelo = conteudo.templateButtonReplyMessage;
  if (modelo) {
    const titulo = limpo(modelo.selectedDisplayText);
    return titulo ? { text: titulo, kind: 'button', replyId: limpo(modelo.selectedId) || titulo } : null;
  }

  const local = coordenadas(conteudo.locationMessage ?? conteudo.liveLocationMessage);
  if (local) return { text: 'Localização enviada pelo cliente', kind: 'location', location: local };
  if (conteudo.locationMessage || conteudo.liveLocationMessage) return null;

  // O identificador do arquivo é o da própria mensagem: whatsappWeb.ts guarda a mensagem para baixar depois.
  if (conteudo.audioMessage) return { text: 'Áudio enviado pelo cliente', kind: 'audio', mediaId: 'mensagem' };

  const documento = conteudo.documentWithCaptionMessage?.message?.documentMessage;
  const midias: [keyof typeof ROTULOS, Midia | null | undefined][] = [
    ['imageMessage', conteudo.imageMessage],
    ['videoMessage', conteudo.videoMessage],
    ['documentMessage', conteudo.documentMessage ?? documento],
    ['stickerMessage', conteudo.stickerMessage]
  ];
  for (const [tipo, midia] of midias) {
    if (!midia) continue;
    const legenda = limpo(midia.caption);
    return legenda
      ? { text: legenda, kind: 'text', mediaId: 'mensagem' }
      : { text: ROTULOS[tipo], kind: 'media', mediaId: 'mensagem' };
  }

  if (conteudo.reactionMessage || conteudo.protocolMessage) return null;
  const chaves = Object.keys(conteudo).filter(
    (chave) => !TECNICAS.has(chave) && conteudo[chave as keyof WebConteudo] != null
  );
  return chaves.length ? { text: 'Mensagem de um tipo que o sistema não lê', kind: 'media' } : null;
}
