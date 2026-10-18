import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../services/api/client';
import type { StorefrontOrder, WhatsAppMessage } from '../types';

export const ORDER_RECEIVED_EVENT = 'maispedido:order-received';

type OrderOrigin = 'site' | 'whatsapp' | 'pdv';
type OrderReceivedDetail = { id?: string | number; customer?: string; summary?: string; total?: string; origin?: OrderOrigin };
type OrderAlert = {
  id: string;
  origin: OrderOrigin;
  title: string;
  summary: string;
  createdAt: string;
  viewedAt?: string;
};
type NotificationSettings = { volume: number; repeat: boolean; mutedUntil: number };

export function notifyOrderReceived(detail: OrderReceivedDetail = {}) {
  window.dispatchEvent(new CustomEvent<OrderReceivedDetail>(ORDER_RECEIVED_EVENT, { detail }));
}

const seenStorageKey = (businessId: string) => `maispedido_order_alerts_${businessId}`;
const notificationStorageKey = (businessId: string) => `maispedido_order_notifications_${businessId}`;
const settingsStorageKey = (businessId: string) => `maispedido_order_notification_settings_${businessId}`;
const originLabel: Record<OrderOrigin, string> = { site: 'Site', whatsapp: 'WhatsApp', pdv: 'PDV' };

