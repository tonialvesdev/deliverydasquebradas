import type { StorefrontOrder } from '../../../src/types';

/**
 * NFC-e (nota fiscal ao consumidor) pela API da Focus NFe (https://focusnfe.com.br/doc/).
 *
 * O certificado digital A1 e o CSC ficam cadastrados no painel da Focus NFe, junto com a
 * empresa: aqui só vão o token da API, o CNPJ e as regras fiscais padrão. As regras (NCM,
 * CFOP, CSOSN) precisam ser conferidas pelo contador da loja antes de emitir em produção.
 */

export type FiscalEnvironment = 'homologacao' | 'producao';
/** Código da forma de pagamento na NFC-e: 01 dinheiro, 03 crédito, 04 débito, 17 Pix, 99 outros. */
export type NfcePaymentCode = '01' | '03' | '04' | '17' | '99';

export type FiscalSettings = {
  id: string;
  businessId: string;
  environment: FiscalEnvironment;
  /** Token da API da Focus NFe (do ambiente escolhido). Nunca volta inteiro para o navegador. */
  token: string;
  cnpj: string;
  /** NCM padrão (ex.: 21069090, preparações alimentícias) e por produto, quando diferente. */
  defaultNcm: string;
  productNcm: Record<string, string>;
  cfop: string;
  /** Situação tributária do ICMS: CSOSN (Simples Nacional, ex.: 102) ou CST (regime normal). */
  icmsSituation: string;
  /** Código do cartão quando o pedido não diz se foi crédito ou débito. */
  cardCode: '03' | '04';
  /** Emite sozinho quando o pedido é finalizado. */
  autoIssue: boolean;
  updatedAt: string;
};

export type InvoiceStatus = 'processing' | 'authorized' | 'rejected' | 'cancelled' | 'error';

export type FiscalInvoice = {
  id: string;
  businessId: string;
  orderId: string;
  orderNumber: number;
  /** Referência única na Focus NFe (uma por tentativa de emissão). */
  ref: string;
  environment: FiscalEnvironment;
  status: InvoiceStatus;
  total: number;
  number?: string;
  series?: string;
  accessKey?: string;
  danfeUrl?: string;
  xmlUrl?: string;
  consultUrl?: string;
  message?: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string;
};

export const FOCUS_BASE: Record<FiscalEnvironment, string> = {
  homologacao: 'https://homologacao.focusnfe.com.br',
  producao: 'https://api.focusnfe.com.br'
};

export const DEFAULT_FISCAL: Omit<FiscalSettings, 'id' | 'businessId' | 'updatedAt'> = {
  environment: 'homologacao',
  token: '',
  cnpj: '',
  defaultNcm: '21069090',
  productNcm: {},
  cfop: '5102',
  icmsSituation: '102',
  cardCode: '03',
  autoIssue: false
};

const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');
const cents = (value: number) => Math.round(value * 100);
const reais = (value: number) => Number((value / 100).toFixed(2));

/** CPF com dígitos verificadores válidos. */
export function validCpf(value: string) {
  const cpf = digits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const check = (length: number) => {
    const sum = [...cpf.slice(0, length)].reduce(
      (total, digit, index) => total + Number(digit) * (length + 1 - index),
      0
    );
    return ((sum * 10) % 11) % 10;
  };
  return check(9) === Number(cpf[9]) && check(10) === Number(cpf[10]);
}

export function validCnpj(value: string) {
  const cnpj = digits(value);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return false;
  const check = (length: number) => {
    const weights = length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const rest =
      [...cnpj.slice(0, length)].reduce((total, digit, index) => total + Number(digit) * weights[index], 0) % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(cnpj[12]) && check(13) === Number(cnpj[13]);
}

/** Forma de pagamento da nota a partir do pedido. */
export function paymentCodeOf(
  order: Pick<StorefrontOrder, 'payment' | 'paymentLabel'>,
  cardCode: '03' | '04'
): NfcePaymentCode {
  if (order.payment === 'pix') return '17';
  if (order.payment === 'card')
    return /d[ée]bito/i.test(order.paymentLabel ?? '')
      ? '04'
      : /cr[ée]dito/i.test(order.paymentLabel ?? '')
        ? '03'
        : cardCode;
  if (/a confirmar/i.test(order.paymentLabel ?? '')) return '99';
  return '01';
}

/** Divide `total` (centavos) entre as partes, proporcional a `weights`; o resto do arredondamento fica na última. */
function spread(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!total || !sum) return weights.map(() => 0);
  const parts = weights.map((weight) => Math.floor((total * weight) / sum));
  parts[parts.length - 1] += total - parts.reduce((a, b) => a + b, 0);
  return parts;
}

