import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { MetaIntegrationStatus, MetaLead } from '../../src/types';
import { mutateCollection, readCollection, readCollectionBy } from '../database/repository';

type MetaServerConfig = {
  appSecret: string;
  graphVersion: string;
  verifyToken: string;
  encryptionKey: string;
  publicBaseUrl: string;
};

type MetaConnection = {
  id: string;
  businessId: string;
  pixelId: string;
  pixelName: string;
  pageId: string;
  pageName: string;
  encryptedAccessToken: string;
  encryptedPageAccessToken: string;
  leadWebhookActive: boolean;
  createdAt: string;
  updatedAt: string;
};

type GraphError = { error?: { message?: string } };
type GraphAsset = { id?: string; name?: string; access_token?: string };
type GraphLead = {
  id?: string;
  created_time?: string;
  ad_id?: string;
  form_id?: string;
  field_data?: { name?: string; values?: unknown[] }[];
};

const env = (name: string) => process.env[name]?.trim() || '';

export function getMetaServerConfig(): MetaServerConfig {
  return {
    appSecret: env('META_APP_SECRET'),
    graphVersion: env('META_GRAPH_VERSION') || env('WHATSAPP_GRAPH_VERSION'),
    verifyToken: env('META_LEADS_VERIFY_TOKEN'),
    encryptionKey: env('META_TOKEN_ENCRYPTION_KEY') || env('WHATSAPP_TOKEN_ENCRYPTION_KEY'),
    publicBaseUrl: env('META_PUBLIC_BASE_URL').replace(/\/$/, '')
  };
}

export function getMetaServerMissing() {
  const config = getMetaServerConfig();
  const required: [keyof MetaServerConfig, string][] = [
    ['appSecret', 'META_APP_SECRET'],
    ['graphVersion', 'META_GRAPH_VERSION'],
    ['verifyToken', 'META_LEADS_VERIFY_TOKEN'],
    ['encryptionKey', 'META_TOKEN_ENCRYPTION_KEY'],
    ['publicBaseUrl', 'META_PUBLIC_BASE_URL']
  ];
  return required.filter(([key]) => !config[key]).map(([, name]) => name);
}

export const normalizeMetaId = (value: unknown) => (typeof value === 'string' ? value.replace(/\D/g, '') : '');

const encryptionKey = () => createHash('sha256').update(getMetaServerConfig().encryptionKey).digest();

function encryptSecret(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join(
    '.'
  );
}

function decryptSecret(value: string) {
  const [iv, tag, encrypted] = value.split('.');
  if (!iv || !tag || !encrypted) throw new Error('A credencial Meta armazenada está inválida. Reconecte a integração.');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8');
}

