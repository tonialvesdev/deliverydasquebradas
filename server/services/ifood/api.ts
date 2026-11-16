/**
 * Chamadas à Merchant API do iFood (https://developer.ifood.com.br).
 *
 * Só o transporte: autenticação, eventos, detalhes e ações do pedido, lojas e
 * disputas. Quem decide o que fazer com as respostas é o service.ts.
 *
 * Modelo de aplicativo: DISTRIBUÍDO. Cada loja autoriza o aplicativo do SaaS no
 * Portal do Parceiro com um código de vínculo (userCode) e devolve um código de
 * autorização; com ele o servidor obtém um token que só vale para a(s) loja(s)
 * dessa pessoa. Os tokens de cada loja ficam criptografados no banco.
 */

const DEFAULT_BASE_URL = 'https://merchant-api.ifood.com.br';
const REQUEST_TIMEOUT_MS = 15_000;

export const ifoodBaseUrl = () => (process.env.IFOOD_API_URL?.trim() || DEFAULT_BASE_URL).replace(/\/$/, '');
export const ifoodClientId = () => process.env.IFOOD_CLIENT_ID?.trim() ?? '';
const clientSecret = () => process.env.IFOOD_CLIENT_SECRET?.trim() ?? '';

/** O servidor tem as credenciais do aplicativo cadastrado no Portal do Desenvolvedor. */
export const ifoodConfigured = () => Boolean(ifoodClientId() && clientSecret());

/** Resposta de erro do iFood (ou falha de rede, com status 0). */
export class IfoodApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: unknown
  ) {
    super(message);
    this.name = 'IfoodApiError';
  }
}

export type IfoodUserCode = {
  userCode: string;
  authorizationCodeVerifier: string;
  verificationUrl: string;
  verificationUrlComplete: string;
  expiresIn: number;
};
export type IfoodToken = { accessToken: string; refreshToken?: string; type?: string; expiresIn: number };

export type IfoodEvent = {
  id: string;
  code: string;
  fullCode?: string;
  orderId: string;
  merchantId?: string;
  createdAt: string;
  salesChannel?: string;
  metadata?: Record<string, unknown>;
};

export type IfoodMoney = number;
export type IfoodOption = {
  index?: number;
  id?: string;
  name: string;
  externalCode?: string;
  unit?: string;
  quantity: number;
  unitPrice: IfoodMoney;
  addition?: IfoodMoney;
  price: IfoodMoney;
  customization?: unknown;
};
export type IfoodItem = {
  index?: number;
  id?: string;
  uniqueId?: string;
  name: string;
  externalCode?: string;
  ean?: string;
  unit?: string;
  quantity: number;
  unitPrice: IfoodMoney;
  optionsPrice?: IfoodMoney;
  totalPrice?: IfoodMoney;
  price?: IfoodMoney;
  observations?: string;
  imageUrl?: string;
  options?: IfoodOption[];
};
export type IfoodPaymentMethod = {
  value: IfoodMoney;
  currency?: string;
  method: string;
  type: 'ONLINE' | 'OFFLINE' | string;
  prepaid?: boolean;
  card?: { brand?: string };
  cash?: { changeFor?: IfoodMoney };
  wallet?: { name?: string };
};
export type IfoodAddress = {
  streetName?: string;
  streetNumber?: string;
  formattedAddress?: string;
  neighborhood?: string;
  complement?: string;
  reference?: string;
  postalCode?: string;
  city?: string;
  state?: string;
  country?: string;
  coordinates?: { latitude?: number; longitude?: number };
};

