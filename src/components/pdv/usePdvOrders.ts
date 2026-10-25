import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../services/api/client';
import { useLiveFeed } from '../../services/liveFeed';
import type { StorefrontOrder } from '../../types';
import {
  legacyOrderPayload, looksLikeWhatsAppOrder, moveOrderToStage, ordersByPhone, pendingLegacyOrders, storefrontOrder, whatsappOrderPayload
} from './orders';
import { legacyOrdersKey, ordersCacheKey, removeStoredValue, saveStoredValue, storageKey, storedValue } from './storage';
import type { OrderStage, PdvOrder, PrepTimes } from './types';
import { scheduleDue } from '../../utils/agendamento';

/** Estabelecimentos com envio de pedidos antigos em andamento nesta aba. */
const legacyMigrations = new Set<string>();

type Options = {
  businessId: string;
  autoAccept: boolean;
  prepTimes: PrepTimes;
  /** Endereço público da loja; só depois dele o aceite automático é sincronizado com o cardápio digital. */
  storefrontSlug: string;
};

const plural = (count: number, singular: string, pluralForm: string) => `${count} ${count > 1 ? pluralForm : singular}`;

/**
 * Pedidos do PDV. A fonte é o servidor: pedidos do cardápio digital, do WhatsApp e
 * lançados no balcão chegam todos pelo mesmo feed em tempo real. Este hook cuida de
 * aceitar automaticamente, transformar mensagens de WhatsApp em pedido e enviar ao
 * servidor os pedidos que versões antigas guardavam só no navegador.
 */
