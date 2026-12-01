import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from 'node:crypto';
import type { WhatsAppStatus } from '../../src/types';
import { mutateCollection, readCollection, readCollectionBy } from '../database/repository';
import { quedaAberta } from './avisoWhatsappCaiu';
import { baixarMidiaWeb, enviarBotoesWeb, enviarTextoWeb, estadoWeb, pararWebAoTrocarDeConexao } from './whatsappWeb';

type MetaConfig = {
  appId: string;
  appSecret: string;
  configId: string;
  verifyToken: string;
  graphVersion: string;
  encryptionKey: string;
};

type WhatsAppConnection = {
  id: string;
  businessId: string;
  /** 'web': QR Code ou número (WhatsApp Web, whatsappWeb.ts). Sem o campo: a conexão oficial da Meta. */
  provider?: 'meta' | 'web';
  businessAccountId: string;
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName: string;
  encryptedAccessToken: string;
  /** PIN da verificação em duas etapas definido ao registrar o número. Necessário para registrar de novo. */
  encryptedPin?: string;
  createdAt: string;
  updatedAt: string;
};

const env = (name: string) => process.env[name]?.trim() || '';

export function getMetaConfig(): MetaConfig {
  return {
    appId: env('META_APP_ID'),
    appSecret: env('META_APP_SECRET'),
    configId: env('WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID'),
    verifyToken: env('WHATSAPP_VERIFY_TOKEN'),
    graphVersion: env('WHATSAPP_GRAPH_VERSION'),
    encryptionKey: env('WHATSAPP_TOKEN_ENCRYPTION_KEY')
  };
}

const key = () => createHash('sha256').update(getMetaConfig().encryptionKey).digest();
const encrypt = (plain: string) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join(
    '.'
  );
};
const decrypt = (value: string) => {
  const [iv, tag, encrypted] = value.split('.');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8');
};

const serverMissing = () => {
  const config = getMetaConfig();
  const values: [keyof MetaConfig, string][] = [
    ['appId', 'META_APP_ID'],
    ['appSecret', 'META_APP_SECRET'],
    ['configId', 'WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID'],
    ['verifyToken', 'WHATSAPP_VERIFY_TOKEN'],
    ['graphVersion', 'WHATSAPP_GRAPH_VERSION'],
    ['encryptionKey', 'WHATSAPP_TOKEN_ENCRYPTION_KEY']
  ];
  return values.filter(([key]) => !config[key]).map(([, name]) => name);
};

export function getEmbeddedSignupConfig() {
  const config = getMetaConfig();
  const missing = serverMissing();
  return {
    ready: missing.length === 0,
    appId: config.appId,
    configId: config.configId,
    graphVersion: config.graphVersion,
    missing
  };
}

export async function getConnectionForBusiness(businessId: string) {
  return (await readCollectionBy<WhatsAppConnection>('whatsapp-connections', 'businessId', businessId))[0] || null;
}

export async function findConnectionByPhoneNumberId(phoneNumberId: string) {
  if (!phoneNumberId) return null;
  return (
    (await readCollection<WhatsAppConnection>('whatsapp-connections')).find(
      (item) => item.provider !== 'web' && item.phoneNumberId === phoneNumberId
    ) || null
  );
}

/**
 * Pelo WhatsApp Web não há a janela de 24 horas nem modelos aprovados: a loja pode escrever quando quiser
 * (é ela quem responde pelo número). Os avisos e automações usam isto para não pular a mensagem.
 */
export async function semJanelaDe24Horas(businessId: string) {
  return (await getConnectionForBusiness(businessId))?.provider === 'web';
}

export async function getWhatsAppStatus(businessId: string): Promise<WhatsAppStatus> {
  const missing = serverMissing();
  const connection = await getConnectionForBusiness(businessId);
  const web = estadoWeb(businessId);
  const aberta = await quedaAberta(businessId);
  const queda = aberta ? { motivo: aberta.motivo, desde: aberta.desde } : undefined;
  if (connection?.provider === 'web')
    return {
      queda,
      configured: true,
      provider: 'web',
      signupReady: missing.length === 0,
      missing,
      displayPhoneNumber: connection.displayPhoneNumber,
      verifiedName: connection.verifiedName,
      web
    };
  return {
    configured: missing.length === 0 && Boolean(connection),
    provider: connection ? 'meta' : undefined,
    signupReady: missing.length === 0,
    missing,
    web,
    queda,
    ...(connection
      ? {
          phoneNumberId: connection.phoneNumberId,
          businessAccountId: connection.businessAccountId,
          displayPhoneNumber: connection.displayPhoneNumber,
          verifiedName: connection.verifiedName
        }
      : {})
  };
}

