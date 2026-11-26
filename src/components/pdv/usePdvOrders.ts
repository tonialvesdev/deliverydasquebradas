import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../services/api/client';
import { useLiveFeed } from '../../services/liveFeed';
import type { StorefrontOrder, WhatsAppMessage } from '../../types';
import {
  legacyOrderPayload,
  looksLikeWhatsAppOrder,
  moveOrderToStage,
  ordersByPhone,
  pendingLegacyOrders,
  storefrontOrder,
  whatsappOrderPayload
} from './orders';
import {
  legacyOrdersKey,
  ordersCacheKey,
  removeStoredValue,
  saveStoredValue,
  storageKey,
  storedValue
} from './storage';
import type { OrderStage, PdvOrder, PrepTimes } from './types';
import { scheduleDue } from '../../utils/agendamento';
import { flushOfflineOrders, OFFLINE_ORDERS_EVENT, pendingOfflineOrders } from '../../services/offlineOrders';

/** Mensagem de WhatsApp com cara de pedido fica sugerida no PDV por até 6 horas. */
const SUGGESTION_MAX_AGE_MS = 6 * 3_600_000;

/** Intervalo entre tentativas de enviar os pedidos feitos sem conexão. */
const OFFLINE_RETRY_MS = 15_000;

/** Estabelecimentos com envio de pedidos antigos em andamento nesta aba. */
const legacyMigrations = new Set<string>();

type Options = {
  businessId: string;
  autoAccept: boolean;
  prepTimes: PrepTimes;
  /** Endereço público da loja; só depois dele o aceite automático é sincronizado com o cardápio digital. */
};

const plural = (count: number, singular: string, pluralForm: string) => `${count} ${count > 1 ? pluralForm : singular}`;

/**
 * Pedidos do PDV. A fonte é o servidor: pedidos do cardápio digital, do WhatsApp e
 * lançados no balcão chegam todos pelo mesmo feed em tempo real. Este hook cuida de
 * aceitar automaticamente, sugerir as mensagens de WhatsApp que parecem pedido (só viram
 * pedido com o clique do atendente) e enviar ao servidor os pedidos que versões antigas
 * guardavam só no navegador.
 */