function storedValue<T>(key: string, fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function storedSeenOrders(businessId: string) {
  return new Set(storedValue<string[]>(seenStorageKey(businessId), []));
}

function looksLikeOrder(message: WhatsAppMessage) {
  if (message.direction !== 'incoming') return false;
  const normalized = message.text.toLocaleLowerCase('pt-BR');
  const directOrder = /\b(pedido|pedir|fechar o pedido)\b/.test(normalized);
  const buyingIntent = /\b(quero|vou querer|gostaria de|manda|envia)\b/.test(normalized);
  const menuItem = /\b(pizza|combo|calabresa|marguerita|portuguesa|frango|hamburguer|lanche|refrigerante|suco|bebida)\b/.test(normalized);
  return directOrder || (buyingIntent && menuItem);
}

function storefrontAlert(order: StorefrontOrder): OrderAlert {
  const itemCount = order.items.reduce((total, item) => total + item.quantity, 0);
  return {
    id: `storefront:${order.id}`,
    origin: 'site',
    title: `Pedido #${order.orderNumber} · ${order.customerName}`,
    summary: `${itemCount} ${itemCount === 1 ? 'item' : 'itens'} · ${order.total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`,
    createdAt: order.createdAt
  };
}

function whatsappAlert(message: WhatsAppMessage): OrderAlert {
  return {
    id: `whatsapp:${message.id}`,
    origin: 'whatsapp',
    title: message.contactName ? `Pedido de ${message.contactName}` : 'Novo pedido pelo WhatsApp',
    summary: message.text.length > 92 ? `${message.text.slice(0, 89)}…` : message.text,
    createdAt: message.createdAt
  };
}

const notificationTime = (value: string) => new Date(value).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function OrderNotificationMonitor({ businessId, onOpenOrders }: { businessId: string; onOpenOrders?: () => void }) {
  const [alerts, setAlerts] = useState<OrderAlert[]>(() => storedValue<OrderAlert[]>(notificationStorageKey(businessId), []));
  const [settings, setSettings] = useState<NotificationSettings>(() => storedValue<NotificationSettings>(settingsStorageKey(businessId), { volume: .85, repeat: true, mutedUntil: 0 }));
  const [open, setOpen] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const panelRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const settingsRef = useRef(settings);
  const pendingPlaybackRef = useRef(false);
  const lastPlaybackRef = useRef(0);
  const alertsRef = useRef(alerts);

  const unread = useMemo(() => alerts.filter((alert) => !alert.viewedAt), [alerts]);
  const newestUnread = unread[0];
  const muted = settings.mutedUntil > clock;

  const playNotification = useCallback((force = false) => {
    const audio = audioRef.current;
    const currentSettings = settingsRef.current;
    const now = Date.now();
    if (!audio || currentSettings.volume <= 0 || (!force && currentSettings.mutedUntil > now) || (!force && now - lastPlaybackRef.current < 2_500)) return;
    lastPlaybackRef.current = now;
    audio.volume = currentSettings.volume;
    audio.muted = false;
    audio.currentTime = 0;
    void audio.play().then(() => { pendingPlaybackRef.current = false; }).catch(() => { pendingPlaybackRef.current = true; });
  }, []);

  const addAlerts = useCallback((incoming: OrderAlert[]) => {
    const existing = new Set(alertsRef.current.map((alert) => alert.id));
    const fresh = incoming.filter((alert) => !existing.has(alert.id));
    if (!fresh.length) return;
    setAlerts((current) => [...fresh, ...current].slice(0, 80));
    window.setTimeout(() => playNotification(), 0);
  }, [playNotification]);

  const markAllViewed = useCallback(() => {
    const viewedAt = new Date().toISOString();
    setAlerts((current) => current.map((alert) => alert.viewedAt ? alert : { ...alert, viewedAt }));
  }, []);

  const openCenter = useCallback(() => {
    setOpen(true);
    markAllViewed();
  }, [markAllViewed]);

  useEffect(() => {
    alertsRef.current = alerts;
    try { window.localStorage.setItem(notificationStorageKey(businessId), JSON.stringify(alerts)); } catch { /* mantém a sessão atual */ }
  }, [alerts, businessId]);

  useEffect(() => {
    settingsRef.current = settings;
    if (audioRef.current) audioRef.current.volume = settings.volume;
    try { window.localStorage.setItem(settingsStorageKey(businessId), JSON.stringify(settings)); } catch { /* mantém a sessão atual */ }
  }, [businessId, settings]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const audio = new Audio('/notification_o14egLP.mp3');
    audio.preload = 'auto';
    audio.volume = settingsRef.current.volume;
    audioRef.current = audio;

    const unlockAudio = () => {
      audio.muted = true;
      void audio.play().then(() => {
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
        if (pendingPlaybackRef.current) { lastPlaybackRef.current = 0; playNotification(); }
      }).catch(() => { audio.muted = false; });
      document.removeEventListener('pointerdown', unlockAudio);
      document.removeEventListener('keydown', unlockAudio);
    };
    const receiveLocalOrder = (event: Event) => {
      const detail = (event as CustomEvent<OrderReceivedDetail>).detail ?? {};
      addAlerts([{
        id: `pdv:${detail.id ?? crypto.randomUUID()}`,
        origin: detail.origin ?? 'pdv',
        title: detail.customer ? `Pedido de ${detail.customer}` : 'Novo pedido no PDV',
        summary: [detail.summary, detail.total].filter(Boolean).join(' · ') || 'Pedido registrado no balcão',
        createdAt: new Date().toISOString()
      }]);
    };

    document.addEventListener('pointerdown', unlockAudio);
    document.addEventListener('keydown', unlockAudio);
    window.addEventListener(ORDER_RECEIVED_EVENT, receiveLocalOrder);
    return () => {
      document.removeEventListener('pointerdown', unlockAudio);
      document.removeEventListener('keydown', unlockAudio);
      window.removeEventListener(ORDER_RECEIVED_EVENT, receiveLocalOrder);
      audio.pause();
      audioRef.current = null;
    };
  }, [addAlerts, playNotification]);

  useEffect(() => {
    if (!settings.repeat || !unread.length || muted) return;
    const timer = window.setInterval(() => playNotification(), 25_000);
    return () => window.clearInterval(timer);
  }, [muted, playNotification, settings.repeat, unread.length]);

  useEffect(() => {
    let active = true;
    let firstSync = true;
    const seen = storedSeenOrders(businessId);

    const syncOrders = async () => {
      const [storefrontResult, whatsappResult] = await Promise.allSettled([api.storefrontOrders(), api.whatsappMessages()]);
      if (!active) return;
      const received: OrderAlert[] = [];
      if (storefrontResult.status === 'fulfilled') storefrontResult.value.forEach((order) => received.push(storefrontAlert(order)));
      if (whatsappResult.status === 'fulfilled') whatsappResult.value.filter(looksLikeOrder).forEach((message) => received.push(whatsappAlert(message)));

      const now = Date.now();
      const fresh = received.filter((item) => !seen.has(item.id) && (!firstSync || now - new Date(item.createdAt).getTime() <= 15 * 60_000));
      received.forEach((item) => seen.add(item.id));
      try { window.localStorage.setItem(seenStorageKey(businessId), JSON.stringify([...seen].slice(-1_000))); } catch { /* sincronização continua */ }
      firstSync = false;
      addAlerts(fresh.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    };

    void syncOrders();
    const timer = window.setInterval(syncOrders, 8_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [addAlerts, businessId]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key === 'Escape') return setOpen(false);
      if (event instanceof MouseEvent && panelRef.current && !panelRef.current.contains(event.target as Node)) setOpen(false);
    };
    window.setTimeout(() => document.addEventListener('mousedown', close), 0);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  const mutedMinutes = Math.max(1, Math.ceil((settings.mutedUntil - clock) / 60_000));

  return <div className="order-notification-center" ref={panelRef}>
    <button type="button" className={`order-notification-trigger ${unread.length ? 'has-unread' : ''}`} aria-label={`Notificações de pedidos${unread.length ? `, ${unread.length} novas` : ''}`} aria-expanded={open} onClick={() => open ? setOpen(false) : openCenter()}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
      {unread.length > 0 && <b>{unread.length > 99 ? '99+' : unread.length}</b>}
    </button>

    {!open && newestUnread && <button type="button" className="order-notification-toast" onClick={openCenter}>
      <i className={`origin-${newestUnread.origin}`} aria-hidden="true" />
      <span><small>Novo pedido · {originLabel[newestUnread.origin]}</small><strong>{newestUnread.title}</strong><em>{newestUnread.summary}</em></span>
      <b>Ver</b>
    </button>}

    {open && <section className="order-notification-panel" role="dialog" aria-label="Central de notificações de pedidos">
      <header><div><span className="notification-live-dot" aria-hidden="true" /><span><strong>Pedidos recebidos</strong><small>{alerts.length ? `${alerts.length} registro${alerts.length === 1 ? '' : 's'} recente${alerts.length === 1 ? '' : 's'}` : 'Nenhum pedido recebido'}</small></span></div><button type="button" aria-label="Fechar notificações" onClick={() => setOpen(false)}>×</button></header>

      <div className="order-notification-controls">
        <label><span><strong>Volume do alerta</strong><small>{Math.round(settings.volume * 100)}%</small></span><input type="range" min="0" max="100" value={Math.round(settings.volume * 100)} onChange={(event) => setSettings((current) => ({ ...current, volume: Number(event.target.value) / 100 }))} /></label>
        <div className="notification-control-actions">
          <button type="button" onClick={() => playNotification(true)}><span aria-hidden="true">▶</span> Testar som</button>
          <button type="button" className={muted ? 'is-muted' : ''} onClick={() => setSettings((current) => ({ ...current, mutedUntil: muted ? 0 : Date.now() + 30 * 60_000 }))}>{muted ? `Retomar som (${mutedMinutes} min)` : 'Silenciar por 30 min'}</button>
        </div>
        <label className="notification-repeat"><span><strong>Repetir até visualizar</strong><small>A cada 25 segundos</small></span><input type="checkbox" checked={settings.repeat} onChange={(event) => setSettings((current) => ({ ...current, repeat: event.target.checked }))} /></label>
      </div>

      <div className="order-notification-list">
        {alerts.map((alert) => <article key={alert.id} className={`notification-order origin-${alert.origin}`}>
          <i aria-hidden="true" />
          <div><span><b>{originLabel[alert.origin]}</b><time>{notificationTime(alert.createdAt)}</time></span><strong>{alert.title}</strong><p>{alert.summary}</p></div>
        </article>)}
        {!alerts.length && <div className="notification-empty"><span aria-hidden="true">✓</span><strong>Tudo acompanhado</strong><p>Os novos pedidos do site, WhatsApp e PDV aparecerão aqui.</p></div>}
      </div>

      <footer>
        {alerts.length > 0 && <button type="button" onClick={() => setAlerts([])}>Limpar histórico</button>}
        <button type="button" className="notification-open-orders" onClick={() => { markAllViewed(); setOpen(false); onOpenOrders?.(); }}>Abrir central de pedidos</button>
      </footer>
    </section>}
  </div>;
}