async function graph<T>(path: string, accessToken: string, options?: RequestInit): Promise<T> {
  const config = getMetaConfig();
  const response = await fetch(`https://graph.facebook.com/${config.graphVersion}/${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...options?.headers }
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number } };
  // O código da Meta (ex.: 131047 = fora da janela de 24 h) fica no erro para quem precisar decidir o que fazer.
  if (!response.ok)
    throw Object.assign(new Error(body.error?.message || `A Meta respondeu com status ${response.status}.`), {
      code: body.error?.code
    });
  return body;
}

/** Código de erro da Meta quando o número já tem verificação em duas etapas com outro PIN. */
const PIN_MISMATCH_CODE = 133005;

export async function completeEmbeddedSignup(input: {
  businessId: string;
  code: string;
  phoneNumberId: string;
  businessAccountId: string;
}) {
  const config = getMetaConfig();
  const missing = serverMissing();
  if (missing.length) throw new Error(`A conexão oficial ainda não foi habilitada no servidor.`);

  const params = new URLSearchParams({ client_id: config.appId, client_secret: config.appSecret, code: input.code });
  const tokenResponse = await fetch(`https://graph.facebook.com/${config.graphVersion}/oauth/access_token?${params}`);
  const tokenBody = (await tokenResponse.json().catch(() => ({}))) as {
    access_token?: string;
    error?: { message?: string };
  };
  if (!tokenResponse.ok || !tokenBody.access_token)
    throw new Error(tokenBody.error?.message || 'A Meta não devolveu um token válido.');

  const phone = await graph<{
    id: string;
    display_phone_number?: string;
    verified_name?: string;
    is_on_biz_app?: boolean;
    platform_type?: string;
  }>(
    `${input.phoneNumberId}?fields=id,display_phone_number,verified_name,is_on_biz_app,platform_type`,
    tokenBody.access_token
  );
  if (phone.id !== input.phoneNumberId) throw new Error('O número autorizado não corresponde ao número selecionado.');
  await graph(`${input.businessAccountId}/subscribed_apps`, tokenBody.access_token, { method: 'POST', body: '{}' });

  // Sem o registro, o número não envia nem recebe. Quem também usa o app WhatsApp Business (coexistência) ou já está
  // na Cloud API não passa por ele: o número já está registrado, e um PIN novo seria recusado.
  let pin: string | undefined;
  if (!phone.is_on_biz_app && phone.platform_type !== 'CLOUD_API') {
    pin = String(randomInt(0, 1_000_000)).padStart(6, '0');
    try {
      await graph(`${input.phoneNumberId}/register`, tokenBody.access_token, {
        method: 'POST',
        body: JSON.stringify({ messaging_product: 'whatsapp', pin })
      });
    } catch (error) {
      if ((error as { code?: number }).code === PIN_MISMATCH_CODE)
        throw new Error(
          'Este número já tem verificação em duas etapas com outro PIN. Desative a verificação no WhatsApp Manager e conecte de novo.'
        );
      throw error;
    }
  }

  // A loja passa para a conexão oficial: a do WhatsApp Web (se houver) é encerrada.
  await pararWebAoTrocarDeConexao(input.businessId);
  const now = new Date().toISOString();
  const connection: WhatsAppConnection = {
    id: input.businessId,
    provider: 'meta',
    businessId: input.businessId,
    businessAccountId: input.businessAccountId,
    phoneNumberId: input.phoneNumberId,
    displayPhoneNumber: phone.display_phone_number || '',
    verifiedName: phone.verified_name || '',
    encryptedAccessToken: encrypt(tokenBody.access_token),
    encryptedPin: pin ? encrypt(pin) : undefined,
    createdAt: now,
    updatedAt: now
  };
  await mutateCollection<WhatsAppConnection, true>('whatsapp-connections', (items) => ({
    items: [...items.filter((item) => item.businessId !== input.businessId), connection],
    result: true
  }));
  return connection;
}

export async function sendWhatsAppText(businessId: string, to: string, text: string) {
  const connection = await getConnectionForBusiness(businessId);
  if (!connection) throw new Error('Conecte o WhatsApp da loja antes de enviar mensagens.');
  if (connection.provider === 'web') return enviarTextoWeb(businessId, to, text);
  const body = await graph<{ messages?: { id: string }[] }>(
    `${connection.phoneNumberId}/messages`,
    decrypt(connection.encryptedAccessToken),
    {
      method: 'POST',
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { preview_url: false, body: text }
      })
    }
  );
  const providerId = body.messages?.[0]?.id;
  if (!providerId) throw new Error('A Meta não devolveu o identificador da mensagem.');
  return providerId;
}

