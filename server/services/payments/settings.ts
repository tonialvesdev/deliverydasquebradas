import { randomBytes } from 'node:crypto';
import type { OnlinePaymentProvider } from '../../../src/types';
import { mutateCollection, readCollection, readCollectionBy } from '../../database/repository';
import { decryptSecret, encryptSecret, secretHint } from './secrets';

/**
 * Gateway de pagamentos de cada loja (conta da loja no Mercado Pago): Pix automático e maquininha. As credenciais
 * ficam sempre criptografadas no banco; o painel só vê o final de cada uma.
 */
const SETTINGS = 'payment-gateway-settings';

export type PixProvider = 'none' | OnlinePaymentProvider;

export type GatewaySettings = {
  id: string;
  businessId: string;
  pixProvider: PixProvider;
  /** Identificador público da loja na URL dos webhooks (não é segredo: quem valida é a assinatura/token). */
  webhookKey: string;
  mercadoPago: { accessToken: string; webhookSecret: string; terminalId: string; terminalName?: string };
  updatedAt: string;
};

type StoredGatewaySettings = Omit<GatewaySettings, 'mercadoPago'> & {
  mercadoPago?: {
    accessTokenEncrypted?: string;
    webhookSecretEncrypted?: string;
    terminalId?: string;
    terminalName?: string;
  };
};

/** Configuração como o painel vê: sem nenhuma credencial em texto. */
export type PublicGatewaySettings = {
  pixProvider: PixProvider;
  mercadoPago: {
    configured: boolean;
    accessTokenHint: string;
    webhookSecretHint: string;
    terminalId: string;
    terminalName?: string;
  };
  /** Pix automático pronto para uso no cardápio. */
  pixReady: boolean;
  /** Maquininha escolhida e conta do Mercado Pago conectada. */
  pointReady: boolean;
  webhookUrls: { mercadopago: string };
  updatedAt: string;
};

const newWebhookKey = () => randomBytes(18).toString('base64url');

function fromStored(saved: StoredGatewaySettings | undefined, businessId: string): GatewaySettings {
  return {
    id: saved?.id ?? businessId,
    businessId,
    // Loja que tinha escolhido o Asaas (que saiu do sistema) volta para "sem Pix automático".
    pixProvider: saved?.pixProvider === 'mercadopago' ? 'mercadopago' : 'none',
    webhookKey: saved?.webhookKey ?? '',
    mercadoPago: {
      accessToken: decryptSecret(saved?.mercadoPago?.accessTokenEncrypted),
      webhookSecret: decryptSecret(saved?.mercadoPago?.webhookSecretEncrypted),
      terminalId: saved?.mercadoPago?.terminalId ?? '',
      terminalName: saved?.mercadoPago?.terminalName
    },
    updatedAt: saved?.updatedAt ?? ''
  };
}

/** Só o que o sistema usa: credenciais antigas de outro gateway saem no próximo salvamento. */
function toStored(value: GatewaySettings): StoredGatewaySettings {
  return {
    id: value.id,
    businessId: value.businessId,
    pixProvider: value.pixProvider,
    webhookKey: value.webhookKey,
    updatedAt: value.updatedAt,
    mercadoPago: {
      accessTokenEncrypted: encryptSecret(value.mercadoPago.accessToken),
      webhookSecretEncrypted: encryptSecret(value.mercadoPago.webhookSecret),
      terminalId: value.mercadoPago.terminalId || undefined,
      terminalName: value.mercadoPago.terminalName || undefined
    }
  };
}

export async function gatewaySettingsFor(businessId: string): Promise<GatewaySettings> {
  const [saved] = await readCollectionBy<StoredGatewaySettings>(SETTINGS, 'businessId', businessId);
  return fromStored(saved, businessId);
}

/** Loja dona da URL de webhook (o identificador vem no caminho). */
export async function gatewaySettingsByWebhookKey(key: string): Promise<GatewaySettings | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) return null;
  const saved = (await readCollection<StoredGatewaySettings>(SETTINGS)).find((item) => item.webhookKey === key);
  return saved ? fromStored(saved, saved.businessId) : null;
}

async function persist(value: GatewaySettings) {
  const record = toStored(value);
  await mutateCollection<StoredGatewaySettings, true>(SETTINGS, (items) => ({
    items: [...items.filter((item) => item.businessId !== value.businessId), record],
    result: true
  }));
}