export type NfceOptions = { cpf?: string; paymentCode?: NfcePaymentCode; now?: Date };

/**
 * Corpo da NFC-e no formato da Focus NFe. Desconto (cupom, cashback) é dividido entre os
 * itens; a taxa de entrega entra como "outras despesas", também dividida. Assim a soma dos
 * itens bate com o total pago, como a SEFAZ exige.
 */
export function buildNfcePayload(
  order: StorefrontOrder,
  settings: Pick<FiscalSettings, 'cnpj' | 'defaultNcm' | 'productNcm' | 'cfop' | 'icmsSituation' | 'cardCode'>,
  options: NfceOptions = {}
) {
  const items = order.items.filter((item) => item.quantity > 0 && item.total > 0);
  if (!items.length) throw new Error('O pedido não tem itens com valor para a nota.');
  const gross = items.map((item) => cents(item.total));
  const discounts = spread(cents((order.discount ?? 0) + (order.cashbackUsed ?? 0)), gross);
  const extras = spread(order.fulfillment === 'delivery' ? cents(order.deliveryFee) : 0, gross);
  const total =
    gross.reduce((a, b) => a + b, 0) - discounts.reduce((a, b) => a + b, 0) + extras.reduce((a, b) => a + b, 0);
  if (total <= 0) throw new Error('O total da nota precisa ser maior que zero.');

  const cpf = digits(options.cpf);
  const paymentCode = options.paymentCode ?? paymentCodeOf(order, settings.cardCode);
  const delivery = order.fulfillment === 'delivery' && order.address;

  const payload = {
    natureza_operacao: 'VENDA AO CONSUMIDOR',
    data_emissao: (options.now ?? new Date()).toISOString(),
    cnpj_emitente: digits(settings.cnpj),
    // 1: venda presencial (balcão, mesa, retirada); 4: entrega em domicílio.
    presenca_comprador: delivery ? 4 : 1,
    modalidade_frete: 9,
    local_destino: 1,
    indicador_inscricao_estadual_destinatario: 9,
    ...(cpf ? { cpf_destinatario: cpf } : {}),
    ...(cpf || delivery ? { nome_destinatario: order.customerName.slice(0, 60) } : {}),
    ...(delivery
      ? {
          logradouro_destinatario: order.address!.street.slice(0, 60),
          numero_destinatario: order.address!.number.slice(0, 60) || 'S/N',
          bairro_destinatario: order.address!.neighborhood.slice(0, 60),
          municipio_destinatario: order.address!.city.slice(0, 60),
          uf_destinatario: order.address!.state.toUpperCase(),
          cep_destinatario: digits(order.address!.cep)
        }
      : {}),
    items: items.map((item, index) => {
      const ncm = digits(settings.productNcm[item.productId] || settings.defaultNcm);
      // Até 10 casas no unitário (o leiaute aceita): quantidade × unitário precisa bater com o valor bruto.
      const unit = Number((gross[index] / item.quantity / 100).toFixed(10));
      return {
        numero_item: index + 1,
        codigo_produto: (item.productId || `item-${index + 1}`).slice(0, 60),
        descricao: item.name.slice(0, 120),
        codigo_ncm: ncm,
        cfop: digits(settings.cfop),
        unidade_comercial: 'UN',
        unidade_tributavel: 'UN',
        quantidade_comercial: item.quantity,
        quantidade_tributavel: item.quantity,
        valor_unitario_comercial: unit,
        valor_unitario_tributavel: unit,
        valor_bruto: reais(gross[index]),
        ...(discounts[index] ? { valor_desconto: reais(discounts[index]) } : {}),
        ...(extras[index] ? { valor_outras_despesas: reais(extras[index]) } : {}),
        icms_origem: 0,
        icms_situacao_tributaria: settings.icmsSituation
      };
    }),
    formas_pagamento: [
      {
        forma_pagamento: paymentCode,
        valor_pagamento: reais(
          total +
            (paymentCode === '01' && order.changeFor && cents(order.changeFor) > total
              ? cents(order.changeFor) - total
              : 0)
        ),
        // Cartão sem maquininha integrada ao PDV: "não integrado" (2).
        ...(paymentCode === '03' || paymentCode === '04' ? { tipo_integracao: 2 } : {}),
        ...(paymentCode === '99' ? { descricao_pagamento: 'A combinar' } : {})
      }
    ],
    ...(paymentCode === '01' && order.changeFor && cents(order.changeFor) > total
      ? { valor_troco: reais(cents(order.changeFor) - total) }
      : {})
  };
  return { payload, total: reais(total) };
}

