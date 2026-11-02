import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { deriveSecretKey } from '../../auth/session';
import type { StorefrontOrder } from '../../../src/types';
import { findOne, mutateCollection, readCollectionBy } from '../../database/repository';
import {
  buildNfcePayload,
  cancelNfce,
  consultNfce,
  DEFAULT_FISCAL,
  issueNfce,
  validCnpj,
  validCpf,
  type FiscalInvoice,
  type FiscalSettings,
  type NfcePaymentCode
} from './nfce';

const SETTINGS = 'fiscal-settings';

/** Como fica no banco: o token da Focus NFe vai criptografado (AES-256-GCM), nunca em texto. */
type StoredFiscalSettings = Omit<FiscalSettings, 'token'> & { tokenEncrypted?: string };

// FISCAL_TOKEN_ENCRYPTION_KEY, se definida; senão, derivada do segredo de sessão (o app desktop não tem .env).
const tokenKey = () => {
  const fromEnv = process.env.FISCAL_TOKEN_ENCRYPTION_KEY?.trim();
  return fromEnv ? createHash('sha256').update(fromEnv).digest() : deriveSecretKey('fiscal-token');
};

function encryptToken(plain: string) {
  if (!plain) return undefined;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', tokenKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join(
    '.'
  );
}

/** Token ilegível (a chave mudou): volta vazio e o painel pede para informar de novo. */
function decryptToken(value?: string) {
  if (!value) return '';
  try {
    const [iv, tag, encrypted] = value.split('.');
    const decipher = createDecipheriv('aes-256-gcm', tokenKey(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}
const INVOICES = 'fiscal-invoices';

/** Configuração como o painel vê: o token só aparece mascarado. */
export type PublicFiscalSettings = Omit<FiscalSettings, 'token' | 'id' | 'businessId'> & {
  tokenHint: string;
  configured: boolean;
};

export async function fiscalSettingsFor(businessId: string): Promise<FiscalSettings> {
  const [saved] = await readCollectionBy<StoredFiscalSettings>(SETTINGS, 'businessId', businessId);
  const { tokenEncrypted, ...rest } = saved ?? ({} as Partial<StoredFiscalSettings>);
  return {
    ...DEFAULT_FISCAL,
    ...rest,
    token: decryptToken(tokenEncrypted),
    id: saved?.id ?? businessId,
    businessId,
    updatedAt: saved?.updatedAt ?? '',
    productNcm: { ...(saved?.productNcm ?? {}) }
  };
}

export const fiscalConfigured = (settings: FiscalSettings) => Boolean(settings.token && validCnpj(settings.cnpj));

export function publicFiscalSettings(settings: FiscalSettings): PublicFiscalSettings {
  const { token, id: _id, businessId: _businessId, ...rest } = settings;
  return { ...rest, tokenHint: token ? `••••${token.slice(-4)}` : '', configured: fiscalConfigured(settings) };
}

const onlyDigits = (value: unknown, max: number) =>
  String(value ?? '')
    .replace(/\D/g, '')
    .slice(0, max);

/** Valida e grava. Token vazio mantém o atual (o painel nunca recebe o token para reenviar). */
export async function saveFiscalSettings(
  businessId: string,
  body: unknown
): Promise<{ value: FiscalSettings } | { error: string }> {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const current = await fiscalSettingsFor(businessId);
  const cnpj = onlyDigits(input.cnpj, 14);
  if (cnpj && !validCnpj(cnpj)) return { error: 'CNPJ inválido. Confira os números.' };
  const defaultNcm = onlyDigits(input.defaultNcm, 8);
  if (defaultNcm.length !== 8) return { error: 'O NCM padrão precisa ter 8 dígitos.' };
  const cfop = onlyDigits(input.cfop, 4);
  if (!/^5\d{3}$/.test(cfop))
    return { error: 'O CFOP de venda dentro do estado começa com 5 e tem 4 dígitos (ex.: 5102).' };
  const icmsSituation = onlyDigits(input.icmsSituation, 3);
  if (![2, 3].includes(icmsSituation.length))
    return { error: 'Informe o CSOSN (Simples Nacional, ex.: 102) ou o CST do ICMS (ex.: 00).' };
  const productNcm: Record<string, string> = {};
  if (input.productNcm && typeof input.productNcm === 'object') {
    for (const [productId, ncm] of Object.entries(input.productNcm as Record<string, unknown>).slice(0, 2000)) {
      const value = onlyDigits(ncm, 8);
      if (value && value.length !== 8) return { error: `NCM inválido (${String(ncm)}): precisa ter 8 dígitos.` };
      if (value && value !== defaultNcm) productNcm[productId.slice(0, 80)] = value;
    }
  }
  const token =
    typeof input.token === 'string' && input.token.trim() ? input.token.trim().slice(0, 200) : current.token;
  const value: FiscalSettings = {
    ...current,
    environment: input.environment === 'producao' ? 'producao' : 'homologacao',
    token,
    cnpj,
    defaultNcm,
    productNcm,
    cfop,
    icmsSituation,
    cardCode: input.cardCode === '04' ? '04' : '03',
    autoIssue: input.autoIssue === true,
    updatedAt: new Date().toISOString()
  };
  if (value.environment === 'producao' && !fiscalConfigured(value))
    return { error: 'Para emitir em produção, informe o CNPJ e o token da Focus NFe.' };
  const { token: plainToken, ...stored } = value;
  const record: StoredFiscalSettings = { ...stored, tokenEncrypted: encryptToken(plainToken) };
  await mutateCollection<StoredFiscalSettings, true>(SETTINGS, (items) => ({
    items: [...items.filter((item) => item.businessId !== businessId), record],
    result: true
  }));
  return { value };
}

export async function invoicesFor(businessId: string) {
  return (await readCollectionBy<FiscalInvoice>(INVOICES, 'businessId', businessId)).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
}

async function updateInvoice(id: string, changes: Partial<FiscalInvoice>) {
  return mutateCollection<FiscalInvoice, FiscalInvoice>(INVOICES, (items) => {
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) return null;
    const next = [...items];
    next[index] = { ...items[index], ...changes, updatedAt: new Date().toISOString() };
    return { items: next, result: next[index] };
  });
}

export type IssueOptions = { cpf?: string; paymentCode?: NfcePaymentCode };

/**
 * Emite a NFC-e de um pedido. Uma nota válida (autorizada ou em processamento) por pedido:
 * a vaga é reservada antes de chamar a Focus, então dois cliques ou dois computadores
 * ao mesmo tempo não emitem duas notas.
 */
export async function issueInvoiceForOrder(
  businessId: string,
  orderId: string,
  options: IssueOptions = {}
): Promise<{ invoice: FiscalInvoice } | { error: string; status?: number }> {
  const settings = await fiscalSettingsFor(businessId);
  if (!fiscalConfigured(settings))
    return { error: 'Configure o CNPJ e o token da Focus NFe antes de emitir.', status: 400 };
  const order = await findOne<StorefrontOrder>('storefront-orders', orderId);
  if (!order || order.businessId !== businessId) return { error: 'Pedido não encontrado.', status: 404 };
  if (order.status === 'cancelled') return { error: 'Pedido cancelado não tem nota.', status: 400 };
  if (order.totalPending) return { error: 'O valor do pedido ainda está a confirmar.', status: 400 };
  if (options.cpf && !validCpf(options.cpf))
    return { error: 'CPF inválido. Confira os números ou deixe em branco.', status: 400 };

  let built: ReturnType<typeof buildNfcePayload>;
  try {
    built = buildNfcePayload(order, settings, options);
  } catch (error) {
    return { error: (error as Error).message, status: 400 };
  }

  const now = new Date().toISOString();
  const reserved = await mutateCollection<FiscalInvoice, FiscalInvoice | 'exists'>(INVOICES, (items) => {
    if (
      items.some((item) => item.orderId === orderId && (item.status === 'authorized' || item.status === 'processing'))
    )
      return { items, result: 'exists' };
    const invoice: FiscalInvoice = {
      id: randomUUID(),
      businessId,
      orderId,
      orderNumber: order.orderNumber,
      ref: `mp${order.orderNumber}-${randomUUID().slice(0, 8)}`,
      environment: settings.environment,
      status: 'processing',
      total: built.total,
      createdAt: now,
      updatedAt: now
    };
    return { items: [...items, invoice], result: invoice };
  });
  if (!reserved) return { error: 'Não foi possível registrar a nota.', status: 500 };
  if (reserved === 'exists')
    return { error: `O pedido #${order.orderNumber} já tem nota emitida (ou em emissão).`, status: 409 };

  const { unreachable, ...outcome } = await issueNfce(settings, reserved.ref, built.payload);
  // Resposta perdida: a nota pode ter saído. Fica em processamento até ser conferida (Atualizar), sem nova emissão.
  const changes = unreachable ? { status: 'processing' as const, message: outcome.message } : outcome;
  const invoice = await updateInvoice(reserved.id, changes);
  return { invoice: invoice ?? { ...reserved, ...changes } };
}

/** Consulta de novo na Focus (nota que ficou "em processamento" ou para atualizar os links). */
export async function refreshInvoice(businessId: string, id: string) {
  const [invoice] = (await readCollectionBy<FiscalInvoice>(INVOICES, 'id', id)).filter(
    (item) => item.businessId === businessId
  );
  if (!invoice) return null;
  const { unreachable, ...outcome } = await consultNfce(await fiscalSettingsFor(businessId), invoice.ref);
  // Sem resposta da Focus: mantém o que já se sabia, só registra a mensagem.
  if (unreachable) return updateInvoice(id, { message: outcome.message });
  // Erro de consulta numa nota já resolvida (autorizada, cancelada) não muda a situação dela.
  if (outcome.status === 'error' && invoice.status !== 'processing')
    return updateInvoice(id, { message: outcome.message });
  return updateInvoice(id, outcome);
}

export async function cancelInvoice(
  businessId: string,
  id: string,
  justification: string
): Promise<{ invoice: FiscalInvoice } | { error: string; status?: number }> {
  const text = justification.trim();
  if (text.length < 15 || text.length > 255)
    return { error: 'A justificativa precisa ter de 15 a 255 caracteres.', status: 400 };
  const [invoice] = (await readCollectionBy<FiscalInvoice>(INVOICES, 'id', id)).filter(
    (item) => item.businessId === businessId
  );
  if (!invoice) return { error: 'Nota não encontrada.', status: 404 };
  if (invoice.status !== 'authorized') return { error: 'Só nota autorizada pode ser cancelada.', status: 400 };
  const { unreachable: _unreachable, ...outcome } = await cancelNfce(
    await fiscalSettingsFor(businessId),
    invoice.ref,
    text
  );
  if (outcome.status !== 'cancelled')
    return { error: outcome.message || 'A SEFAZ não aceitou o cancelamento.', status: 400 };
  const updated = await updateInvoice(id, { ...outcome, cancelledAt: new Date().toISOString() });
  return { invoice: updated ?? invoice };
}

/** Emissão automática ao finalizar o pedido (quando ligada). Erros ficam registrados na nota. */
export async function autoIssueOnFinish(order: StorefrontOrder) {
  try {
    const settings = await fiscalSettingsFor(order.businessId);
    if (!settings.autoIssue || !fiscalConfigured(settings) || order.totalPending) return;
    await issueInvoiceForOrder(order.businessId, order.id);
  } catch (error) {
    console.warn('[maispedido] emissão automática da NFC-e:', (error as Error).message);
  }
}
