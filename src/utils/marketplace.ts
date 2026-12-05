/**
 * App do Delivery das Quebradas: a vitrine que junta todas as lojas (o cliente escolhe a loja, monta o pedido no
 * cardápio dela e acompanha até a porta). Aqui ficam as regras que o servidor e a tela usam igual: categorias,
 * filtros, ordem da lista e o que o celular do cliente guarda (endereço, favoritos e pedidos feitos).
 */

export type MarketplaceCategoryId =
  | 'lanches'
  | 'pizza'
  | 'acai'
  | 'japonesa'
  | 'marmita'
  | 'hotdog'
  | 'pastel'
  | 'doces'
  | 'bebidas'
  | 'saudavel'
  | 'padaria'
  | 'outros';

export const MARKETPLACE_CATEGORIES: { id: MarketplaceCategoryId; label: string; emoji: string }[] = [
  { id: 'lanches', label: 'Lanches', emoji: '🍔' },
  { id: 'pizza', label: 'Pizza', emoji: '🍕' },
  { id: 'acai', label: 'Açaí', emoji: '🍇' },
  { id: 'marmita', label: 'Marmita', emoji: '🍛' },
  { id: 'japonesa', label: 'Japonesa', emoji: '🍣' },
  { id: 'hotdog', label: 'Hot dog', emoji: '🌭' },
  { id: 'pastel', label: 'Pastel', emoji: '🥟' },
  { id: 'doces', label: 'Doces', emoji: '🍰' },
  { id: 'bebidas', label: 'Bebidas', emoji: '🥤' },
  { id: 'saudavel', label: 'Saudável', emoji: '🥗' },
  { id: 'padaria', label: 'Padaria', emoji: '🥖' },
  { id: 'outros', label: 'Outros', emoji: '🛍️' }
];

export const isMarketplaceCategory = (value: unknown): value is MarketplaceCategoryId =>
  MARKETPLACE_CATEGORIES.some((category) => category.id === value);

export const categoryLabel = (id: MarketplaceCategoryId) =>
  MARKETPLACE_CATEGORIES.find((category) => category.id === id)?.label ?? 'Outros';

/** Segmento escolhido no cadastro da loja → categoria do app (a loja pode trocar no painel). */
export function categoryFromSegment(segment: string | undefined): MarketplaceCategoryId {
  const value = (segment ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/hamburg|lanch|burg/.test(value)) return 'lanches';
  if (/pizz/.test(value)) return 'pizza';
  if (/acai/.test(value)) return 'acai';
  if (/hot ?dog|cachorro/.test(value)) return 'hotdog';
  if (/pastel/.test(value)) return 'pastel';
  if (/doce|confeit|sorvet|bolo/.test(value)) return 'doces';
  if (/sushi|japon|temaki/.test(value)) return 'japonesa';
  if (/marmit|restaurante|comida caseira|self/.test(value)) return 'marmita';
  if (/bebida|adega|distribuidora/.test(value)) return 'bebidas';
  if (/saudav|fit|salada|natural/.test(value)) return 'saudavel';
  if (/padar|cafe/.test(value)) return 'padaria';
  return 'outros';
}

/** Uma loja como aparece na lista do app. */
export interface MarketplaceStore {
  slug: string;
  name: string;
  category: MarketplaceCategoryId;
  description: string;
  logo?: string;
  cover?: string;
  city: string;
  neighborhood?: string;
  /** Aberta agora e recebendo pedidos. */
  open: boolean;
  /** Fechada, mas aceita pedido agendado. */
  schedulable: boolean;
  /** "Abre às 18:00", "Fecha às 23:00"... */
  openingText?: string;
  etaMinutes: number;
  /** Taxa para o endereço do cliente; sem endereço, a menor taxa da loja. null: a loja não entrega. */
  deliveryFee: number | null;
  minimumOrder: number;
  pickup: boolean;
  /** Entrega no endereço informado? null: sem endereço para conferir. */
  deliversHere: boolean | null;
  distanceKm?: number;
  rating: number | null;
  ratingCount: number;
  /** Cupom de primeira compra anunciado ("10% off no 1º pedido"). */
  coupon?: string;
  /** Tem produto em promoção agora. */
  promo: boolean;
  /** Escolhida pelo administrador para "Famosos na quebrada". */
  featured: boolean;
}

export interface MarketplaceDish {
  slug: string;
  storeName: string;
  storeOpen: boolean;
  productId: string;
  name: string;
  price: number;
  image?: string;
}

