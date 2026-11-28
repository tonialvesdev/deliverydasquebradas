import { describe, expect, it } from 'vitest';
import type { Customer, MetaLead, StorefrontOrder, StoredLead, WhatsAppMessage } from '../../src/types';
import { crmCustomers, crmLeads, customerHistory, whatsappSuggestions } from './crm';

const hoje = new Date('2026-10-23T12:00:00Z');
const diasAtras = (dias: number) => new Date(hoje.getTime() - dias * 86_400_000).toISOString();

const pedido = (telefone: string, dias: number, parcial: Partial<StorefrontOrder> = {}): StorefrontOrder => ({
  id: Math.random().toString(36),
  publicToken: 't',
  businessId: 'b',
  orderNumber: 2000 + dias,
  customerName: 'X',
  customerPhone: telefone,
  fulfillment: 'delivery',
  items: [{ productId: 'p', name: 'Pizza', quantity: 2, unitPrice: 40, total: 80 }],
  subtotal: 80,
  deliveryFee: 0,
  total: 80,
  payment: 'pix',
  status: 'finished',
  createdAt: diasAtras(dias),
  updatedAt: '',
  ...parcial
});
const cliente = (id: string, telefone: string, parcial: Partial<Customer> = {}): Customer => ({
  id,
  businessId: 'b',
  name: id,
  phone: telefone,
  totalOrders: 1,
  totalSpent: 80,
  averageTicket: 80,
  lastOrderAt: '',
  createdAt: '',
  ...parcial
});

describe('clientes do CRM', () => {
  it('calcula a etapa pelos pedidos de cada telefone, ignorando cancelados', () => {
    const lista = crmCustomers(
      [
        cliente('ana', '(21) 98888-0001', { totalOrders: 2, tags: ['VIP'] }),
        cliente('bia', '21988880002'),
        cliente('caio', '21988880003'),
        cliente('importado', '21988880004', { lastOrderAt: diasAtras(90) }),
        cliente('sem-pedido', '21988880005', { totalOrders: 0 })
      ],
      [
        pedido('21988880001', 20),
        pedido('21 98888-0001', 3),
        pedido('21988880002', 40),
        pedido('21988880003', 5),
        pedido('21988880003', 1, { status: 'cancelled' })
      ],
      hoje
    );
    const etapa = Object.fromEntries(lista.map((item) => [item.id, item.stage]));
    expect(etapa).toEqual({ ana: 'recurring', bia: 'at_risk', caio: 'first', importado: 'inactive' });
    expect(lista[0].id).toBe('ana');
    expect(lista.find((item) => item.id === 'ana')).toMatchObject({ tags: ['VIP'], daysSinceLast: 3 });
  });

  it('guarda as plataformas por onde o cliente pediu', () => {
    const [ana] = crmCustomers(
      [cliente('ana', '21988880001', { totalOrders: 3 })],
      [
        pedido('21988880001', 9, { source: 'site', socialOrigin: 'instagram', socialAd: true }),
        pedido('21988880001', 6, { source: 'pdv', marketplace: '99food' }),
        pedido('21988880001', 2, { source: 'whatsapp' }),
        pedido('21988880001', 1, { source: 'site', socialOrigin: 'facebook', status: 'cancelled' })
      ],
      hoje
    );
    expect(ana.channels).toEqual(['instagram', 'whatsapp', '99food']);
    const { orders } = customerHistory(cliente('ana', '21988880001'), [
      pedido('21988880001', 9, { source: 'site', socialOrigin: 'instagram', socialAd: true })
    ]);
    expect(orders[0]).toMatchObject({ source: 'site', channel: 'instagram', fromAd: true });
  });

  it('monta o histórico e o último endereço', () => {
    const { orders, lastAddress } = customerHistory(cliente('ana', '21988880001'), [
      pedido('21988880001', 10, {
        address: {
          cep: '01310100',
          street: 'Av. Paulista',
          number: '1000',
          complement: 'ap 5',
          neighborhood: 'Bela Vista',
          city: 'São Paulo',
          state: 'SP'
        }
      }),
      pedido('21988880001', 2, { fulfillment: 'pickup', status: 'cancelled' }),
      pedido('21999999999', 1)
    ]);
    expect(orders.map((order) => order.status)).toEqual(['cancelled', 'finished']);
    expect(orders[1].items).toBe('2x Pizza');
    expect(lastAddress).toBe('Av. Paulista, 1000 (ap 5) · Bela Vista · São Paulo/SP');
  });
});

