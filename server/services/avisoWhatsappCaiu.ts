import type { Business, User } from '../../src/types';
import { whatsappNumber } from '../../src/utils/crm';
import { findOne, mutateCollection, readCollection } from '../database/repository';
import { emailConfigured, sendEmail } from './email';
import { reportServerError } from './errorReports';
import { publishLiveEvent } from './liveEvents';

/**
 * Aviso de WhatsApp desconectado (conexão pelo QR Code ou pelo número). Quando a conexão cai sem a loja ter
 * pedido (desconectada pelo celular, aberta em outro lugar ou sem voltar por alguns minutos), o robô, os avisos
 * de pedido e os códigos de login param. O dono recebe um e-mail (e uma mensagem pelo WhatsApp do Delivery das Quebradas,
 * se houver) e o painel mostra uma faixa até reconectar.
 */

export type MotivoQueda = 'celular' | 'outro-lugar' | 'sem-conexao';

export type QuedaWhatsapp = {
  id: string;
  businessId: string;
  motivo: MotivoQueda;
  desde: string;
  /** Quando o dono foi avisado por e-mail/WhatsApp da última vez (vale entre quedas, para não lotar a caixa). */
  avisadoEm?: string;
  resolvidaEm?: string;
};

const COLECAO = 'whatsapp-quedas';
/** Entre um aviso e outro da mesma loja: a conexão que cai e volta várias vezes não manda um e-mail por queda. */
export const INTERVALO_ENTRE_AVISOS_MS = 6 * 60 * 60_000;

const TEXTO_MOTIVO: Record<MotivoQueda, string> = {
  celular: 'o Delivery das Quebradas foi desconectado pelo celular (em Aparelhos conectados)',
  'outro-lugar': 'a conexão foi aberta em outro lugar',
  'sem-conexao': 'a conexão caiu e não voltou sozinha'
};

const escapar = (valor: string) =>
  valor.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[c]!);

export function mensagemDeQueda(loja: string, motivo: MotivoQueda, link: string) {
  const texto =
    `O WhatsApp da ${loja} se desconectou do Delivery das Quebradas: ${TEXTO_MOTIVO[motivo]}. ` +
    'Enquanto isso, o robô de respostas, os avisos de pedido aos clientes e os códigos de login pelo WhatsApp estão parados.\n\n' +
    `Para voltar, abra a tela WhatsApp do sistema, toque em "Gerar novo QR Code" e leia com o celular da loja${link ? `: ${link}` : '.'}`;
  return {
    subject: `WhatsApp da ${loja} desconectado`,
    text: texto,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#101010;line-height:1.5">${escapar(texto)
      .split('\n\n')
      .map((parte) => `<p>${parte}</p>`)
      .join('')}</div>`
  };
}

/** Queda em aberto da loja (a faixa do painel aparece enquanto houver). */
export async function quedaAberta(businessId: string) {
  const queda = businessId ? await findOne<QuedaWhatsapp>(COLECAO, businessId) : undefined;
  return queda && !queda.resolvidaEm ? queda : null;
}

/**
 * Registra a queda e avisa o dono (uma vez por queda, e no máximo um aviso a cada 6 horas).
 * Nunca lança: o aviso não pode derrubar a conexão.
 */
export async function registrarQueda(businessId: string, motivo: MotivoQueda, agora = new Date()) {
  try {
    const avisar = await mutateCollection<QuedaWhatsapp, boolean>(COLECAO, (items) => {
      const anterior = items.find((item) => item.id === businessId);
      if (anterior && !anterior.resolvidaEm) return null;
      const avisadoHaPouco =
        anterior?.avisadoEm && agora.getTime() - Date.parse(anterior.avisadoEm) < INTERVALO_ENTRE_AVISOS_MS;
      const queda: QuedaWhatsapp = {
        id: businessId,
        businessId,
        motivo,
        desde: agora.toISOString(),
        avisadoEm: avisadoHaPouco ? anterior!.avisadoEm : agora.toISOString()
      };
      return { items: [...items.filter((item) => item.id !== businessId), queda], result: !avisadoHaPouco };
    });
    publishLiveEvent(businessId, 'whatsapp');
    if (avisar) await avisarDono(businessId, motivo);
  } catch (erro) {
    reportServerError(erro, 'WhatsApp Web: aviso de queda');
  }
}

/** Conectou de novo, ou a loja desconectou de propósito: a faixa some. */
export async function resolverQueda(businessId: string, agora = new Date()) {
  try {
    const mudou = await mutateCollection<QuedaWhatsapp, true>(COLECAO, (items) =>
      items.some((item) => item.id === businessId && !item.resolvidaEm)
        ? {
            items: items.map((item) => (item.id === businessId ? { ...item, resolvidaEm: agora.toISOString() } : item)),
            result: true
          }
        : null
    );
    if (mudou) publishLiveEvent(businessId, 'whatsapp');
  } catch (erro) {
    reportServerError(erro, 'WhatsApp Web: fim da queda');
  }
}

async function avisarDono(businessId: string, motivo: MotivoQueda) {
  const loja = await findOne<Business>('businesses', businessId);
  if (!loja) return;
  const dono =
    (loja.userId ? await findOne<User>('users', loja.userId) : undefined) ??
    (await readCollection<User>('users')).find(
      (user) => user.businessId === businessId && !user.staffRole && !user.teamRole
    );
  const base =
    process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, '') ||
    process.env.VITE_PUBLIC_APP_URL?.trim().replace(/\/$/, '') ||
    '';
  const mensagem = mensagemDeQueda(loja.name || 'sua loja', motivo, base ? `${base}/dashboard?tela=whatsapp` : '');
  if (dono?.email && emailConfigured())
    await sendEmail({ to: dono.email, ...mensagem }).catch((erro) =>
      reportServerError(erro, 'WhatsApp Web: e-mail de queda')
    );
  // Pelo WhatsApp do Delivery das Quebradas (nunca pelo da própria loja, que é o que caiu).
  const plataforma = process.env.DELIVERYDQ_VERIFICADOR_LOJA?.trim();
  const telefone = whatsappNumber(loja.ownerWhatsapp || loja.whatsapp || '');
  if (plataforma && plataforma !== businessId && telefone.length >= 12) {
    const { sendWhatsAppText } = await import('./whatsapp');
    await sendWhatsAppText(plataforma, telefone, mensagem.text).catch(() => undefined);
  }
}
