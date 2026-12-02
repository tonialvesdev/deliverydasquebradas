import { describe, expect, it } from 'vitest';
import type { Coupon } from '../types';
import { defaultNotices, noticesOnByDefault, renderNotice, reviewPhrase, sanitizeNotices } from './avisos';
import { couponProblem } from './coupons';
import { accepts, paymentsSentence, sanitizePaymentMethods } from './formasPagamento';
import { itemsOfSector, sanitizeSectors, sectorsInOrder } from './setoresImpressao';

describe('formas de pagamento da loja', () => {
  it('sem nada salvo aceita as três; ao menos uma fica marcada', () => {
    expect(accepts(undefined, 'pix')).toBe(true);
    expect(sanitizePaymentMethods({ pix: false, card: false, cash: false })).toMatchObject({
      pix: true,
      card: true,
      cash: true
    });
    const so = sanitizePaymentMethods({ pix: false, card: true, cash: true, note: '  Visa e  Master ' });
    expect(accepts({ paymentMethods: so }, 'pix')).toBe(false);
    expect(paymentsSentence({ paymentMethods: so })).toBe('cartão e dinheiro (Visa e Master)');
    expect(paymentsSentence(undefined)).toBe('Pix (na entrega ou na retirada), cartão e dinheiro');
    expect(paymentsSentence(undefined, true)).toBe('Pix, cartão e dinheiro');
  });
});

describe('avisos ao cliente', () => {
  it('pede a avaliação no "Pedido entregue" e some a linha quando não há link', () => {
    const finished = defaultNotices().steps.finished.text;
    const values = {
      cliente: 'Ana',
      pedido: '12',
      loja: 'Bella',
      link: '',
      total: '',
      motivo: '',
      entregador: '',
      previsao: '',
      resumo: '',
      conclusao: 'Pedido entregue',
      avaliacao: reviewPhrase('https://x/pedido/status/t')
    };
    expect(renderNotice(finished, values)).toContain(
      'Conta pra gente como foi, leva 10 segundos: https://x/pedido/status/t'
    );
    expect(renderNotice(finished, { ...values, avaliacao: '' })).not.toMatch(/\n{3,}/);
  });

  it('texto padrão antigo do "Pedido entregue" ganha o novo com a avaliação', () => {
    const antigo = '{conclusao}! ✅ Pedido #{pedido}. Obrigado pela preferência, {cliente}! Até a próxima. {loja}';
    const salvo = sanitizeNotices({ steps: { finished: { enabled: true, text: antigo } } });
    expect(salvo.steps.finished.text).toContain('{avaliacao}');
    expect(salvo.steps.finished.text).toContain('bom apetite! 😋');
  });

  it('pedido entregue: "Pedido entregue! … bom apetite" com emojis; texto da loja fica como está', () => {
    const anterior =
      '{conclusao}! ✅ Pedido #{pedido}. Obrigado pela preferência, {cliente}!\n\n{avaliacao}\n\nAté a próxima. {loja}';
    const novo = sanitizeNotices({ steps: { finished: { enabled: true, text: anterior } } }).steps.finished.text;
    expect(
      renderNotice(novo, {
        conclusao: 'Pedido entregue',
        pedido: '12',
        cliente: 'Ana',
        avaliacao: '',
        loja: 'Bella'
      } as Parameters<typeof renderNotice>[1])
    ).toBe(
      'Pedido entregue! ✅ Pedido #12. Agradecemos a preferência, Ana, e bom apetite! 😋🍽️\n\nAté a próxima! 💚 Bella'
    );
    const proprio = 'Chegou! Valeu, {cliente}!';
    expect(sanitizeNotices({ steps: { finished: { enabled: true, text: proprio } } }).steps.finished.text).toBe(
      proprio
    );
  });

  it('só lojas novas começam com os avisos ligados', () => {
    expect(noticesOnByDefault('2026-11-24T10:00:00.000Z')).toBe(true);
    expect(noticesOnByDefault('2026-10-01T10:00:00.000Z')).toBe(false);
    expect(noticesOnByDefault(undefined)).toBe(false);
  });
});

describe('cupom de primeira compra', () => {
  const cupom = {
    code: 'BEMVINDO',
    kind: 'percent',
    value: 10,
    minimumOrder: 0,
    onePerCustomer: false,
    firstOrderOnly: true,
    active: true
  } as Coupon;
  const contexto = { subtotal: 50, fulfillment: 'delivery' as const, now: new Date(), uses: 3, customerUses: 0 };

  it('vale para quem nunca pediu e é recusado para quem já pediu', () => {
    expect(couponProblem(cupom, { ...contexto, customerOrders: 0 })).toBeNull();
    expect(couponProblem(cupom, { ...contexto, customerOrders: 1 })).toMatch(/primeira compra/);
  });
});

describe('comanda por setor', () => {
  const setores = sanitizeSectors([
    { name: 'Cozinha', categories: ['Pizzas'] },
    { name: 'Bar', categories: ['Bebidas'] },
    { name: '', categories: [] }
  ]);
  const categorias = new Map([
    ['pizza', 'Pizzas'],
    ['coca', 'Bebidas'],
    ['sobremesa', 'Doces']
  ]);
  const item = (productId: string) => ({ productId, name: productId, quantity: 1, unitPrice: 1, total: 1 });

  it('separa os itens por setor; categoria sem setor vai para o primeiro', () => {
    expect(setores.map((setor) => setor.name)).toEqual(['Cozinha', 'Bar']);
    const itens = [item('pizza'), item('coca'), item('sobremesa')];
    expect(sectorsInOrder(itens, setores, categorias).map((setor) => setor.name)).toEqual(['Cozinha', 'Bar']);
    expect(itemsOfSector(itens, setores[0].id, setores, categorias).map((i) => i.productId)).toEqual([
      'pizza',
      'sobremesa'
    ]);
    expect(itemsOfSector(itens, setores[1].id, setores, categorias).map((i) => i.productId)).toEqual(['coca']);
    // Pedido só de bebida: só o bar recebe.
    expect(sectorsInOrder([item('coca')], setores, categorias).map((setor) => setor.name)).toEqual(['Bar']);
  });
});