describe('funil de vendas', () => {
  const lead = (
    id: string,
    telefone: string,
    dias: number,
    status: StoredLead['status'] = 'contacted'
  ): StoredLead => ({
    id,
    businessId: 'b',
    source: 'manual',
    name: id,
    phone: telefone,
    email: '',
    status,
    notes: '',
    createdAt: diasAtras(dias),
    updatedAt: diasAtras(dias)
  });
  const meta: MetaLead = {
    id: 'm1',
    businessId: 'b',
    providerId: 'p',
    pageId: 'pg',
    fields: { full_name: 'Lead Meta', phone_number: '+55 21 97777-0009' },
    status: 'new',
    createdAt: diasAtras(4),
    receivedAt: diasAtras(4)
  };

  it('marca como ganho quem pediu depois de entrar no funil (menos os perdidos)', () => {
    const leads = crmLeads(
      [
        lead('pediu', '21988881111', 5),
        lead('pediu-antes', '21988882222', 5),
        lead('perdido', '21988883333', 5, 'lost')
      ],
      [meta],
      [
        pedido('21988881111', 2),
        pedido('21988882222', 9),
        pedido('21988883333', 1),
        pedido('5521977770009', 1, { orderNumber: 3001 })
      ]
    );
    const porId = Object.fromEntries(leads.map((item) => [item.id, item]));
    expect(porId.pediu).toMatchObject({ status: 'won', wonOrderNumber: 2002 });
    expect(porId['pediu-antes'].status).toBe('contacted');
    expect(porId.perdido.status).toBe('lost');
    expect(porId['meta:m1']).toMatchObject({ source: 'meta', name: 'Lead Meta', status: 'won', wonOrderNumber: 3001 });
  });

  it('sugere conversas recentes do WhatsApp de quem não é cliente nem lead', () => {
    const mensagem = (
      de: string,
      dias: number,
      texto: string,
      direcao: WhatsAppMessage['direction'] = 'incoming'
    ): WhatsAppMessage => ({
      id: Math.random().toString(36),
      businessId: 'b',
      providerId: '',
      direction: direcao,
      from: de,
      to: 'loja',
      text: texto,
      status: 'received',
      createdAt: diasAtras(dias)
    });
    const sugestoes = whatsappSuggestions(
      [
        mensagem('5521911110000', 2, 'Vocês entregam no Centro?'),
        mensagem('5521911110000', 1, 'Qual o valor da pizza grande?'),
        mensagem('5521988880001', 1, 'Oi'),
        mensagem('5521922220000', 10, 'Mensagem antiga'),
        mensagem('loja', 1, 'resposta', 'outgoing')
      ],
      [cliente('ana', '(21) 98888-0001')],
      [],
      hoje
    );
    expect(sugestoes).toEqual([
      { phone: '5521911110000', name: '', lastMessageAt: diasAtras(1), preview: 'Qual o valor da pizza grande?' }
    ]);

    // Conversa pessoal, áudio e link ficam de fora; números ignorados não voltam.
    const filtradas = whatsappSuggestions(
      [
        mensagem('5521933330000', 1, 'Áudio enviado pelo cliente'),
        mensagem('5521933330001', 1, 'https://youtube.com/shorts/abc'),
        mensagem('5521933330002', 1, 'TmJ ate amanha'),
        mensagem('5521933330003', 1, 'como ta seu sistema de entregador?'),
        mensagem('5521933330004', 1, 'Boa noite, vocês estão abertos? Qual o cardápio?'),
        mensagem('5521933330005', 1, 'Quanto custa a marmita?')
      ],
      [],
      [],
      hoje,
      7,
      ['(21) 93333-0005']
    );
    expect(filtradas.map((item) => item.phone)).toEqual(['5521933330004']);
  });
});