export interface MarketplaceBanner {
  id: string;
  title: string;
  text: string;
  /** Loja que o banner abre (opcional). */
  slug?: string;
  tone: 'amarelo' | 'vermelho' | 'preto';
}

/** Ajustes do app, feitos pelo administrador. */
export interface MarketplaceConfig {
  id: 'config';
  /** Comissão sobre os produtos dos pedidos que vieram pelo app (%). Só para o relatório; o repasse é combinado à parte. */
  commissionPercent: number;
  featured: string[];
  hidden: string[];
  banners: MarketplaceBanner[];
  updatedAt: string;
}

export const DEFAULT_MARKETPLACE_CONFIG: MarketplaceConfig = {
  id: 'config',
  commissionPercent: 12,
  featured: [],
  hidden: [],
  banners: [],
  updatedAt: ''
};

const cleanText = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const slugList = (value: unknown) =>
  Array.isArray(value)
    ? [
        ...new Set(value.map((item) => cleanText(item, 80).toLowerCase()).filter((item) => /^[a-z0-9-]+$/.test(item)))
      ].slice(0, 60)
    : [];

/** Confere o que veio do painel do administrador. */
export function sanitizeMarketplaceConfig(input: unknown, now = new Date()): MarketplaceConfig {
  const value = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const percent = Number(value.commissionPercent);
  const banners = Array.isArray(value.banners) ? value.banners : [];
  return {
    id: 'config',
    commissionPercent: Number.isFinite(percent) ? Math.min(50, Math.max(0, Math.round(percent * 10) / 10)) : 12,
    featured: slugList(value.featured),
    hidden: slugList(value.hidden),
    banners: banners
      .map((item, index): MarketplaceBanner | null => {
        const banner = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        const title = cleanText(banner.title, 60);
        if (!title) return null;
        const slug = cleanText(banner.slug, 80).toLowerCase();
        const tone = banner.tone === 'vermelho' || banner.tone === 'preto' ? banner.tone : 'amarelo';
        return {
          id: cleanText(banner.id, 40) || `banner-${index + 1}`,
          title,
          text: cleanText(banner.text, 120),
          ...(/^[a-z0-9-]+$/.test(slug) ? { slug } : {}),
          tone
        };
      })
      .filter((banner): banner is MarketplaceBanner => banner !== null)
      .slice(0, 6),
    updatedAt: now.toISOString()
  };
}

/* ---------- filtros e ordem da lista ---------- */

export type MarketplaceFilter = 'gratis' | 'aberto' | 'avaliados' | 'rapidos' | 'cupom' | 'retirada' | 'promo';
export type MarketplaceSort = 'relevancia' | 'rapidos' | 'avaliados' | 'taxa' | 'perto';

export const MARKETPLACE_FILTERS: { id: MarketplaceFilter; label: string }[] = [
  { id: 'aberto', label: 'Aberto agora' },
  { id: 'gratis', label: 'Entrega grátis' },
  { id: 'avaliados', label: 'Nota 4,5+' },
  { id: 'rapidos', label: 'Até 40 min' },
  { id: 'retirada', label: 'Retirada' }
];

export const MARKETPLACE_SORTS: { id: MarketplaceSort; label: string }[] = [
  { id: 'relevancia', label: 'Relevância' },
  { id: 'rapidos', label: 'Mais rápidos' },
  { id: 'avaliados', label: 'Mais bem avaliados' },
  { id: 'taxa', label: 'Menor taxa' },
  { id: 'perto', label: 'Mais perto' }
];

