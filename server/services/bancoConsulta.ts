/**
 * Consulta ao banco pelo painel de administração: só leitura e com os dados pessoais escondidos.
 *
 * - Segredos (senha, token, chave de API, código de 2FA) nunca aparecem.
 * - Coleções que são só segredo (sessões, redefinição de senha, 2FA) mostram apenas a contagem.
 * - E-mail, telefone, CPF/CNPJ, endereço, nomes de pessoas e o texto das conversas aparecem mascarados.
 * - A busca roda sobre o texto já mascarado: não dá para descobrir um dado escondido buscando por ele.
 */

/** Coleções que guardam só segredos: nenhum registro é mostrado. */
export const HIDDEN_COLLECTION =
  /session|password|reset|two-?factor|2fa|totp|token|secret|credential|license|codes$|verification|push/i;

const SECRET_KEY = /pass(word)?|secret|token|api.?key|private|hash|salt|codes?$|otp|totp|signature|cert|authorization/i;
const EMAIL_KEY = /e-?mail/i;
const PHONE_KEY = /phone|whatsapp|telefone|celular|^from$|^to$|contact$|^wa_?id$/i;
const DOCUMENT_KEY = /cpf|cnpj|document|^rg$|taxId|^key$/i;
const ADDRESS_KEY =
  /address|street|^number$|complement|neighborhood|^cep$|^zip|^lat(itude)?$|^lng$|^lon(gitude)?$|^center$|^points$/i;
const PERSON_NAME_KEY = /customerName|contactName|receiverName|courierName|ownerName|fullName|holder/i;
const MESSAGE_KEY = /^(text|body|message|caption|transcript|content|note|notes)$/i;
/** Coleções em que "name" é o nome de uma pessoa (nas outras é produto, loja, categoria…). */
const PEOPLE_COLLECTIONS = /users|customers|leads|couriers|team|contacts|clientes/i;
const CONVERSATION_COLLECTIONS = /messages|conversation|chat|whatsapp|atendente|attendant/i;

const ID_KEY = /^id$|Id$|Ids$|By$|At$|^since$|^until$|^date$/;
const ID_VALUE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/i;
const EMAIL_VALUE = /[^\s@"]+@[^\s@"]+\.[^\s@"]+/g;
const CPF_VALUE = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const PHONE_VALUE = /\+?\d[\d\s().-]{9,16}\d/g;

export function maskEmail(value: string) {
  return value.replace(EMAIL_VALUE, (email) => {
    const [user, domain] = email.split('@');
    return `${user.slice(0, 2)}****@${domain}`;
  });
}
export function maskDigits(value: string) {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 4 ? `••••${digits.slice(-4)}` : '••••';
}
const maskName = (value: string) => {
  const first = value.trim().split(/\s+/)[0] ?? '';
  return first ? `${first.slice(0, 1)}•••` : '';
};

/** Esconde o que parece dado pessoal dentro de um texto livre (e-mail, CPF, telefone). */
export function maskFreeText(value: string) {
  return maskEmail(value)
    .replace(CPF_VALUE, '•••.•••.•••-••')
    .replace(PHONE_VALUE, (match) => maskDigits(match));
}

function maskString(key: string, value: string, collection: string): string {
  // Identificadores e datas não são dados pessoais (e o filtro de telefone confundiria os números deles).
  if (ID_KEY.test(key) || ID_VALUE.test(value)) return value;
  if (value.startsWith('data:')) return `[arquivo ${value.slice(5, value.indexOf(';')) || ''}]`;
  if (EMAIL_KEY.test(key)) return maskEmail(value);
  if (PHONE_KEY.test(key)) return maskDigits(value);
  if (DOCUMENT_KEY.test(key)) return maskDigits(value);
  if (ADDRESS_KEY.test(key)) return value ? '•••' : '';
  if (PERSON_NAME_KEY.test(key) || (key === 'name' && PEOPLE_COLLECTIONS.test(collection))) return maskName(value);
  if (MESSAGE_KEY.test(key) && CONVERSATION_COLLECTIONS.test(collection))
    return `[mensagem · ${value.length} caracteres]`;
  const masked = maskFreeText(value);
  return masked.length > 300 ? `${masked.slice(0, 300)}… (${masked.length} caracteres)` : masked;
}

/** Cópia do registro com os segredos removidos e os dados pessoais mascarados. */
export function maskRecord(value: unknown, collection: string, key = '', depth = 0): unknown {
  if (depth > 8) return '…';
  if (key && SECRET_KEY.test(key) && value !== null && value !== undefined && typeof value !== 'boolean')
    return '[oculto]';
  if (typeof value === 'string') return maskString(key, value, collection);
  if (typeof value === 'number') {
    if (PHONE_KEY.test(key) || DOCUMENT_KEY.test(key)) return maskDigits(String(value));
    if (ADDRESS_KEY.test(key)) return '•••';
    return value;
  }
  if (Array.isArray(value)) {
    if (ADDRESS_KEY.test(key)) return '•••';
    const items = value.slice(0, 50).map((item) => maskRecord(item, collection, key, depth + 1));
    return value.length > 50 ? [...items, `… mais ${value.length - 50}`] : items;
  }
  if (value && typeof value === 'object') {
    if (ADDRESS_KEY.test(key)) return '•••';
    return Object.fromEntries(
      // O nome do campo também pode ser um dado pessoal (ex.: pausas do robô guardadas pelo telefone).
      Object.entries(value as Record<string, unknown>).map(([name, item]) => [
        maskFreeText(name),
        maskRecord(item, collection, name, depth + 1)
      ])
    );
  }
  return value;
}

export const DATABASE_PAGE_SIZE = 25;

/** Página de registros mascarados, do mais novo (fim da coleção) para o mais antigo, com busca opcional. */
export function databasePage(collection: string, records: unknown[], page: number, query: string) {
  const masked = [...records].reverse().map((record) => maskRecord(record, collection));
  const term = query.trim().toLocaleLowerCase('pt-BR');
  const found = term
    ? masked.filter((record) => JSON.stringify(record).toLocaleLowerCase('pt-BR').includes(term))
    : masked;
  const pages = Math.max(1, Math.ceil(found.length / DATABASE_PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pages);
  return {
    total: found.length,
    page: current,
    pages,
    records: found.slice((current - 1) * DATABASE_PAGE_SIZE, current * DATABASE_PAGE_SIZE)
  };
}
