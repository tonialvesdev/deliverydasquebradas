import type { MenuProduct, MenuSchedule, OptionLibraryGroup, ProductOptionGroup } from '../types';
import { applyOptionLibrary } from './optionLibrary';
import { compilePizzaMenu } from './pizza';

/**
 * Exemplos de cardápio por tipo de loja (pizzaria, hamburgueria, açaí, japonês, marmitaria), com a biblioteca
 * de complementos que cada um usa. Servem para duas coisas no gestor de cardápio:
 * - "Exemplos de cardápio": adiciona categorias, produtos e listas prontos para a loja só ajustar;
 * - "Começar de um modelo", no cadastro de um produto: traz os grupos de um dos exemplos.
 */

export type Segment = 'pizzaria' | 'hamburgueria' | 'acai' | 'japones' | 'marmitaria';

export const SEGMENTS: { id: Segment; label: string; summary: string }[] = [
  {
    id: 'pizzaria',
    label: 'Pizzaria',
    summary: 'Pizza meio a meio por tamanho, borda recheada e combo de 2 pizzas + refrigerante.'
  },
  {
    id: 'hamburgueria',
    label: 'Hamburgueria',
    summary: 'Ponto da carne, adicionais com quantidade, retirar ingredientes e "transformar em combo".'
  },
  {
    id: 'acai',
    label: 'Açaí',
    summary: 'Copos de 300 a 700 ml com complementos grátis (depois R$ 2 cada) e adicionais premium.'
  },
  {
    id: 'japones',
    label: 'Japonês',
    summary: 'Combo fechado, "monte seu combo" de 30 peças com quantidade, temaki e descartáveis.'
  },
  {
    id: 'marmitaria',
    label: 'Marmitaria',
    summary: 'Marmitas P, M e G com proteína, acompanhamentos e prato do dia só aos sábados.'
  }
];

type LibrarySeed = { key: string; name: string; sizes?: string[]; options: [string, number | number[]][] };
type GroupSeed = Omit<ProductOptionGroup, 'id' | 'options' | 'libraryId' | 'showIf'> & {
  key?: string;
  /** Lista da biblioteca (pela chave) ou opções digitadas. */
  library?: string;
  options?: [string, number][];
  /** Mostrar só se escolher estas opções (pelo nome) no grupo de chave indicada. */
  showIf?: { group: string; options: string[] };
};
type ProductSeed = {
  name: string;
  /** Foto de exemplo (domínio público) em /exemplos-cardapio/<photo>.webp. */
  photo?: string;
  description: string;
  category: string;
  price: number;
  groups?: GroupSeed[];
  schedule?: MenuSchedule;
  /** Só para "Começar de um modelo" (o exemplo da loja usa a categoria de pizza no lugar). */
  templateOnly?: boolean;
};
/** Categoria de pizza do exemplo: sabores e bordas vêm das listas da biblioteca (pela chave). */
type PizzaSeed = {
  category: string;
  flavors: string;
  crusts: string;
  sizes: string[];
  /** Descrição e foto de cada sabor (pelo nome). */
  details: Record<string, [string, string]>;
};
type SegmentSeed = { categories: string[]; library: LibrarySeed[]; products: ProductSeed[]; pizza?: PizzaSeed };

const PIZZA_SIZES = ['Broto', 'Média', 'Grande', 'Combo'];