export function usePdvOrders({ businessId, autoAccept, prepTimes }: Options) {
  const feed = useLiveFeed();
  // Cópia local só para o painel abrir já com algo na tela; o primeiro feed a substitui.
  const [orders, setOrders] = useState<PdvOrder[]>(() =>
    storedValue<PdvOrder[]>(ordersCacheKey(businessId), []).filter((order) => order.storefrontOrderId)
  );
  const [syncNotice, setSyncNotice] = useState('Pedidos atualizados');
  const [activeStage, setActiveStage] = useState<OrderStage>('waiting');
  // Relógio de minuto em minuto, só quando há agendado esperando: reavalia o aceite automático.
  const [clock, setClock] = useState(() => Date.now());
  const hasScheduled = Boolean(feed.orders?.some((order) => order.status === 'waiting' && order.scheduledFor));
  useEffect(() => {
    if (!hasScheduled) return;
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [hasScheduled]);

  const ordersRef = useRef(orders);
  const accepting = useRef(new Set<string>());
  const registering = useRef(new Set<string>());
  /** Pedidos do servidor que o painel já conhece; só o que não está aqui conta como "novo pedido". */
  const knownOrderIds = useRef(new Set(orders.map((order) => order.storefrontOrderId).filter(Boolean) as string[]));
  const feedHasOrders = useRef(false);

  useEffect(() => {
    ordersRef.current = orders;
    saveStoredValue(ordersCacheKey(businessId), orders);
  }, [businessId, orders]);

  /** Insere ou atualiza pedidos que acabaram de ser gravados (sem esperar o próximo aviso do feed). */
  const upsertRemoteOrders = useCallback(
    (remote: StorefrontOrder[]) => {
      if (!remote.length) return;
      remote.forEach((order) => knownOrderIds.current.add(order.id));
      setOrders((current) => {
        const incoming = new Map(
          remote.map((order) => [
            order.id,
            storefrontOrder(
              order,
              prepTimes,
              current.find((item) => item.storefrontOrderId === order.id)?.customerOrders
            )
          ])
        );
        const updated = current.map((order) =>
          order.storefrontOrderId && incoming.has(order.storefrontOrderId)
            ? incoming.get(order.storefrontOrderId)!
            : order
        );
        const known = new Set(current.map((order) => order.storefrontOrderId));
        return [...[...incoming.values()].filter((order) => !known.has(order.storefrontOrderId)), ...updated];
      });
    },
    [prepTimes]
  );

  // Pedidos que versões antigas guardavam só neste navegador sobem uma única vez para o servidor.
  useEffect(() => {
    const pending = pendingLegacyOrders(storedValue<PdvOrder[]>(legacyOrdersKey(businessId), []));
    if (!pending.length) {
      removeStoredValue(legacyOrdersKey(businessId));
      return;
    }
    // O efeito pode rodar de novo antes do envio terminar (StrictMode, troca de tela): envia uma vez só.
    if (legacyMigrations.has(businessId)) return;
    legacyMigrations.add(businessId);
    let active = true;
    void (async () => {
      const failed: PdvOrder[] = [];
      for (const order of pending) {
        try {
          let created = await api.createStaffOrder(legacyOrderPayload(order));
          if (order.stage === 'delivery') created = await api.updateStorefrontOrder(created.id, 'delivery');
          if (active) upsertRemoteOrders([created]);
        } catch (error) {
          // Recusado por dados inválidos não adianta reenviar; falha de rede tenta de novo depois.
          if (!(error instanceof ApiError && error.status === 400)) failed.push(order);
        }
      }
      // O que falhou fica guardado para a próxima abertura do painel.
      if (failed.length) saveStoredValue(legacyOrdersKey(businessId), failed);
      else removeStoredValue(legacyOrdersKey(businessId));
      legacyMigrations.delete(businessId);
      if (active && pending.length > failed.length) setSyncNotice('Pedidos deste computador foram salvos no sistema');
    })();
    return () => {
      active = false;
    };
    // Só depende do estabelecimento: upsertRemoteOrders muda com o tempo de preparo e não deve reiniciar o envio.
  }, [businessId]);

  // Pedidos (de qualquer origem) vindos do servidor.
  useEffect(() => {
    const remote = feed.orders;
    if (!remote) return;

    const waiting = autoAccept
      ? remote.filter(
          (order) =>
            order.status === 'waiting' &&
            scheduleDue(
              order.scheduledFor,
              order.fulfillment === 'delivery' ? prepTimes.deliveryMax : prepTimes.counterMax,
              clock
            )
        )
      : [];
    const now = new Date().toISOString();
    const normalized = waiting.length
      ? remote.map((order) =>
          order.status === 'waiting'
            ? { ...order, status: 'preparing' as const, acceptedAt: order.acceptedAt ?? now, updatedAt: now }
            : order
        )
      : remote;

    // O mesmo pedido pode aparecer em dois feeds seguidos antes do servidor confirmar: aceita uma vez só.
    const toAccept = waiting.filter((order) => !accepting.current.has(order.id));
    toAccept.forEach((order) => accepting.current.add(order.id));
    if (toAccept.length) {
      void Promise.allSettled(toAccept.map((order) => api.updateStorefrontOrder(order.id, 'preparing'))).then(() =>
        toAccept.forEach((order) => accepting.current.delete(order.id))
      );
    }

    // Atualizado aqui mesmo (e não no render) para que uma segunda execução do efeito, antes do próximo
    // render, não conte de novo os mesmos pedidos como novidade.
    const added = normalized.filter((order) => !knownOrderIds.current.has(order.id)).length;
    normalized.forEach((order) => knownOrderIds.current.add(order.id));
    const countFor = ordersByPhone(normalized);
    // Os pedidos feitos sem conexão continuam no quadro até o servidor confirmar o recebimento.
    const synced = new Set(normalized.map((order) => order.externalId).filter(Boolean));
    const offline = pendingOfflineOrders(businessId)
      .filter((item) => !synced.has(item.externalId))
      .map((item) => storefrontOrder(item.provisional, prepTimes));
    setOrders([...offline, ...normalized.map((order) => storefrontOrder(order, prepTimes, countFor(order)))]);

    if (waiting.length) {
      setSyncNotice(
        `${plural(waiting.length, 'pedido', 'pedidos')} do cardápio digital aceito${waiting.length > 1 ? 's' : ''} automaticamente`
      );
      setActiveStage('preparing');
    } else if (added && feedHasOrders.current) {
      setSyncNotice(`${added} novo${added > 1 ? 's' : ''} pedido${added > 1 ? 's' : ''} do cardápio digital`);
      setActiveStage('waiting');
    }
    feedHasOrders.current = true;
  }, [autoAccept, businessId, feed.orders, prepTimes, clock]);

  // Pedidos feitos sem conexão: tenta enviar ao abrir, quando a internet volta, a cada novo feed e de tempos em tempos.
  useEffect(() => {
    let active = true;
    const flush = async () => {
      const result = await flushOfflineOrders(businessId).catch(() => null);
      if (!active || !result) return;
      const done = new Set([...result.sent, ...result.rejected].map((entry) => entry.provisional.id));
      if (done.size)
        setOrders((current) =>
          current.filter((order) => !order.storefrontOrderId || !done.has(order.storefrontOrderId))
        );
      upsertRemoteOrders(result.sent.map((entry) => entry.saved));
      const renumbered = result.sent.filter((entry) => entry.saved.orderNumber !== entry.provisional.orderNumber);
      if (result.rejected.length) {
        setSyncNotice(
          `O servidor recusou ${plural(result.rejected.length, 'pedido feito', 'pedidos feitos')} sem conexão (#${result.rejected.map((entry) => entry.provisional.orderNumber).join(', #')}): ${result.rejected[0].message}`
        );
      } else if (result.sent.length) {
        setSyncNotice(
          `${plural(result.sent.length, 'pedido feito', 'pedidos feitos')} sem conexão ${result.sent.length > 1 ? 'foram enviados' : 'foi enviado'}${renumbered.length ? ` (${renumbered.map((entry) => `#${entry.provisional.orderNumber} agora é #${entry.saved.orderNumber}`).join(', ')})` : ''}`
        );
      }
    };
    void flush();
    const onOnline = () => {
      void flush();
    };
    const onQueue = (event: Event) => {
      const detail = (event as CustomEvent<{ businessId: string; count: number }>).detail;
      if (detail?.businessId === businessId && detail.count)
        setSyncNotice(
          `Sem conexão: ${plural(detail.count, 'pedido guardado', 'pedidos guardados')} neste computador, aguardando envio`
        );
    };
    window.addEventListener('online', onOnline);
    window.addEventListener(OFFLINE_ORDERS_EVENT, onQueue);
    const timer = window.setInterval(() => {
      if (pendingOfflineOrders(businessId).length) void flush();
    }, OFFLINE_RETRY_MS);
    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener(OFFLINE_ORDERS_EVENT, onQueue);
      window.clearInterval(timer);
    };
  }, [businessId, feed.orders, upsertRemoteOrders]);

  // Mensagens de WhatsApp que parecem pedido ficam como sugestão: só viram pedido com o clique do atendente
  // (uma conversa com "anota aí" ou "quero uma pizza dessa kkk" não pode cair sozinha no quadro e na cozinha).
  const seenKey = storageKey(businessId, 'whatsapp_seen');
  const [dismissed, setDismissed] = useState(() => new Set(storedValue<string[]>(seenKey, [])));
  const [registeringIds, setRegisteringIds] = useState<string[]>([]);
  const registeredIds = new Set(
    (feed.orders ?? []).map((order) => (order as StorefrontOrder & { externalId?: string }).externalId).filter(Boolean)
  );
  const whatsappSuggestions = (feed.messages ?? [])
    .filter(
      (message) =>
        message.direction === 'incoming' &&
        (!message.kind || message.kind === 'text') &&
        !dismissed.has(message.id) &&
        !registeredIds.has(message.id) &&
        Date.now() - new Date(message.createdAt).getTime() <= SUGGESTION_MAX_AGE_MS &&
        looksLikeWhatsAppOrder(message.text ?? '')
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  /** Some da lista neste aparelho (registrada ou "não é pedido"). */
  const dismissSuggestion = useCallback(
    (id: string) =>
      setDismissed((current) => {
        const next = new Set(current).add(id);
        saveStoredValue(seenKey, [...next].slice(-500));
        return next;
      }),
    [seenKey]
  );

  /** O atendente confirmou: a mensagem vira pedido (o servidor não duplica a mesma mensagem). */
  const registerSuggestion = useCallback(
    async (message: WhatsAppMessage) => {
      if (registering.current.has(message.id)) return;
      registering.current.add(message.id);
      setRegisteringIds((current) => [...current, message.id]);
      const stage: 'waiting' | 'preparing' = autoAccept ? 'preparing' : 'waiting';
      try {
        const saved = await api.createStaffOrder(whatsappOrderPayload(message, stage));
        upsertRemoteOrders([saved]);
        dismissSuggestion(message.id);
        setSyncNotice(
          `Pedido #${saved.orderNumber} do WhatsApp registrado${stage === 'preparing' ? ' e aceito' : ''}. Confira os itens e o valor.`
        );
        setActiveStage(stage);
        return saved;
      } catch (error) {
        setSyncNotice(error instanceof Error ? error.message : 'Não foi possível registrar o pedido do WhatsApp.');
      } finally {
        registering.current.delete(message.id);
        setRegisteringIds((current) => current.filter((id) => id !== message.id));
      }
    },
    [autoAccept, dismissSuggestion, upsertRemoteOrders]
  );

  /** Avisa o servidor da nova etapa. A tela muda na hora; se o servidor recusar, o próximo feed devolve a etapa correta. */
  const requestStage = useCallback((id: number, nextStage: OrderStage) => {
    const current = ordersRef.current.find((order) => order.id === id);
    const serverId = current?.storefrontOrderId;
    if (!serverId || current?.offline) return;
    void api
      .updateStorefrontOrder(serverId, nextStage)
      .catch((error) => setSyncNotice(error instanceof Error ? error.message : 'Não foi possível atualizar o pedido.'));
  }, []);

  /** Move o pedido de etapa no quadro (vai para o topo da coluna nova). */
  const applyStage = useCallback(
    (id: number, nextStage: OrderStage) => {
      setOrders((current) => moveOrderToStage(current, id, nextStage, prepTimes));
      setActiveStage(nextStage);
    },
    [prepTimes]
  );

  // feedLoaded: a primeira lista do servidor já chegou (o quadro só anima "chegada" depois disso).
  return {
    orders,
    feedLoaded: Boolean(feed.orders),
    syncNotice,
    setSyncNotice,
    whatsappSuggestions,
    registeringSuggestions: registeringIds,
    registerSuggestion,
    dismissSuggestion,
    activeStage,
    setActiveStage,
    upsertRemoteOrders,
    requestStage,
    applyStage
  };
}
