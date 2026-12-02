import { customerOrderNumber } from '../utils/avisos';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, type CourierView } from '../services/api/client';
import { whatsappLink } from '../utils/crm';
import { useCourierLocation, type SharingState } from '../hooks/useCourierLocation';
import './courier.css';

const SHARING_TEXT: Record<Exclude<SharingState, 'off'>, string> = {
  asking: 'Permita a localização para o cliente acompanhar a entrega no mapa.',
  on: 'Compartilhando sua localização com o cliente enquanto você está em rota. Deixe esta página aberta.',
  denied:
    'A localização está bloqueada no navegador. Libere nas configurações do site para o cliente acompanhar a entrega.',
  unavailable: 'Não foi possível pegar sua localização agora. A entrega segue normal.'
};

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function addressOf(order: CourierView['orders'][number]) {
  if (order.address)
    return `${order.address.street}, ${order.address.number}${order.address.complement ? ` (${order.address.complement})` : ''} · ${order.address.neighborhood} · ${order.address.city}/${order.address.state}`;
  return order.addressText || 'Endereço não informado';
}

/** Rota no Google Maps: pelo ponto do mapa quando existe, senão pelo endereço. */
function routeLink(order: CourierView['orders'][number]) {
  const destination =
    order.address?.latitude && order.address.longitude
      ? `${order.address.latitude},${order.address.longitude}`
      : addressOf(order);
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

/** O que o entregador cobra na porta. */
function charge(order: CourierView['orders'][number]) {
  if (order.paid) return { text: 'Já pago', tone: 'ok' };
  if (order.totalPending) return { text: 'Valor a confirmar com a loja', tone: 'warn' };
  if (order.payment === 'cash')
    return {
      text: `Cobrar ${money(order.total)} em dinheiro${order.changeFor ? ` · levar troco para ${money(order.changeFor)} (${money(order.changeFor - order.total)})` : ''}`,
      tone: 'warn'
    };
  if (order.payment === 'card')
    return { text: `Cobrar ${money(order.total)} no cartão (levar a maquininha)`, tone: 'warn' };
  return { text: `Pix ${money(order.total)}: confirme com a loja se já foi pago`, tone: 'warn' };
}

/** Página do entregador, aberta pelo link pessoal: entregas dele, rota e "Entreguei". */
export function CourierPage() {
  const { token = '' } = useParams();
  const [view, setView] = useState<CourierView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(
    () =>
      api
        .publicCourier(token)
        .then((data) => {
          setView(data);
          setError('');
        })
        .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar.')),
    [token]
  );
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 20_000);
    return () => window.clearInterval(timer);
  }, [load]);

  // Com pedido em rota, a posição vai para o servidor (só a última; apagada quando não há mais nada em rota).
  const sharing = useCourierLocation(token, Boolean(view?.orders.some((order) => order.status === 'delivery')));

  const act = async (orderId: string, action: 'picked' | 'delivered') => {
    setBusy(orderId);
    try {
      await api.courierAction(token, orderId, action);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível atualizar.');
      await load();
    } finally {
      setBusy('');
    }
  };

  if (!view)
    return (
      <main className="courier-page courier-state">
        {error ? (
          <>
            <strong>Link indisponível</strong>
            <p>{error}</p>
          </>
        ) : (
          <strong className="ui-loading">Carregando suas entregas…</strong>
        )}
      </main>
    );

  return (
    <main className="courier-page">
      <header className="courier-header">
        <small>{view.business.name}</small>
        <h1>Olá, {view.courier.name.split(' ')[0]}</h1>
        <p>
          {view.orders.length
            ? `${view.orders.length} ${view.orders.length === 1 ? 'entrega' : 'entregas'} com você`
            : 'Nenhuma entrega com você agora'}{' '}
          · {view.deliveredToday} {view.deliveredToday === 1 ? 'entregue' : 'entregues'} hoje
          {view.courier.paymentPerDelivery ? ` (${money(view.deliveredToday * view.courier.paymentPerDelivery)})` : ''}
        </p>
      </header>
      {error && (
        <p className="courier-error" role="alert">
          {error}
        </p>
      )}
      {sharing !== 'off' && (
        <p className={`courier-sharing is-${sharing}`} role="status">
          {SHARING_TEXT[sharing]}
        </p>
      )}
      {view.orders.map((order) => {
        const chargeInfo = charge(order);
        const whatsapp = whatsappLink(
          order.customerPhone,
          `Olá, ${order.customerName.split(' ')[0]}! Sou o entregador do ${view.business.name} com o seu pedido #${customerOrderNumber(order)}.`
        );
        return (
          <article key={order.id} className={`courier-order is-${order.status}`}>
            <header>
              <strong>Pedido #{order.orderNumber}</strong>
              <em>
                {order.status === 'delivery' ? 'Em rota' : order.status === 'ready' ? 'Pronto na loja' : 'Na loja'}
              </em>
            </header>
            <h2>{order.customerName}</h2>
            <p className="courier-address">{addressOf(order)}</p>
            <div className="courier-links">
              <a href={routeLink(order)} target="_blank" rel="noreferrer">
                Abrir rota
              </a>
              {order.customerPhone && <a href={`tel:${order.customerPhone.replace(/\D/g, '')}`}>Ligar</a>}
              {whatsapp && (
                <a href={whatsapp} target="_blank" rel="noreferrer">
                  WhatsApp
                </a>
              )}
            </div>
            <p className={`courier-charge is-${chargeInfo.tone}`}>{chargeInfo.text}</p>
            <small>
              {order.itemCount} {order.itemCount === 1 ? 'item' : 'itens'}
              {order.note ? ` · Obs.: ${order.note}` : ''}
            </small>
            {order.status === 'preparing' || order.status === 'ready' ? (
              <button
                type="button"
                className="courier-action"
                disabled={busy === order.id}
                onClick={() => void act(order.id, 'picked')}
              >
                {busy === order.id ? 'Atualizando…' : 'Peguei · saí para entrega'}
              </button>
            ) : (
              <button
                type="button"
                className="courier-action is-done"
                disabled={busy === order.id}
                onClick={() => void act(order.id, 'delivered')}
              >
                {busy === order.id ? 'Atualizando…' : 'Entreguei'}
              </button>
            )}
          </article>
        );
      })}
      <p className="courier-footnote">A página atualiza sozinha. Guarde este link: ele é só seu.</p>
    </main>
  );
}
