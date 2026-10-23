import type { AccessSummary, Business, DashboardData, Diagnostic, MenuProduct, MetaIntegrationStatus, MetaLead, OrderFulfillment, OrderImportResult, PublicStorefront, SalesPeriodSummary, StorefrontCustomerAddress, StorefrontDelivery, StorefrontOrder, StorefrontOrderStatus, StorefrontSettings, SubscriptionPlanId, User, WhatsAppMessage, WhatsAppStatus } from '../../types';
import { clearStoredSession, getStoredToken, markSessionExpired } from '../session/store';

/** Erro de API com o status HTTP, para o chamador decidir o que fazer (401, 404, 400...). */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(url: string, options?: RequestInit, handlesSessionExpiration = true): Promise<T> {
  const token = getStoredToken();
  let response: Response;

  try {
    response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'x-session-token': token } : {}),
        ...options?.headers,
      },
    });
  } catch {
    throw new ApiError('Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.', 0);
  }

  // Sessão inválida (servidor reiniciou, token expirado): limpa o estado local
  // uma única vez para que a aplicação redirecione em vez de travar numa tela sem saída.
  if (response.status === 401 && handlesSessionExpiration) {
    clearStoredSession();
    markSessionExpired();
    throw new ApiError('Sua sessão expirou. Entre novamente.', 401);
  }

  const body = (await response.json().catch(() => null)) as { message?: string } | null;

  if (!response.ok) {
    throw new ApiError(body?.message || 'Não foi possível concluir a solicitação.', response.status);
  }

  return body as T;
}

type AuthResponse = { user: User; business?: Business; token: string };

/** Pedido lançado pelo PDV ou importado do WhatsApp; o servidor recalcula os totais. */
export type StaffOrderPayload = {
  source?: 'pdv' | 'whatsapp';
  externalId?: string;
  status?: 'waiting' | 'preparing';
  customerName: string;
  customerPhone: string;
  fulfillment: OrderFulfillment;
  tableNumber?: number;
  address?: StorefrontCustomerAddress;
  addressText?: string;
  items: { productId?: string; name: string; quantity: number; unitPrice: number }[];
  deliveryFee: number;
  paymentLabel: string;
  note?: string;
  totalPending?: boolean;
};

