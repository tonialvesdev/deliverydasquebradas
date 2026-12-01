import { findOne, mutateCollection } from '../database/repository';
import { notifyAdmins } from './chamados';
import { reportServerError } from './errorReports';

/**
 * Monitor do sistema: a cada minuto o servidor anota que está no ar. Quando ele volta depois de ficar fora mais
 * que alguns minutos (queda, travamento, servidor reiniciado), avisa os administradores no WhatsApp e no e-mail:
 * "ficou fora de tal hora até tal hora". Enquanto está fora ele não consegue avisar ninguém: para isso existe o
 * vigia do servidor (deploy/vigia) e o monitor externo.
 */

const COLLECTION = 'system-heartbeat';
const ID = 'cloud';
const BEAT_MS = 60_000;
/** Atualização (deploy) derruba por cerca de um minuto: só avisa quedas maiores que isso. */
export const DOWNTIME_ALERT_MS = 5 * 60_000;
/** Depois de abrir, espera o WhatsApp reconectar antes de mandar o aviso. */
const NOTICE_DELAY_MS = 2 * 60_000;

type Heartbeat = { id: string; at: string };
let timer: NodeJS.Timeout | undefined;

const time = (at: number) =>
  new Date(at).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });

/** Texto do aviso, ou null se a parada foi curta (atualização). */
export function downtimeNotice(lastBeat: number | null, now: number) {
  if (lastBeat === null || now - lastBeat < DOWNTIME_ALERT_MS) return null;
  const minutes = Math.round((now - lastBeat) / 60_000);
  const span = minutes >= 120 ? `${Math.round(minutes / 60)} h` : `${minutes} min`;
  return `⚠️ *Delivery das Quebradas ficou fora do ar* de ${time(lastBeat)} até ${time(now)} (cerca de ${span}) e já voltou sozinho. Vale conferir se alguma loja reclamou.`;
}

const beat = (now = Date.now()) =>
  mutateCollection<Heartbeat, true>(COLLECTION, (items) => ({
    items: [...items.filter((item) => item.id !== ID), { id: ID, at: new Date(now).toISOString() }],
    result: true
  }));

/** Liga o monitor. Só no servidor da nuvem: o app do computador da loja fica desligado à noite, e isso é normal. */
export async function startSystemMonitor() {
  if (timer || process.env.DELIVERYDQ_COMPUTADOR_LOCAL === '1' || process.env.SYSTEM_MONITOR?.trim() === '0') return;
  if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
  const now = Date.now();
  const last = await findOne<Heartbeat>(COLLECTION, ID).catch(() => undefined);
  const notice = downtimeNotice(last ? Date.parse(last.at) : null, now);
  await beat(now).catch(() => undefined);
  timer = setInterval(() => void beat().catch(() => undefined), BEAT_MS);
  timer.unref();
  if (notice)
    setTimeout(
      () =>
        void notifyAdmins(notice, 'Delivery das Quebradas ficou fora do ar').catch((error) =>
          reportServerError(error, 'aviso de sistema fora do ar')
        ),
      NOTICE_DELAY_MS
    ).unref();
}
