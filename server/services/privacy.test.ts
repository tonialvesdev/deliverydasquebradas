import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  AbandonedCheckout,
  Customer,
  MetaLead,
  Order,
  StorefrontOrder,
  StoredLead,
  WhatsAppMessage
} from '../../src/types';

const originalDataDir = process.env.MAISPEDIDO_DATA_DIR;
let pasta: string;
let fechar: (() => void) | undefined;

const LOJA = { id: 'b1', name: 'Burger da Ana', city: 'Niterói', state: 'RJ' };
const TELEFONE = '(21) 98888-1111';
const DIGITOS = '21988881111';
const NOME = 'Carla Mendes';
const ID_CLIENTE = `site-b1-${DIGITOS}`;

const pedido = (id: string, parcial: Partial<StorefrontOrder> = {}): StorefrontOrder => ({
  id,
  publicToken: `tok-${id}`,
  businessId: 'b1',
  orderNumber: Number(id),
  customerName: NOME,
  customerPhone: TELEFONE,
  fulfillment: 'delivery',
  address: {
    cep: '24000-000',
    street: 'Rua das Flores',
    number: '42',
    complement: 'apto 301',
    neighborhood: 'Icaraí',
    city: 'Niterói',
    state: 'RJ'
  },
  items: [{ productId: 'x', name: 'Smash', quantity: 1, unitPrice: 40, total: 40, note: 'Para a Carla, sem cebola' }],
  subtotal: 40,
  deliveryFee: 5,
  total: 45,
  payment: 'pix',
  status: 'finished',
  note: 'Interfone 301, falar com Carla Mendes',
  review: { rating: 5, comment: 'Amei! Carla', createdAt: '2026-10-20T13:00:00.000Z' },
  cashbackEarned: 2,
  cashbackEarnedAt: '2026-10-20T12:30:00.000Z',
  cashbackExpiresAt: '2027-01-20T12:30:00.000Z',
  createdAt: `2026-10-2${id}T12:00:00.000Z`,
  updatedAt: '',
  ...parcial
});

