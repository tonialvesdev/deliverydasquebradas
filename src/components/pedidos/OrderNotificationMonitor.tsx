import { looksLikeWhatsAppOrder } from '../pdv/orders';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveFeed } from '../../services/liveFeed';
import { useDraggablePosition } from '../../hooks/useDraggablePosition';
import type { StorefrontOrder, WhatsAppMessage } from '../../types';
import { Icon } from '../Icon';

export const ORDER_RECEIVED_EVENT = 'deliverydq:order-received';

type OrderOrigin = 'site' | 'whatsapp' | 'pdv' | 'ifood';
type OrderReceivedDetail = {
  id?: string | number;
  customer?: string;
  summary?: string;
  total?: string;
  origin?: OrderOrigin;
};
type OrderAlert = {
  id: string;
  origin: OrderOrigin;
  title: string;
  summary: string;
  createdAt: string;
  viewedAt?: string;
};
type NotificationSettings = {
  volume: number;
  repeat: boolean;
  mutedUntil: number;
  /** Toque do pedido novo (TOQUES). Ausente: o toque de sempre. */
  toque?: string;
  /** Repetição, em segundos, enquanto houver pedido sem ver. */
  intervalo?: number;
};

/** Toques que a loja escolhe para o pedido novo (arquivos em public/). */
const TOQUES: { id: string; nome: string; arquivo: string }[] = [
  { id: 'padrao', nome: 'Alerta (padrão)', arquivo: '/notification_o14egLP.mp3' },
  { id: 'campainha', nome: 'Campainha', arquivo: '/sons/oferta.wav' },
  { id: 'moedas', nome: 'Moedas', arquivo: '/sons/moedas.wav' },
  { id: 'suave', nome: 'Suave', arquivo: '/sons/mensagem.wav' }
];
const INTERVALOS = [15, 25, 45, 60];
const arquivoDoToque = (id?: string) => (TOQUES.find((toque) => toque.id === id) ?? TOQUES[0]!).arquivo;

export function notifyOrderReceived(detail: OrderReceivedDetail = {}) {
  window.dispatchEvent(new CustomEvent<OrderReceivedDetail>(ORDER_RECEIVED_EVENT, { detail }));
}

const seenStorageKey = (businessId: string) => `deliverydq_order_alerts_${businessId}`;
const notificationStorageKey = (businessId: string) => `deliverydq_order_notifications_${businessId}`;
const positionStorageKey = (businessId: string) => `deliverydq_order_notification_position_${businessId}`;
const settingsStorageKey = (businessId: string) => `deliverydq_order_notification_settings_${businessId}`;
const originLabel: Record<OrderOrigin, string> = { site: 'Site', whatsapp: 'WhatsApp', pdv: 'PDV', ifood: 'iFood' };