const semAcento = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** A loja bate com a busca? (nome, categoria, descrição ou bairro) */
export function storeMatches(store: MarketplaceStore, query: string) {
  const words = semAcento(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = semAcento(
    [store.name, categoryLabel(store.category), store.description, store.neighborhood ?? '', store.city].join(' ')
  );
  return words.every((word) => haystack.includes(word));
}

export function dishMatches(name: string, query: string) {
  const words = semAcento(query).split(/\s+/).filter(Boolean);
  const haystack = semAcento(name);
  return words.length > 0 && words.every((word) => haystack.includes(word));
}

function passes(store: MarketplaceStore, filter: MarketplaceFilter) {
  switch (filter) {
    case 'gratis':
      return store.deliveryFee === 0;
    case 'aberto':
      return store.open;
    case 'avaliados':
      return store.rating !== null && store.rating >= 4.5;
    case 'rapidos':
      return store.etaMinutes <= 40;
    case 'cupom':
      return Boolean(store.coupon);
    case 'retirada':
      return store.pickup;
    case 'promo':
      return store.promo;
  }
}

/** Nota usada para ordenar: loja sem avaliação fica no meio (3,5), nem no topo nem no fim. */
const ratingScore = (store: MarketplaceStore) => (store.rating === null ? 3.5 : store.rating);

/**
 * Lista final da vitrine: categoria, busca e filtros escolhidos, depois a ordem. Lojas abertas sempre antes das
 * fechadas; quem não entrega no endereço do cliente vai para o fim.
 */
export function arrangeStores(
  stores: MarketplaceStore[],
  {
    category,
    query = '',
    filters = [],
    sort = 'relevancia'
  }: { category?: MarketplaceCategoryId | null; query?: string; filters?: MarketplaceFilter[]; sort?: MarketplaceSort }
) {
  const chosen = stores.filter(
    (store) =>
      (!category || store.category === category) &&
      storeMatches(store, query) &&
      filters.every((filter) => passes(store, filter))
  );
  const byKey: Record<MarketplaceSort, (a: MarketplaceStore, b: MarketplaceStore) => number> = {
    relevancia: (a, b) =>
      Number(b.featured) - Number(a.featured) ||
      // Com o endereço do cliente, as mais perto primeiro (em faixas de 1 km, para a nota ainda contar).
      (a.distanceKm !== undefined && b.distanceKm !== undefined
        ? Math.floor(a.distanceKm) - Math.floor(b.distanceKm)
        : 0) ||
      ratingScore(b) * Math.log10(10 + b.ratingCount) - ratingScore(a) * Math.log10(10 + a.ratingCount) ||
      a.etaMinutes - b.etaMinutes,
    rapidos: (a, b) => a.etaMinutes - b.etaMinutes,
    avaliados: (a, b) => ratingScore(b) - ratingScore(a) || b.ratingCount - a.ratingCount,
    taxa: (a, b) => (a.deliveryFee ?? Infinity) - (b.deliveryFee ?? Infinity),
    perto: (a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)
  };
  const group = (store: MarketplaceStore) =>
    (store.open ? 0 : store.schedulable ? 1 : 2) + (store.deliversHere === false && !store.pickup ? 3 : 0);
  return [...chosen].sort((a, b) => group(a) - group(b) || byKey[sort](a, b) || a.name.localeCompare(b.name, 'pt-BR'));
}

/** "R$ 6,90", "Grátis" ou "Só retirada". */
export function feeLabel(store: Pick<MarketplaceStore, 'deliveryFee'>) {
  if (store.deliveryFee === null) return 'Só retirada';
  if (store.deliveryFee === 0) return 'Entrega grátis';
  return store.deliveryFee.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** "30-40 min" a partir do prazo da loja. */
export function etaLabel(minutes: number) {
  const base = Math.max(10, Math.round(minutes / 5) * 5);
  return `${base}-${base + 10} min`;
}

/** Comissão do app sobre um pedido: só sobre os produtos (a taxa de entrega é da loja). */
export function commissionFor(subtotal: number, discount: number | undefined, percent: number) {
  const base = Math.max(0, subtotal - (discount ?? 0));
  return Math.round(base * percent) / 100;
}

/* ---------- o que fica guardado no celular do cliente ---------- */

export interface SavedAddress {
  label: string;
  cep: string;
  street: string;
  number: string;
  /** Apto, bloco, casa dos fundos… */
  complement?: string;
  /** Casa, Trabalho ou outro (aparece na lista de endereços). */
  apelido?: 'casa' | 'trabalho' | 'outro';
  neighborhood: string;
  city: string;
  state: string;
  latitude?: number;
  longitude?: number;
}

export interface SavedOrder {
  token: string;
  slug: string;
  storeName: string;
  orderNumber: number;
  total: number;
  createdAt: string;
}

const KEYS = {
  address: 'deliverydq_app_endereco',
  addresses: 'deliverydq_app_enderecos',
  favorites: 'deliverydq_app_favoritos',
  orders: 'deliverydq_app_pedidos'
};
/** O cardápio foi aberto pelo app: o pedido sai marcado como do app (comissão) e mostra o "Voltar". */
export const VIA_APP_KEY = 'deliverydq_app_via';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
const store = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};
function read<T>(key: string, fallback: T, storage = store()): T {
  try {
    const raw = storage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown, storage = store()) {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    // Navegador sem espaço ou em modo privado: o app funciona, só não lembra.
  }
}

export const savedAddress = (storage?: Storage) => read<SavedAddress | null>(KEYS.address, null, storage);
export const saveAddress = (address: SavedAddress | null, storage?: Storage) => write(KEYS.address, address, storage);

/** Mesmo endereço (rua, número, complemento e CEP; sem rua, o ponto do GPS). */
export function addressId(address: SavedAddress) {
  const texto = [address.cep, address.street, address.number, address.complement ?? '']
    .join('|')
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/g, ' ')
    .trim();
  return address.street ? texto : `gps|${address.latitude?.toFixed(4) ?? ''}|${address.longitude?.toFixed(4) ?? ''}`;
}

