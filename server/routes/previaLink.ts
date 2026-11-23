import { readFileSync, statSync } from 'node:fs';
import type { Request, RequestHandler } from 'express';
import { liveCatalog, ownerAvatar, resolvePublicStore } from './storefront';
import {
  describeStore,
  DEFAULT_PREVIEW_IMAGE,
  pickStoreImage,
  withPreview,
  type LinkPreview
} from '../services/previaLink';
import { wrap } from '../utils/asyncHandler';

/**
 * /pedido/:slug com a prévia do link (Open Graph) e a miniatura da loja. Qualquer problema (loja que
 * não existe, desligada, endereço estranho) cai no index.html de sempre: o cardápio continua abrindo
 * e quem mostra o erro é a própria tela.
 */

type Entry = {
  at: number;
  data: { title: string; description: string; photo: ReturnType<typeof pickStoreImage> } | null;
};
const cache = new Map<string, Entry>();
const CACHE_MS = 60_000;
const CACHE_LIMIT = 100;

/** Dados da prévia em cache por um minuto: o robô do WhatsApp e quem abre o link não releem o banco toda hora. */
async function previewData(slug: string) {
  const cached = cache.get(slug);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.data;
  const resolved = await resolvePublicStore(slug);
  let data: Entry['data'] = null;
  if (resolved?.settings.enabled) {
    const products = await liveCatalog(resolved.business.id);
    data = {
      ...describeStore(resolved.business),
      // A logo da loja (ou a foto de perfil) aparece na prévia do link no WhatsApp, ao lado do nome.
      photo: pickStoreImage(
        resolved.settings.appearance?.logo,
        await ownerAvatar(resolved.business.id),
        products.filter((product) => product.available)
      )
    };
  }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(slug, { at: Date.now(), data });
  return data;
}

/** Endereço público do sistema (PUBLIC_APP_URL, ou o host desta requisição). Vazio se o host for estranho. */
function requestOrigin(req: Request) {
  const configured = process.env.PUBLIC_APP_URL?.trim() || process.env.VITE_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');
  const host = req.get('host') ?? '';
  return /^[a-z\d.-]+(:\d{1,5})?$/i.test(host) ? `${req.protocol}://${host}` : '';
}

let indexCache: { file: string; modified: number; html: string } | null = null;
function indexHtml(file: string) {
  const modified = statSync(file).mtimeMs;
  if (!indexCache || indexCache.file !== file || indexCache.modified !== modified)
    indexCache = { file, modified, html: readFileSync(file, 'utf8') };
  return indexCache.html;
}

/** GET /pedido/:slug: o index.html com a prévia da loja. */
export function storefrontPage(webIndex: string): RequestHandler {
  return wrap(async (req, res) => {
    const slug = String(req.params.slug);
    const origin = requestOrigin(req);
    const data = origin ? await previewData(slug) : null;
    if (!data) {
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(webIndex);
    }
    const base = `${origin}/pedido/${encodeURIComponent(slug)}`;
    const preview: LinkPreview = data.photo
      ? { ...data, url: base, image: `${base}/imagem?v=${data.photo.version}`, card: 'summary' }
      : {
          ...data,
          url: base,
          image: `${origin}${DEFAULT_PREVIEW_IMAGE.path}`,
          imageSize: DEFAULT_PREVIEW_IMAGE,
          card: 'summary_large_image'
        };
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    // Sempre revalida: o nome e a foto da loja podem mudar, e o service worker só guarda a cópia para uso sem internet.
    res.setHeader('Cache-Control', 'no-cache');
    res.send(withPreview(indexHtml(webIndex), preview));
  });
}

/** GET /pedido/:slug/imagem: a miniatura (logo da loja, foto de perfil ou foto de produto), ou a imagem padrão. */
export const storefrontPreviewImage: RequestHandler = wrap(async (req, res) => {
  const data = await previewData(String(req.params.slug));
  if (!data?.photo) return res.redirect(302, DEFAULT_PREVIEW_IMAGE.path);
  res.setHeader('Content-Type', data.photo.mime);
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(data.photo.bytes);
});