/** Detalhes do pedido (GET /order/v1.0/orders/{id}); só os campos usados aqui. */
export type IfoodOrderDetails = {
  id: string;
  displayId: string;
  orderType: 'DELIVERY' | 'TAKEOUT' | 'DINE_IN' | 'INDOOR' | string;
  orderTiming?: 'IMMEDIATE' | 'SCHEDULED' | string;
  salesChannel?: string;
  category?: string;
  createdAt: string;
  preparationStartDateTime?: string;
  isTest?: boolean;
  extraInfo?: string;
  merchant: { id: string; name?: string };
  customer?: {
    id?: string;
    name?: string;
    documentNumber?: string;
    phone?: { number?: string; localizer?: string; localizerExpiration?: string };
    ordersCountOnMerchant?: number;
  };
  items: IfoodItem[];
  benefits?: { value?: IfoodMoney; target?: string; sponsorshipValues?: { name?: string; value?: IfoodMoney }[] }[];
  total: {
    subTotal: IfoodMoney;
    deliveryFee?: IfoodMoney;
    benefits?: IfoodMoney;
    orderAmount: IfoodMoney;
    additionalFees?: IfoodMoney;
  };
  payments?: { prepaid?: IfoodMoney; pending?: IfoodMoney; methods?: IfoodPaymentMethod[] };
  delivery?: {
    mode?: string;
    deliveredBy?: 'IFOOD' | 'MERCHANT' | string;
    deliveryDateTime?: string;
    observations?: string;
    pickupCode?: string;
    deliveryAddress?: IfoodAddress;
  };
  takeout?: { mode?: string; takeoutDateTime?: string };
  dineIn?: { deliveryDateTime?: string };
  indoor?: { mode?: string; deliveryDateTime?: string; table?: string };
  schedule?: { deliveryDateTimeStart?: string; deliveryDateTimeEnd?: string };
  additionalFees?: { type?: string; value?: IfoodMoney }[];
};

export type IfoodCancellationReason = { cancelCodeId: string; description: string };

/** Falha de rede/tempo esgotado vira IfoodApiError com status 0, como qualquer outra falha. */
async function call(path: string, init: RequestInit & { token?: string } = {}): Promise<Response> {
  const { token, headers, ...rest } = init;
  try {
    return await fetch(`${ifoodBaseUrl()}${path}`, {
      ...rest,
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers as Record<string, string> | undefined)
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    throw new IfoodApiError(
      `Sem resposta do iFood (${(error as Error)?.name === 'TimeoutError' ? 'tempo esgotado' : 'falha de conexão'}).`,
      0
    );
  }
}

async function readBody(response: Response) {
  const text = await response.text().catch(() => '');
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/** Mensagem legível do erro do iFood ({ error: { code, message } } ou { message }). */
function errorMessage(status: number, body: unknown) {
  const data = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const nested = data.error && typeof data.error === 'object' ? (data.error as Record<string, unknown>) : {};
  const detail = [nested.message, data.message, data.details, typeof body === 'string' ? body : undefined].find(
    (value) => typeof value === 'string' && value.trim()
  ) as string | undefined;
  if (status === 401) return 'O iFood recusou o acesso (token inválido ou expirado).';
  if (status === 403) return 'O aplicativo não tem permissão para esta loja no iFood.';
  if (status === 429) return 'Muitas requisições ao iFood; tentando de novo em instantes.';
  return detail ? `iFood: ${detail.slice(0, 200)}` : `O iFood respondeu com erro ${status}.`;
}

async function json<T>(response: Response): Promise<T> {
  const body = await readBody(response);
  if (!response.ok) throw new IfoodApiError(errorMessage(response.status, body), response.status, body);
  return body as T;
}

async function accepted(response: Response) {
  if (response.ok) return;
  const body = await readBody(response);
  throw new IfoodApiError(errorMessage(response.status, body), response.status, body);
}

const form = (values: Record<string, string>) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(values).toString()
});

/* ---------- autenticação (fluxo distribuído) ---------- */

/** Passo 1: código de vínculo que a loja digita no Portal do Parceiro (vale 10 minutos). */
export async function requestUserCode() {
  return json<IfoodUserCode>(await call('/authentication/v1.0/oauth/userCode', form({ clientId: ifoodClientId() })));
}

/** Passo 2: troca o código de autorização (gerado no Portal) pelo token da loja. */
export async function exchangeAuthorizationCode(authorizationCode: string, authorizationCodeVerifier: string) {
  return json<IfoodToken>(
    await call(
      '/authentication/v1.0/oauth/token',
      form({
        grantType: 'authorization_code',
        clientId: ifoodClientId(),
        clientSecret: clientSecret(),
        authorizationCode,
        authorizationCodeVerifier
      })
    )
  );
}