const LIBRARY: Record<string, LibrarySeed> = {
  sabores: {
    key: 'sabores',
    name: 'Sabores de pizza',
    sizes: PIZZA_SIZES,
    // Broto, Média, Grande e, no combo, o acréscimo dos sabores especiais (tradicionais saem por R$ 0).
    options: [
      ['Mussarela', [25, 39, 49, 0]],
      ['Calabresa', [25, 39, 49, 0]],
      ['Margherita', [27, 42, 52, 0]],
      ['Portuguesa', [29, 45, 56, 0]],
      ['Frango com catupiry', [29, 45, 56, 0]],
      ['Quatro queijos', [31, 48, 59, 6]],
      ['Pepperoni', [32, 49, 62, 8]],
      ['Camarão', [38, 58, 74, 15]],
      ['Chocolate com morango', [30, 46, 58, 6]]
    ]
  },
  bordas: {
    key: 'bordas',
    name: 'Bordas recheadas',
    sizes: PIZZA_SIZES,
    options: [
      ['Catupiry', [6, 8, 10, 10]],
      ['Cheddar', [6, 8, 10, 10]],
      ['Chocolate', [7, 9, 12, 12]]
    ]
  },
  adicionaisLanche: {
    key: 'adicionaisLanche',
    name: 'Adicionais do lanche',
    options: [
      ['Bacon', 5],
      ['Cheddar', 4],
      ['Ovo', 3],
      ['Carne extra (150 g)', 12],
      ['Cebola caramelizada', 4],
      ['Picles', 2]
    ]
  },
  complementosAcai: {
    key: 'complementosAcai',
    name: 'Complementos do açaí',
    options: [
      ['Granola', 0],
      ['Leite em pó', 0],
      ['Banana', 0],
      ['Morango', 0],
      ['Paçoca', 0],
      ['Leite condensado', 0],
      ['Confete', 0],
      ['Amendoim', 0]
    ]
  },
  premiumAcai: {
    key: 'premiumAcai',
    name: 'Adicionais premium do açaí',
    options: [
      ['Nutella', 6],
      ['Leite Ninho', 4],
      ['Kit Kat', 5],
      ['Ovomaltine', 4]
    ]
  },
  pecas: {
    key: 'pecas',
    name: 'Peças do japonês',
    options: [
      ['Uramaki filadélfia', 0],
      ['Hot filadélfia', 0],
      ['Niguiri de salmão', 0],
      ['Hossomaki de pepino', 0],
      ['Sashimi de salmão', 0],
      ['Uramaki skin', 0]
    ]
  },
  proteinas: {
    key: 'proteinas',
    name: 'Proteínas da marmita',
    options: [
      ['Frango grelhado', 0],
      ['Bife acebolado', 0],
      ['Strogonoff de frango', 0],
      ['Peixe empanado', 4],
      ['Ovo frito (vegetariana)', 0]
    ]
  },
  acompanhamentos: {
    key: 'acompanhamentos',
    name: 'Acompanhamentos da marmita',
    options: [
      ['Arroz branco', 0],
      ['Arroz integral', 0],
      ['Feijão', 0],
      ['Farofa', 0],
      ['Purê de batata', 0],
      ['Macarrão alho e óleo', 0],
      ['Legumes no vapor', 0]
    ]
  }
};

const descartaveis: GroupSeed = {
  name: 'Descartáveis',
  min: 0,
  max: 3,
  pricing: 'sum',
  options: [
    ['Hashi', 0],
    ['Shoyu extra', 0],
    ['Gengibre', 0]
  ]
};

/** Grupos do lanche: ponto, adicionais (com quantidade), retirar e o combo opcional que libera a bebida. */
const lancheGroups = (retirar: string[]): GroupSeed[] => [
  {
    name: 'Ponto da carne',
    min: 1,
    max: 1,
    pricing: 'sum',
    options: [
      ['Ao ponto', 0],
      ['Bem passado', 0],
      ['Mal passado', 0]
    ]
  },
  { name: 'Adicionais', min: 0, max: 6, pricing: 'sum', repeat: true, maxEach: 3, library: 'adicionaisLanche' },
  { name: 'Retirar', min: 0, max: retirar.length, pricing: 'sum', options: retirar.map((item) => [item, 0]) },
  {
    key: 'combo',
    name: 'Transformar em combo?',
    min: 0,
    max: 1,
    pricing: 'sum',
    options: [['Sim: batata média + refrigerante', 15]]
  },
  {
    name: 'Bebida do combo',
    section: 'Combo',
    min: 1,
    max: 1,
    pricing: 'sum',
    options: [
      ['Coca-Cola lata', 0],
      ['Guaraná lata', 0],
      ['Coca-Cola Zero lata', 0],
      ['Suco natural de laranja', 4]
    ],
    showIf: { group: 'combo', options: ['Sim: batata média + refrigerante'] }
  }
];