/** Garante o identificador dos webhooks (o painel mostra a URL antes mesmo de salvar credenciais). */
export async function ensureWebhookKey(businessId: string) {
  const current = await gatewaySettingsFor(businessId);
  if (current.webhookKey) return current;
  const created = await mutateCollection<StoredGatewaySettings, StoredGatewaySettings>(SETTINGS, (items) => {
    const existing = items.find((item) => item.businessId === businessId);
    if (existing?.webhookKey) return { items, result: existing };
    const record: StoredGatewaySettings = {
      ...(existing ?? { id: businessId, businessId, pixProvider: 'none', updatedAt: new Date().toISOString() }),
      webhookKey: newWebhookKey()
    };
    return { items: [...items.filter((item) => item.businessId !== businessId), record], result: record };
  });
  return fromStored(created ?? undefined, businessId);
}

export const mercadoPagoConnected = (settings: GatewaySettings) => Boolean(settings.mercadoPago.accessToken);

/**
 * Pix online (QR Code com o valor e confirmação automática) ligado no sistema todo? Depende do gateway de
 * pagamentos do Delivery das Quebradas, que ainda está sendo preparado: até lá fica desligado (PIX_ONLINE_ATIVO=1 liga).
 * Desligado, a loja só cadastra a chave e o cliente paga o Pix na entrega ou na retirada.
 */
export const pixOnlineAtivo = () => process.env.PIX_ONLINE_ATIVO?.trim() === '1';

/** Provedor que gera o Pix automático agora, ou null (o cardápio continua com o Pix estático). */
export function activePixProvider(settings: GatewaySettings): OnlinePaymentProvider | null {
  if (!pixOnlineAtivo()) return null;
  return settings.pixProvider === 'mercadopago' && mercadoPagoConnected(settings) ? 'mercadopago' : null;
}

export const pointReady = (settings: GatewaySettings) =>
  mercadoPagoConnected(settings) && Boolean(settings.mercadoPago.terminalId);

export function publicGatewaySettings(settings: GatewaySettings, origin: string): PublicGatewaySettings {
  const base = origin.replace(/\/$/, '');
  return {
    pixProvider: settings.pixProvider,
    mercadoPago: {
      configured: mercadoPagoConnected(settings),
      accessTokenHint: secretHint(settings.mercadoPago.accessToken),
      webhookSecretHint: secretHint(settings.mercadoPago.webhookSecret),
      terminalId: settings.mercadoPago.terminalId,
      terminalName: settings.mercadoPago.terminalName
    },
    pixReady: Boolean(activePixProvider(settings)),
    pointReady: pointReady(settings),
    webhookUrls: {
      mercadopago: settings.webhookKey ? `${base}/api/payments/webhooks/mercadopago/${settings.webhookKey}` : ''
    },
    updatedAt: settings.updatedAt
  };
}

const secretInput = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 400) : '');
const objectInput = (value: unknown) => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});

/**
 * Valida e grava. Credencial vazia mantém a atual (o painel nunca recebe a credencial para
 * reenviar); `remove: true` apaga as credenciais do Mercado Pago.
 */
export async function saveGatewaySettings(
  businessId: string,
  body: unknown
): Promise<{ value: GatewaySettings } | { error: string }> {
  const input = objectInput(body);
  const current = await ensureWebhookKey(businessId);
  const mp = objectInput(input.mercadoPago);
  const pixProvider: PixProvider =
    input.pixProvider === 'mercadopago' || input.pixProvider === 'none' ? input.pixProvider : current.pixProvider;

  const mercadoPago =
    mp.remove === true
      ? { accessToken: '', webhookSecret: '', terminalId: '', terminalName: undefined }
      : {
          accessToken: secretInput(mp.accessToken) || current.mercadoPago.accessToken,
          webhookSecret: secretInput(mp.webhookSecret) || current.mercadoPago.webhookSecret,
          terminalId:
            typeof mp.terminalId === 'string' ? mp.terminalId.trim().slice(0, 120) : current.mercadoPago.terminalId,
          terminalName:
            typeof mp.terminalName === 'string'
              ? mp.terminalName.trim().slice(0, 120) || undefined
              : current.mercadoPago.terminalName
        };
  if (mercadoPago.accessToken && !/^(APP_USR|TEST)-[\w-]{10,}$/.test(mercadoPago.accessToken))
    return {
      error:
        'O access token do Mercado Pago começa com APP_USR- (produção) ou TEST- (teste). Confira se copiou o token inteiro.'
    };
  if (mercadoPago.terminalId && !mercadoPago.accessToken)
    return { error: 'Conecte a conta do Mercado Pago antes de escolher a maquininha.' };

  const value: GatewaySettings = { ...current, pixProvider, mercadoPago, updatedAt: new Date().toISOString() };
  if (pixProvider === 'mercadopago' && !mercadoPagoConnected(value))
    return { error: 'Para gerar o Pix pelo Mercado Pago, informe o access token da sua conta.' };
  await persist(value);
  return { value };
}