/** Renova o token de acesso com o refresh token (a resposta traz um refresh token novo). */
export async function refreshAccessToken(refreshToken: string) {
  return json<IfoodToken>(
    await call(
      '/authentication/v1.0/oauth/token',
      form({
        grantType: 'refresh_token',
        clientId: ifoodClientId(),
        clientSecret: clientSecret(),
        refreshToken
      })
    )
  );
}

/* ---------- lojas ---------- */

export async function listMerchants(token: string) {
  return json<{ id: string; name?: string; corporateName?: string }[]>(
    await call('/merchant/v1.0/merchants', { token })
  );
}

/* ---------- eventos ---------- */

/** Eventos novos da loja. 204 (sem novidade) vira lista vazia. */
export async function pollEvents(token: string, merchantId: string) {
  const response = await call('/events/v1.0/events:polling', { token, headers: { 'x-polling-merchants': merchantId } });
  if (response.status === 204) return [] as IfoodEvent[];
  const events = await json<IfoodEvent[] | null>(response);
  return Array.isArray(events) ? events : [];
}

/** Confirma o recebimento dos eventos; até 2000 por chamada, então envia em lotes. */
export async function acknowledgeEvents(token: string, ids: string[]) {
  for (let start = 0; start < ids.length; start += 1000) {
    const batch = ids.slice(start, start + 1000).map((id) => ({ id }));
    await accepted(
      await call('/events/v1.0/events/acknowledgment', {
        token,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch)
      })
    );
  }
}

/* ---------- pedidos ---------- */

export async function orderDetails(token: string, orderId: string) {
  return json<IfoodOrderDetails>(await call(`/order/v1.0/orders/${encodeURIComponent(orderId)}`, { token }));
}

export type IfoodOrderAction = 'confirm' | 'startPreparation' | 'readyToPickup' | 'dispatch';

/** Ações de etapa: respondem 202 (aceito para processamento). */
export async function orderAction(token: string, orderId: string, action: IfoodOrderAction) {
  await accepted(await call(`/order/v1.0/orders/${encodeURIComponent(orderId)}/${action}`, { token, method: 'POST' }));
}

/** Motivos de cancelamento aceitos para este pedido, na etapa em que ele está. */
export async function cancellationReasons(token: string, orderId: string) {
  const response = await call(`/order/v1.0/orders/${encodeURIComponent(orderId)}/cancellationReasons`, { token });
  if (response.status === 204) return [] as IfoodCancellationReason[];
  const reasons = await json<IfoodCancellationReason[] | null>(response);
  return Array.isArray(reasons) ? reasons : [];
}

export async function requestCancellation(token: string, orderId: string, cancellationCode: string, reason: string) {
  await accepted(
    await call(`/order/v1.0/orders/${encodeURIComponent(orderId)}/requestCancellation`, {
      token,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason, cancellationCode })
    })
  );
}

/* ---------- plataforma de negociação (cliente pediu cancelamento/reembolso) ---------- */

export async function answerDispute(token: string, disputeId: string, accept: boolean, reason: string) {
  await accepted(
    await call(`/order/v1.0/disputes/${encodeURIComponent(disputeId)}/${accept ? 'accept' : 'reject'}`, {
      token,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason })
    })
  );
}

/* ---------- pausa da loja ---------- */

/**
 * Interrupção (pausa) temporária da loja no iFood: POST /merchant/v1.0/merchants/{id}/interruptions com o período.
 * O próprio iFood reabre a loja no fim do período, mesmo se este servidor estiver fora do ar.
 */
export async function createInterruption(
  token: string,
  merchantId: string,
  input: { id: string; description: string; start: string; end: string }
) {
  await accepted(
    await call(`/merchant/v1.0/merchants/${encodeURIComponent(merchantId)}/interruptions`, {
      token,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input)
    })
  );
}

/** Encerra uma pausa antes do fim (a loja decidiu voltar a receber pedidos). */
export async function deleteInterruption(token: string, merchantId: string, interruptionId: string) {
  await accepted(
    await call(
      `/merchant/v1.0/merchants/${encodeURIComponent(merchantId)}/interruptions/${encodeURIComponent(interruptionId)}`,
      { token, method: 'DELETE' }
    )
  );
}
