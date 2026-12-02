import { useSyncExternalStore } from 'react';
import type { StorefrontOrder, WhatsAppMessage } from '../types';
import { api } from './api/client';
import { authHeaders, getStoredToken } from './session/store';
import { createSseParser } from './sseParser';

/**
 * Fonte única dos pedidos e das mensagens de WhatsApp do painel.
 *
 * Antes, o PDV e as notificações consultavam o servidor cada um por conta própria,
 * a cada 8–10 segundos. Agora há uma única conexão de eventos: o servidor avisa
 * quando algo muda e o painel busca na hora. Se o canal cair, a consulta periódica
 * (a cada 8 s) assume até ele voltar; com o canal de pé, uma consulta de
 * segurança a cada minuto cobre qualquer aviso perdido.
 */
export type LiveSnapshot = {
  /** null até a primeira resposta do servidor. */
  orders: StorefrontOrder[] | null;
  messages: WhatsAppMessage[] | null;
  /** O canal de eventos está aberto. */
  connected: boolean;
};

const POLL_WHEN_DISCONNECTED_MS = 8_000;
const POLL_WHEN_CONNECTED_MS = 60_000;
/** O servidor manda um sinal a cada 15 s; sem nada por este tempo, o canal é considerado morto e reaberto. */
const STREAM_SILENCE_LIMIT_MS = 40_000;
/** Sem sinal por este tempo o canal ainda não caiu, mas já não dá para confiar só nele: a consulta periódica volta. */
const STREAM_SUSPECT_AFTER_MS = 25_000;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
/** Tempo que a conexão sobrevive sem ninguém ouvindo (troca de tela, remontagem do React). */
const IDLE_STOP_MS = 1_500;

const EMPTY: LiveSnapshot = { orders: null, messages: null, connected: false };

let snapshot: LiveSnapshot = EMPTY;
const listeners = new Set<() => void>();

let started = false;
let stopTimer: number | undefined;
let pollTimer: number | undefined;
let controller: AbortController | undefined;
let lastRefreshAt = 0;
let lastStreamByteAt = 0;
const inFlight = { orders: false, messages: false };
const refetchAgain = { orders: false, messages: false };

function publish(next: Partial<LiveSnapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((listener) => listener());
}

async function refresh(kind: 'orders' | 'messages') {
  // Se já há uma busca em andamento, pede outra assim que ela terminar: nunca perde um aviso.
  if (inFlight[kind]) {
    refetchAgain[kind] = true;
    return;
  }
  inFlight[kind] = true;
  try {
    do {
      refetchAgain[kind] = false;
      try {
        if (kind === 'orders') publish({ orders: await api.storefrontOrders() });
        // Sem WhatsApp no sistema: não há mensagens para buscar.
        else publish({ messages: [] });
        lastRefreshAt = Date.now();
      } catch {
        // WhatsApp pode não estar configurado e o servidor pode estar fora do ar por instantes:
        // o painel segue com o que já tem. Mensagens ausentes valem como lista vazia.
        if (kind === 'messages' && snapshot.messages === null) publish({ messages: [] });
      }
    } while (refetchAgain[kind] && started);
  } finally {
    inFlight[kind] = false;
  }
}

const refreshAll = () => {
  void refresh('orders');
  void refresh('messages');
};

function schedulePoll() {
  window.clearTimeout(pollTimer);
  if (!started) return;
  pollTimer = window.setTimeout(() => {
    const streamHealthy = snapshot.connected && Date.now() - lastStreamByteAt < STREAM_SUSPECT_AFTER_MS;
    const interval = streamHealthy ? POLL_WHEN_CONNECTED_MS : POLL_WHEN_DISCONNECTED_MS;
    if (Date.now() - lastRefreshAt >= interval - 500) refreshAll();
    schedulePoll();
  }, POLL_WHEN_DISCONNECTED_MS);
}

async function openStream(signal: AbortSignal) {
  const token = getStoredToken();
  if (!token) throw new Error('sem sessão');

  // Conexão própria desta tentativa: o vigia abaixo a derruba sem encerrar o feed inteiro.
  const attempt = new AbortController();
  const abortAttempt = () => attempt.abort();
  signal.addEventListener('abort', abortAttempt, { once: true });
  lastStreamByteAt = Date.now();
  // Proxy ou rede podem deixar a conexão "aberta" depois de o servidor cair; só o silêncio denuncia.
  const watchdog = window.setInterval(() => {
    if (Date.now() - lastStreamByteAt > STREAM_SILENCE_LIMIT_MS) attempt.abort();
  }, 5_000);

  try {
    await readStream(token, attempt.signal);
  } finally {
    window.clearInterval(watchdog);
    signal.removeEventListener('abort', abortAttempt);
  }
}

async function readStream(token: string, signal: AbortSignal) {
  const response = await fetch('/api/storefront/events', {
    headers: { ...authHeaders(token), Accept: 'text/event-stream' },
    signal
  });
  if (!response.ok || !response.body) throw new Error(`canal indisponível (${response.status})`);

  publish({ connected: true });
  // Qualquer coisa que tenha mudado enquanto o canal estava fora é recuperada agora.
  refreshAll();

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser(({ event }) => {
    if (event === 'orders') void refresh('orders');
    else if (event === 'whatsapp') void refresh('messages');
  });
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;
      lastStreamByteAt = Date.now();
      parser.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

async function streamForever(signal: AbortSignal) {
  let delay = RECONNECT_MIN_MS;
  while (!signal.aborted) {
    const startedAt = Date.now();
    try {
      await openStream(signal);
    } catch {
      /* queda de rede ou servidor reiniciando: tenta de novo abaixo */
    }
    if (signal.aborted) return;
    publish({ connected: false });
    // Conexão que durou um bom tempo recomeça rápido; falhas seguidas aumentam a espera.
    delay = Date.now() - startedAt > 30_000 ? RECONNECT_MIN_MS : Math.min(delay * 2, RECONNECT_MAX_MS);
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, delay);
      signal.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
    });
  }
}

const onWake = () => {
  if (document.visibilityState === 'hidden') return;
  refreshAll();
};

function start() {
  if (started) return;
  started = true;
  snapshot = EMPTY;
  controller = new AbortController();
  refreshAll();
  schedulePoll();
  void streamForever(controller.signal);
  document.addEventListener('visibilitychange', onWake);
  window.addEventListener('online', onWake);
}

function stop() {
  if (!started) return;
  started = false;
  controller?.abort();
  controller = undefined;
  window.clearTimeout(pollTimer);
  document.removeEventListener('visibilitychange', onWake);
  window.removeEventListener('online', onWake);
  // Nada do estabelecimento anterior pode vazar para quem entrar depois.
  snapshot = EMPTY;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.clearTimeout(stopTimer);
  start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stopTimer = window.setTimeout(stop, IDLE_STOP_MS);
  };
}

const getSnapshot = () => snapshot;

/** Pedidos e mensagens atualizados em tempo real. Vários componentes compartilham a mesma conexão. */
export function useLiveFeed(): LiveSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
