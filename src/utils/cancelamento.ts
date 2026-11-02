/**
 * Cancelamento de pedidos: motivos prontos e a mensagem que o cliente recebe no
 * WhatsApp. Marcadores: {cliente} (primeiro nome), {pedido} (número) e {loja}.
 */

export type CancelReasonId =
  | 'customer_gave_up'
  | 'out_of_stock'
  | 'out_of_area'
  | 'store_busy'
  | 'payment_not_confirmed'
  | 'duplicate'
  | 'other';

export const CANCEL_REASONS: { id: CancelReasonId; label: string; template: string }[] = [
  {
    id: 'customer_gave_up',
    label: 'Cliente desistiu',
    template:
      'Olá, {cliente}! Seu pedido #{pedido} foi cancelado, como você pediu. Quando quiser, é só pedir de novo. Até a próxima! — {loja}'
  },
  {
    id: 'out_of_stock',
    label: 'Produto em falta',
    template:
      'Olá, {cliente}! Infelizmente um dos itens do seu pedido #{pedido} acabou e precisamos cancelar o pedido. Pedimos desculpas! Se quiser, responda esta mensagem que passamos outras opções. — {loja}'
  },
  {
    id: 'out_of_area',
    label: 'Endereço fora da área de entrega',
    template:
      'Olá, {cliente}! Infelizmente ainda não entregamos no seu endereço, por isso o pedido #{pedido} foi cancelado. Se puder retirar no balcão, é só nos chamar por aqui. — {loja}'
  },
  {
    id: 'store_busy',
    label: 'Loja sem condições de atender agora',
    template:
      'Olá, {cliente}! No momento não conseguimos preparar o seu pedido #{pedido} e precisamos cancelá-lo. Pedimos desculpas pelo transtorno e esperamos te atender em breve. — {loja}'
  },
  {
    id: 'payment_not_confirmed',
    label: 'Pagamento não confirmado',
    template:
      'Olá, {cliente}! Não conseguimos confirmar o pagamento do pedido #{pedido}, por isso ele foi cancelado. Se você já pagou, responda esta mensagem com o comprovante que resolvemos na hora. — {loja}'
  },
  {
    id: 'duplicate',
    label: 'Pedido duplicado',
    template:
      'Olá, {cliente}! Recebemos o seu pedido duas vezes, então cancelamos a cópia #{pedido}. O outro pedido segue normalmente. — {loja}'
  },
  {
    id: 'other',
    label: 'Outro motivo',
    template: 'Olá, {cliente}! Precisamos cancelar o seu pedido #{pedido}. Pedimos desculpas pelo transtorno. — {loja}'
  }
];

export const isCancelReason = (value: unknown): value is CancelReasonId =>
  CANCEL_REASONS.some((reason) => reason.id === value);

export const cancelReasonLabel = (id: CancelReasonId | undefined) =>
  CANCEL_REASONS.find((reason) => reason.id === id)?.label ?? 'Cancelado';

/** Mensagem pronta do motivo, já com o nome do cliente, o número do pedido e a loja. */
export function cancelMessage(id: CancelReasonId, values: { customer: string; orderNumber: number; store: string }) {
  const template =
    CANCEL_REASONS.find((reason) => reason.id === id)?.template ?? CANCEL_REASONS[CANCEL_REASONS.length - 1].template;
  const firstName = values.customer.trim().split(/\s+/)[0] || '';
  return template
    .replace('Olá, {cliente}!', firstName ? `Olá, ${firstName}!` : 'Olá!')
    .replaceAll('{cliente}', firstName)
    .replaceAll('{pedido}', String(values.orderNumber))
    .replaceAll('{loja}', values.store.trim() || 'Equipe');
}
