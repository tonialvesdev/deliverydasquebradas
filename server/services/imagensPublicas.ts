import { createHash } from 'node:crypto';

/**
 * Fotos do cardápio digital: ficam guardadas no banco como texto (data URL). Dentro dos dados do cardápio elas
 * deixavam a primeira abertura lenta (tudo chegava de uma vez, antes de mostrar qualquer coisa) e eram baixadas
 * de novo a cada atualização automática. Agora o cardápio manda só um endereço de cada foto, com a versão no
 * fim: o navegador baixa a foto quando ela aparece na tela e a guarda até a foto mudar.
 */

/** Só imagens comuns. SVG fica de fora: pode carregar script. */
const DATA_IMAGE = /^data:(image\/(?:png|jpe?g|webp|gif|avif));base64,([a-z0-9+/=\s]+)$/i;

export type PublicImageKind = 'produto' | 'logo' | 'capa';

// A mesma foto é conferida a cada atualização do cardápio: guarda a versão já calculada (pelo tamanho e o fim
// do texto, que muda com a foto) para não recalcular o resumo de centenas de KB toda vez.
const versions = new Map<string, string>();
const MAX_VERSIONS = 5_000;

export function imageVersion(data: string) {
  const key = `${data.length}:${data.slice(-96)}`;
  const cached = versions.get(key);
  if (cached) return cached;
  const version = createHash('sha1').update(data).digest('hex').slice(0, 12);
  if (versions.size >= MAX_VERSIONS) versions.clear();
  versions.set(key, version);
  return version;
}

/** Foto guardada como texto vira o endereço dela; foto que já é um endereço (ou nenhuma) fica como está. */
export function publicImageUrl(slug: string, kind: PublicImageKind, id: string, data: string | undefined) {
  if (!data || !DATA_IMAGE.test(data)) return data;
  return `/api/storefront/public/${encodeURIComponent(slug)}/imagem/${kind}/${encodeURIComponent(id)}?v=${imageVersion(data)}`;
}

/** Os bytes da foto guardada como texto, com o tipo dela. */
export function decodeDataImage(data: string | undefined) {
  const match = data ? DATA_IMAGE.exec(data) : null;
  if (!match) return null;
  return { type: match[1].toLowerCase(), body: Buffer.from(match[2], 'base64') };
}