/** O arquivo vem de um endereço que a Meta informa: só seguimos os dela, para o token nunca ir a outro lugar. */
const metaMediaUrl = (value: unknown) => {
  try {
    const url = new URL(String(value));
    const host = url.hostname;
    const trusted = ['fbsbx.com', 'facebook.com', 'fbcdn.net', 'whatsapp.net'].some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    );
    return url.protocol === 'https:' && trusted ? url : null;
  } catch {
    return null;
  }
};

/**
 * Baixa um arquivo recebido (áudio, imagem…) pela Cloud API: GET /{media-id} devolve um endereço temporário e o
 * tipo; o arquivo é baixado desse endereço com o mesmo token. `maxBytes` evita carregar arquivos enormes.
 */
export async function downloadWhatsAppMedia(businessId: string, mediaId: string, maxBytes: number) {
  const connection = await getConnectionForBusiness(businessId);
  if (!connection) throw new Error('Conecte o WhatsApp da loja antes de baixar arquivos.');
  if (connection.provider === 'web') return baixarMidiaWeb(businessId, mediaId, maxBytes);
  const token = decrypt(connection.encryptedAccessToken);
  const info = await graph<{ url?: string; mime_type?: string; file_size?: number }>(
    encodeURIComponent(mediaId),
    token
  );
  const url = metaMediaUrl(info.url);
  if (!url) throw new Error('A Meta devolveu um endereço de arquivo inesperado.');
  if (Number(info.file_size) > maxBytes) throw new Error('Arquivo grande demais.');
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) throw new Error(`A Meta respondeu com status ${response.status} ao baixar o arquivo.`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new Error('Arquivo grande demais.');
  return { bytes, mimeType: info.mime_type || response.headers.get('content-type') || 'application/octet-stream' };
}

export type WhatsAppButton = { id: string; title: string };

/** Mensagem com até 3 botões de resposta. O toque do cliente volta pelo webhook com o `id` do botão. */
export async function sendWhatsAppButtons(businessId: string, to: string, text: string, buttons: WhatsAppButton[]) {
  const connection = await getConnectionForBusiness(businessId);
  if (!connection) throw new Error('Conecte o WhatsApp da loja antes de enviar mensagens.');
  if (connection.provider === 'web') return enviarBotoesWeb(businessId, to, text, buttons);
  const body = await graph<{ messages?: { id: string }[] }>(
    `${connection.phoneNumberId}/messages`,
    decrypt(connection.encryptedAccessToken),
    {
      method: 'POST',
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text },
          action: {
            buttons: buttons.map((button) => ({
              type: 'reply',
              reply: { id: button.id, title: button.title.slice(0, 20) }
            }))
          }
        }
      })
    }
  );
  const providerId = body.messages?.[0]?.id;
  if (!providerId) throw new Error('A Meta não devolveu o identificador da mensagem.');
  return providerId;
}

/** Código de erro da Meta quando a janela de 24 h com o cliente já fechou (só modelo aprovado passa). */
export const OUTSIDE_WINDOW_CODE = 131047;

/**
 * Envia um modelo (template) aprovado. É o único tipo de mensagem que a empresa pode iniciar fora das 24 horas
 * seguintes à última mensagem do cliente. `parameters` preenchem {{1}}, {{2}}… do corpo, em ordem.
 */
export async function sendWhatsAppTemplate(
  businessId: string,
  to: string,
  template: { name: string; language: string; parameters: string[] }
) {
  const connection = await getConnectionForBusiness(businessId);
  if (!connection) throw new Error('Conecte o WhatsApp da loja antes de enviar mensagens.');
  // Modelos aprovados existem só na conexão oficial. Pelo WhatsApp Web, quem chama manda o texto (semJanelaDe24Horas).
  if (connection.provider === 'web') throw new Error('Modelos aprovados são só da conexão oficial da Meta.');
  const body = await graph<{ messages?: { id: string }[] }>(
    `${connection.phoneNumberId}/messages`,
    decrypt(connection.encryptedAccessToken),
    {
      method: 'POST',
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'template',
        template: {
          name: template.name,
          language: { code: template.language },
          ...(template.parameters.length
            ? {
                components: [{ type: 'body', parameters: template.parameters.map((text) => ({ type: 'text', text })) }]
              }
            : {})
        }
      })
    }
  );
  const providerId = body.messages?.[0]?.id;
  if (!providerId) throw new Error('A Meta não devolveu o identificador da mensagem.');
  return providerId;
}
