import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import type { Courier } from '../../types';
import { Icon } from '../Icon';
import { ChamarDaRede } from './ChamarDaRede';
import type { PdvOrder } from './types';
import { orderFulfillment } from './orders';
import { kmLabel, nearbyDeliveries } from '../../utils/rastreamento';
import { saoPauloDay } from '../../utils/orderStatus';

/** Escolha do entregador no detalhe de um pedido de entrega. */
export function CourierPicker({ order, orders = [] }: { order: PdvOrder; orders?: PdvOrder[] }) {
  // Pedidos de entrega ainda na loja perto deste: dá para mandar com o mesmo entregador.
  const withFulfillment = (item: PdvOrder) => ({ ...item, fulfillment: orderFulfillment(item) });
  const nearby = nearbyDeliveries(withFulfillment(order), orders.map(withFulfillment)).slice(0, 3);
  const [couriers, setCouriers] = useState<Courier[] | null>(null);
  const [selected, setSelected] = useState(order.courierId ?? '');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    let active = true;
    api
      .couriers()
      .then((value) => {
        if (active) setCouriers(value);
      })
      .catch(() => {
        if (active) setCouriers([]);
      });
    return () => {
      active = false;
    };
  }, []);

  // O pedido pode mudar por outro computador (feed em tempo real).
  useEffect(() => {
    setSelected(order.courierId ?? '');
  }, [order.courierId]);

  const choose = async (courierId: string) => {
    setSelected(courierId);
    setSaving(true);
    setFeedback('');
    try {
      const saved = await api.assignCourier(order.storefrontOrderId!, courierId);
      const notice = saved.courierNotice;
      const name = couriers?.find((courier) => courier.id === courierId)?.name ?? '';
      // O entregador recebe os dados da entrega no WhatsApp dele.
      setFeedback(
        !courierId
          ? 'Entregador removido.'
          : !notice
            ? 'Entregador definido.'
            : notice.status === 'sent'
              ? `${name} recebeu a entrega no WhatsApp.`
              : notice.message
      );
    } catch (error) {
      setSelected(order.courierId ?? '');
      setFeedback(error instanceof Error ? error.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  // Pausado ou de folga hoje não aparece, a não ser que já esteja neste pedido.
  const hoje = saoPauloDay(new Date());
  const options = (couriers ?? []).filter(
    (courier) => (courier.active && courier.dayOff !== hoje) || courier.id === selected
  );
  const deFolga = (couriers ?? []).filter((courier) => courier.active && courier.dayOff === hoje).length;

  return (
    <article className="pdv-courier-picker">
      <span className="pdv-detail-icon" aria-hidden="true">
        <Icon name="scooter" />
      </span>
      <div>
        <h2>Entregador</h2>
        {couriers === null ? (
          <small>Carregando…</small>
        ) : couriers.length === 0 ? (
          <small>Cadastre os entregadores em “Entregadores”, no menu.</small>
        ) : (
          <select
            value={selected}
            disabled={saving}
            onChange={(event) => void choose(event.target.value)}
            aria-label="Entregador do pedido"
          >
            <option value="">Sem entregador</option>
            {options.map((courier) => (
              <option key={courier.id} value={courier.id}>
                {courier.name}
              </option>
            ))}
            {selected && !options.some((courier) => courier.id === selected) && (
              <option value={selected}>{order.courierName ?? 'Entregador removido'}</option>
            )}
          </select>
        )}
        {deFolga > 0 && (
          <small className="pdv-courier-folga">
            {deFolga === 1 ? '1 entregador de folga hoje.' : `${deFolga} entregadores de folga hoje.`}
          </small>
        )}
        {feedback && <small role="status">{feedback}</small>}
        <ChamarDaRede order={order} />
        {nearby.length > 0 && (
          <small className="pdv-courier-nearby">
            Perto deste:{' '}
            {nearby
              .map(
                ({ order: other, km }) =>
                  `#${other.id} (${kmLabel(km)}${other.courierName ? `, com ${other.courierName.split(' ')[0]}` : ''})`
              )
              .join(', ')}
            . Dá para mandar juntos com o mesmo entregador.
          </small>
        )}
      </div>
    </article>
  );
}
