import type { WhatsAppMessage } from '../../src/types';

/** O que uma mensagem recebida da Meta vira no sistema, além dos dados comuns (quem mandou, quando). */
export type InboundContent = Pick<WhatsAppMessage, 'text' | 'kind' | 'replyId' | 'location' | 'mediaId'>;

const MAX_TEXT = 4096;
const clean = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, MAX_TEXT) : '');

const MEDIA_LABELS: Record<string, string> = {
  image: 'Imagem enviada pelo cliente',
  video: 'Vídeo enviado pelo cliente',
  document: 'Arquivo enviado pelo cliente',
  sticker: 'Figurinha enviada pelo cliente'
};

/** A Meta manda latitude e longitude como número ou como texto. */
function coordinates(value: { latitude?: unknown; longitude?: unknown } | undefined) {
  if (value?.latitude === undefined || value.longitude === undefined) return null;
  const latitude = Number(value.latitude);
  const longitude = Number(value.longitude);
  return Number.isFinite(latitude) &&
    Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) &&
    Math.abs(longitude) <= 180
    ? { latitude, longitude }
    : null;
}

/**
 * Traduz uma mensagem do webhook da Meta. Devolve null para o que não é conversa e não pede resposta
 * (reação, aviso do sistema) ou que veio incompleto. O que o sistema não entende vira uma mensagem
 * "não legível": a equipe vê no painel e o cliente é avisado, em vez de ficar sem resposta.
 */
export function parseInboundMessage(item: any): InboundContent | null {
  switch (item?.type) {
    case 'text': {
      const text = clean(item.text?.body);
      return text ? { text, kind: 'text' } : null;
    }
    case 'interactive': {
      const reply = item.interactive?.button_reply ?? item.interactive?.list_reply;
      const replyId = clean(reply?.id);
      const text = clean(reply?.title);
      return replyId && text ? { text, kind: 'button', replyId } : null;
    }
    case 'button': {
      const text = clean(item.button?.text);
      return text ? { text, kind: 'button', replyId: clean(item.button?.payload) || text } : null;
    }
    case 'location': {
      // Nome e endereço do local são escritos por quem envia: só as coordenadas seguem adiante.
      const location = coordinates(item.location);
      return location ? { text: 'Localização enviada pelo cliente', kind: 'location', location } : null;
    }
    case 'audio':
      return { text: 'Áudio enviado pelo cliente', kind: 'audio', mediaId: clean(item.audio?.id) || undefined };
    case 'image':
    case 'video':
    case 'document':
    case 'sticker': {
      const mediaId = clean(item[item.type]?.id) || undefined;
      const caption = clean(item[item.type]?.caption);
      // Com legenda dá para responder pelo texto; sem ela, a mensagem não é legível.
      return caption
        ? { text: caption, kind: 'text', mediaId }
        : { text: MEDIA_LABELS[item.type], kind: 'media', mediaId };
    }
    case 'reaction':
    case 'system':
      return null;
    default:
      return item?.type ? { text: 'Mensagem de um tipo que o sistema não lê', kind: 'media' } : null;
  }
}
