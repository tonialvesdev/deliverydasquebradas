import type { WhatsAppMessage } from '../../src/types';
import { mutateCollection, readCollection } from '../database/repository';
import { answerConversation, attendantConfigured, eligibleBusiness, handOffAfterFailure } from './atendente';
import { answerWithRules, autoReplyBusiness } from './respostasAutomaticas';
import { reportServerError } from './errorReports';

/**
 * Fila das respostas do atendente de IA. Fica no banco: se o servidor reiniciar, a resposta sai depois, em vez de
 * a mensagem ficar sem resposta. Há um item por conversa; mensagens em sequência ("quero", "uma pizza",
 * "de calabresa") só adiam o item, e a IA responde a todas juntas.
 */

const COLLECTION = 'attendant-queue';
/** Quanto esperar por mais mensagens do cliente antes de responder. */
export const DEBOUNCE_MS = 3_000;
/** Quem escreve sem parar também recebe resposta: o adiamento tem limite. */
export const MAX_WAIT_MS = 15_000;
/** Maior que o tempo máximo de uma resposta da IA (60 s, com 2 repetições). Passou disso, o servidor caiu no meio. */
export const LOCK_MS = 4 * 60_000;
export const MAX_ATTEMPTS = 5;
const RETRY_BASE_MS = 15_000;
const MAX_PARALLEL = 5;
const WORKER_INTERVAL_MS = 2_000;

export type AttendantJob = {
  id: string;
  businessId: string;
  contact: string;
  origin: string;
  /** Sobe a cada mensagem nova: mostra que chegou algo enquanto a IA pensava. */
  version: number;
  firstAt: number;
  dueAt: number;
  lockedUntil?: number;
  attempts: number;
};

/**
 * Coloca na fila as conversas destas mensagens. O webhook chama antes de gravar as mensagens, porque uma mensagem
 * já gravada é tratada como repetida quando a Meta reenvia; e chama de novo depois, para o caso de a fila ter
 * rodado antes de a mensagem estar gravada. Responder duas vezes não acontece: a conversa já respondida é ignorada.
 */
/**
 * Quem responde a conversa: a IA (atendente ligado, plano com IA e chave no servidor) ou, sem ela, as respostas
 * automáticas por regras (grátis), se a loja as ligou.
 */
async function responder(businessId: string) {
  const withAi = attendantConfigured() ? await eligibleBusiness(businessId) : null;
  if (withAi) return { business: withAi, mode: 'ai' as const };
  const withRules = await autoReplyBusiness(businessId);
  return withRules ? { business: withRules, mode: 'rules' as const } : null;
}

export async function enqueueReplies(messages: WhatsAppMessage[], origin: string, now = Date.now()) {
  const conversations = new Map<string, WhatsAppMessage>();
  for (const message of messages)
    if (message.direction === 'incoming') conversations.set(`${message.businessId}:${message.from}`, message);
  const wanted: WhatsAppMessage[] = [];
  for (const message of conversations.values()) if (await responder(message.businessId)) wanted.push(message);
  if (!wanted.length) return;
  await mutateCollection<AttendantJob, true>(COLLECTION, (jobs) => {
    const next = [...jobs];
    for (const message of wanted) {
      const id = `${message.businessId}:${message.from}`;
      const index = next.findIndex((job) => job.id === id);
      const current = index >= 0 ? next[index] : undefined;
      const firstAt = current?.firstAt ?? now;
      const job: AttendantJob = {
        id,
        businessId: message.businessId,
        contact: message.from,
        origin,
        version: (current?.version ?? 0) + 1,
        firstAt,
        dueAt: Math.min(now + DEBOUNCE_MS, firstAt + MAX_WAIT_MS),
        lockedUntil: current?.lockedUntil,
        attempts: current?.attempts ?? 0
      };
      if (index >= 0) next[index] = job;
      else next.push(job);
    }
    return { items: next, result: true };
  });
}

const isDue = (job: AttendantJob, now: number) => job.dueAt <= now && (job.lockedUntil ?? 0) <= now;