function storedValue<T>(key: string, fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

function storedSeenOrders(businessId: string) {
  return new Set(storedValue<string[]>(seenStorageKey(businessId), []));
}

/**
 * Mensagem do WhatsApp que parece um pedido novo: a mesma regra do PDV (src/components/pdv/orders.ts), que não
 * conta "quero acompanhar meu pedido", "cadê meu pedido" ou "cancelar o pedido" como pedido.
 */
function looksLikeOrder(message: WhatsAppMessage) {
  if (message.direction !== 'incoming' || (message.kind && message.kind !== 'text')) return false;
  return looksLikeWhatsAppOrder(message.text ?? '');
}

function storefrontAlert(order: StorefrontOrder): OrderAlert {
  const itemCount = order.items.reduce((total, item) => total + item.quantity, 0);
  return {
    id: `storefront:${order.id}`,
    origin: order.source === 'ifood' ? 'ifood' : order.source === 'whatsapp' ? 'whatsapp' : 'site',
    title: `Pedido #${order.ticketNumber ?? order.orderNumber}${order.ifood ? ` · iFood ${order.ifood.displayId}` : ''} · ${order.customerName}`,
    summary: `${itemCount} ${itemCount === 1 ? 'item' : 'itens'} · ${order.total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`,
    createdAt: order.createdAt
  };
}

function whatsappAlert(message: WhatsAppMessage): OrderAlert {
  return {
    id: `whatsapp:${message.id}`,
    origin: 'whatsapp',
    // Só sugestão: vira pedido quando o atendente registra no PDV.
    title: message.contactName ? `Possível pedido de ${message.contactName}` : 'Possível pedido pelo WhatsApp',
    summary: message.text.length > 92 ? `${message.text.slice(0, 89)}…` : message.text,
    createdAt: message.createdAt
  };
}

const notificationTime = (value: string) =>
  new Date(value).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function OrderNotificationMonitor({
  businessId,
  onOpenOrders
}: {
  businessId: string;
  onOpenOrders?: () => void;
}) {
  const [alerts, setAlerts] = useState<OrderAlert[]>(() =>
    storedValue<OrderAlert[]>(notificationStorageKey(businessId), [])
  );
  const [settings, setSettings] = useState<NotificationSettings>(() =>
    storedValue<NotificationSettings>(settingsStorageKey(businessId), { volume: 0.85, repeat: true, mutedUntil: 0 })
  );
  const [open, setOpen] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const mover = useDraggablePosition(positionStorageKey(businessId), triggerRef);
  const [viewport, setViewport] = useState({ width: window.innerWidth, height: window.innerHeight });
  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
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
    if (
      !audio ||
      currentSettings.volume <= 0 ||
      (!force && currentSettings.mutedUntil > now) ||
      (!force && now - lastPlaybackRef.current < 2_500)
    )
      return;
    lastPlaybackRef.current = now;
    audio.volume = currentSettings.volume;
    audio.muted = false;
    audio.currentTime = 0;
    void audio
      .play()
      .then(() => {
        pendingPlaybackRef.current = false;
      })
      .catch(() => {
        pendingPlaybackRef.current = true;
      });
  }, []);

  const addAlerts = useCallback(
    (incoming: OrderAlert[]) => {
      const existing = new Set(alertsRef.current.map((alert) => alert.id));
      const fresh = incoming.filter((alert) => !existing.has(alert.id));
      if (!fresh.length) return;
      setAlerts((current) => [...fresh, ...current].slice(0, 80));
      window.setTimeout(() => playNotification(), 0);
      // No app desktop com a janela na bandeja, o aviso também aparece no Windows.
      window.deliverydqDesktop?.avisarPedido?.(
        fresh.length === 1 ? fresh[0].title : `${fresh.length} pedidos novos`,
        fresh.length === 1
          ? fresh[0].summary
          : fresh
              .map((alert) => alert.title)
              .slice(0, 3)
              .join(' · ')
      );
    },
    [playNotification]
  );

  const markAllViewed = useCallback(() => {
    const viewedAt = new Date().toISOString();
    setAlerts((current) => current.map((alert) => (alert.viewedAt ? alert : { ...alert, viewedAt })));
  }, []);

  const openCenter = useCallback(() => {
    setOpen(true);
    markAllViewed();
  }, [markAllViewed]);

  useEffect(() => {
    alertsRef.current = alerts;
    try {
      window.localStorage.setItem(notificationStorageKey(businessId), JSON.stringify(alerts));
    } catch {
      /* mantém a sessão atual */
    }
  }, [alerts, businessId]);

  useEffect(() => {
    settingsRef.current = settings;
    if (audioRef.current) {
      audioRef.current.volume = settings.volume;
      // Trocou o toque: o mesmo elemento passa a tocar o arquivo novo (continua liberado pelo navegador).
      const arquivo = arquivoDoToque(settings.toque);
      if (!audioRef.current.src.endsWith(arquivo)) audioRef.current.src = arquivo;
    }
    try {
      window.localStorage.setItem(settingsStorageKey(businessId), JSON.stringify(settings));
    } catch {
      /* mantém a sessão atual */
    }
  }, [businessId, settings]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const audio = new Audio(arquivoDoToque(settingsRef.current.toque));
    audio.preload = 'auto';
    audio.volume = settingsRef.current.volume;
    audioRef.current = audio;

    const unlockAudio = () => {
      audio.muted = true;
      void audio
        .play()
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = false;
          if (pendingPlaybackRef.current) {
            lastPlaybackRef.current = 0;
            playNotification();
          }
        })
        .catch(() => {
          audio.muted = false;
        });
      document.removeEventListener('pointerdown', unlockAudio);
      document.removeEventListener('keydown', unlockAudio);
    };
    const receiveLocalOrder = (event: Event) => {
      const detail = (event as CustomEvent<OrderReceivedDetail>).detail ?? {};
      addAlerts([
        {
          id: `pdv:${detail.id ?? crypto.randomUUID()}`,
          origin: detail.origin ?? 'pdv',
          title: detail.customer ? `Pedido de ${detail.customer}` : 'Novo pedido no PDV',
          summary: [detail.summary, detail.total].filter(Boolean).join(' · ') || 'Pedido registrado no balcão',
          createdAt: new Date().toISOString()
        }
      ]);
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
    const timer = window.setInterval(() => playNotification(), (settings.intervalo ?? 25) * 1000);
    return () => window.clearInterval(timer);
  }, [muted, playNotification, settings.repeat, settings.intervalo, unread.length]);

  // Pedidos e mensagens chegam pelo feed compartilhado (o mesmo do PDV): nenhuma consulta própria.
  const feed = useLiveFeed();
  const seenAlerts = useRef<Set<string> | null>(null);
  const firstLoad = useRef({ orders: true, messages: true });

  useEffect(() => {
    if (!feed.orders && !feed.messages) return;
    const seen = (seenAlerts.current ??= storedSeenOrders(businessId));
    const now = Date.now();
    const received: OrderAlert[] = [];

    // Na primeira leitura de cada lista só os pedidos dos últimos 15 minutos viram aviso: o histórico não é "novidade".
    const collect = (kind: 'orders' | 'messages', alerts: OrderAlert[]) => {
      const first = firstLoad.current[kind];
      firstLoad.current[kind] = false;
      alerts.forEach((alert) => {
        const isNew = !seen.has(alert.id) && (!first || now - new Date(alert.createdAt).getTime() <= 15 * 60_000);
        seen.add(alert.id);
        if (isNew) received.push(alert);
      });
    };

    // A lista traz pedidos de todas as origens; PDV e WhatsApp já são avisados pelo evento local e pelas mensagens.
    if (feed.orders)
      collect(
        'orders',
        feed.orders
          .filter((order) => (order.source ?? 'site') === 'site' || order.source === 'ifood')
          .map(storefrontAlert)
      );
    if (feed.messages) collect('messages', feed.messages.filter(looksLikeOrder).map(whatsappAlert));

    try {
      window.localStorage.setItem(seenStorageKey(businessId), JSON.stringify([...seen].slice(-1_000)));
    } catch {
      /* o aviso continua valendo nesta sessão */
    }
    addAlerts(received.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  }, [addAlerts, businessId, feed.messages, feed.orders]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.key === 'Escape') return setOpen(false);
      if (event instanceof MouseEvent && panelRef.current && !panelRef.current.contains(event.target as Node))
        setOpen(false);
    };
    window.setTimeout(() => document.addEventListener('mousedown', close), 0);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const mutedMinutes = Math.max(1, Math.ceil((settings.mutedUntil - clock) / 60_000));

  // Perto da borda direita/inferior, o painel abre para o lado/cima para nunca sair da tela.
  const opensUp = Boolean(mover.position && mover.position.y > viewport.height / 2);
  const placement = mover.position
    ? `${mover.position.x > viewport.width / 2 ? 'is-right' : 'is-left'} ${opensUp ? 'is-up' : 'is-down'}`
    : 'is-right is-down';
  // Altura que sobra para o painel do lado em que ele abre (34 = ícone, 8 = respiro, 8 = margem).
  const panelRoom = mover.position
    ? opensUp
      ? mover.position.y - 16
      : viewport.height - mover.position.y - 50
    : undefined;
  const centerStyle = mover.position
    ? ({
        left: mover.position.x,
        top: mover.position.y,
        right: 'auto',
        '--notification-room': `${Math.max(200, panelRoom ?? 0)}px`
      } as React.CSSProperties)
    : undefined;

  return (
    <div
      className={`order-notification-center ${placement}${mover.position ? ' is-moved' : ''}${mover.dragging ? ' is-dragging' : ''}`}
      style={centerStyle}
      ref={panelRef}
    >
      <button
        type="button"
        ref={triggerRef}
        {...mover.handlers}
        className={`order-notification-trigger ${unread.length ? 'has-unread' : ''}`}
        aria-label={`Notificações de pedidos${unread.length ? `, ${unread.length} novas` : ''}`}
        aria-expanded={open}
        aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown"
        title="Arraste para mover o ícone (ou use Shift + setas)"
        onClick={() => {
          if (mover.wasDragged()) return;
          if (open) setOpen(false);
          else openCenter();
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        </svg>
        {unread.length > 0 && <b>{unread.length > 99 ? '99+' : unread.length}</b>}
      </button>

      {!open && !mover.dragging && newestUnread && (
        <button type="button" className="order-notification-toast" onClick={openCenter}>
          <i className={`origin-${newestUnread.origin}`} aria-hidden="true" />
          <span>
            <small>Novo pedido · {originLabel[newestUnread.origin]}</small>
            <strong>{newestUnread.title}</strong>
            <em>{newestUnread.summary}</em>
          </span>
          <b>Ver</b>
        </button>
      )}

      {open && !mover.dragging && (
        <section className="order-notification-panel" role="dialog" aria-label="Central de notificações de pedidos">
          <header>
            <div>
              <span className="notification-live-dot" aria-hidden="true" />
              <span>
                <strong>Pedidos recebidos</strong>
                <small>
                  {alerts.length
                    ? `${alerts.length} registro${alerts.length === 1 ? '' : 's'} recente${alerts.length === 1 ? '' : 's'}`
                    : 'Nenhum pedido recebido'}
                </small>
              </span>
            </div>
            <button type="button" aria-label="Fechar notificações" onClick={() => setOpen(false)}>
              ×
            </button>
          </header>

          <div className="order-notification-controls">
            <label>
              <span>
                <strong>Volume do alerta</strong>
                <small>{Math.round(settings.volume * 100)}%</small>
              </span>
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(settings.volume * 100)}
                onChange={(event) =>
                  setSettings((current) => ({ ...current, volume: Number(event.target.value) / 100 }))
                }
              />
            </label>
            <label className="notification-toque">
              <span>
                <strong>Toque do pedido novo</strong>
              </span>
              <select
                value={settings.toque ?? 'padrao'}
                onChange={(event) => {
                  const toque = event.target.value;
                  setSettings((current) => ({ ...current, toque }));
                  // Toca na hora para a pessoa ouvir o que escolheu.
                  window.setTimeout(() => playNotification(true), 60);
                }}
              >
                {TOQUES.map((toque) => (
                  <option key={toque.id} value={toque.id}>
                    {toque.nome}
                  </option>
                ))}
              </select>
            </label>
            <div className="notification-control-actions">
              <button type="button" onClick={() => playNotification(true)}>
                <span aria-hidden="true">
                  <Icon name="play" />
                </span>{' '}
                Testar som
              </button>
              <button
                type="button"
                className={muted ? 'is-muted' : ''}
                onClick={() =>
                  setSettings((current) => ({ ...current, mutedUntil: muted ? 0 : Date.now() + 30 * 60_000 }))
                }
              >
                {muted ? `Retomar som (${mutedMinutes} min)` : 'Silenciar por 30 min'}
              </button>
            </div>
            <label className="notification-repeat">
              <span>
                <strong>Repetir até visualizar</strong>
                <small>A cada {settings.intervalo ?? 25} segundos</small>
              </span>
              <input
                type="checkbox"
                checked={settings.repeat}
                onChange={(event) => setSettings((current) => ({ ...current, repeat: event.target.checked }))}
              />
            </label>
            {settings.repeat && (
              <div className="notification-intervalo" role="radiogroup" aria-label="Repetir a cada">
                {INTERVALOS.map((segundos) => (
                  <button
                    key={segundos}
                    type="button"
                    role="radio"
                    aria-checked={(settings.intervalo ?? 25) === segundos}
                    onClick={() => setSettings((current) => ({ ...current, intervalo: segundos }))}
                  >
                    {segundos}s
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="order-notification-list">
            {alerts.map((alert) => (
              <article key={alert.id} className={`notification-order origin-${alert.origin}`}>
                <i aria-hidden="true" />
                <div>
                  <span>
                    <b>{originLabel[alert.origin]}</b>
                    <time>{notificationTime(alert.createdAt)}</time>
                  </span>
                  <strong>{alert.title}</strong>
                  <p>{alert.summary}</p>
                </div>
              </article>
            ))}
            {!alerts.length && (
              <div className="notification-empty ui-empty is-compact">
                <span aria-hidden="true">✓</span>
                <strong>Tudo acompanhado</strong>
                <p>Os novos pedidos do site, WhatsApp e PDV aparecerão aqui.</p>
              </div>
            )}
          </div>

          <footer>
            {mover.position && (
              <button type="button" onClick={mover.reset}>
                Restaurar posição do ícone
              </button>
            )}
            {alerts.length > 0 && (
              <button type="button" onClick={() => setAlerts([])}>
                Limpar histórico
              </button>
            )}
            <button
              type="button"
              className="notification-open-orders"
              onClick={() => {
                markAllViewed();
                setOpen(false);
                onOpenOrders?.();
              }}
            >
              Abrir central de pedidos
            </button>
          </footer>
        </section>
      )}
    </div>
  );
}