/** Grupos do açaí: complementos com faixa grátis, coberturas e adicionais premium com quantidade. */
const acaiGroups = (free: number): GroupSeed[] => [
  {
    name: 'Complementos',
    min: 0,
    max: free + 4,
    pricing: 'sum',
    freeCount: free,
    extraPrice: 2,
    library: 'complementosAcai'
  },
  {
    name: 'Cobertura',
    min: 0,
    max: 2,
    pricing: 'sum',
    options: [
      ['Leite condensado', 0],
      ['Calda de chocolate', 0],
      ['Calda de morango', 0],
      ['Mel', 0]
    ]
  },
  { name: 'Adicionais premium', min: 0, max: 4, pricing: 'sum', repeat: true, maxEach: 2, library: 'premiumAcai' }
];

const marmitaGroups = (acompanhamentos: number): GroupSeed[] => [
  { name: 'Proteína', min: 1, max: 1, pricing: 'sum', library: 'proteinas' },
  {
    name: 'Acompanhamentos',
    min: acompanhamentos,
    max: acompanhamentos + 1,
    pricing: 'sum',
    freeCount: acompanhamentos,
    extraPrice: 3,
    library: 'acompanhamentos'
  },
  {
    name: 'Salada',
    min: 0,
    max: 1,
    pricing: 'sum',
    options: [
      ['Salada verde', 0],
      ['Vinagrete', 0],
      ['Sem salada', 0]
    ]
  },
  {
    name: 'Bebida',
    min: 0,
    max: 1,
    pricing: 'sum',
    options: [
      ['Refrigerante lata', 6],
      ['Suco natural 300 ml', 7],
      ['Água sem gás', 4]
    ]
  }
];