/** Reserva o item numa transação: com dois processos, só um responde a conversa. */
const claim = (id: string, now: number) =>
  mutateCollection<AttendantJob, AttendantJob>(COLLECTION, (jobs) => {
    const job = jobs.find((item) => item.id === id);
    if (!job || !isDue(job, now)) return null;
    const claimed = { ...job, lockedUntil: now + LOCK_MS };
    return { items: jobs.map((item) => (item.id === id ? claimed : item)), result: claimed };
  });

/** Conversa respondida: sai da fila, a não ser que tenha chegado mensagem nova enquanto a IA pensava. */
const finish = (claimed: AttendantJob, now: number) =>
  mutateCollection<AttendantJob, true>(COLLECTION, (jobs) => {
    const job = jobs.find((item) => item.id === claimed.id);
    if (!job) return null;
    if (job.version === claimed.version) return { items: jobs.filter((item) => item !== job), result: true };
    const again: AttendantJob = { ...job, firstAt: now, lockedUntil: undefined, attempts: 0 };
    return { items: jobs.map((item) => (item === job ? again : item)), result: true };
  });

/** Falhou: tenta de novo mais tarde. Devolve false quando as tentativas acabaram e o item saiu da fila. */
const retryLater = (claimed: AttendantJob, now: number) =>
  mutateCollection<AttendantJob, boolean>(COLLECTION, (jobs) => {
    const job = jobs.find((item) => item.id === claimed.id);
    if (!job) return null;
    const attempts = job.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) return { items: jobs.filter((item) => item !== job), result: false };
    const again: AttendantJob = {
      ...job,
      attempts,
      lockedUntil: undefined,
      dueAt: now + RETRY_BASE_MS * 2 ** (attempts - 1)
    };
    return { items: jobs.map((item) => (item === job ? again : item)), result: true };
  });

async function runJob(job: AttendantJob, now: number) {
  const claimed = await claim(job.id, now);
  if (!claimed) return;
  try {
    // O plano ou a configuração podem ter mudado desde que a mensagem chegou.
    const who = await responder(claimed.businessId);
    if (who?.mode === 'ai') await answerConversation(who.business, claimed.contact, claimed.origin);
    else if (who?.mode === 'rules') await answerWithRules(who.business, claimed.contact, claimed.origin);
    await finish(claimed, Date.now());
  } catch (error) {
    await reportServerError(error, 'atendente de IA');
    const willRetry = await retryLater(claimed, Date.now());
    if (willRetry !== false) return;
    // Sem resposta depois de várias tentativas: o cliente não fica no vácuo, a equipe assume.
    const business = await eligibleBusiness(claimed.businessId);
    if (business) await handOffAfterFailure(business, claimed.contact);
  }
}

const active = new Set<string>();

/** Responde as conversas que já estão na hora. Termina quando as respostas iniciadas aqui terminarem. */
export async function processAttendantQueue(now = Date.now()) {
  const jobs = await readCollection<AttendantJob>(COLLECTION);
  const due = jobs.filter((job) => isDue(job, now) && !active.has(job.id));
  const batch = due.slice(0, Math.max(0, MAX_PARALLEL - active.size));
  for (const job of batch) active.add(job.id);
  await Promise.all(
    batch.map((job) =>
      runJob(job, now)
        .catch((error) => reportServerError(error, 'fila do atendente de IA'))
        .finally(() => active.delete(job.id))
    )
  );
}

let timer: ReturnType<typeof setInterval> | undefined;

/**
 * Liga a fila das respostas do WhatsApp (IA ou respostas automáticas sem IA, que não precisam de chave).
 * Cada volta não espera a anterior: a IA pode levar minutos.
 */
export function startAttendantWorker() {
  if (timer) return false;
  timer = setInterval(() => {
    processAttendantQueue().catch((error) => void reportServerError(error, 'fila do atendente de IA'));
  }, WORKER_INTERVAL_MS);
  timer.unref();
  return true;
}
