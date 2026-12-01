import { createHash, randomUUID } from 'node:crypto';
import { mutateCollection, readCollection } from '../database/repository';
import { adminEmails } from './admins';
import { emailConfigured, sendEmail } from './email';

/**
 * Registro de erros do sistema: servidor, navegador (painel e cardápio) e app desktop.
 *
 * Erros iguais (mesma origem, mensagem e primeira linha da pilha) viram um só registro
 * com contador, para a lista não encher com o mesmo problema repetido. Um erro novo
 * avisa os administradores por e-mail (se o e-mail estiver configurado) e, com
 * ERROR_REPORT_FORWARD_URL, é repassado para o servidor central: é assim que os erros
 * dos computadores dos clientes chegam até quem mantém o sistema.
 */

export type ErrorSource = 'server' | 'client' | 'desktop';

export type ErrorReport = {
  id: string;
  fingerprint: string;
  source: ErrorSource;
  message: string;
  stack?: string;
  url?: string;
  release?: string;
  /** Instalação que mandou o erro (servidor central recebendo de vários clientes). */
  origin?: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
};

export type ErrorInput = {
  source: ErrorSource;
  message: string;
  stack?: string;
  url?: string;
  release?: string;
  origin?: string;
};

const COLLECTION = 'error-reports';
export const MAX_ERROR_REPORTS = 300;
const ALERTS_PER_HOUR = 5;
const alertTimes: number[] = [];

const clip = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

/** Aceita só o formato esperado e corta textos longos: a rota pública recebe dados de qualquer navegador. */
export function sanitizeErrorInput(body: unknown, fallbackSource: ErrorSource = 'client'): ErrorInput | null {
  if (!body || typeof body !== 'object') return null;
  const data = body as Record<string, unknown>;
  const message = clip(data.message, 500);
  if (!message) return null;
  const source =
    data.source === 'server' || data.source === 'desktop' || data.source === 'client' ? data.source : fallbackSource;
  return {
    source,
    message,
    stack: clip(data.stack, 4000),
    url: clip(data.url, 300),
    release: clip(data.release, 40),
    origin: clip(data.origin, 120)
  };
}

/** Linha da pilha sem números de linha/coluna, que mudam a cada versão publicada. */
const stackHead = (stack?: string) =>
  (stack ?? '')
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('at ') || line.includes('@'))
    ?.replace(/:\d+(:\d+)?\)?$/, '') ?? '';

export const errorFingerprint = (input: Pick<ErrorInput, 'source' | 'message' | 'stack' | 'origin'>) =>
  createHash('sha1')
    .update(`${input.origin ?? ''}|${input.source}|${input.message.replace(/\d+/g, '#')}|${stackHead(input.stack)}`)
    .digest('hex')
    .slice(0, 16);

const release = () => process.env.npm_package_version || process.env.DELIVERYDQ_RELEASE || '';

/** Grava (ou soma ao registro igual) e devolve se o erro é novo. Nunca lança: registrar erro não pode virar outro erro. */
export async function recordError(
  input: ErrorInput,
  now = new Date()
): Promise<{ report: ErrorReport; isNew: boolean } | null> {
  try {
    const fingerprint = errorFingerprint(input);
    const at = now.toISOString();
    const outcome = await mutateCollection<ErrorReport, { report: ErrorReport; isNew: boolean }>(
      COLLECTION,
      (items) => {
        const index = items.findIndex((item) => item.fingerprint === fingerprint);
        if (index >= 0) {
          const next = [...items];
          next[index] = {
            ...items[index],
            count: items[index].count + 1,
            lastSeenAt: at,
            stack: input.stack ?? items[index].stack,
            url: input.url ?? items[index].url,
            release: input.release ?? items[index].release
          };
          return { items: next, result: { report: next[index], isNew: false } };
        }
        const report: ErrorReport = {
          id: randomUUID(),
          fingerprint,
          ...input,
          release: input.release || release() || undefined,
          count: 1,
          firstSeenAt: at,
          lastSeenAt: at
        };
        // Mantém os mais recentes: o limite protege o banco de um erro em laço.
        const kept = [...items, report]
          .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
          .slice(0, MAX_ERROR_REPORTS);
        return { items: kept, result: { report, isNew: true } };
      }
    );
    return outcome;
  } catch (error) {
    console.warn('[deliverydq] não foi possível registrar o erro:', (error as Error).message);
    return null;
  }
}

