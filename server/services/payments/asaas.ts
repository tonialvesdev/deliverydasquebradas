import type { OnlinePaymentStatus } from '../../../src/types';
import { GatewayError } from './mercadoPago';

/**
 * Cliente da API do Asaas com a chave DA LOJA. Não confundir com server/services/billing.ts,
 * que usa a conta do dono do MaisPedidos para cobrar os planos.
 *
 * Pix automático: cliente (POST /v3/customers, nome e CPF/CNPJ obrigatórios) + cobrança
 * billingType PIX (POST /v3/payments) + QR Code (GET /v3/payments/{id}/pixQrCode).
 * O Asaas não tem cabeçalho de idempotência: a cobrança leva um externalReference único por
 * tentativa e, antes de criar, procuramos por ele (GET /v3/payments?externalReference=).
 * Docs: https://docs.asaas.com/reference
 */
export type AsaasEnvironment = 'sandbox' | 'producao';

const base = (environment: AsaasEnvironment) =>
  environment === 'producao' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
const TIMEOUT_MS = 20_000;

type Credentials = { apiKey: string; environment: AsaasEnvironment };

async function call<T>(credentials: Credentials, method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${base(credentials.environment)}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', access_token: credentials.apiKey, 'User-Agent': 'MaisPedidos' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch {
    throw new GatewayError('Sem resposta do Asaas. Confira a internet e tente de novo.', 0, true);
  }
  const data = (await response.json().catch(() => null)) as (T & { errors?: { description?: string }[] }) | null;
  if (response.status === 401)
    throw new GatewayError('O Asaas recusou a chave de API. Confira a chave e o ambiente (sandbox ou produção).', 401);
  if (!response.ok)
    throw new GatewayError(
      data?.errors?.[0]?.description
        ? `Asaas: ${data.errors[0].description}`
        : `O Asaas recusou a operação (${response.status}).`,
      response.status
    );
  return data as T;
}

/** Chamada barata para conferir a chave: saldo da conta. */
export async function asaasTestConnection(credentials: Credentials) {
  const data = await call<{ balance?: number }>(credentials, 'GET', '/finance/balance');
  return { balance: typeof data.balance === 'number' ? data.balance : undefined };
}

/** Cliente da loja no Asaas pelo CPF/CNPJ: reaproveita se já existe. Avisos do Asaas ao cliente ficam desligados. */
export async function asaasCustomer(
  credentials: Credentials,
  input: { name: string; document: string; phone?: string }
) {
  const found = await call<{ data?: { id: string; deleted?: boolean }[] }>(
    credentials,
    'GET',
    `/customers?cpfCnpj=${encodeURIComponent(input.document)}&limit=1`
  );
  const existing = found.data?.find((item) => !item.deleted);
  if (existing) return existing.id;
  const phone = (input.phone ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  const created = await call<{ id: string }>(credentials, 'POST', '/customers', {
    name: input.name.slice(0, 80),
    cpfCnpj: input.document,
    notificationDisabled: true,
    ...(phone.length >= 10 ? { mobilePhone: phone } : {})
  });
  return created.id;
}

export type AsaasPayment = {
  id: string;
  status?: string;
  value?: number;
  externalReference?: string;
  deleted?: boolean;
  billingType?: string;
  paymentDate?: string;
  clientPaymentDate?: string;
};

export async function asaasFindByReference(credentials: Credentials, externalReference: string) {
  const found = await call<{ data?: AsaasPayment[] }>(
    credentials,
    'GET',
    `/payments?externalReference=${encodeURIComponent(externalReference)}&limit=5`
  );
  return found.data?.find((item) => !item.deleted && item.externalReference === externalReference);
}

/** Data (AAAA-MM-DD) no horário de Brasília: o vencimento da cobrança é hoje. */
export const brasiliaDay = (date = new Date()) => new Date(date.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);

export async function asaasCreatePix(
  credentials: Credentials,
  input: { customer: string; amountCents: number; description: string; externalReference: string }
) {
  return call<AsaasPayment>(credentials, 'POST', '/payments', {
    customer: input.customer,
    billingType: 'PIX',
    value: Math.round(input.amountCents) / 100,
    dueDate: brasiliaDay(),
    description: input.description.slice(0, 500),
    externalReference: input.externalReference
  });
}

export const asaasPixQrCode = (credentials: Credentials, id: string) =>
  call<{ payload?: string; encodedImage?: string; expirationDate?: string }>(
    credentials,
    'GET',
    `/payments/${encodeURIComponent(id)}/pixQrCode`
  );

export const asaasGetPayment = (credentials: Credentials, id: string) =>
  call<AsaasPayment>(credentials, 'GET', `/payments/${encodeURIComponent(id)}`);

/** Remove uma cobrança ainda não paga (ao gerar outro Pix no lugar dela). */
export const asaasDeletePayment = (credentials: Credentials, id: string) =>
  call<{ deleted?: boolean }>(credentials, 'DELETE', `/payments/${encodeURIComponent(id)}`);

/** Estorno total (sem "value", o Asaas devolve tudo). */
export const asaasRefund = (credentials: Credentials, id: string, description: string) =>
  call<AsaasPayment>(credentials, 'POST', `/payments/${encodeURIComponent(id)}/refund`, {
    description: description.slice(0, 200)
  });

export function asaasStatus(payment: Pick<AsaasPayment, 'status' | 'deleted'>): OnlinePaymentStatus {
  if (payment.deleted) return 'cancelled';
  switch (payment.status) {
    case 'RECEIVED':
    case 'CONFIRMED':
    case 'RECEIVED_IN_CASH':
      return 'paid';
    case 'REFUNDED':
      return 'refunded';
    case 'REFUND_REQUESTED':
    case 'REFUND_IN_PROGRESS':
      return 'refund_pending';
    case 'OVERDUE':
      return 'expired';
    default:
      return 'pending';
  }
}
