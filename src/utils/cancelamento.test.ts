import { describe, expect, it } from 'vitest';
import { CANCEL_REASONS, cancelMessage, cancelReasonLabel, isCancelReason } from './cancelamento';

describe('mensagens de cancelamento', () => {
  it('preenche o primeiro nome, o número do pedido e a loja', () => {
    expect(cancelMessage('out_of_stock', { customer: 'Ana Souza', orderNumber: 2051, store: 'Burger Demo' })).toBe(
      'Olá, Ana! Infelizmente um dos itens do seu pedido #2051 acabou e precisamos cancelar o pedido. Pedimos desculpas! Se quiser, responda esta mensagem que passamos outras opções. — Burger Demo'
    );
  });

  it('sem nome, cumprimenta sem vírgula sobrando', () => {
    expect(cancelMessage('customer_gave_up', { customer: '  ', orderNumber: 7, store: 'Loja' })).toMatch(
      /^Olá! Seu pedido #7 foi cancelado/
    );
  });

  it('todo motivo tem mensagem sem marcador sobrando', () => {
    for (const reason of CANCEL_REASONS) {
      expect(cancelMessage(reason.id, { customer: 'Bia', orderNumber: 1, store: 'Loja' })).not.toMatch(/[{}]/);
    }
  });

  it('reconhece os motivos válidos', () => {
    expect(isCancelReason('duplicate')).toBe(true);
    expect(isCancelReason('qualquer')).toBe(false);
    expect(cancelReasonLabel('payment_not_confirmed')).toBe('Pagamento não confirmado');
  });
});
