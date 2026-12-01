import { createHmac, timingSafeEqual } from 'node:crypto';
import type { OnlinePaymentStatus } from '../../../src/types';

/**
 * Cliente da API do Mercado Pago com as credenciais DA LOJA (não do Delivery das Quebradas).
 *
 * - Pix automático: POST /v1/payments com payment_method_id "pix" e X-Idempotency-Key.
 * - Maquininha (Point): API de Orders (POST /v1/orders com type "point"), terminais em
 *   /terminals/v1/list e modo PDV em /terminals/v1/setup.
 * - Webhooks: cabeçalho x-signature (ts e v1) validado com HMAC-SHA256 do modelo
 *   "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" e o segredo da aplicação.
 * Docs: https://www.mercadopago.com.br/developers/pt/docs (Checkout API, Point, Webhooks).
 */
const API = 'https://api.mercadopago.com';
const TIMEOUT_MS = 20_000;

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly unreachable = false
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

type MpRequest = { body?: unknown; idempotencyKey?: string; headers?: Record<string, string> };

async function call<T>(
  token: string,
  method: string,
  path: string,
  options: MpRequest = {}
): Promise<{ status: number; data: T }> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(options.idempotencyKey ? { 'X-Idempotency-Key': options.idempotencyKey } : {}),
        ...options.headers
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch {
    throw new GatewayError('Sem resposta do Mercado Pago. Confira a internet e tente de novo.', 0, true);
  }
  const data = (await response.json().catch(() => null)) as
    | (T & { message?: string; error?: string; errors?: { message?: string }[] })
    | null;
  if (response.status === 401 || response.status === 403)
    throw new GatewayError(
      'O Mercado Pago recusou o access token. Confira se copiou o token de produção da sua aplicação.',
      response.status
    );
  if (!response.ok) {
    const detail = data?.errors?.[0]?.message || data?.message || data?.error;
    throw new GatewayError(
      detail ? `Mercado Pago: ${detail}` : `O Mercado Pago recusou a operação (${response.status}).`,
      response.status
    );
  }
  return { status: response.status, data: data as T };
}

const reais = (cents: number) => Math.round(cents) / 100;

/** Data no formato que o Mercado Pago pede (yyyy-MM-ddTHH:mm:ss.SSS-03:00, horário de Brasília). */
export function mpDate(date: Date) {
  return new Date(date.getTime() - 3 * 3_600_000).toISOString().replace('Z', '-03:00');
}

/* ---------- conexão ---------- */

/** Chamada barata para conferir o token: dados da conta dona do token. */
export async function mpTestConnection(token: string) {
  const { data } = await call<{ id?: number; nickname?: string; email?: string }>(token, 'GET', '/users/me');
  return { account: data.nickname || data.email || String(data.id ?? '') };
}

/* ---------- Pix ---------- */

export type MpPayment = {
  id: number | string;
  status?: string;
  status_detail?: string;
  transaction_amount?: number;
  external_reference?: string;
  date_of_expiration?: string;
  date_approved?: string;
  point_of_interaction?: { transaction_data?: { qr_code?: string; qr_code_base64?: string; ticket_url?: string } };
};

export type MpPixInput = {
  amountCents: number;
  description: string;
  externalReference: string;
  expiresAt: Date;
  payerEmail: string;
  payerName?: string;
  notificationUrl?: string;
  idempotencyKey: string;
};

export async function mpCreatePix(token: string, input: MpPixInput) {
  const [firstName, ...rest] = (input.payerName ?? '').trim().split(/\s+/);
  const { data } = await call<MpPayment>(token, 'POST', '/v1/payments', {
    idempotencyKey: input.idempotencyKey,
    body: {
      transaction_amount: reais(input.amountCents),
      description: input.description.slice(0, 120),
      payment_method_id: 'pix',
      external_reference: input.externalReference,
      date_of_expiration: mpDate(input.expiresAt),
      payer: {
        email: input.payerEmail,
        ...(firstName ? { first_name: firstName } : {}),
        ...(rest.length ? { last_name: rest.join(' ') } : {})
      },
      ...(input.notificationUrl ? { notification_url: input.notificationUrl } : {})
    }
  });
  return data;
}

export const mpGetPayment = async (token: string, id: string) =>
  (await call<MpPayment>(token, 'GET', `/v1/payments/${encodeURIComponent(id)}`)).data;

