import { describe, expect, it } from 'vitest';
import type { StorefrontOrder } from '../../../src/types';
import { buildNfcePayload, DEFAULT_FISCAL, paymentCodeOf, readFocusResponse, validCnpj, validCpf } from './nfce';

const settings = { ...DEFAULT_FISCAL, cnpj: '11.222.333/0001-81', productNcm: { refri: '22021000' } };

const order = (changes: Partial<StorefrontOrder> = {}): StorefrontOrder =>
  ({
    id: 'o1',
    publicToken: 't',
    businessId: 'b1',
    orderNumber: 42,
    customerName: 'Ana Souza',
    customerPhone: '11999990000',
    fulfillment: 'pickup',
    items: [
      { productId: 'burger', name: 'X-Burguer', quantity: 2, unitPrice: 25, total: 50 },
      { productId: 'refri', name: 'Refrigerante lata', quantity: 1, unitPrice: 7, total: 7 }
    ],
    subtotal: 57,
    deliveryFee: 0,
    total: 57,
    payment: 'cash',
    paymentLabel: 'Dinheiro',
    status: 'finished',
    createdAt: '2026-10-28T20:00:00.000Z',
    updatedAt: '2026-10-28T20:00:00.000Z',
    ...changes
  }) as StorefrontOrder;

const sum = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100;

describe('NFC-e: corpo para a Focus NFe', () => {
  it('monta itens com NCM padrão ou do produto, CFOP e CSOSN', () => {
    const { payload, total } = buildNfcePayload(order(), settings, { now: new Date('2026-10-28T20:05:00Z') });
    expect(total).toBe(57);
    expect(payload).toMatchObject({
      cnpj_emitente: '11222333000181',
      presenca_comprador: 1,
      modalidade_frete: 9,
      data_emissao: '2026-10-28T20:05:00.000Z'
    });
    expect(payload.items[0]).toMatchObject({
      numero_item: 1,
      codigo_ncm: '21069090',
      cfop: '5102',
      icms_situacao_tributaria: '102',
      quantidade_comercial: 2,
      valor_unitario_comercial: 25,
      valor_bruto: 50
    });
    expect(payload.items[1].codigo_ncm).toBe('22021000');
    expect(payload.formas_pagamento).toEqual([{ forma_pagamento: '01', valor_pagamento: 57 }]);
    expect(payload).not.toHaveProperty('cpf_destinatario');
  });

  it('divide desconto e taxa de entrega entre os itens, batendo o total centavo a centavo', () => {
    const delivery = order({
      fulfillment: 'delivery',
      deliveryFee: 6.99,
      discount: 5.01,
      cashbackUsed: 2,
      address: {
        cep: '01310-100',
        street: 'Av. Paulista',
        number: '1000',
        complement: '',
        neighborhood: 'Bela Vista',
        city: 'São Paulo',
        state: 'sp'
      }
    });
    const { payload, total } = buildNfcePayload(delivery, settings);
    expect(total).toBe(56.98);
    const items = payload.items as { valor_bruto: number; valor_desconto?: number; valor_outras_despesas?: number }[];
    expect(sum(items.map((item) => item.valor_desconto ?? 0))).toBe(7.01);
    expect(sum(items.map((item) => item.valor_outras_despesas ?? 0))).toBe(6.99);
    expect(
      sum(items.map((item) => item.valor_bruto - (item.valor_desconto ?? 0) + (item.valor_outras_despesas ?? 0)))
    ).toBe(total);
    expect(payload).toMatchObject({
      presenca_comprador: 4,
      nome_destinatario: 'Ana Souza',
      uf_destinatario: 'SP',
      cep_destinatario: '01310100',
      municipio_destinatario: 'São Paulo'
    });
  });

  it('dinheiro com troco informa o valor entregue e o troco', () => {
    const { payload } = buildNfcePayload(order({ changeFor: 100 }), settings);
    expect(payload.formas_pagamento[0]).toEqual({ forma_pagamento: '01', valor_pagamento: 100 });
    expect(payload).toMatchObject({ valor_troco: 43 });
  });

  it('cartão leva "não integrado"; CPF vai na nota quando informado', () => {
    const { payload } = buildNfcePayload(order({ payment: 'card', paymentLabel: 'Cartão' }), settings, {
      cpf: '529.982.247-25'
    });
    expect(payload.formas_pagamento[0]).toEqual({ forma_pagamento: '03', valor_pagamento: 57, tipo_integracao: 2 });
    expect(payload).toMatchObject({ cpf_destinatario: '52998224725', nome_destinatario: 'Ana Souza' });
  });

  it('unitário com casas suficientes para quantidade × unitário bater com o valor bruto', () => {
    const { payload } = buildNfcePayload(
      order({ items: [{ productId: 'p', name: 'Pastel', quantity: 3, unitPrice: 3.3333, total: 10 }] }),
      settings
    );
    const [item] = payload.items as { valor_unitario_comercial: number; valor_bruto: number }[];
    expect(item.valor_bruto).toBe(10);
    expect(Math.abs(item.valor_unitario_comercial * 3 - 10)).toBeLessThan(0.01);
  });

  it('recusa pedido sem itens com valor', () => {
    expect(() => buildNfcePayload(order({ items: [] }), settings)).toThrow(/não tem itens/);
  });
});

describe('NFC-e: regras auxiliares', () => {
  it('forma de pagamento a partir do pedido', () => {
    expect(paymentCodeOf({ payment: 'pix', paymentLabel: 'Pix' }, '03')).toBe('17');
    expect(paymentCodeOf({ payment: 'card', paymentLabel: 'Cartão de débito' }, '03')).toBe('04');
    expect(paymentCodeOf({ payment: 'card', paymentLabel: 'Cartão' }, '04')).toBe('04');
    expect(paymentCodeOf({ payment: 'cash', paymentLabel: 'Pagamento a confirmar' }, '03')).toBe('99');
  });

  it('valida CPF e CNPJ pelos dígitos verificadores', () => {
    expect(validCpf('529.982.247-25')).toBe(true);
    expect(validCpf('529.982.247-24')).toBe(false);
    expect(validCpf('111.111.111-11')).toBe(false);
    expect(validCnpj('11.222.333/0001-81')).toBe(true);
    expect(validCnpj('11.222.333/0001-80')).toBe(false);
  });

  it('traduz as respostas da Focus NFe', () => {
    expect(
      readFocusResponse(
        201,
        { status: 'autorizado', numero: 15, serie: '1', chave_nfe: 'NFe3526', caminho_danfe: '/arquivos/danfe.html' },
        'homologacao'
      )
    ).toMatchObject({
      status: 'authorized',
      number: '15',
      series: '1',
      accessKey: '3526',
      danfeUrl: 'https://homologacao.focusnfe.com.br/arquivos/danfe.html'
    });
    expect(
      readFocusResponse(200, { status: 'erro_autorizacao', mensagem_sefaz: 'Rejeição: NCM inexistente' }, 'producao')
    ).toMatchObject({ status: 'rejected', message: 'Rejeição: NCM inexistente' });
    expect(readFocusResponse(401, null, 'producao').status).toBe('error');
    expect(
      readFocusResponse(
        422,
        {
          codigo: 'requisicao_invalida',
          mensagem: 'Dados inválidos',
          erros: [{ campo: 'cnpj_emitente', mensagem: 'não autorizado' }]
        },
        'producao'
      ).message
    ).toBe('Dados inválidos — cnpj_emitente: não autorizado');
  });
});