const SEEDS: Record<Segment, SegmentSeed> = {
  pizzaria: {
    categories: ['Pizzas', 'Combos de pizza', 'Bebidas'],
    library: [LIBRARY.sabores, LIBRARY.bordas],
    // A categoria Pizzas é de pizza: cada sabor com o preço de Broto, Média e Grande, e as bordas recheadas.
    pizza: {
      category: 'Pizzas',
      flavors: 'sabores',
      crusts: 'bordas',
      sizes: ['Broto', 'Média', 'Grande'],
      details: {
        Mussarela: ['Molho de tomate, mussarela e orégano.', 'pizza-grande'],
        Calabresa: ['Molho de tomate, mussarela, calabresa fatiada e cebola.', 'pizza-calabresa'],
        Margherita: ['Molho de tomate, mussarela, tomate e manjericão.', 'pizza-media'],
        Portuguesa: ['Mussarela, presunto, ovo, cebola, ervilha e azeitona.', 'pizza-especial'],
        'Frango com catupiry': ['Frango desfiado temperado e catupiry.', 'pizza-frango'],
        'Quatro queijos': ['Mussarela, provolone, parmesão e catupiry.', 'pizza-broto'],
        Pepperoni: ['Mussarela e pepperoni fatiado.', 'pizza-calabresa'],
        Camarão: ['Camarão refogado, mussarela e catupiry.', 'pizza-especial'],
        'Chocolate com morango': ['Chocolate ao leite e morangos frescos.', 'pizza-media']
      }
    },
    products: [
      {
        name: 'Pizza Grande (8 fatias)',
        photo: 'pizza-grande',
        templateOnly: true,
        description: 'Até 2 sabores (meio a meio). Cobramos pelo sabor de maior valor.',
        category: 'Pizzas',
        price: 0,
        groups: [
          { name: 'Sabores', min: 1, max: 2, pricing: 'highest', library: 'sabores', librarySize: 'Grande' },
          { name: 'Borda', min: 0, max: 1, pricing: 'sum', library: 'bordas', librarySize: 'Grande' }
        ]
      },
      {
        name: 'Pizza Média (6 fatias)',
        photo: 'pizza-media',
        templateOnly: true,
        description: 'Até 2 sabores (meio a meio). Cobramos pelo sabor de maior valor.',
        category: 'Pizzas',
        price: 0,
        groups: [
          { name: 'Sabores', min: 1, max: 2, pricing: 'highest', library: 'sabores', librarySize: 'Média' },
          { name: 'Borda', min: 0, max: 1, pricing: 'sum', library: 'bordas', librarySize: 'Média' }
        ]
      },
      {
        name: 'Pizza Broto (4 fatias)',
        photo: 'pizza-broto',
        templateOnly: true,
        description: 'Um sabor, ideal para uma pessoa.',
        category: 'Pizzas',
        price: 0,
        groups: [
          { name: 'Sabor', min: 1, max: 1, pricing: 'sum', library: 'sabores', librarySize: 'Broto' },
          { name: 'Borda', min: 0, max: 1, pricing: 'sum', library: 'bordas', librarySize: 'Broto' }
        ]
      },
      {
        name: 'Combo 2 Pizzas Grandes + Refri 2L',
        photo: 'combo-pizzas',
        description:
          'Duas pizzas grandes de até 2 sabores cada e um refrigerante de 2 litros. Sabores especiais têm acréscimo.',
        category: 'Combos de pizza',
        price: 89.9,
        groups: [
          {
            name: 'Sabores',
            section: 'Pizza 1',
            min: 1,
            max: 2,
            pricing: 'highest',
            library: 'sabores',
            librarySize: 'Combo'
          },
          {
            name: 'Borda',
            section: 'Pizza 1',
            min: 1,
            max: 1,
            pricing: 'sum',
            ask: true,
            options: [
              ['Sem borda', 0],
              ['Catupiry', 10],
              ['Cheddar', 10],
              ['Chocolate', 12]
            ]
          },
          {
            name: 'Adicionais',
            section: 'Pizza 1',
            min: 0,
            max: 3,
            pricing: 'sum',
            options: [
              ['Bacon', 5],
              ['Catupiry extra', 4],
              ['Cheddar extra', 4]
            ]
          },
          {
            name: 'Sabores',
            section: 'Pizza 2',
            min: 1,
            max: 2,
            pricing: 'highest',
            library: 'sabores',
            librarySize: 'Combo'
          },
          {
            name: 'Borda',
            section: 'Pizza 2',
            min: 1,
            max: 1,
            pricing: 'sum',
            ask: true,
            options: [
              ['Sem borda', 0],
              ['Catupiry', 10],
              ['Cheddar', 10],
              ['Chocolate', 12]
            ]
          },
          {
            name: 'Adicionais',
            section: 'Pizza 2',
            min: 0,
            max: 3,
            pricing: 'sum',
            options: [
              ['Bacon', 5],
              ['Catupiry extra', 4],
              ['Cheddar extra', 4]
            ]
          },
          {
            name: 'Refrigerante 2L',
            section: 'Bebida',
            min: 1,
            max: 1,
            pricing: 'sum',
            options: [
              ['Coca-Cola 2L', 0],
              ['Guaraná Antarctica 2L', 0],
              ['Coca-Cola Zero 2L', 2],
              ['Fanta Laranja 2L', 0]
            ]
          }
        ]
      },
      {
        name: 'Refrigerante 2L',
        photo: 'refrigerante',
        description: 'Gelado.',
        category: 'Bebidas',
        price: 14,
        groups: [
          {
            name: 'Sabor',
            min: 1,
            max: 1,
            pricing: 'sum',
            options: [
              ['Coca-Cola', 0],
              ['Guaraná Antarctica', 0],
              ['Coca-Cola Zero', 1],
              ['Fanta Laranja', 0]
            ]
          }
        ]
      }
    ]
  },
  hamburgueria: {
    categories: ['Lanches', 'Porções'],
    library: [LIBRARY.adicionaisLanche],
    products: [
      {
        name: 'X-Burguer',
        photo: 'x-burguer',
        description: 'Pão brioche, hambúrguer 150 g, queijo prato, alface, tomate e maionese da casa.',
        category: 'Lanches',
        price: 24.9,
        groups: lancheGroups(['Sem alface', 'Sem tomate', 'Sem maionese'])
      },
      {
        name: 'X-Bacon',
        photo: 'x-bacon',
        description: 'Pão brioche, hambúrguer 150 g, cheddar, bacon crocante e cebola roxa.',
        category: 'Lanches',
        price: 29.9,
        groups: lancheGroups(['Sem cebola', 'Sem cheddar'])
      },
      {
        name: 'Smash Duplo',
        photo: 'smash-duplo',
        description: 'Dois smash de 90 g, cheddar duplo e molho especial.',
        category: 'Lanches',
        price: 34.9,
        groups: lancheGroups(['Sem molho', 'Sem picles'])
      },
      {
        name: 'Batata frita',
        photo: 'batata-frita',
        description: 'Batata crocante com sal e alecrim. O 1º molho é por nossa conta.',
        category: 'Porções',
        price: 0,
        groups: [
          {
            name: 'Tamanho',
            min: 1,
            max: 1,
            pricing: 'sum',
            options: [
              ['Pequena (150 g)', 12],
              ['Média (300 g)', 18],
              ['Grande (500 g)', 26]
            ]
          },
          {
            name: 'Molhos',
            min: 0,
            max: 4,
            pricing: 'sum',
            repeat: true,
            maxEach: 2,
            freeCount: 1,
            extraPrice: 2.5,
            options: [
              ['Cheddar', 0],
              ['Barbecue', 0],
              ['Maionese verde', 0]
            ]
          }
        ]
      }
    ]
  },
  acai: {
    categories: ['Açaí no copo', 'Barcas'],
    library: [LIBRARY.complementosAcai, LIBRARY.premiumAcai],
    products: [
      {
        name: 'Açaí 300 ml',
        photo: 'acai-copo',
        description: '3 complementos grátis. A partir do 4º, R$ 2 cada.',
        category: 'Açaí no copo',
        price: 15,
        groups: acaiGroups(3)
      },
      {
        name: 'Açaí 500 ml',
        photo: 'acai-500',
        description: '4 complementos grátis. A partir do 5º, R$ 2 cada.',
        category: 'Açaí no copo',
        price: 20,
        groups: acaiGroups(4)
      },
      {
        name: 'Açaí 700 ml',
        photo: 'acai-700',
        description: '5 complementos grátis. A partir do 6º, R$ 2 cada.',
        category: 'Açaí no copo',
        price: 26,
        groups: acaiGroups(5)
      },
      {
        name: 'Barca de açaí 1 L (2 pessoas)',
        photo: 'barca-acai',
        description: '6 complementos grátis e 2 coberturas.',
        category: 'Barcas',
        price: 39.9,
        groups: acaiGroups(6)
      }
    ]
  },
  japones: {
    categories: ['Combos', 'Monte seu combo', 'Temakis'],
    library: [LIBRARY.pecas],
    products: [
      {
        name: 'Combo 20 peças',
        photo: 'combo-sushi',
        description: '8 uramaki filadélfia, 6 hot filadélfia, 4 niguiri de salmão e 2 sashimis.',
        category: 'Combos',
        price: 59.9,
        groups: [descartaveis]
      },
      {
        name: 'Combo 40 peças (2 pessoas)',
        photo: 'combo-sushi-40',
        description: '16 uramaki, 10 hot, 8 niguiri, 6 sashimis.',
        category: 'Combos',
        price: 109.9,
        groups: [descartaveis]
      },
      {
        name: 'Monte seu combo – 30 peças',
        photo: 'monte-sushi',
        description: 'Escolha 30 peças do jeito que quiser (até 10 de cada).',
        category: 'Monte seu combo',
        price: 89.9,
        groups: [
          { name: 'Peças', min: 30, max: 30, pricing: 'sum', repeat: true, maxEach: 10, library: 'pecas' },
          descartaveis
        ]
      },
      {
        name: 'Temaki',
        photo: 'temaki',
        description: 'Cone de alga com arroz, recheio e cebolinha.',
        category: 'Temakis',
        price: 0,
        groups: [
          {
            name: 'Recheio',
            min: 1,
            max: 1,
            pricing: 'sum',
            options: [
              ['Salmão', 29.9],
              ['Salmão skin', 24.9],
              ['Camarão empanado', 34.9],
              ['Kani', 22.9]
            ]
          },
          {
            name: 'Adicionais',
            min: 0,
            max: 3,
            pricing: 'sum',
            options: [
              ['Cream cheese', 3],
              ['Cebolinha extra', 0],
              ['Gergelim', 0]
            ]
          },
          descartaveis
        ]
      }
    ]
  },
  marmitaria: {
    categories: ['Marmitas', 'Prato do dia'],
    library: [LIBRARY.proteinas, LIBRARY.acompanhamentos],
    products: [
      {
        name: 'Marmita P (500 ml)',
        photo: 'marmita-p',
        description: '1 proteína e 2 acompanhamentos.',
        category: 'Marmitas',
        price: 18,
        groups: marmitaGroups(2)
      },
      {
        name: 'Marmita M (750 ml)',
        photo: 'marmita-m',
        description: '1 proteína e 3 acompanhamentos.',
        category: 'Marmitas',
        price: 22,
        groups: marmitaGroups(3)
      },
      {
        name: 'Marmita G (1 L)',
        photo: 'marmita-g',
        description: '1 proteína e 4 acompanhamentos.',
        category: 'Marmitas',
        price: 27,
        groups: marmitaGroups(4)
      },
      {
        name: 'Feijoada completa (sábado)',
        photo: 'feijoada',
        description: 'Feijoada, arroz, couve, farofa, torresmo e laranja. Só aos sábados, no almoço.',
        category: 'Prato do dia',
        price: 34.9,
        schedule: { days: [6], start: '11:00', end: '15:00' },
        groups: [
          {
            name: 'Tamanho',
            min: 1,
            max: 1,
            pricing: 'sum',
            options: [
              ['Individual', 0],
              ['Para 2 pessoas', 28]
            ]
          }
        ]
      }
    ]
  }
};