/** Cancela um Pix ainda não pago (ao gerar um novo no lugar dele). */
export const mpCancelPayment = async (token: string, id: string) =>
  (await call<MpPayment>(token, 'PUT', `/v1/payments/${encodeURIComponent(id)}`, { body: { status: 'cancelled' } }))
    .data;

/** Estorno total. A chave de idempotência evita estornar duas vezes com dois cliques. */
export const mpRefundPayment = async (token: string, id: string, idempotencyKey: string) =>
  (
    await call<{ id?: number | string; status?: string; amount?: number }>(
      token,
      'POST',
      `/v1/payments/${encodeURIComponent(id)}/refunds`,
      { body: {}, idempotencyKey }
    )
  ).data;

/** Situação do pagamento do Mercado Pago na linguagem do sistema. */
export function mpPaymentStatus(status: string | undefined): OnlinePaymentStatus {
  switch (status) {
    case 'approved':
      return 'paid';
    case 'refunded':
    case 'charged_back':
      return 'refunded';
    case 'cancelled':
      return 'expired';
    case 'rejected':
      return 'failed';
    default:
      return 'pending'; // pending, in_process, authorized, in_mediation
  }
}

/* ---------- webhook ---------- */

/**
 * Confere o x-signature do webhook. O modelo assinado é "id:<data.id>;request-id:<x-request-id>;ts:<ts>;"
 * (partes ausentes saem do modelo). A documentação pede o data.id em minúsculas quando é alfanumérico
 * (ids de Orders, ex.: ORD01...): aceitamos as duas grafias, ambas exigem o segredo.
 */
export function mpValidSignature(
  secret: string,
  signatureHeader: string | undefined,
  requestId: string | undefined,
  dataId: string | undefined
) {
  if (!secret || !signatureHeader) return false;
  const parts = Object.fromEntries(
    signatureHeader
      .split(',')
      .map((part) => part.split('=').map((value) => value.trim()))
      .filter((pair) => pair.length === 2)
  ) as Record<string, string>;
  const ts = parts.ts;
  const received = parts.v1;
  if (!ts || !received || !/^[a-f0-9]{64}$/i.test(received)) return false;
  const ids = dataId ? [...new Set([dataId, dataId.toLowerCase()])] : [''];
  return ids.some((id) => {
    const manifest = `${id ? `id:${id};` : ''}${requestId ? `request-id:${requestId};` : ''}ts:${ts};`;
    const expected = Buffer.from(createHmac('sha256', secret).update(manifest).digest('hex'));
    const actual = Buffer.from(received.toLowerCase());
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  });
}

/* ---------- maquininha (Point) ---------- */

export type MpTerminal = {
  id: string;
  pos_id?: number;
  store_id?: string;
  external_pos_id?: string;
  operating_mode?: string;
};

export async function mpListTerminals(token: string) {
  const { data } = await call<{ data?: { terminals?: MpTerminal[] } }>(
    token,
    'GET',
    '/terminals/v1/list?limit=50&offset=0'
  );
  return data?.data?.terminals ?? [];
}

/** Passa a maquininha para o modo PDV (integrada ao sistema). Ela precisa ser reiniciada depois. */
export async function mpSetPdvMode(token: string, terminalId: string) {
  const { data } = await call<{ terminals?: MpTerminal[] }>(token, 'PATCH', '/terminals/v1/setup', {
    body: { terminals: [{ id: terminalId, operating_mode: 'PDV' }] }
  });
  return data?.terminals?.[0];
}

export type MpOrder = {
  id: string;
  type?: string;
  status?: string;
  status_detail?: string;
  external_reference?: string;
  transactions?: {
    payments?: {
      id?: string;
      amount?: string;
      status?: string;
      status_detail?: string;
      payment_method?: { type?: string; id?: string };
    }[];
  };
};

export type MpPointInput = {
  terminalId: string;
  amountCents: number;
  externalReference: string;
  method: 'credit_card' | 'debit_card';
  description: string;
  idempotencyKey: string;
};

export async function mpCreatePointOrder(token: string, input: MpPointInput) {
  const { data } = await call<MpOrder>(token, 'POST', '/v1/orders', {
    idempotencyKey: input.idempotencyKey,
    body: {
      type: 'point',
      external_reference: input.externalReference,
      // Sem resposta na maquininha em 10 minutos, a cobrança expira sozinha.
      expiration_time: 'PT10M',
      description: input.description.slice(0, 150),
      transactions: { payments: [{ amount: reais(input.amountCents).toFixed(2) }] },
      config: {
        point: { terminal_id: input.terminalId, print_on_terminal: 'no_ticket' },
        payment_method: { default_type: input.method }
      }
    }
  });
  return data;
}