function forward(input: ErrorInput) {
  const url = process.env.ERROR_REPORT_FORWARD_URL?.trim();
  if (!url) return;
  const origin = input.origin || process.env.DELIVERYDQ_INSTALLATION_NAME?.trim() || undefined;
  void fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.ERROR_REPORT_KEY ? { 'x-error-report-key': process.env.ERROR_REPORT_KEY } : {})
    },
    body: JSON.stringify({ ...input, origin, release: input.release || release() || undefined }),
    signal: AbortSignal.timeout(8000)
  }).catch(() => {
    /* sem internet: o erro continua registrado aqui */
  });
}

function alertAdmins(report: ErrorReport) {
  const recipients = adminEmails();
  if (!recipients.length || !emailConfigured()) return;
  const now = Date.now();
  while (alertTimes.length && now - alertTimes[0] > 3_600_000) alertTimes.shift();
  if (alertTimes.length >= ALERTS_PER_HOUR) return;
  alertTimes.push(now);
  const where = { server: 'no servidor', client: 'no navegador', desktop: 'no app desktop' }[report.source];
  const text = `Erro novo ${where}${report.origin ? ` (${report.origin})` : ''}:\n\n${report.message}\n\n${report.url ? `Tela: ${report.url}\n` : ''}${report.release ? `Versão: ${report.release}\n` : ''}\n${report.stack ?? ''}`;
  const escape = (value: string) =>
    value.replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]!);
  for (const to of recipients) {
    void sendEmail({
      to,
      subject: `[Delivery das Quebradas] Erro novo: ${report.message.slice(0, 80)}`,
      text,
      html: `<pre style="font-family:monospace;white-space:pre-wrap">${escape(text)}</pre>`
    }).catch(() => undefined);
  }
}

/** Ponto único para registrar erro: grava, repassa para o central e avisa quando é novo. */
export async function reportError(input: ErrorInput) {
  const outcome = await recordError(input);
  if (!input.origin) forward(input);
  if (outcome?.isNew) alertAdmins(outcome.report);
  return outcome;
}

export function reportServerError(error: unknown, url?: string) {
  const value = error instanceof Error ? error : new Error(String(error));
  return reportError({ source: 'server', message: value.message || value.name, stack: value.stack, url });
}

export async function listErrorReports() {
  return (await readCollection<ErrorReport>(COLLECTION)).sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
}

/** Apaga um erro (ou todos), só entre os das origens permitidas a quem pediu. */
export async function deleteErrorReports(id?: string, sources?: ErrorSource[]) {
  return mutateCollection<ErrorReport, number>(COLLECTION, (items) => {
    const allowed = (item: ErrorReport) => !sources || sources.includes(item.source);
    const next = items.filter((item) => !allowed(item) || (id ? item.id !== id : false));
    return next.length === items.length ? null : { items: next, result: items.length - next.length };
  });
}

let processHandlersInstalled = false;

/**
 * Erros fora das rotas (timer, promessa sem catch). Promessa rejeitada é registrada e o
 * sistema segue no ar: no balcão, derrubar o PDV por um erro isolado é pior que o erro.
 * `uncaughtExceptionMonitor` só observa: o comportamento padrão do Node continua.
 */
export function installProcessErrorHandlers() {
  if (processHandlersInstalled) return;
  processHandlersInstalled = true;
  process.on('unhandledRejection', (reason) => {
    console.error('[deliverydq] promessa rejeitada sem tratamento:', reason);
    void reportServerError(reason);
  });
  process.on('uncaughtExceptionMonitor', (error) => {
    void reportServerError(error);
  });
}