export const api = {
  register: (payload: Record<string, string>) =>
    request<AuthResponse>('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (email: string, password: string) =>
    request<AuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }, false),
  dashboard: () => request<DashboardData>('/api/dashboard'),
  localNetwork: () => request<{ enabled: boolean; networks: { name: string; address: string; origin: string }[] }>('/api/runtime/local-network'),
  access: () => request<{ plans: { id: SubscriptionPlanId; name: string; price: number; interval: string; includes: string[]; note: string }[]; access: AccessSummary }>('/api/access'),
  registerCrmAiInterest: () => request<{ message: string }>('/api/access/interest', { method: 'POST' }),
  updateBusiness: (id: string, payload: Partial<Business>) =>
    request<{ business: Business; diagnostic: Diagnostic }>(`/api/businesses/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  updateProfile: (payload: { avatarUrl: string }) =>
    request<{ user: User }>('/api/profile', { method: 'PUT', body: JSON.stringify(payload) }),
  importOrders: (id: string, csv: string) => request<OrderImportResult>(`/api/businesses/${id}/orders/import`, { method: 'POST', body: JSON.stringify({ csv }) }),
  salesPeriod: (id: string, from: string, to: string) => request<SalesPeriodSummary>(`/api/businesses/${id}/sales-period?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  /** Credenciais da demonstração; indisponível quando o servidor não as expõe. */
  demoCredentials: () => request<{ email: string; password: string }>('/api/demo'),
  whatsappStatus: () => request<WhatsAppStatus>('/api/whatsapp/status'),
  whatsappSignupConfig: () => request<{ ready: boolean; appId: string; configId: string; graphVersion: string; missing: string[] }>('/api/whatsapp/embedded-signup/config'),
  completeWhatsAppSignup: (code: string, phoneNumberId: string, businessAccountId: string) => request<WhatsAppStatus>('/api/whatsapp/embedded-signup/complete', { method: 'POST', body: JSON.stringify({ code, phoneNumberId, businessAccountId }) }),
  whatsappMessages: () => request<WhatsAppMessage[]>('/api/whatsapp/messages'),
  sendWhatsAppMessage: (to: string, text: string) => request<WhatsAppMessage>('/api/whatsapp/messages', { method: 'POST', body: JSON.stringify({ to, text }) }),
  metaStatus: () => request<MetaIntegrationStatus>('/api/meta/status'),
  connectMeta: (payload: { pixelId: string; pageId: string; accessToken: string }) => request<MetaIntegrationStatus>('/api/meta/connect', { method: 'POST', body: JSON.stringify(payload) }),
  disconnectMeta: () => request<MetaIntegrationStatus>('/api/meta/connection', { method: 'DELETE' }),
  metaLeads: () => request<MetaLead[]>('/api/meta/leads'),
  sendMetaEvent: (payload: { eventName: string; leadId: string; value?: number; currency?: string }) => request<{ events_received?: number }>('/api/meta/events', { method: 'POST', body: JSON.stringify(payload) }),
  geocodeAddress: (payload: { cep: string; street: string; number: string; neighborhood: string; city: string; state: string }) =>
    request<{ latitude: number; longitude: number; precision: 'house' | 'street'; displayName: string }>('/api/geocoding/address', { method: 'POST', body: JSON.stringify(payload) }),
  storefrontAdmin: () => request<{ settings: StorefrontSettings; products: MenuProduct[]; delivery: StorefrontDelivery | null }>('/api/storefront'),
  saveStorefrontCatalog: (products: Array<Omit<MenuProduct, 'businessId'> | MenuProduct>) => request<MenuProduct[]>('/api/storefront/catalog', { method: 'PUT', body: JSON.stringify({ products }) }),
  saveStorefrontDelivery: (delivery: Pick<StorefrontDelivery, 'address' | 'zones'>) => request<StorefrontDelivery>('/api/storefront/delivery', { method: 'PUT', body: JSON.stringify(delivery) }),
  saveStorefrontSettings: (settings: Partial<StorefrontSettings>) => request<StorefrontSettings>('/api/storefront/settings', { method: 'PUT', body: JSON.stringify(settings) }),
  storefrontOrders: () => request<StorefrontOrder[]>('/api/storefront/orders'),
  createStaffOrder: (payload: StaffOrderPayload) => request<StorefrontOrder>('/api/storefront/orders', { method: 'POST', body: JSON.stringify(payload) }),
  updateStaffOrder: (id: string, payload: StaffOrderPayload) => request<StorefrontOrder>(`/api/storefront/orders/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  updateStorefrontOrder: (id: string, status: StorefrontOrderStatus) => request<StorefrontOrder>(`/api/storefront/orders/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  publicStorefront: (slug: string) => request<PublicStorefront>(`/api/storefront/public/${encodeURIComponent(slug)}`, undefined, false),
  storefrontQuote: (slug: string, payload: { fulfillment: 'delivery' | 'pickup'; subtotal: number; address?: StorefrontCustomerAddress }) => request<{ fee: number; minimumOrder: number; total: number; zoneId?: string }>(`/api/storefront/public/${encodeURIComponent(slug)}/quote`, { method: 'POST', body: JSON.stringify(payload) }, false),
  createStorefrontOrder: (slug: string, payload: Record<string, unknown>) => request<StorefrontOrder>(`/api/storefront/public/${encodeURIComponent(slug)}/orders`, { method: 'POST', body: JSON.stringify(payload) }, false),
  publicStorefrontOrder: (token: string) => request<StorefrontOrder>(`/api/storefront/public/orders/${encodeURIComponent(token)}`, undefined, false),
};