type FocusBody = {
  status?: string;
  status_sefaz?: string;
  mensagem_sefaz?: string;
  mensagem?: string;
  codigo?: string;
  numero?: string | number;
  serie?: string | number;
  chave_nfe?: string;
  caminho_danfe?: string;
  caminho_xml_nota_fiscal?: string;
  url_consulta_nf?: string;
  qrcode_url?: string;
  erros?: { mensagem?: string; campo?: string }[];
};

const absolute = (base: string, value?: string) =>
  !value ? undefined : /^https?:\/\//.test(value) ? value : `${base}${value.startsWith('/') ? '' : '/'}${value}`;

/** Lê a resposta da Focus NFe e traduz para a situação da nota no sistema. */
export function readFocusResponse(
  httpStatus: number,
  body: FocusBody | null,
  environment: FiscalEnvironment
): Partial<FiscalInvoice> & { status: InvoiceStatus } {
  const base = FOCUS_BASE[environment];
  const errors = body?.erros
    ?.map((error) => [error.campo, error.mensagem].filter(Boolean).join(': '))
    .filter(Boolean)
    .join('; ');
  const message = [body?.mensagem_sefaz || body?.mensagem, errors].filter(Boolean).join(' — ') || undefined;
  const status = body?.status;
  const fields = {
    number: body?.numero !== undefined ? String(body.numero) : undefined,
    series: body?.serie !== undefined ? String(body.serie) : undefined,
    accessKey: body?.chave_nfe?.replace(/^NFe/, ''),
    danfeUrl: absolute(base, body?.caminho_danfe),
    xmlUrl: absolute(base, body?.caminho_xml_nota_fiscal),
    consultUrl: body?.url_consulta_nf || body?.qrcode_url,
    message
  };
  if (status === 'autorizado') return { status: 'authorized', ...fields };
  if (status === 'cancelado') return { status: 'cancelled', ...fields };
  if (status === 'processando_autorizacao') return { status: 'processing', ...fields };
  if (status === 'erro_autorizacao' || status === 'denegado') return { status: 'rejected', ...fields };
  if (httpStatus === 404) return { status: 'error', message: 'A nota não chegou à Focus NFe. Pode emitir de novo.' };
  if (httpStatus === 401 || httpStatus === 403)
    return {
      status: 'error',
      message: 'Token da Focus NFe recusado. Confira o token e o ambiente (homologação ou produção).'
    };
  return { status: 'error', message: message || `A Focus NFe respondeu com erro (${httpStatus}).` };
}

const authHeader = (token: string) => `Basic ${Buffer.from(`${token}:`).toString('base64')}`;

type FocusOutcome = Partial<FiscalInvoice> & { status: InvoiceStatus; unreachable?: boolean };

async function focus(
  settings: Pick<FiscalSettings, 'environment' | 'token'>,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: unknown
): Promise<FocusOutcome> {
  try {
    const response = await fetch(`${FOCUS_BASE[settings.environment]}${path}`, {
      method,
      headers: { Authorization: authHeader(settings.token), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000)
    });
    const parsed = (await response.json().catch(() => null)) as FocusBody | null;
    return readFocusResponse(response.status, parsed, settings.environment);
  } catch {
    // Sem resposta não quer dizer que não foi emitida: quem chama confere de novo pela mesma referência.
    return {
      status: 'error',
      message: 'Sem resposta da Focus NFe. Confira a internet e toque em Atualizar.',
      unreachable: true
    };
  }
}

/** Emite a NFC-e (a Focus responde de forma síncrona: autorizada ou rejeitada). */
export const issueNfce = (settings: FiscalSettings, ref: string, payload: unknown) =>
  focus(settings, 'POST', `/v2/nfce?ref=${encodeURIComponent(ref)}`, payload);
export const consultNfce = (settings: FiscalSettings, ref: string) =>
  focus(settings, 'GET', `/v2/nfce/${encodeURIComponent(ref)}`);
/** Cancela (até 30 minutos após a autorização na maioria dos estados). Justificativa: 15 a 255 caracteres. */
export const cancelNfce = (settings: FiscalSettings, ref: string, justificativa: string) =>
  focus(settings, 'DELETE', `/v2/nfce/${encodeURIComponent(ref)}`, { justificativa });
