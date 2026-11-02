import { countdownText, orderFulfillment, preparationMinutes } from './orders';
import type { PdvOrder, PrepTimes } from './types';

/** Contagem regressiva do prazo de preparo (vira "Atrasado" depois do limite). */
export function PreparationTimer({ order, prepTimes, now }: { order: PdvOrder; prepTimes: PrepTimes; now: number }) {
  const fulfillment = orderFulfillment(order);
  const isDelivery = fulfillment === 'delivery';
  const deadline = order.prepDeadlineAt ?? now + preparationMinutes(order, prepTimes) * 60_000;
  const overdue = deadline <= now;
  const serviceLabel = isDelivery ? 'Delivery' : fulfillment === 'table' ? 'Balcão · Mesa' : 'Balcão';
  return (
    <div
      className={`pdv-preparation-timer ${isDelivery ? 'is-delivery' : 'is-counter'}${overdue ? ' is-overdue' : ''}`}
      role="timer"
      aria-live="off"
    >
      <span>
        <i aria-hidden="true" />
        {serviceLabel}
      </span>
      <strong>
        {overdue ? 'Atrasado ' : ''}
        {countdownText(deadline, now)}
      </strong>
    </div>
  );
}
