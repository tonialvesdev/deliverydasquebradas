import type { SocialNetwork } from './canalDeVenda';

/**
 * De onde o cliente chegou ao cardápio digital: Instagram ou Facebook (link da bio, story, anúncio,
 * navegador dentro do app). Lembrado por 7 dias neste aparelho: quem chegou pelo Instagram, olhou e
 * pediu no dia seguinte ainda conta como Instagram. O servidor só grava se o plano tiver o Pixel.
 */
export type SocialOrigin = { network: SocialNetwork; ad: boolean };

const KEEP_MS = 7 * 86_400_000;
const key = (slug: string) => `deliverydq:origem:${slug}`;

const PAID = /(paid|cpc|ppc|ads?\b|anuncio|patrocinad)/i;

function networkOf(text: string): SocialNetwork | undefined {
  const value = text.toLowerCase();
  if (/(^|[^a-z])(ig|instagram)([^a-z]|$)/.test(value)) return 'instagram';
  if (/(^|[^a-z])(fb|facebook|meta|messenger)([^a-z]|$)/.test(value)) return 'facebook';
  return undefined;
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function detectSocialOrigin({
  search,
  referrer,
  userAgent
}: {
  search: string;
  referrer: string;
  userAgent: string;
}): SocialOrigin | undefined {
  const params = new URLSearchParams(search);
  const source = params.get('utm_source') ?? '';
  const medium = params.get('utm_medium') ?? '';
  const ad =
    PAID.test(medium) ||
    PAID.test(source) ||
    params.has('ad_id') ||
    params.has('adset_id') ||
    params.has('campaign_id');
  const host = hostOf(referrer);
  const network =
    // A placa do link (utm) diz a rede de propósito; depois, de onde veio o clique e o app aberto.
    networkOf(source) ??
    networkOf(medium) ??
    (/(^|\.)instagram\.com$/.test(host) ? 'instagram' : undefined) ??
    (/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/.test(host) ? 'facebook' : undefined) ??
    (/Instagram/.test(userAgent) ? 'instagram' : undefined) ??
    (/FBAN|FBAV|FB_IAB|FBIOS/.test(userAgent) ? 'facebook' : undefined) ??
    // Link clicado dentro do Facebook ou do Instagram ganha o fbclid; sem mais pistas, conta como Facebook.
    (params.has('fbclid') ? 'facebook' : undefined);
  return network ? { network, ad } : undefined;
}

/** Na abertura do cardápio: guarda a origem (se veio de uma rede social). */
export function rememberSocialOrigin(slug: string) {
  if (typeof window === 'undefined') return;
  const found = detectSocialOrigin({
    search: window.location.search,
    referrer: document.referrer,
    userAgent: navigator.userAgent
  });
  if (!found) return;
  try {
    window.localStorage.setItem(key(slug), JSON.stringify({ ...found, at: Date.now() }));
  } catch {
    // Sem armazenamento (aba anônima): vale só a detecção na hora do pedido.
  }
}

/** Na hora do pedido: a origem guardada (até 7 dias) ou a detectada agora. */
export function socialOriginFor(slug: string): SocialOrigin | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const saved = JSON.parse(window.localStorage.getItem(key(slug)) ?? 'null') as
      | (SocialOrigin & { at: number })
      | null;
    if (saved && Date.now() - saved.at < KEEP_MS && (saved.network === 'instagram' || saved.network === 'facebook'))
      return { network: saved.network, ad: Boolean(saved.ad) };
  } catch {
    // Valor estragado ou sem acesso: cai na detecção abaixo.
  }
  return detectSocialOrigin({
    search: window.location.search,
    referrer: document.referrer,
    userAgent: navigator.userAgent
  });
}