async function graph<T>(path: string, accessToken: string, options?: RequestInit): Promise<T> {
  const { graphVersion } = getMetaServerConfig();
  const response = await fetch(`https://graph.facebook.com/${graphVersion}/${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...options?.headers }
  });
  const body = (await response.json().catch(() => ({}))) as T & GraphError;
  if (!response.ok) throw new Error(body.error?.message || `A Meta respondeu com status ${response.status}.`);
  return body;
}

async function connectionForBusiness(businessId: string) {
  return (await readCollectionBy<MetaConnection>('meta-connections', 'businessId', businessId))[0] || null;
}

export async function findMetaConnectionByPageId(pageId: string) {
  return (await readCollection<MetaConnection>('meta-connections')).find((item) => item.pageId === pageId) || null;
}

export async function getMetaIntegrationStatus(businessId: string): Promise<MetaIntegrationStatus> {
  const missing = getMetaServerMissing();
  const connection = await connectionForBusiness(businessId);
  const leads = await readCollectionBy<MetaLead>('meta-leads', 'businessId', businessId);
  const lastLeadAt = leads.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))[0]?.receivedAt;
  return {
    configured: Boolean(connection),
    serverReady: missing.length === 0,
    missing,
    leadWebhookActive: Boolean(connection?.leadWebhookActive),
    capiReady: Boolean(connection),
    leadsReceived: leads.length,
    lastLeadAt,
    webhookPath: '/api/meta/webhook',
    webhookUrl: getMetaServerConfig().publicBaseUrl
      ? `${getMetaServerConfig().publicBaseUrl}/api/meta/webhook`
      : undefined,
    ...(connection
      ? {
          pixelId: connection.pixelId,
          pixelName: connection.pixelName,
          pageId: connection.pageId || undefined,
          pageName: connection.pageName || undefined
        }
      : {})
  };
}

export async function connectMetaIntegration(input: {
  businessId: string;
  pixelId: string;
  pageId?: string;
  accessToken: string;
}) {
  const missing = getMetaServerMissing();
  if (missing.length) throw new Error('A integração Meta ainda não foi habilitada no servidor.');

  const pixelId = normalizeMetaId(input.pixelId);
  const pageId = normalizeMetaId(input.pageId || '');
  const accessToken = input.accessToken.trim();
  if (!pixelId) throw new Error('Informe um ID de Pixel ou Dataset válido.');
  if (accessToken.length < 20) throw new Error('Informe um token de acesso válido da Meta.');

  const pixel = await graph<GraphAsset>(`${pixelId}?fields=id,name`, accessToken);
  if (normalizeMetaId(pixel.id) !== pixelId) throw new Error('O Pixel autorizado não corresponde ao ID informado.');

  let pageName = '';
  let pageAccessToken = accessToken;
  let leadWebhookActive = false;
  if (pageId) {
    const page = await graph<GraphAsset>(`${pageId}?fields=id,name,access_token`, accessToken);
    if (normalizeMetaId(page.id) !== pageId) throw new Error('A Página autorizada não corresponde ao ID informado.');
    pageName = page.name || '';
    pageAccessToken = page.access_token || accessToken;
    await graph(`${pageId}/subscribed_apps?subscribed_fields=leadgen`, pageAccessToken, { method: 'POST', body: '{}' });
    leadWebhookActive = true;
  }

  const previous = await connectionForBusiness(input.businessId);
  const now = new Date().toISOString();
  const connection: MetaConnection = {
    id: input.businessId,
    businessId: input.businessId,
    pixelId,
    pixelName: pixel.name || `Pixel ${pixelId}`,
    pageId,
    pageName,
    encryptedAccessToken: encryptSecret(accessToken),
    encryptedPageAccessToken: encryptSecret(pageAccessToken),
    leadWebhookActive,
    createdAt: previous?.createdAt || now,
    updatedAt: now
  };
  await mutateCollection<MetaConnection, true>('meta-connections', (items) => ({
    items: [...items.filter((item) => item.businessId !== input.businessId), connection],
    result: true
  }));
  return getMetaIntegrationStatus(input.businessId);
}

export async function disconnectMetaIntegration(businessId: string) {
  const connection = await connectionForBusiness(businessId);
  if (connection?.pageId) {
    try {
      await graph(`${connection.pageId}/subscribed_apps`, decryptSecret(connection.encryptedPageAccessToken), {
        method: 'DELETE'
      });
    } catch {
      // A remoção local não deve ficar bloqueada por token expirado na Meta.
    }
  }
  await mutateCollection<MetaConnection, true>('meta-connections', (items) => ({
    items: items.filter((item) => item.businessId !== businessId),
    result: true
  }));
  return getMetaIntegrationStatus(businessId);
}

export function verifyMetaSignature(body: Buffer, signature: string) {
  const secret = getMetaServerConfig().appSecret;
  if (!secret || !signature) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  return signature.length === expected.length && timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

export function mapMetaLeadFields(fieldData: GraphLead['field_data']) {
  return Object.fromEntries(
    (fieldData || []).flatMap((field) => {
      const name = String(field.name || '').trim();
      if (!name) return [];
      return [[name, (field.values || []).map((value) => String(value)).join(', ')]];
    })
  );
}

export async function importMetaLead(pageId: string, providerId: string) {
  const connection = await findMetaConnectionByPageId(pageId);
  if (!connection) return null;
  const pageToken = decryptSecret(connection.encryptedPageAccessToken);
  const lead = await graph<GraphLead>(`${providerId}?fields=id,created_time,ad_id,form_id,field_data`, pageToken);
  if (!lead.id) throw new Error('A Meta não devolveu o identificador do lead.');

  const receivedAt = new Date().toISOString();
  const item: MetaLead = {
    id: `${connection.businessId}:${lead.id}`,
    businessId: connection.businessId,
    providerId: lead.id,
    pageId,
    formId: lead.form_id,
    adId: lead.ad_id,
    fields: mapMetaLeadFields(lead.field_data),
    status: 'new',
    createdAt: lead.created_time || receivedAt,
    receivedAt
  };
  await mutateCollection<MetaLead, true>('meta-leads', (items) => ({
    items: [...items.filter((existing) => existing.id !== item.id), item],
    result: true
  }));
  return item;
}

export async function sendMetaCrmEvent(
  businessId: string,
  input: { eventName: string; leadId: string; value?: number; currency?: string }
) {
  const connection = await connectionForBusiness(businessId);
  if (!connection) throw new Error('Conecte a integração Meta antes de enviar conversões.');
  const event = {
    event_name: input.eventName,
    event_time: Math.floor(Date.now() / 1000),
    action_source: 'system_generated',
    event_source: 'crm',
    user_data: { lead_id: input.leadId },
    ...(input.value === undefined ? {} : { custom_data: { value: input.value, currency: input.currency || 'BRL' } })
  };
  return graph<{ events_received?: number }>(
    `${connection.pixelId}/events`,
    decryptSecret(connection.encryptedAccessToken),
    {
      method: 'POST',
      body: JSON.stringify({ data: [event] })
    }
  );
}
