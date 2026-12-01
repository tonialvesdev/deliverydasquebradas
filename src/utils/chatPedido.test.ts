import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../types';
import { respostasProntas, resumoDasConversas, textoDaMensagem, type MensagemChat } from './chatPedido';

const agora = Date.parse('2026-12-01T20:00:00Z');
const pedido = (id: string, extra: Partial<StorefrontOrder> = {}) =>
  ({
    id,
    orderNumber: Number(id.slice(1)),
    customerName: `Cliente ${id}`,
    status: 'preparing',
    createdAt: '2026-12-01T19:00:00Z',
    ...extra
  }) as StorefrontOrder;
const msg = (orderId: string, from: MensagemChat['from'], createdAt: string, readAt?: string): MensagemChat => ({
  id: `${orderId}-${createdAt}`,
  businessId: 'b',
  orderId,
  from,
  text: `oi de ${from}`,
  createdAt,
  ...(readAt ? { readAt } : {})
});

describe('texto da mensagem', () => {
  it('limpa espaços, linhas demais e limita o tamanho', () => {
    expect(textoDaMensagem('  oi   tudo bem?  ')).toBe('oi tudo bem?');
    expect(textoDaMensagem('a\r\n\n\n\nb')).toBe('a\n\nb');
    expect(textoDaMensagem('x'.repeat(700))).toHaveLength(600);
    expect(textoDaMensagem(42)).toBe('');
    expect(textoDaMensagem('   ')).toBe('');
  });
});

describe('conversas do painel', () => {
  it('mostra pedidos com mensagem e os em andamento; não lidas do cliente primeiro', () => {
    const pedidos = [
      pedido('p1'),
      pedido('p2'),
      pedido('p3', { status: 'finished', createdAt: '2026-11-30T10:00:00Z' }),
      pedido('p4', { status: 'finished', createdAt: '2026-11-30T10:00:00Z' })
    ];
    const mensagens = [
      msg('p1', 'cliente', '2026-12-01T19:10:00Z', '2026-12-01T19:11:00Z'),
      msg('p1', 'loja', '2026-12-01T19:12:00Z'),
      msg('p3', 'cliente', '2026-11-30T10:05:00Z')
    ];
    const conversas = resumoDasConversas(pedidos, mensagens, agora);
    expect(conversas.map((item) => [item.orderId, item.naoLidas])).toEqual([
      ['p3', 1],
      ['p1', 0],
      ['p2', 0]
    ]);
    expect(conversas[1].ultima).toMatchObject({ from: 'loja' });
    expect(conversas.find((item) => item.orderId === 'p4')).toBeUndefined();
  });
});

describe('respostas prontas', () => {
  it('cumprimentam pelo primeiro nome e acompanham a etapa do pedido', () => {
    const respostas = respostasProntas('Leandro Fernandes da Silva', 'delivery');
    expect(respostas[0]).toBe('Olá, Leandro! Obrigado pelo contato, estou verificando e já te respondo.');
    expect(respostas).toContain('Olá, Leandro! Seu pedido já saiu e está a caminho.');
    expect(respostas.at(-1)).toBe('Posso ajudar em mais alguma coisa?');
  });

  it('sem nome de verdade, usam uma saudação neutra; cancelado não ganha resposta de etapa', () => {
    expect(respostasProntas('Cliente iFood', 'preparing')[0]).toMatch(/^Olá! /);
    expect(respostasProntas('', 'cancelled')).toHaveLength(2);
  });
});
