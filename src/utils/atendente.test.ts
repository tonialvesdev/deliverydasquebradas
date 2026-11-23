import { describe, expect, it } from 'vitest';
import type { MenuProduct, StorefrontSettings, WhatsAppMessage } from '../types';
import {
  conversationFor,
  conversationRobotStatus,
  MAX_REPLIES_PER_HOUR,
  sanitizeAttendant,
  shouldReply,
  storeContext
} from './atendente';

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

describe('situação do robô na conversa (painel ao lado do WhatsApp)', () => {
  const agora = new Date('2026-11-22T20:00:00.000Z');
  const msg = (direction: 'incoming' | 'outgoing', createdAt: string, bot = false) =>
    ({
      id: createdAt,
      businessId: 'b',
      direction,
      from: direction === 'incoming' ? '5521999990000' : 'loja',
      to: direction === 'outgoing' ? '5521999990000' : 'loja',
      text: 'oi',
      createdAt,
      bot
    }) as unknown as WhatsAppMessage;
  const base = { enabled: true, configured: true, contact: '5521999990000', now: agora };

  it('desligado ou sem a chave da IA: off', () => {
    expect(conversationRobotStatus({ ...base, enabled: false, messages: [] }).state).toBe('off');
    expect(conversationRobotStatus({ ...base, configured: false, messages: [] }).state).toBe('off');
  });

  it('pausado pela equipe até um horário', () => {
    const status = conversationRobotStatus({ ...base, pausedUntil: '2026-11-22T23:00:00.000Z', messages: [] });
    expect(status).toEqual({ state: 'paused', until: '2026-11-22T23:00:00.000Z' });
  });

  it('a equipe escreveu há pouco: o robô fica quieto por 12 horas', () => {
    const status = conversationRobotStatus({ ...base, messages: [msg('outgoing', '2026-11-22T19:00:00.000Z')] });
    expect(status.state).toBe('human');
    expect(status.until).toBe('2026-11-23T07:00:00.000Z');
  });

  it('mensagem do próprio robô não conta como a equipe: on', () => {
    const status = conversationRobotStatus({
      ...base,
      messages: [msg('incoming', '2026-11-22T19:00:00.000Z'), msg('outgoing', '2026-11-22T19:01:00.000Z', true)]
    });
    expect(status.state).toBe('on');
  });
});

describe('retomar o robô numa conversa que a equipe já atendeu', () => {
  const agora = new Date('2026-11-23T20:00:00.000Z');
  const msg = (direction: 'incoming' | 'outgoing', createdAt: string) =>
    ({
      id: createdAt,
      businessId: 'b',
      direction,
      from: direction === 'incoming' ? '5521999990000' : 'loja',
      to: direction === 'outgoing' ? '5521999990000' : 'loja',
      text: 'oi',
      createdAt
    }) as unknown as WhatsAppMessage;
  const mensagens = [
    msg('incoming', '2026-11-23T18:00:00.000Z'),
    msg('outgoing', '2026-11-23T18:05:00.000Z'),
    msg('incoming', '2026-11-23T19:59:00.000Z')
  ];
  const base = {
    settings: { enabled: true, instructions: '', takeOrders: false },
    messages: mensagens,
    contact: '5521999990000',
    now: agora
  };

  it('sem retomar, a mensagem da equipe segura o robô por 12 horas', () => {
    expect(shouldReply(base)).toEqual({ reply: false, reason: 'human' });
    expect(conversationRobotStatus({ ...base, enabled: true, configured: true }).state).toBe('human');
  });

  it('depois de "Retomar", o que a equipe escreveu antes não conta mais', () => {
    const resumedAt = '2026-11-23T19:00:00.000Z';
    expect(shouldReply({ ...base, resumedAt })).toEqual({ reply: true });
    expect(conversationRobotStatus({ ...base, enabled: true, configured: true, resumedAt }).state).toBe('on');
  });
});
