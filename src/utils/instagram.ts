/**
 * Instagram da loja: aceita "@loja", "loja", "instagram.com/loja" ou o link inteiro e guarda só o nome de usuário.
 * Devolve '' quando não é um nome válido do Instagram (letras, números, ponto e sublinhado, até 30).
 */
export function instagramHandle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let value = raw.trim();
  const link = value.match(/instagram\.com\/([^/?#\s]+)/i);
  if (link) value = link[1];
  value = value.replace(/^@+/, '').replace(/\/+$/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(value) ? value.toLowerCase() : '';
}

export const instagramUrl = (handle: string) => `https://www.instagram.com/${handle}/`;
