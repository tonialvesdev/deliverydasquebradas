import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../services/api/client';
import type { Courier } from '../../types';
import { Icon } from '../Icon';
import type { PdvOrder } from './types';

/**
 * Capacete na comanda de entrega: escolhe o entregador do pedido. Ao escolher, o entregador recebe os dados da
 * entrega no WhatsApp dele (cliente, endereço com mapa, itens e o que cobrar) e o cliente fica sabendo quem leva.
 */
export function CapaceteEntregador({
  order,
  couriers,
  onOpenList
}: {
  order: PdvOrder;
  couriers: Courier[] | null;
  /** Abriu a lista: busca os entregadores de novo (cadastro recém-feito). */
  onOpenList: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** Lista por cima da tela (a coluna do PDV é estreita e cortaria a lista). */
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  /** Lugar da lista junto do capacete (embaixo; sem espaço, em cima). Fora da tela: null. */
  const measure = () => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect || rect.bottom < 0 || rect.top > window.innerHeight) return null;
    const width = 248;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const below = window.innerHeight - rect.bottom > 300;
    return { top: below ? rect.bottom + 6 : Math.max(8, rect.top - 306), left };
  };
  const openMenu = () => {
    const next = measure();
    if (!next) return;
    setPlace(next);
    setOpen(true);
    setFeedback(null);
    onOpenList();
  };
  const first = order.courierName?.trim().split(/\s+/)[0];

  // Clique fora ou Esc fecha a lista.
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!boxRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    // Rolar o quadro ou mudar o tamanho da janela: a lista acompanha o capacete (e fecha se ele sair da tela).
    const follow = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      const next = measure();
      if (next) setPlace(next);
      else setOpen(false);
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [open]);

  const choose = async (courierId: string, resend = false) => {
    if (!order.storefrontOrderId) return;
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await api.assignCourier(order.storefrontOrderId, courierId, resend);
      const name = couriers?.find((courier) => courier.id === courierId)?.name ?? '';
      const notice = saved.courierNotice;
      setFeedback(
        !courierId
          ? { ok: true, text: 'Entregador removido.' }
          : !notice
            ? { ok: true, text: `${name} continua com esta entrega.` }
            : notice.status === 'sent'
              ? { ok: true, text: `${name} recebeu a entrega no WhatsApp.` }
              : { ok: false, text: notice.message }
      );
      if (!notice || notice.status === 'sent') window.setTimeout(() => setOpen(false), 1400);
    } catch (error) {
      setFeedback({ ok: false, text: error instanceof Error ? error.message : 'Não foi possível salvar.' });
    } finally {
      setSaving(false);
    }
  };

  // Entregador pausado continua na lista se já estiver neste pedido.
  const options = (couriers ?? []).filter((courier) => courier.active || courier.id === order.courierId);

  return (
    <div
      className="pdv-helmet"
      ref={boxRef}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className={`pdv-helmet-button${order.courierId ? ' is-assigned' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={order.courierName ? `Entregador: ${order.courierName}. Trocar` : 'Escolher o entregador'}
        title={order.courierName ? `Entregador: ${order.courierName}` : 'Escolher o entregador'}
        onClick={() => (open ? setOpen(false) : openMenu())}
      >
        <Icon name="helmet" />
        <span>{first ?? 'Entregador'}</span>
      </button>
      {open &&
        place &&
        createPortal(
          <div
            className="pdv-helmet-menu"
            role="menu"
            aria-label="Entregador do pedido"
            ref={menuRef}
            style={{ top: place.top, left: place.left }}
            // Pela "porta" (portal) o clique ainda subiria até a comanda e abriria o pedido.
            onClick={(event) => event.stopPropagation()}
          >
            <strong>Quem leva este pedido?</strong>
            {couriers === null ? (
              <small>Carregando…</small>
            ) : !options.length ? (
              <small>Cadastre os entregadores em “Entregadores”, no menu.</small>
            ) : (
              options.map((courier) => (
                <button
                  key={courier.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={courier.id === order.courierId}
                  disabled={saving}
                  className={courier.id === order.courierId ? 'is-current' : ''}
                  onClick={() => void choose(courier.id)}
                >
                  <Icon name="helmet" />
                  <span>{courier.name}</span>
                  {!courier.phone.replace(/\D/g, '') && <small>sem WhatsApp</small>}
                </button>
              ))
            )}
            {order.courierId && (
              <div className="pdv-helmet-extra">
                <button type="button" disabled={saving} onClick={() => void choose(order.courierId!, true)}>
                  Mandar a entrega de novo
                </button>
                <button type="button" disabled={saving} onClick={() => void choose('')}>
                  Tirar o entregador
                </button>
              </div>
            )}
            {saving && <small>Enviando…</small>}
            {feedback && (
              <p className={`pdv-helmet-feedback${feedback.ok ? '' : ' is-error'}`} role="status">
                {feedback.text}
              </p>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