export function usePdvOrders({ businessId, autoAccept, prepTimes, storefrontSlug }: Options) {
  const feed = useLiveFeed();
  // Cópia local só para o painel abrir já com algo na tela; o primeiro feed a substitui.
  const [orders, setOrders] = useState<PdvOrder[]>(() => storedValue<PdvOrder[]>(ordersCacheKey(businessId), []).filter((order) => order.storefrontOrderId));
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
  const whatsappFirstSync = useRef(true);

  useEffect(() => {
    ordersRef.current = orders;
    saveStoredValue(ordersCacheKey(businessId), orders);
  }, [businessId, orders]);

  /** Insere ou atualiza pedidos que acabaram de ser gravados (sem esperar o próximo aviso do feed). */
  const upsertRemoteOrders = useCallback((remote: StorefrontOrder[]) => {
    if (!remote.length) return;
    remote.forEach((order) => knownOrderIds.current.add(order.id));
    setOrders((current) => {
      const incoming = new Map(remote.map((order) => [order.id, storefrontOrder(order, prepTimes, current.find((item) => item.storefrontOrderId === order.id)?.customerOrders)]));
      const updated = current.map((order) => order.storefrontOrderId && incoming.has(order.storefrontOrderId) ? incoming.get(order.storefrontOrderId)! : order);
      const known = new Set(current.map((order) => order.storefrontOrderId));
      return [...[...incoming.values()].filter((order) => !known.has(order.storefrontOrderId)), ...updated];
    });
  }, [prepTimes]);

  // O aceite automático também vale para os pedidos que chegam direto pelo cardápio digital.
  useEffect(() => {
    if (!storefrontSlug) return;
    void api.saveStorefrontSettings({ autoAcceptOrders: autoAccept }).catch(() => {
      setSyncNotice('Não foi possível sincronizar o aceite automático com o cardápio digital.');
    });
  }, [autoAccept, storefrontSlug]);

  // Pedidos que versões antigas guardavam só neste navegador sobem uma única vez para o servidor.
  useEffect(() => {
    const pending = pendingLegacyOrders(storedValue<PdvOrder[]>(legacyOrdersKey(businessId), []));
    if (!pending.length) { removeStoredValue(legacyOrdersKey(businessId)); return; }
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
    return () => { active = false; };
    // Só depende do estabelecimento: upsertRemoteOrders muda com o tempo de preparo e não deve reiniciar o envio.
  }, [businessId]);

  // Pedidos (de qualquer origem) vindos do servidor.
  useEffect(() => {
    const remote = feed.orders;
    if (!remote) return;

    const waiting = autoAccept ? remote.filter((order) => order.status === 'waiting' && scheduleDue(order.scheduledFor, order.fulfillment === 'delivery' ? prepTimes.deliveryMax : prepTimes.counterMax, clock)) : [];
    const now = new Date().toISOString();
    const normalized = waiting.length
      ? remote.map((order) => order.status === 'waiting' ? { ...order, status: 'preparing' as const, acceptedAt: order.acceptedAt ?? now, updatedAt: now } : order)
      : remote;

    // O mesmo pedido pode aparecer em dois feeds seguidos antes do servidor confirmar: aceita uma vez só.
    const toAccept = waiting.filter((order) => !accepting.current.has(order.id));
    toAccept.forEach((order) => accepting.current.add(order.id));
    if (toAccept.length) {
      void Promise.allSettled(toAccept.map((order) => api.updateStorefrontOrder(order.id, 'preparing')))
        .then(() => toAccept.forEach((order) => accepting.current.delete(order.id)));
    }

    // Atualizado aqui mesmo (e não no render) para que uma segunda execução do efeito, antes do próximo
    // render, não conte de novo os mesmos pedidos como novidade.
    const added = normalized.filter((order) => !knownOrderIds.current.has(order.id)).length;
    normalized.forEach((order) => knownOrderIds.current.add(order.id));
    const countFor = ordersByPhone(normalized);
    setOrders(normalized.map((order) => storefrontOrder(order, prepTimes, countFor(order))));

    if (waiting.length) {
      setSyncNotice(`${plural(waiting.length, 'pedido', 'pedidos')} do cardápio digital aceito${waiting.length > 1 ? 's' : ''} automaticamente`);
      setActiveStage('preparing');
    } else if (added && feedHasOrders.current) {
      setSyncNotice(`${added} novo${added > 1 ? 's' : ''} pedido${added > 1 ? 's' : ''} do cardápio digital`);
      setActiveStage('waiting');
    }
    feedHasOrders.current = true;
  }, [autoAccept, feed.orders, prepTimes, clock]);

  // Mensagens de WhatsApp que parecem pedido viram pedidos no servidor.
  useEffect(() => {
    const messages = feed.messages;
    if (!messages) return;
    let active = true;
    const seenKey = storageKey(businessId, 'whatsapp_seen');

    void (async () => {
      const seen = new Set(storedValue<string[]>(seenKey, []));
      const now = Date.now();
      const candidates = messages.filter((message) => message.direction === 'incoming' && !seen.has(message.id) && looksLikeWhatsAppOrder(message.text) && !registering.current.has(message.id));
      // Na primeira leitura de um aparelho novo, só os pedidos dos últimos 15 minutos: não despeja o histórico no quadro.
      const recent = whatsappFirstSync.current && seen.size === 0
        ? candidates.filter((message) => now - new Date(message.createdAt).getTime() <= 15 * 60_000)
        : candidates;
      const toRegister = new Set(recent.map((message) => message.id));
      whatsappFirstSync.current = false;

      // O que não é pedido (ou é antigo demais) fica marcado como visto; os pedidos só depois de registrados,
      // para que uma falha de rede seja tentada de novo na próxima leitura.
      messages.filter((message) => !toRegister.has(message.id) && !registering.current.has(message.id)).forEach((message) => seen.add(message.id));

      const stage: 'waiting' | 'preparing' = autoAccept ? 'preparing' : 'waiting';
      const registered: StorefrontOrder[] = [];
      for (const message of recent) {
        registering.current.add(message.id);
        try {
          registered.push(await api.createStaffOrder(whatsappOrderPayload(message, stage)));
          seen.add(message.id);
        } catch {
          // Tenta de novo na próxima atualização do feed.
        } finally {
          registering.current.delete(message.id);
        }
      }
      saveStoredValue(seenKey, [...seen].slice(-500));
      if (!active || !registered.length) return;
      upsertRemoteOrders(registered);
      setSyncNotice(autoAccept
        ? `${plural(registered.length, 'pedido', 'pedidos')} do WhatsApp aceito${registered.length > 1 ? 's' : ''} automaticamente`
        : `${plural(registered.length, 'pedido', 'pedidos')} do WhatsApp aguardando aceite`);
      setActiveStage(stage);
    })();
    return () => { active = false; };
  }, [autoAccept, businessId, feed.messages, upsertRemoteOrders]);

  /** Avisa o servidor da nova etapa. A tela muda na hora; se o servidor recusar, o próximo feed devolve a etapa correta. */
  const requestStage = useCallback((id: number, nextStage: OrderStage) => {
    const serverId = ordersRef.current.find((order) => order.id === id)?.storefrontOrderId;
    if (!serverId) return;
    void api.updateStorefrontOrder(serverId, nextStage).catch((error) => setSyncNotice(error instanceof Error ? error.message : 'Não foi possível atualizar o pedido.'));
  }, []);

  /** Move o pedido de etapa no quadro (vai para o topo da coluna nova). */
  const applyStage = useCallback((id: number, nextStage: OrderStage) => {
    setOrders((current) => moveOrderToStage(current, id, nextStage, prepTimes));
    setActiveStage(nextStage);
  }, [prepTimes]);

  return { orders, syncNotice, setSyncNotice, activeStage, setActiveStage, upsertRemoteOrders, requestStage, applyStage };
}
