import { createHash } from 'node:crypto';
import type { MenuProduct } from '../../src/types';

/**
 * Prévia do link do cardápio (Open Graph) para WhatsApp, Instagram e redes. O cardápio é uma SPA:
 * quem recebe o link (o robô do WhatsApp) não executa JavaScript, então o servidor devolve o
 * index.html já com as tags do nome, da descrição e da imagem da loja. Aqui ficam só as funções
 * puras (escape, tags, escolha da imagem); a rota está em routes/previaLink.ts.
 */

export const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const oneLine = (value: string, max: number) => {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/** O WhatsApp só mostra a miniatura de imagens de até ~300 KB (e não aceita SVG). */
export const MAX_PREVIEW_IMAGE_BYTES = 300_000;
export const DEFAULT_PREVIEW_IMAGE = { path: '/og-default.png', width: 1200, height: 630 };

export type LinkPreview = {
  title: string;
  description: string;
  url: string;
  image: string;
  /** Só a imagem padrão da marca tem medidas conhecidas; a foto do produto não. */
  imageSize?: { width: number; height: number };
  /** A foto do produto é quadrada: o cartão grande cortaria. */
  card: 'summary_large_image' | 'summary';
};

/** Título e descrição da prévia: o nome e a descrição da loja, ou um texto padrão com a cidade. */
export function describeStore(store: { name: string; description?: string; city?: string; state?: string }) {
  const name = oneLine(store.name, 90) || 'Cardápio digital';
  const place = [store.city, store.state]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join('/');
  const own = oneLine(store.description ?? '', 200);
  const description =
    own || `Cardápio de ${name}${place ? ` · ${place}` : ''}. Veja os produtos e faça seu pedido online.`;
  return { title: name, description };
}

type Photo = { mime: 'image/png' | 'image/jpeg'; bytes: Buffer; version: string };

/** Imagem em data URL que serve de miniatura no WhatsApp: PNG ou JPEG de até 300 KB. */
export function previewImageFrom(dataUrl: unknown): Photo | null {
  const match = typeof dataUrl === 'string' ? /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl) : null;
  if (!match) return null;
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > MAX_PREVIEW_IMAGE_BYTES) return null;
  return {
    mime: `image/${match[1]}` as Photo['mime'],
    bytes,
    version: createHash('sha1').update(bytes).digest('hex').slice(0, 8)
  };
}

/**
 * Miniatura do link: a logo da loja (Seu cardápio digital), senão a foto de perfil do dono e, sem nenhuma das
 * duas, a primeira foto de produto.
 */
export function pickStoreImage(
  logo: unknown,
  avatar: unknown,
  products: Pick<MenuProduct, 'image' | 'available'>[]
): Photo | null {
  return previewImageFrom(logo) ?? previewImageFrom(avatar) ?? pickPreviewImage(products);
}

/** Primeira foto de produto que serve de miniatura: PNG ou JPEG pequeno (as fotos ficam no banco como data URL). */
export function pickPreviewImage(products: Pick<MenuProduct, 'image' | 'available'>[]): Photo | null {
  for (const product of products) {
    const match =
      product.available !== false && typeof product.image === 'string'
        ? /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+=*)$/.exec(product.image)
        : null;
    if (!match) continue;
    const bytes = Buffer.from(match[2], 'base64');
    if (!bytes.length || bytes.length > MAX_PREVIEW_IMAGE_BYTES) continue;
    return {
      mime: `image/${match[1]}` as Photo['mime'],
      bytes,
      version: createHash('sha1').update(bytes).digest('hex').slice(0, 8)
    };
  }
  return null;
}

/** As tags da prévia, já escapadas. */
export function previewTags(preview: LinkPreview) {
  const tag = (attribute: 'property' | 'name', key: string, value: string) =>
    `<meta ${attribute}="${key}" content="${escapeHtml(value)}" />`;
  return [
    `<link rel="canonical" href="${escapeHtml(preview.url)}" />`,
    tag('property', 'og:type', 'website'),
    tag('property', 'og:site_name', 'Delivery das Quebradas'),
    tag('property', 'og:locale', 'pt_BR'),
    tag('property', 'og:title', preview.title),
    tag('property', 'og:description', preview.description),
    tag('property', 'og:url', preview.url),
    tag('property', 'og:image', preview.image),
    ...(preview.imageSize
      ? [
          tag('property', 'og:image:width', String(preview.imageSize.width)),
          tag('property', 'og:image:height', String(preview.imageSize.height))
        ]
      : []),
    tag('property', 'og:image:alt', `Cardápio de ${preview.title}`),
    tag('name', 'twitter:card', preview.card),
    tag('name', 'twitter:title', preview.title),
    tag('name', 'twitter:description', preview.description),
    tag('name', 'twitter:image', preview.image)
  ].join('\n    ');
}

/**
 * Coloca a prévia no index.html: troca o título e a descrição que já existem e acrescenta as tags OG.
 * As trocas usam função (e não texto) para que "$&" no nome da loja não seja interpretado.
 */
export function withPreview(html: string, preview: LinkPreview) {
  const title = `<title>${escapeHtml(preview.title)} · Cardápio</title>`;
  const description = `<meta name="description" content="${escapeHtml(preview.description)}" />`;
  let page = html.replace(/<title>[\s\S]*?<\/title>/i, () => title);
  page = /<meta\s+name="description"[^>]*>/i.test(page)
    ? page.replace(/<meta\s+name="description"[^>]*>/i, () => description)
    : page.replace(/<\/head>/i, () => `    ${description}\n  </head>`);
  return page.replace(/<\/head>/i, () => `    ${previewTags(preview)}\n  </head>`);
}
