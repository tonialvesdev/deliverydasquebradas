/**
 * Pix "copia e cola" (BR Code estático do Banco Central): chave, valor e o número
 * do pedido. Qualquer app de banco lê o QR Code ou o texto e já preenche tudo.
 * A confirmação do pagamento é feita pela loja (sem gateway, o banco não avisa o sistema).
 */

export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';

const digits = (value: string) => value.replace(/\D/g, '');

/** Tipo e formato oficial da chave (telefone com +55, CPF/CNPJ só números, e-mail minúsculo). */
export function normalizePixKey(raw: string): { key: string; type: PixKeyType } | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
    return { key: value.toLowerCase(), type: 'random' };
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
    return value.length <= 77 ? { key: value.toLowerCase(), type: 'email' } : null;
  const only = digits(value);
  if (
    /^\+/.test(value) ||
    (/[()\s-]/.test(value) && only.length >= 10 && only.length <= 13 && !/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(value))
  ) {
    const phone = only.length <= 11 ? `55${only}` : only;
    return phone.length >= 12 && phone.length <= 13 ? { key: `+${phone}`, type: 'phone' } : null;
  }
  if (only.length === 11) return { key: only, type: 'cpf' };
  if (only.length === 14) return { key: only, type: 'cnpj' };
  return null;
}

/** Texto em maiúsculas, sem acentos, só caracteres aceitos no BR Code. */
const plain = (value: string, max: number) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 .\-]/g, '')
    .trim()
    .toUpperCase()
    .slice(0, max);

const field = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), exigido no fim do BR Code. */
export function crc16(payload: string) {
  let crc = 0xffff;
  for (const char of new TextEncoder().encode(payload)) {
    crc ^= char << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Monta o Pix copia e cola. Sem valor, o cliente digita; txid identifica o pedido no extrato. */
export function pixPayload(input: {
  key: string;
  name: string;
  city: string;
  amount?: number;
  txid?: string;
  description?: string;
}) {
  const account =
    field('00', 'br.gov.bcb.pix') +
    field('01', input.key) +
    (input.description ? field('02', input.description.slice(0, 40)) : '');
  const txid = (input.txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const body =
    field('00', '01') +
    field('26', account) +
    field('52', '0000') +
    field('53', '986') +
    (input.amount && input.amount > 0 ? field('54', input.amount.toFixed(2)) : '') +
    field('58', 'BR') +
    field('59', plain(input.name, 25) || 'LOJA') +
    field('60', plain(input.city, 15) || 'BRASIL') +
    field('62', field('05', txid)) +
    '6304';
  return body + crc16(body);
}