type NewId = () => string;
/** Fotos de exemplo publicadas com o site (todas CC0 ou domínio público; fontes em fontes.json). */
const photoUrl = (photo: string) => `/exemplos-cardapio/${photo}.webp`;
const same = (a: string, b: string) => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');

/** Lista da biblioteca do exemplo, ou a que a loja já tem com o mesmo nome. */
function ensureLibrary(seed: LibrarySeed, library: OptionLibraryGroup[], newId: NewId) {
  const existing = library.find((item) => same(item.name, seed.name));
  if (existing) return { group: existing, created: false };
  const group: OptionLibraryGroup = {
    id: newId(),
    name: seed.name,
    ...(seed.sizes ? { sizes: seed.sizes } : {}),
    options: seed.options.map(([name, price]) => ({
      id: newId(),
      name,
      price: Array.isArray(price) ? price[0] : price,
      ...(Array.isArray(price) && seed.sizes
        ? { prices: Object.fromEntries(seed.sizes.map((size, index) => [size, price[index] ?? price[0]])) }
        : {})
    }))
  };
  return { group, created: true };
}

/** Grupos do produto a partir do exemplo, com ids novos e as listas ligadas pela chave. */
function buildGroups(seeds: GroupSeed[], libraryByKey: Map<string, OptionLibraryGroup>, newId: NewId) {
  const groups: ProductOptionGroup[] = [];
  const byKey = new Map<string, ProductOptionGroup>();
  for (const seed of seeds) {
    const { key, library, options, showIf, ...rule } = seed;
    const linked = library ? libraryByKey.get(library) : undefined;
    const group: ProductOptionGroup = {
      ...rule,
      id: newId(),
      options: linked ? [] : (options ?? []).map(([name, price]) => ({ id: newId(), name, price })),
      ...(linked ? { libraryId: linked.id } : {})
    };
    if (showIf) {
      const target = byKey.get(showIf.group);
      const optionIds = target?.options
        .filter((option) => showIf.options.includes(option.name))
        .map((option) => option.id);
      if (target && optionIds?.length) group.showIf = { groupId: target.id, optionIds };
    }
    if (key) byKey.set(key, group);
    groups.push(group);
  }
  return groups;
}

