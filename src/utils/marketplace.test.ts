import { describe, expect, it } from 'vitest';
import {
  arrangeStores,
  categoryFromSegment,
  commissionFor,
  etaLabel,
  favoriteSlugs,
  feeLabel,
  rememberOrder,
  sanitizeMarketplaceConfig,
  savedOrders,
  storeMatches,
  toggleFavorite,
  type MarketplaceStore
} from './marketplace';

const loja = (dados: Partial<MarketplaceStore>): MarketplaceStore => ({
  slug: 'loja',
  name: 'Loja',
  category: 'lanches',
  description: '',
  city: 'São Paulo',
  open: true,
  schedulable: false,
  etaMinutes: 40,
  deliveryFee: 5,
  minimumOrder: 0,
  pickup: true,
  deliversHere: null,
  rating: null,
  ratingCount: 0,
  promo: false,
  featured: false,
  ...dados
});

function memoria() {
  const dados = new Map<string, string>();
  return { getItem: (k: string) => dados.get(k) ?? null, setItem: (k: string, v: string) => void dados.set(k, v) };
}

describe('categorias', () => {
  it('traduz o segmento do cadastro', () => {
    expect(categoryFromSegment('Hamburgueria')).toBe('lanches');
    expect(categoryFromSegment('Pizzaria')).toBe('pizza');
    expect(categoryFromSegment('Açaíteria')).toBe('acai');
    expect(categoryFromSegment('Hot Dog')).toBe('hotdog');
    expect(categoryFromSegment('Sushi bar')).toBe('japonesa');
    expect(categoryFromSegment('Outro')).toBe('outros');
    expect(categoryFromSegment(undefined)).toBe('outros');
  });
});

describe('lista da vitrine', () => {
  const lojas = [
    loja({ slug: 'fechada', name: 'Fechada', open: false, rating: 5, ratingCount: 50 }),
    loja({ slug: 'boa', name: 'Boa', rating: 4.8, ratingCount: 40, etaMinutes: 50 }),
    loja({ slug: 'rapida', name: 'Rápida', etaMinutes: 25, deliveryFee: 0 }),
    loja({ slug: 'pizza', name: 'Pizza da Vila', category: 'pizza', coupon: '10% off', distanceKm: 1.2 }),
    loja({ slug: 'longe', name: 'Longe', deliversHere: false, pickup: false, rating: 5, ratingCount: 99 })
  ];

  it('abertas primeiro, quem não entrega no endereço por último', () => {
    const ordem = arrangeStores(lojas, {}).map((item) => item.slug);
    expect(ordem.indexOf('fechada')).toBeGreaterThan(ordem.indexOf('rapida'));
    expect(ordem.at(-1)).toBe('longe');
  });

  it('filtra por categoria, busca e filtros', () => {
    expect(arrangeStores(lojas, { category: 'pizza' }).map((item) => item.slug)).toEqual(['pizza']);
    expect(arrangeStores(lojas, { filters: ['gratis'] }).map((item) => item.slug)).toEqual(['rapida']);
    expect(arrangeStores(lojas, { filters: ['cupom'] }).map((item) => item.slug)).toEqual(['pizza']);
    expect(arrangeStores(lojas, { filters: ['aberto', 'avaliados'] }).map((item) => item.slug)).toEqual([
      'boa',
      'longe'
    ]);
    expect(arrangeStores(lojas, { query: 'vila' }).map((item) => item.slug)).toEqual(['pizza']);
  });

  it('ordena pelo escolhido', () => {
    expect(arrangeStores(lojas, { sort: 'rapidos' })[0].slug).toBe('rapida');
    expect(arrangeStores(lojas, { sort: 'avaliados' })[0].slug).toBe('boa');
    expect(arrangeStores(lojas, { sort: 'perto' })[0].slug).toBe('pizza');
  });

  it('destaque do administrador sobe na relevância', () => {
    const comDestaque = lojas.map((item) => (item.slug === 'rapida' ? { ...item, featured: true } : item));
    expect(arrangeStores(comDestaque, {})[0].slug).toBe('rapida');
  });

  it('busca ignora acentos e maiúsculas', () => {
    expect(storeMatches(loja({ name: 'Açaí do Zé' }), 'acai ze')).toBe(true);
    expect(storeMatches(loja({ name: 'Açaí do Zé' }), 'pizza')).toBe(false);
  });
});

describe('textos', () => {
  it('taxa e prazo', () => {
    expect(feeLabel({ deliveryFee: 0 })).toBe('Entrega grátis');
    expect(feeLabel({ deliveryFee: null })).toBe('Só retirada');
    expect(feeLabel({ deliveryFee: 6.9 })).toMatch(/6,90/);
    expect(etaLabel(42)).toBe('40-50 min');
  });
});

describe('comissão', () => {
  it('só sobre os produtos, já com o desconto', () => {
    expect(commissionFor(100, 10, 12)).toBe(10.8);
    expect(commissionFor(50, undefined, 0)).toBe(0);
    expect(commissionFor(10, 30, 12)).toBe(0);
  });
});

describe('ajustes do administrador', () => {
  it('limita e limpa o que vem do painel', () => {
    const config = sanitizeMarketplaceConfig({
      commissionPercent: 80,
      featured: ['Burguer-do-Ze', 'burguer-do-ze', 'com espaço', 'acai'],
      banners: [{ title: 'Oferta', text: 'x', tone: 'roxo', slug: 'acai' }, { title: '' }]
    });
    expect(config.commissionPercent).toBe(50);
    expect(config.featured).toEqual(['burguer-do-ze', 'acai']);
    expect(config.banners).toEqual([{ id: 'banner-1', title: 'Oferta', text: 'x', slug: 'acai', tone: 'amarelo' }]);
  });
});

describe('guardado no celular', () => {
  it('favoritos entram e saem', () => {
    const storage = memoria();
    expect(toggleFavorite('a', storage)).toEqual(['a']);
    expect(toggleFavorite('b', storage)).toEqual(['b', 'a']);
    expect(toggleFavorite('a', storage)).toEqual(['b']);
    expect(favoriteSlugs(storage)).toEqual(['b']);
  });

  it('pedidos: o mais novo primeiro, sem repetir', () => {
    const storage = memoria();
    const pedido = {
      token: 't1',
      slug: 's',
      storeName: 'S',
      orderNumber: 1,
      total: 10,
      createdAt: '2026-12-01T10:00:00Z'
    };
    rememberOrder(pedido, storage);
    rememberOrder({ ...pedido, token: 't2', orderNumber: 2 }, storage);
    rememberOrder({ ...pedido, total: 12 }, storage);
    expect(savedOrders(storage).map((item) => [item.token, item.total])).toEqual([
      ['t1', 12],
      ['t2', 10]
    ]);
  });
});
