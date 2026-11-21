import type { User } from '../../types';
import { ApiError, apiRequest as request, type AdminUser } from './client';
import { getStoredToken } from '../session/store';

/**
 * API da verificação em duas etapas (server/routes/security.ts) e dos pedidos da
 * LGPD (server/routes/privacy.ts). Fica num arquivo próprio para não inchar o client.ts.
 */

/** Resposta do login quando a conta tem 2FA: só o desafio, ainda sem sessão. */
export type TwoFactorMethods = { totp: boolean; whatsapp: boolean; whatsappPhone: string };
export type TwoFactorChallenge = {
  twoFactorRequired: true;
  challenge: string;
  expiresAt: string;
  /** Formas que a conta tem. Servidor antigo não manda: vale só o aplicativo. */
  methods?: TwoFactorMethods;
  /** Código já mandado no WhatsApp (número mascarado), ou o motivo de não ter ido. */
  whatsappSent?: string;
  whatsappError?: string;
};
export type TwoFactorLoginResult = {
  user: User;
  token: string;
  method: 'totp' | 'whatsapp' | 'recovery';
  recoveryRemaining: number;
};
export type TwoFactorStatus = TwoFactorMethods & {
  enabled: boolean;
  enabledAt?: string;
  recoveryRemaining: number;
  secretUnreadable: boolean;
  demo: boolean;
  recommended: boolean;
};

export type PrivacyRequestView = {
  id: string;
  type: 'customer_export' | 'customer_anonymize' | 'account_export';
  createdAt: string;
  requestedBy: { userId: string; name: string; email: string };
  subject: string;
  orderNumbers?: number[];
  counts?: Record<string, number>;
};

export type AdminUserWithSecurity = AdminUser & { twoFactorEnabled?: boolean };

export const isTwoFactorChallenge = (value: unknown): value is TwoFactorChallenge =>
  Boolean(value && typeof value === 'object' && (value as { twoFactorRequired?: unknown }).twoFactorRequired === true);

/** Erro da segunda etapa: `restart` diz que o desafio acabou e é preciso digitar a senha de novo. */
export class TwoFactorError extends ApiError {
  readonly restart: boolean;
  constructor(message: string, status: number, restart: boolean) {
    super(message, status);
    this.restart = restart;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  } catch {
    throw new TwoFactorError('Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.', 0, false);
  }
  const data = (await response.json().catch(() => null)) as (T & { message?: string; restart?: boolean }) | null;
  if (!response.ok)
    throw new TwoFactorError(
      data?.message || 'Não foi possível concluir a solicitação.',
      response.status,
      Boolean(data?.restart)
    );
  return data as T;
}

/** Baixa um JSON autenticado como arquivo. */
async function downloadJson(url: string, fallbackName: string) {
  const token = getStoredToken();
  let response: Response;
  try {
    response = await fetch(url, { headers: token ? { 'x-session-token': token } : {} });
  } catch {
    throw new ApiError('Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.', 0);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(body?.message || 'Não foi possível exportar os dados.', response.status);
  }
  const fileName = /filename="?([^";]+)"?/.exec(response.headers.get('content-disposition') || '')?.[1] || fallbackName;
  const blob = await response.blob();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return fileName;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export const securityApi = {
  /** Segunda etapa do login (sem sessão ainda). */
  loginTwoFactor: (challenge: string, code: string) =>
    postJson<TwoFactorLoginResult>('/api/auth/login/two-factor', { challenge, code }),
  /** Manda (ou reenvia) o código do login no WhatsApp da conta. */
  loginWhatsappCode: (challenge: string) =>
    postJson<{ phone: string; expiresAt: string }>('/api/auth/login/two-factor/whatsapp', { challenge }),
  startWhatsappTwoFactor: (password: string, phone: string) =>
    request<{ phone: string; expiresAt: string }>('/api/security/two-factor/whatsapp/setup', json({ password, phone })),
  confirmWhatsappTwoFactor: (code: string) =>
    request<{ recoveryCodes: string[]; message: string }>('/api/security/two-factor/whatsapp/confirm', json({ code })),
  sendWhatsappTwoFactorCode: () =>
    request<{ phone: string; expiresAt: string }>('/api/security/two-factor/whatsapp/send-code', json({})),
  retentionSettings: () => request<{ conversationDays: number }>('/api/privacy/retention', { cache: 'no-store' }),
  saveRetentionSettings: (conversationDays: number) =>
    request<{ conversationDays: number }>('/api/privacy/retention', {
      method: 'PUT',
      body: JSON.stringify({ conversationDays })
    }),
  twoFactorStatus: () => request<TwoFactorStatus>('/api/security/two-factor', { cache: 'no-store' }),
  startTwoFactor: (password: string) =>
    request<{ secret: string; uri: string }>('/api/security/two-factor/setup', json({ password })),
  confirmTwoFactor: (code: string) =>
    request<{ recoveryCodes: string[]; message: string }>('/api/security/two-factor/confirm', json({ code })),
  regenerateRecoveryCodes: (code: string) =>
    request<{ recoveryCodes: string[]; message: string }>('/api/security/two-factor/recovery-codes', json({ code })),
  disableTwoFactor: (password: string, code: string, method?: 'totp' | 'whatsapp') =>
    request<{ message: string }>('/api/security/two-factor/disable', json({ password, code, method })),
  adminDisableTwoFactor: (userId: string) =>
    request<{ disabled: boolean }>(`/api/access/admin/users/${encodeURIComponent(userId)}/two-factor/disable`, {
      method: 'POST'
    }),
  exportCustomer: (customerId: string) =>
    downloadJson(`/api/privacy/customers/${encodeURIComponent(customerId)}/export`, 'dados-do-cliente.json'),
  anonymizeCustomer: (customerId: string, password: string, confirmation: string) =>
    request<{ message: string; request: PrivacyRequestView }>(
      `/api/privacy/customers/${encodeURIComponent(customerId)}/anonymize`,
      json({ password, confirmation })
    ),
  exportAccount: () => downloadJson('/api/privacy/account/export', 'meus-dados-maispedido.json'),
  privacyRequests: () => request<{ requests: PrivacyRequestView[] }>('/api/privacy/requests', { cache: 'no-store' })
};