async function carregar() {
  vi.resetModules();
  const repositorio = await import('../database/repository');
  fechar = repositorio.closeDatabases;
  const { writeCollection } = repositorio;
  await writeCollection<Customer>('customers', [
    {
      id: ID_CLIENTE,
      businessId: 'b1',
      name: NOME,
      phone: TELEFONE,
      totalOrders: 2,
      totalSpent: 90,
      averageTicket: 45,
      lastOrderAt: '2026-10-22T12:00:00.000Z',
      createdAt: '2026-10-21T12:00:00.000Z',
      tags: ['VIP'],
      notes: 'Alérgica a camarão, mora com a mãe'
    },
    // Cadastro antigo do mesmo telefone com 55 e um cliente de outra pessoa.
    {
      id: `site-b1-55${DIGITOS}`,
      businessId: 'b1',
      name: NOME,
      phone: `+55 ${DIGITOS}`,
      totalOrders: 0,
      totalSpent: 0,
      averageTicket: 0,
      lastOrderAt: '',
      createdAt: ''
    },
    {
      id: 'site-b1-21977770000',
      businessId: 'b1',
      name: 'Outro Cliente',
      phone: '(21) 97777-0000',
      totalOrders: 1,
      totalSpent: 30,
      averageTicket: 30,
      lastOrderAt: '2026-10-21T12:00:00.000Z',
      createdAt: ''
    },
    // Mesmo telefone em outra loja: não pode ser tocado.
    {
      id: `site-b9-${DIGITOS}`,
      businessId: 'b9',
      name: NOME,
      phone: TELEFONE,
      totalOrders: 1,
      totalSpent: 10,
      averageTicket: 10,
      lastOrderAt: '',
      createdAt: ''
    }
  ]);
  await writeCollection<StorefrontOrder>('storefront-orders', [
    pedido('1', { checkoutId: 'chk-1' }),
    pedido('2'),
    pedido('3', {
      customerName: 'Outro Cliente',
      customerPhone: '(21) 97777-0000',
      note: 'Portão azul',
      review: undefined,
      address: {
        cep: '24000-001',
        street: 'Av. Central',
        number: '7',
        complement: '',
        neighborhood: 'Centro',
        city: 'Niterói',
        state: 'RJ'
      },
      items: [{ productId: 'x', name: 'Smash', quantity: 1, unitPrice: 30, total: 30 }]
    }),
    pedido('4', { businessId: 'b9' })
  ]);
  await writeCollection<Order>('orders', [
    {
      id: '1',
      businessId: 'b1',
      customerId: ID_CLIENTE,
      total: 45,
      items: ['1x Smash'],
      channel: 'Site',
      status: 'finished',
      createdAt: ''
    },
    {
      id: '3',
      businessId: 'b1',
      customerId: 'site-b1-21977770000',
      total: 30,
      items: [],
      channel: 'Site',
      status: 'finished',
      createdAt: ''
    }
  ]);
  await writeCollection<AbandonedCheckout>('abandoned-checkouts', [
    {
      id: 'a1',
      businessId: 'b1',
      checkoutId: 'chk-1',
      customerName: NOME,
      customerPhone: TELEFONE,
      items: [],
      subtotal: 40,
      fulfillment: 'delivery',
      status: 'converted',
      createdAt: '',
      updatedAt: ''
    },
    {
      id: 'a2',
      businessId: 'b1',
      checkoutId: 'chk-9',
      customerName: 'Carla',
      customerPhone: `55${DIGITOS}`,
      items: [],
      subtotal: 20,
      fulfillment: 'pickup',
      status: 'open',
      createdAt: '',
      updatedAt: ''
    }
  ]);
  await writeCollection<StoredLead>('crm-leads', [
    {
      id: 'l1',
      businessId: 'b1',
      source: 'manual',
      name: NOME,
      phone: TELEFONE,
      email: 'carla@email.com',
      status: 'won',
      notes: 'Indicação da vizinha',
      createdAt: '',
      updatedAt: ''
    }
  ]);
  await writeCollection<MetaLead>('meta-leads', [
    {
      id: 'm1',
      businessId: 'b1',
      providerId: 'p',
      pageId: 'pg',
      fields: { full_name: NOME, phone_number: `+55${DIGITOS}`, email: 'carla@email.com' },
      status: 'new',
      createdAt: '',
      receivedAt: ''
    }
  ]);
  await writeCollection<WhatsAppMessage>('whatsapp-messages', [
    {
      id: 'w1',
      businessId: 'b1',
      providerId: 'x',
      direction: 'incoming',
      from: `55${DIGITOS}`,
      to: '5521900000000',
      contactName: NOME,
      text: 'Oi, aqui é a Carla',
      status: 'received',
      createdAt: '2026-10-20T10:00:00.000Z'
    },
    {
      id: 'w2',
      businessId: 'b1',
      providerId: 'y',
      direction: 'outgoing',
      from: '5521900000000',
      to: `55${DIGITOS}`,
      text: 'Olá Carla Mendes!',
      status: 'sent',
      createdAt: '2026-10-20T10:01:00.000Z'
    },
    {
      id: 'w3',
      businessId: 'b1',
      providerId: 'z',
      direction: 'incoming',
      from: '5521977770000',
      to: '5521900000000',
      text: 'Outro assunto',
      status: 'received',
      createdAt: ''
    }
  ]);
  await writeCollection('crm-campaigns', [
    {
      id: 'c1',
      businessId: 'b1',
      name: 'Volta',
      message: 'Oi {nome}',
      stages: ['at_risk'],
      recipients: [
        { customerId: ID_CLIENTE, name: NOME, phone: TELEFONE, sentAt: '2026-10-25T10:00:00.000Z' },
        { customerId: 'site-b1-21977770000', name: 'Outro Cliente', phone: '(21) 97777-0000' }
      ],
      createdAt: '2026-10-25T09:00:00.000Z',
      createdBy: 'Ana'
    }
  ]);
  await writeCollection('ai-attendant', [
    {
      id: 'b1',
      businessId: 'b1',
      enabled: true,
      instructions: '',
      paused: { [`55${DIGITOS}`]: '2026-10-30T10:00:00.000Z', '5521977770000': '2026-10-30T10:00:00.000Z' },
      updatedAt: ''
    }
  ]);
  await writeCollection('fiscal-invoices', [
    {
      id: 'f1',
      businessId: 'b1',
      orderId: '1',
      orderNumber: 1,
      ref: 'mp1',
      environment: 'producao',
      status: 'authorized',
      total: 45,
      number: '10',
      series: '1',
      accessKey: '3326',
      createdAt: '',
      updatedAt: ''
    }
  ]);
  await writeCollection('online-payments', [
    {
      id: 'op1',
      businessId: 'b1',
      orderId: '1',
      provider: 'asaas',
      kind: 'pix',
      status: 'paid',
      amountCents: 4500,
      attempt: 1,
      payerDocument: '52998224725',
      createdAt: '2026-10-20T12:00:00.000Z',
      updatedAt: '2026-10-20T12:00:00.000Z'
    }
  ]);
  await writeCollection('cash-sessions', [
    {
      id: 's1',
      businessId: 'b1',
      openedAt: '2026-10-20T00:00:00.000Z',
      openedBy: 'Ana',
      openingAmount: 100,
      movements: []
    }
  ]);
  return { ...repositorio, ...(await import('./privacy')) };
}

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'mp-lgpd-'));
  process.env.MAISPEDIDO_DATA_DIR = pasta;
});
afterEach(() => {
  fechar?.();
  fechar = undefined;
  rmSync(pasta, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.MAISPEDIDO_DATA_DIR;
  else process.env.MAISPEDIDO_DATA_DIR = originalDataDir;
});

/** Todas as coleções do banco, como texto, para procurar dado pessoal em qualquer lugar. */
async function bancoInteiro() {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  const db = new DatabaseSync(join(pasta, 'maispedido.db'));
  try {
    return db.prepare('SELECT collection, data FROM records').all() as { collection: string; data: string }[];
  } finally {
    db.close();
  }
}

describe('exportação dos dados do cliente (LGPD)', () => {
  it('traz cadastro, pedidos, cashback, avaliações, checkouts, leads, mensagens, campanhas e notas', async () => {
    const { exportCustomerData } = await carregar();
    const dados = await exportCustomerData(LOJA, ID_CLIENTE, new Date('2026-10-29T12:00:00Z'));
    expect(dados).not.toBeNull();
    expect(dados!.cadastro.map((item) => item.id).sort()).toEqual([ID_CLIENTE, `site-b1-55${DIGITOS}`].sort());
    expect(dados!.pedidos.map((item) => item.orderNumber)).toEqual([1, 2]);
    expect(dados!.pedidos[0].address?.street).toBe('Rua das Flores');
    expect(dados!.pedidos[0]).not.toHaveProperty('publicToken');
    expect(dados!.cashback.balance).toBe(4);
    expect(dados!.avaliacoes).toHaveLength(2);
    expect(dados!.checkoutsAbandonados.map((item) => item.id).sort()).toEqual(['a1', 'a2']);
    expect(dados!.leads).toHaveLength(2);
    expect(dados!.mensagensWhatsapp.map((item) => item.id)).toEqual(['w1', 'w2']);
    expect(dados!.campanhas).toEqual([
      { campanha: 'Volta', criadaEm: '2026-10-25T09:00:00.000Z', mensagemEnviadaEm: '2026-10-25T10:00:00.000Z' }
    ]);
    expect(dados!.notasFiscais).toEqual([
      expect.objectContaining({ pedido: 1, chave: '3326', situacao: 'authorized' })
    ]);
    expect(dados!.pagamentosOnline).toEqual([
      expect.objectContaining({ tipo: 'pix', provedor: 'asaas', valor: 45, cpfInformado: '52998224725' })
    ]);
    expect(dados!.consentimentos.atendenteIaPausadoAte).toEqual(['2026-10-30T10:00:00.000Z']);
    // Nada de outra pessoa nem de outra loja.
    expect(JSON.stringify(dados)).not.toContain('Outro Cliente');
    expect(JSON.stringify(dados)).not.toContain('b9');
  });

  it('cliente de outra loja não é encontrado', async () => {
    const { exportCustomerData } = await carregar();
    expect(await exportCustomerData(LOJA, `site-b9-${DIGITOS}`)).toBeNull();
  });
});

describe('exclusão/anonimização dos dados do cliente (LGPD)', () => {
  it('não deixa nome, telefone, endereço, e-mail nem observações em nenhuma coleção da loja', async () => {
    const { anonymizeCustomer, readCollection } = await carregar();
    const resultado = await anonymizeCustomer('b1', ID_CLIENTE);
    if ('error' in resultado) throw new Error(resultado.error);
    expect(resultado.orderNumbers).toEqual([1, 2]);

    const pessoais = [
      '52998224725',
      DIGITOS,
      '98888-1111',
      '98888',
      NOME,
      'Carla',
      'carla@email.com',
      'Rua das Flores',
      'apto 301',
      'Alérgica',
      'Interfone',
      'Indicação da vizinha',
      'Amei'
    ];
    for (const { collection, data } of await bancoInteiro()) {
      if (data.includes('"b9"')) continue; // a outra loja tem a própria cliente
      for (const termo of pessoais) expect(`${collection}: ${data}`).not.toContain(termo);
    }

    // Os valores ficam: pedidos, nota fiscal e caixa continuam.
    const pedidos = (await readCollection<StorefrontOrder>('storefront-orders')).filter(
      (item) => item.businessId === 'b1'
    );
    expect(pedidos).toHaveLength(3);
    const anonimo = pedidos.find((item) => item.id === '1')!;
    expect(anonimo).toMatchObject({
      customerName: 'Cliente removido',
      customerPhone: '',
      total: 45,
      subtotal: 40,
      deliveryFee: 5,
      payment: 'pix',
      status: 'finished',
      orderNumber: 1,
      cashbackEarned: 2
    });
    expect(anonimo.address).toBeUndefined();
    expect(anonimo.review).toEqual({ rating: 5, createdAt: '2026-10-20T13:00:00.000Z' });
    expect(await readCollection('fiscal-invoices')).toHaveLength(1);
    expect(await readCollection('cash-sessions')).toHaveLength(1);
    // O pagamento online continua (valor e situação), só sem o CPF.
    expect(await readCollection('online-payments')).toEqual([
      expect.objectContaining({ id: 'op1', status: 'paid', amountCents: 4500 })
    ]);
    const analise = await readCollection<Order>('orders');
    expect(analise.find((item) => item.id === '1')?.customerId).toMatch(/^removido-/);

    // A outra pessoa e a outra loja continuam intactas.
    expect(pedidos.find((item) => item.id === '3')).toMatchObject({
      customerName: 'Outro Cliente',
      note: 'Portão azul'
    });
    expect((await readCollection<Customer>('customers')).map((item) => item.id).sort()).toEqual(
      [`site-b9-${DIGITOS}`, 'site-b1-21977770000'].sort()
    );
    expect(
      (await readCollection<StorefrontOrder>('storefront-orders')).find((item) => item.id === '4')?.customerName
    ).toBe(NOME);
    expect((await readCollection<WhatsAppMessage>('whatsapp-messages')).map((item) => item.id)).toEqual(['w3']);
    const [campanha] = await readCollection<{ recipients: { name: string; phone: string; sentAt?: string }[] }>(
      'crm-campaigns'
    );
    expect(campanha.recipients[0]).toMatchObject({
      name: 'Cliente removido',
      phone: '',
      sentAt: '2026-10-25T10:00:00.000Z'
    });
    expect(campanha.recipients[1].name).toBe('Outro Cliente');
    expect(resultado.counts).toMatchObject({
      pedidos: 2,
      cadastro: 2,
      checkoutsAbandonados: 2,
      leads: 1,
      leadsMeta: 1,
      mensagens: 2,
      campanhas: 1,
      atendenteIa: 1,
      pagamentos: 1
    });
  });

  it('recusa enquanto houver pedido em andamento', async () => {
    const { anonymizeCustomer, writeCollection, readCollection } = await carregar();
    const pedidos = await readCollection<StorefrontOrder>('storefront-orders');
    await writeCollection(
      'storefront-orders',
      pedidos.map((item) => (item.id === '2' ? { ...item, status: 'delivery' } : item))
    );
    expect(await anonymizeCustomer('b1', ID_CLIENTE)).toMatchObject({ status: 409 });
    expect((await readCollection<Customer>('customers')).some((item) => item.id === ID_CLIENTE)).toBe(true);
  });

  it('registra a solicitação sem guardar dado pessoal', async () => {
    const { recordPrivacyRequest, privacyRequests } = await carregar();
    await recordPrivacyRequest({
      businessId: 'b1',
      type: 'customer_anonymize',
      requestedBy: { userId: 'u1', name: 'Ana', email: 'ana@loja.com' },
      subject: 'Cliente com 2 pedidos',
      orderNumbers: [1, 2],
      counts: { pedidos: 2 }
    });
    const [registro] = await privacyRequests('b1');
    expect(registro).toMatchObject({ type: 'customer_anonymize', requestedBy: { name: 'Ana' }, orderNumbers: [1, 2] });
    expect(registro.createdAt).toBeTruthy();
  });
});

describe('exportação da conta', () => {
  it('o dono recebe conta e loja, sem senhas, tokens nem segredos', async () => {
    const { exportAccountData, writeCollection } = await carregar();
    await writeCollection('fiscal-settings', [
      { id: 'b1', businessId: 'b1', cnpj: '123', tokenEncrypted: 'segredo-fiscal' }
    ]);
    await writeCollection('couriers', [{ id: 'k1', businessId: 'b1', name: 'Zé', accessToken: 'token-do-ze' }]);
    const dono = {
      id: 'u1',
      name: 'Ana',
      email: 'ana@loja.com',
      password: 'scrypt$sal$hash',
      businessId: 'b1',
      createdAt: ''
    };
    const negocio = {
      ...LOJA,
      userId: 'u1',
      segment: '',
      description: '',
      averageTicket: 0,
      monthlyRevenue: 0,
      monthlyOrders: 0,
      monthlyAdsInvestment: 0,
      mainSalesChannel: '',
      secondarySalesChannels: [],
      instagram: '',
      whatsapp: '',
      website: '',
      goal: '',
      createdAt: '',
      updatedAt: ''
    };
    const dados = await exportAccountData(dono, negocio, true);
    const texto = JSON.stringify(dados);
    expect(texto).not.toContain('scrypt$');
    expect(texto).not.toContain('segredo-fiscal');
    expect(texto).not.toContain('token-do-ze');
    expect(Object.keys((dados as { colecoes: Record<string, unknown> }).colecoes)).toEqual(
      expect.arrayContaining(['storefront-orders', 'customers', 'couriers', 'fiscal-settings'])
    );
    const funcionario = await exportAccountData({ ...dono, id: 'u2', teamRole: 'attendant' }, negocio, false);
    expect(funcionario).not.toHaveProperty('colecoes');
  });
});