export const mpGetOrder = async (token: string, id: string) =>
  (await call<MpOrder>(token, 'GET', `/v1/orders/${encodeURIComponent(id)}`)).data;

/**
 * Cancela a cobrança na maquininha. Com a cobrança ainda no servidor ("created") o cancelamento
 * é imediato (200); já na tela da maquininha ("at_terminal") é pedido e confirmado por webhook (202).
 */
export async function mpCancelOrder(token: string, id: string, idempotencyKey: string) {
  const { status, data } = await call<MpOrder>(token, 'POST', `/v1/orders/${encodeURIComponent(id)}/cancel`, {
    idempotencyKey,
    headers: { 'x-allow-cancelable-status': 'at_terminal' }
  });
  return { immediate: status === 200, order: data };
}

/** Estorno (sempre total) de uma cobrança paga na maquininha. */
export const mpRefundOrder = async (token: string, id: string, idempotencyKey: string) =>
  (await call<MpOrder>(token, 'POST', `/v1/orders/${encodeURIComponent(id)}/refund`, { idempotencyKey })).data;

export function mpOrderStatus(status: string | undefined): OnlinePaymentStatus {
  switch (status) {
    case 'processed':
      return 'paid';
    case 'refunded':
      return 'refunded';
    case 'canceled':
      return 'cancelled';
    case 'expired':
      return 'expired';
    case 'failed':
      return 'failed';
    default:
      return 'pending'; // created, at_terminal, action_required
  }
}

/* ---------- Assinatura no cartão (preapproval) ---------- */

/**
 * Assinatura sem plano associado: o Mercado Pago cobra o cartão todo mês até alguém cancelar.
 * Criada "pending", devolve o init_point (página do Mercado Pago onde a pessoa põe o cartão).
 * O e-mail precisa ser o da conta Mercado Pago de quem paga, senão o pagamento é recusado.
 * Cada cobrança do mês vira um "authorized payment" (GET /authorized_payments/{id}).
 */
export type MpPreapproval = {
  id: string;
  status?: 'pending' | 'authorized' | 'paused' | 'cancelled' | string;
  init_point?: string;
  external_reference?: string;
  payer_email?: string;
  next_payment_date?: string;
  auto_recurring?: { transaction_amount?: number };
};

export type MpAuthorizedPayment = {
  id: number | string;
  preapproval_id?: string;
  status?: string;
  transaction_amount?: number;
  date_created?: string;
  debit_date?: string;
  payment?: { id?: number | string; status?: string; status_detail?: string };
};

export async function mpCreatePreapproval(
  token: string,
  input: {
    amountCents: number;
    reason: string;
    externalReference: string;
    payerEmail: string;
    backUrl: string;
    notificationUrl?: string;
  }
) {
  const { data } = await call<MpPreapproval>(token, 'POST', '/preapproval', {
    body: {
      reason: input.reason.slice(0, 120),
      external_reference: input.externalReference,
      payer_email: input.payerEmail,
      back_url: input.backUrl,
      status: 'pending',
      auto_recurring: {
        frequency: 1,
        frequency_type: 'months',
        transaction_amount: reais(input.amountCents),
        currency_id: 'BRL'
      },
      ...(input.notificationUrl ? { notification_url: input.notificationUrl } : {})
    }
  });
  return data;
}

export const mpGetPreapproval = async (token: string, id: string) =>
  (await call<MpPreapproval>(token, 'GET', `/preapproval/${encodeURIComponent(id)}`)).data;

export const mpCancelPreapproval = async (token: string, id: string) =>
  (await call<MpPreapproval>(token, 'PUT', `/preapproval/${encodeURIComponent(id)}`, { body: { status: 'cancelled' } }))
    .data;

export const mpGetAuthorizedPayment = async (token: string, id: string) =>
  (await call<MpAuthorizedPayment>(token, 'GET', `/authorized_payments/${encodeURIComponent(id)}`)).data;

/** Cobranças mensais de uma assinatura (para conferir quando a pessoa volta do Mercado Pago). */
export const mpSearchAuthorizedPayments = async (token: string, preapprovalId: string) =>
  (
    await call<{ results?: MpAuthorizedPayment[] }>(
      token,
      'GET',
      `/authorized_payments/search?preapproval_id=${encodeURIComponent(preapprovalId)}`
    )
  ).data.results ?? [];