/** Endereços já usados neste aparelho (o atual primeiro), até 8. */
export function savedAddresses(storage?: Storage): SavedAddress[] {
  const lista = read<SavedAddress[]>(KEYS.addresses, [], storage);
  if (Array.isArray(lista) && lista.length) return lista;
  const atual = savedAddress(storage);
  return atual ? [atual] : [];
}

/** Escolhe o endereço de entrega e o põe no topo da lista. */
export function rememberAddress(address: SavedAddress, storage?: Storage) {
  const id = addressId(address);
  const lista = [address, ...savedAddresses(storage).filter((item) => addressId(item) !== id)].slice(0, 8);
  write(KEYS.addresses, lista, storage);
  saveAddress(address, storage);
  return lista;
}

/** Tira um endereço da lista (se era o atual, o próximo vira o atual). */
export function forgetAddress(address: SavedAddress, storage?: Storage) {
  const id = addressId(address);
  const lista = savedAddresses(storage).filter((item) => addressId(item) !== id);
  write(KEYS.addresses, lista, storage);
  const atual = savedAddress(storage);
  if (atual && addressId(atual) === id) saveAddress(lista[0] ?? null, storage);
  return lista;
}

/** Linha de baixo do endereço: complemento, bairro, cidade e UF. */
export function addressDetail(address: SavedAddress) {
  const cidade = [address.city, address.state].filter(Boolean).join(' - ');
  return [address.complement, address.neighborhood, cidade].filter(Boolean).join(', ');
}

/** Sacolas abertas nas lojas (o cardápio guarda uma por loja): slug e quantidade de itens. */
export function openCarts(storage?: Pick<globalThis.Storage, 'getItem' | 'key' | 'length'>) {
  const sacolas: { slug: string; items: number }[] = [];
  const prefixo = 'deliverydq:public-cart:';
  try {
    storage ??= typeof localStorage === 'undefined' ? undefined : localStorage;
    if (!storage) return sacolas;
    for (let i = 0; i < storage.length; i++) {
      const chave = storage.key(i);
      if (!chave?.startsWith(prefixo)) continue;
      const linhas = JSON.parse(storage.getItem(chave) || '[]') as unknown;
      const items = Array.isArray(linhas)
        ? linhas.reduce((soma: number, linha) => soma + (Number((linha as { quantity?: unknown })?.quantity) || 0), 0)
        : linhas && typeof linhas === 'object'
          ? Object.values(linhas as Record<string, unknown>).reduce((soma: number, q) => soma + (Number(q) || 0), 0)
          : 0;
      if (items > 0) sacolas.push({ slug: chave.slice(prefixo.length), items });
    }
  } catch {
    /* armazenamento bloqueado: sem sacolas */
  }
  return sacolas;
}

export const favoriteSlugs = (storage?: Storage) => read<string[]>(KEYS.favorites, [], storage);
export function toggleFavorite(slug: string, storage?: Storage) {
  const current = favoriteSlugs(storage);
  const next = current.includes(slug) ? current.filter((item) => item !== slug) : [slug, ...current].slice(0, 100);
  write(KEYS.favorites, next, storage);
  return next;
}

export const savedOrders = (storage?: Storage) => read<SavedOrder[]>(KEYS.orders, [], storage);
/** Guarda o pedido feito para aparecer em "Meus pedidos" (o mais novo primeiro, sem repetir, até 50). */
export function rememberOrder(order: SavedOrder, storage?: Storage) {
  const next = [order, ...savedOrders(storage).filter((item) => item.token !== order.token)].slice(0, 50);
  write(KEYS.orders, next, storage);
  return next;
}
