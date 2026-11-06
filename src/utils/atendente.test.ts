import { describe, expect, it } from 'vitest';
import type { MenuProduct, StorefrontSettings, WhatsAppMessage } from '../types';
import { conversationFor, MAX_REPLIES_PER_HOUR, sanitizeAttendant, shouldReply, storeContext } from './atendente';

const agora = new Date('2026-10-25T18:00:00.000Z'); // 15:00 em São Paulo, domingo
const msg = (
  direction: WhatsAppMessage['direction'],
  text: string,
  minutosAtras: number,
  parcial: Partial<WhatsAppMessage> = {}
): WhatsAppMessage => ({
  id: Math.random().toString(),
  businessId: 'b',
  providerId: 'p',
  direction,
  text,
  status: 'sent',
  from: direction === 'incoming' ? '5511999990000' : 'business',
  to: direction === 'incoming' ? 'loja' : '5511999990000',
  createdAt: new Date(agora.getTime() - minutosAtras * 60_000).toISOString(),
  ...parcial
});
const ligado = { enabled: true, instructions: '' };

describe('atendente de IA', () => {
  it('monta o contexto com cardápio, horário e regras do dono', () => {
    const settings = {
      acceptingOrders: true,
      deliveryEnabled: true,
      pickupEnabled: true,
      defaultDeliveryFee: 7,
      minimumOrder: 30,
      estimatedDeliveryMinutes: 45,
      estimatedPickupMinutes: 20,
      pix: { enabled: true },
      openingHours: { enabled: true, week: Array.from({ length: 7 }, () => [{ start: '18:00', end: '23:00' }]) }
    } as unknown as StorefrontSettings;
    const produtos = [
      {
        id: '1',
        businessId: 'b',
        name: 'Pizza',
        description: 'Mussarela',
        category: 'Pizzas',
        price: 0,
        available: true,
        optionGroups: [
          {
            id: 'g',
            name: 'Tamanho',
            min: 1,
            max: 1,
            options: [
              { id: 'p', name: 'Pequena', price: 40 },
              { id: 'g', name: 'Grande', price: 60 }
            ]
          }
        ]
      },
      { id: '2', businessId: 'b', name: 'Escondido', description: '', category: 'Pizzas', price: 10, available: false }
    ] as MenuProduct[];
    const texto = storeContext({
      businessName: 'Pizza X',
      settings,
      products: produtos,
      menuUrl: 'https://x/pedido/p',
      instructions: 'Aceitamos VR.',
      now: agora
    });
    expect(texto).toContain('https://x/pedido/p');
    expect(texto).toContain('fechada');
    expect(texto).toContain('Pizza: a partir de R$');
    expect(texto).toContain('Tamanho (Escolha 1): Pequena +R$');
    expect(texto).not.toContain('Escondido');
    expect(texto).toContain('Pedido mínimo');
    expect(texto).toContain('Aceitamos VR.');
  });

  it('monta a conversa alternando cliente e loja, só deste contato', () => {
    const conversa = conversationFor(
      [
        msg('outgoing', 'Promoção!', 50, { bot: true }),
        msg('incoming', 'Oi', 40),
        msg('incoming', 'tem pizza?', 39),
        msg('outgoing', 'Temos sim!', 38, { bot: true }),
        msg('incoming', 'outro cliente', 30, { from: '5511888880000' }),
        msg('incoming', 'qual o preço?', 2),
        msg('incoming', 'ontem', 60 * 30)
      ],
      '5511999990000',
      agora
    );
    expect(conversa).toEqual([
      { role: 'user', content: 'Oi\ntem pizza?' },
      { role: 'assistant', content: 'Temos sim!' },
      { role: 'user', content: 'qual o preço?' }
    ]);
  });

  it('decide quando responder', () => {
    const contato = '5511999990000';
    expect(
      shouldReply({ settings: ligado, messages: [msg('incoming', 'Oi', 1)], contact: contato, now: agora })
    ).toEqual({ reply: true });
    expect(
      shouldReply({
        settings: { enabled: false, instructions: '' },
        messages: [msg('incoming', 'Oi', 1)],
        contact: contato,
        now: agora
      })
    ).toMatchObject({ reason: 'disabled' });
    // A equipe respondeu há 2 horas: a IA não se mete.
    expect(
      shouldReply({
        settings: ligado,
        messages: [msg('outgoing', 'Oi, aqui é a Ana', 120), msg('incoming', 'Oi', 1)],
        contact: contato,
        now: agora
      })
    ).toMatchObject({ reason: 'human' });
    expect(
      shouldReply({
        settings: ligado,
        messages: [msg('outgoing', 'Oi', 60 * 13), msg('incoming', 'Oi', 1)],
        contact: contato,
        now: agora
      })
    ).toEqual({ reply: true });
    expect(
      shouldReply({
        settings: ligado,
        messages: [msg('incoming', 'Oi', 1)],
        contact: contato,
        pausedUntil: new Date(agora.getTime() + 60_000).toISOString(),
        now: agora
      })
    ).toMatchObject({ reason: 'paused' });
    expect(
      shouldReply({
        settings: ligado,
        messages: [msg('incoming', 'Oi', 2), msg('outgoing', 'Olá!', 1, { bot: true })],
        contact: contato,
        now: agora
      })
    ).toMatchObject({ reason: 'answered' });
    const muitas = Array.from({ length: MAX_REPLIES_PER_HOUR }, (_, i) => msg('outgoing', 'r', 50 - i, { bot: true }));
    expect(
      shouldReply({ settings: ligado, messages: [...muitas, msg('incoming', 'Oi', 1)], contact: contato, now: agora })
    ).toMatchObject({ reason: 'limit' });
  });

  it('limpa as configurações', () => {
    expect(sanitizeAttendant({ enabled: 'sim', instructions: '  x  ' })).toEqual({
      enabled: false,
      instructions: 'x',
      takeOrders: false
    });
    expect(sanitizeAttendant(null)).toEqual({ enabled: false, instructions: '', takeOrders: false });
  });
});