/**
 * Categorias, produtos e listas da biblioteca dos tipos escolhidos, prontos para juntar ao cardápio.
 * Listas e categorias com o mesmo nome das que a loja já tem são reaproveitadas.
 */
export function buildExamples(segments: Segment[], library: OptionLibraryGroup[], newId: NewId) {
  const nextLibrary = [...library];
  const categories: string[] = [];
  /** Categorias do tipo Pizza criadas pelo exemplo. */
  const pizzaCategories: string[] = [];
  const products: Omit<MenuProduct, 'businessId'>[] = [];
  /** Endereço da foto de cada produto novo (a tela converte e grava na foto do produto). */
  const photos: Record<string, string> = {};
  for (const segment of segments) {
    const seed = SEEDS[segment];
    const libraryByKey = new Map<string, OptionLibraryGroup>();
    for (const item of seed.library) {
      const { group, created } = ensureLibrary(item, nextLibrary, newId);
      if (created) nextLibrary.push(group);
      libraryByKey.set(item.key, group);
    }
    for (const category of seed.categories)
      if (!categories.some((item) => same(item, category))) categories.push(category);
    if (seed.pizza) {
      // Cada sabor vira uma pizza com Broto, Média e Grande (preços da lista de sabores) e as bordas digitadas.
      const flavorSeed = LIBRARY[seed.pizza.flavors];
      const crustSeed = LIBRARY[seed.pizza.crusts];
      const column = (name: string) => flavorSeed.sizes!.indexOf(name);
      if (!pizzaCategories.includes(seed.pizza.category)) pizzaCategories.push(seed.pizza.category);
      for (const [name, prices] of flavorSeed.options) {
        const id = newId();
        const [description, photo] = seed.pizza.details[name] ?? ['', 'pizza-grande'];
        photos[id] = photoUrl(photo);
        products.push({
          id,
          name,
          description,
          category: seed.pizza.category,
          price: 0,
          available: true,
          pizza: {
            sizes: seed.pizza.sizes.map((size) => ({
              id: newId(),
              name: size,
              price: (prices as number[])[column(size)],
              maxFlavors: size === 'Broto' ? 1 : 2
            })),
            crusts: {
              min: 0,
              max: 1,
              items: crustSeed.options.map(([crust, crustPrices]) => ({
                id: newId(),
                name: crust,
                price: (crustPrices as number[])[column('Grande')]
              }))
            }
          }
        });
      }
    }
    for (const product of seed.products) {
      if (product.templateOnly) continue;
      const id = newId();
      if (product.photo) photos[id] = photoUrl(product.photo);
      products.push({
        id,
        name: product.name,
        description: product.description,
        category: product.category,
        price: product.price,
        available: true,
        ...(product.schedule ? { schedule: product.schedule } : {}),
        ...(product.groups ? { optionGroups: buildGroups(product.groups, libraryByKey, newId) } : {})
      });
    }
  }
  // As opções dos grupos ligados vêm da biblioteca já na tela (o servidor faz de novo ao salvar).
  return {
    library: nextLibrary,
    categories,
    pizzaCategories,
    products: compilePizzaMenu(applyOptionLibrary(products, nextLibrary)),
    photos
  };
}

/** Foto de exemplo para um produto com o mesmo nome de um exemplo (ignora maiúsculas e acentos), se houver. */
export function examplePhotoFor(name: string) {
  const key = (value: string) =>
    value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
  for (const segment of Object.values(SEEDS))
    for (const product of segment.products)
      if (product.photo && key(product.name) === key(name)) return photoUrl(product.photo);
  return undefined;
}

/** Modelos para "Começar de um modelo" no cadastro de produto: um por exemplo. */
export const PRODUCT_TEMPLATES = (Object.keys(SEEDS) as Segment[]).flatMap((segment) =>
  SEEDS[segment].products
    .filter((product) => product.groups?.length)
    .map((product) => ({
      id: `${segment}:${product.name}`,
      segment,
      label: product.name
    }))
);

/** Produto de um modelo (com as listas da biblioteca que ele precisar). */
export function buildTemplate(templateId: string, library: OptionLibraryGroup[], newId: NewId) {
  const [segment, name] = templateId.split(/:(.*)/s) as [Segment, string];
  const seed = SEEDS[segment]?.products.find((product) => product.name === name);
  if (!seed) return null;
  const nextLibrary = [...library];
  const libraryByKey = new Map<string, OptionLibraryGroup>();
  for (const item of SEEDS[segment].library) {
    const { group, created } = ensureLibrary(item, nextLibrary, newId);
    if (created) nextLibrary.push(group);
    libraryByKey.set(item.key, group);
  }
  const product = {
    name: seed.name,
    description: seed.description,
    price: seed.price,
    optionGroups: buildGroups(seed.groups ?? [], libraryByKey, newId)
  };
  return {
    product: applyOptionLibrary([product], nextLibrary)[0],
    library: nextLibrary,
    photo: seed.photo ? photoUrl(seed.photo) : undefined
  };
}
