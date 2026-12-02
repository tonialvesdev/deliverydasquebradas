import { EQUIPE_IA, WHATSAPP } from '../../config/recursos';
import { useCallback, useEffect, useState } from 'react';
import { CASHBACK_PAUSED } from '../../utils/cashback';
import type { IconName } from '../../components/Icon';
import type { OperationsModule } from '../../components/OperationsModulePanel';
import type { AgentId } from '../../types';
import type { Permission } from '../../config/equipe';

/** O que acontece ao abrir um módulo. */
export type ModuleAction =
  | { kind: 'view'; view: 'whatsapp' | 'pdv' | 'delivery' | 'printer' }
  | { kind: 'module'; module: OperationsModule }
  | { kind: 'section'; id: string }
  | { kind: 'agent'; agent: AgentId }
  | { kind: 'account' }
  | { kind: 'plans' };

/** Números ao vivo mostrados no cartão. */
export type ModuleCounter = 'waiting' | 'preparing' | 'recovery' | 'atRisk' | 'lowStock' | 'printProblems';

export type ModuleGroupId = 'operacao' | 'vendas' | 'clientes' | 'analises' | 'configuracoes';

export type ModuleEntry = {
  id: string;
  /** Parte do endereço da tela: /dashboard?tela=<slug>. Não mude depois de publicado (links salvos). */
  slug: string;
  /** Nome único do módulo: o mesmo no Início, no menu lateral, na busca e no título da aba. */
  label: string;
  description: string;
  /** Outros nomes pelos quais a pessoa pode procurar (inclusive os nomes antigos do módulo). */
  keywords?: string;
  icon: IconName;
  group: ModuleGroupId;
  action: ModuleAction;
  /** Recurso do plano que o módulo exige. */
  requires?: 'crm' | 'ai';
  soon?: boolean;
  /** Texto do selo quando `soon` não é "Em breve". */
  soonLabel?: string;
  counter?: ModuleCounter;
  /** false: não entra na lista do menu lateral (a conta e os planos já ficam no rodapé dele). */
  sidebar?: boolean;
  /**
   * true: fica fora do Início, do menu lateral e da busca (em pausa, ainda não pronto ou juntado a outra
   * tela). O endereço continua abrindo a tela, para os links salvos não quebrarem.
   */
  hidden?: boolean;
};

/**
 * Grupos dos módulos, por uso. É uma lista só: o Início, o menu lateral e a busca mostram
 * os mesmos grupos, na mesma ordem, do que se usa todo dia para o que se configura uma vez.
 */
export const MODULE_GROUPS: { id: ModuleGroupId; title: string }[] = [
  { id: 'operacao', title: 'Operação' },
  { id: 'vendas', title: 'Cardápio e vendas' },
  { id: 'clientes', title: 'Clientes' },
  { id: 'analises', title: EQUIPE_IA ? 'Análises e IA' : 'Análises' },
  { id: 'configuracoes', title: 'Configurações' }
];

export const groupTitle = (id: ModuleGroupId) => MODULE_GROUPS.find((group) => group.id === id)?.title ?? '';

export const MODULES: ModuleEntry[] = [
  // Operação: o que fica aberto durante o expediente.
  {
    id: 'pdv',
    slug: 'pdv',
    label: 'Gestor de pedidos',
    description: 'Os pedidos dos clientes do novo ao entregue, com entregas no mapa, cardápio rápido e conversas.',
    keywords: 'pdv pedidos gestor central de pedidos em rota entregas mapa esgotar item conversas',
    icon: 'receipt',
    group: 'operacao',
    action: { kind: 'view', view: 'pdv' },
    counter: 'waiting'
  },
  {
    id: 'kds',
    slug: 'cozinha',
    label: 'Cozinha',
    description: 'A fila de preparo na tela da cozinha.',
    keywords: 'kds preparo',
    icon: 'flame',
    group: 'operacao',
    action: { kind: 'module', module: 'kds' },
    counter: 'preparing'
  },
  {
    id: 'cash',
    slug: 'caixa',
    label: 'Caixa',
    description: 'Abertura com troco, sangrias e o fechamento conferido.',
    keywords: 'controle de caixa fechamento sangria reforço',
    icon: 'wallet',
    group: 'operacao',
    action: { kind: 'module', module: 'cash' }
  },
  {
    id: 'chat',
    slug: 'chat',
    label: 'Chat',
    description: 'Converse com quem está fazendo pedido: o cliente fala pela tela de acompanhamento.',
    keywords: 'conversas mensagens atendimento cliente pedido chat',
    icon: 'chat',
    group: 'operacao',
    action: { kind: 'module', module: 'chat' }
  },
  {
    id: 'whatsapp',
    slug: 'whatsapp',
    label: 'WhatsApp',
    hidden: !WHATSAPP,
    description: 'Conversas com os clientes, que podem virar pedido.',
    keywords: 'conversas mensagens atendimento',
    icon: 'chat',
    group: 'operacao',
    action: { kind: 'view', view: 'whatsapp' }
  },
  {
    id: 'print-queue',
    slug: 'fila-de-impressao',
    label: 'Fila de impressão',
    description: 'Comandas impressas, na fila e com erro, com o botão para imprimir de novo.',
    keywords: 'fila impressao comanda reimprimir imprimir de novo impressora erro',
    icon: 'printer',
    group: 'operacao',
    action: { kind: 'module', module: 'print-queue' },
    counter: 'printProblems'
  },
  {
    id: 'scheduled',
    slug: 'agendados',
    label: 'Agendados',
    description: 'Pedidos com dia e horário marcados pelo cliente no cardápio.',
    keywords: 'pedidos agendados agenda encomenda',
    icon: 'calendar',
    group: 'operacao',
    action: { kind: 'module', module: 'scheduled' }
  },
  {
    id: 'couriers',
    slug: 'entregadores',
    label: 'Entregadores',
    description: 'Equipe de entrega e o acerto de cada um.',
    keywords: 'motoboy entregas acerto',
    icon: 'scooter',
    group: 'operacao',
    action: { kind: 'module', module: 'couriers' }
  },

  // Cardápio e vendas
  {
    id: 'menu',
    slug: 'cardapio',
    label: 'Cardápio',
    description: 'Produtos, preços, fotos e o que está disponível.',
    keywords: 'gestor de cardápio produtos itens categorias esgotado',
    icon: 'list',
    group: 'vendas',
    action: { kind: 'module', module: 'menu' }
  },
  {
    id: 'stock',
    slug: 'estoque',
    label: 'Estoque',
    description: 'Insumos, ficha técnica dos produtos, baixa automática nos pedidos, custo (CMV) e margem.',
    keywords: 'ficha técnica insumos cmv margem receita previsão e compras lista de compras fornecedor',
    icon: 'inbox',
    group: 'vendas',
    action: { kind: 'module', module: 'stock' },
    counter: 'lowStock'
  },
  {
    id: 'benchmark',
    slug: 'comparar-com-o-mercado',
    label: 'Comparar com o mercado',
    description: 'Seu ticket, pedidos, cancelamentos, nota e recompra ao lado da mediana de lojas parecidas (anônimo).',
    keywords: 'benchmark mercado concorrência comparação média segmento',
    icon: 'gauge',
    group: 'vendas',
    action: { kind: 'module', module: 'benchmark' },
    hidden: true
  },
  {
    id: 'subscription-club',
    slug: 'clube-de-assinatura',
    label: 'Clube de assinatura',
    description: 'Planos mensais da sua loja ("4 pizzas por mês"), com cobrança recorrente.',
    keywords: 'assinatura clube recorrente mensal plano fidelidade',
    icon: 'repeat',
    group: 'vendas',
    soon: true,
    action: { kind: 'module', module: 'subscription-club' },
    hidden: true
  },
  {
    id: 'promotions',
    slug: 'promocoes',
    label: 'Promoções',
    description: 'Desconto automático por dia e horário, como a terça da pizza ou o combo do dia.',
    keywords: 'promoções programadas desconto',
    icon: 'percent',
    group: 'vendas',
    action: { kind: 'module', module: 'promotions' }
  },
  {
    id: 'coupons',
    slug: 'cupons',
    label: 'Cupons',
    description: 'Códigos de desconto para o cardápio digital.',
    keywords: 'cupom desconto código',
    icon: 'tag',
    group: 'vendas',
    action: { kind: 'module', module: 'coupons' }
  },
  {
    id: 'cashback',
    slug: 'cashback',
    label: 'Cashback',
    description: 'Crédito de volta para o cliente pedir de novo.',
    icon: 'coins',
    group: 'vendas',
    action: { kind: 'module', module: 'cashback' },
    requires: 'crm',
    soon: CASHBACK_PAUSED,
    soonLabel: 'Em pausa',
    hidden: CASHBACK_PAUSED
  },

  // Clientes
  {
    id: 'crm-customers',
    slug: 'clientes',
    label: 'Clientes',
    description: 'Ficha de cada cliente com histórico, etiquetas e anotações.',
    keywords: 'crm base de clientes relacionamento recorrente inativo em risco quadro etapas',
    icon: 'users',
    group: 'clientes',
    action: { kind: 'module', module: 'crm-customers' },
    requires: 'crm',
    counter: 'atRisk'
  },
  {
    id: 'crm-funnel',
    slug: 'funil',
    label: 'Funil de vendas',
    description: WHATSAPP
      ? 'Contatos da Meta e do WhatsApp até o primeiro pedido.'
      : 'Contatos da Meta até o primeiro pedido.',
    keywords: 'crm leads meta',
    icon: 'funnel',
    group: 'clientes',
    action: { kind: 'module', module: 'crm-funnel' },
    requires: 'crm'
  },
  {
    id: 'customer-messages',
    slug: 'mensagens-para-clientes',
    label: 'Mensagens para clientes',
    description: 'Automações, campanhas e carrinhos abandonados no WhatsApp, num lugar só.',
    keywords:
      'automações automacoes campanhas recuperador de vendas carrinho abandonado checkout cliente sumido segundo pedido crm whatsapp',
    icon: 'megaphone',
    group: 'clientes',
    action: { kind: 'module', module: 'customer-messages' },
    hidden: !WHATSAPP,
    requires: 'crm',
    counter: 'recovery'
  },
  {
    id: 'satisfaction',
    slug: 'satisfacao',
    label: 'Avaliações',
    description: 'Notas e comentários dos pedidos.',
    keywords: 'avaliação estrelas satisfação',
    icon: 'star',
    group: 'clientes',
    action: { kind: 'module', module: 'satisfaction' }
  },

  // Análises e IA
  {
    id: 'financeiro',
    slug: 'financeiro',
    label: 'Financeiro',
    description: 'Vendas pelo app, a comissão de cada pedido e o que fica com a loja.',
    keywords: 'repasse comissão extrato dinheiro a receber app marketplace',
    icon: 'wallet',
    group: 'analises',
    action: { kind: 'module', module: 'financeiro' }
  },
  {
    id: 'overview',
    slug: 'visao-geral',
    label: 'Visão geral',
    description: 'Faturamento, ticket médio e a nota do seu delivery.',
    keywords: 'relatório vendas delivery score',
    icon: 'gauge',
    group: 'analises',
    action: { kind: 'section', id: 'visao-geral' }
  },
  {
    id: 'diagnostic',
    slug: 'diagnostico',
    label: 'Diagnóstico',
    description: 'Onde o delivery pode ganhar mais força.',
    keywords: 'gargalo recomendações',
    icon: 'trend',
    group: 'analises',
    action: { kind: 'section', id: 'diagnostico' },
    hidden: true
  },
  {
    id: 'menu-performance',
    slug: 'desempenho-do-cardapio',
    label: 'Desempenho do cardápio',
    description: 'Pratos que vendem e dão margem, e os que muita gente abre e pouca gente pede.',
    keywords:
      'engenharia de cardápio relatório do cardápio margem lucro estrela burro de carga visualizações conversão mais vendidos bruno',
    icon: 'trend',
    group: 'analises',
    action: { kind: 'module', module: 'menu-performance' }
  },
  {
    id: 'ai-team',
    slug: 'equipe-ia',
    label: 'Equipe de IA',
    description: 'Bia, Leo e os agentes de fidelização, tráfego, criativos, gestão e financeiro.',
    keywords: 'agentes inteligência artificial',
    icon: 'sparkles',
    group: 'analises',
    action: { kind: 'agent', agent: 'bia' },
    hidden: !EQUIPE_IA
  },

  // Configurações: o que se ajusta uma vez e raramente muda.
  {
    id: 'delivery',
    slug: 'areas-de-entrega',
    label: 'Áreas de entrega',
    description: 'Onde você entrega e quanto custa a taxa.',
    keywords: 'taxa mapa raio bairro',
    icon: 'pin',
    group: 'configuracoes',
    action: { kind: 'view', view: 'delivery' }
  },
  {
    id: 'storefront-look',
    slug: 'seu-cardapio-digital',
    label: 'Seu cardápio digital',
    description: 'Logo, capa e o texto do topo do cardápio que o cliente abre, com link e QR Code.',
    keywords: 'aparência logo capa foto perfil vitrine link qr code',
    icon: 'store',
    group: 'configuracoes',
    action: { kind: 'module', module: 'storefront-look' }
  },
  {
    id: 'hours',
    slug: 'horarios',
    label: 'Horários',
    description: 'O cardápio digital abre e fecha sozinho nos seus horários.',
    keywords: 'horário de funcionamento abertura',
    icon: 'clock',
    group: 'configuracoes',
    action: { kind: 'module', module: 'hours' }
  },
  {
    id: 'salon-settings',
    slug: 'mesas',
    label: 'Mesas',
    description: 'Um QR Code por mesa: o cliente pede pelo celular, direto para a cozinha.',
    keywords: 'qr code salão',
    icon: 'table',
    group: 'configuracoes',
    action: { kind: 'module', module: 'salon-settings' }
  },
  {
    id: 'prazo',
    slug: 'prazo',
    label: 'Prazo e cozinha cheia',
    description: 'Prazo de entrega que acompanha a fila da cozinha e pausa automática quando lota (cardápio e iFood).',
    keywords: 'tempo de entrega previsão atraso pausar fila lotado',
    icon: 'clock',
    group: 'configuracoes',
    action: { kind: 'module', module: 'prazo' }
  },
  {
    id: 'payment',
    slug: 'pagamentos',
    label: 'Pagamentos',
    description: 'Pix no cardápio (com confirmação automática por gateway) e maquininha integrada ao PDV.',
    keywords: 'pix maquininha mercado pago',
    icon: 'card',
    group: 'configuracoes',
    action: { kind: 'module', module: 'payment' }
  },
  {
    id: 'invoices',
    slug: 'notas-fiscais',
    label: 'Notas fiscais',
    description: 'Emissão de NFC-e a partir dos pedidos.',
    keywords: 'nfce nfc-e fiscal',
    icon: 'doc',
    group: 'configuracoes',
    action: { kind: 'module', module: 'invoices' }
  },
  {
    id: 'integrations',
    slug: 'integracoes',
    label: 'Integrações',
    description: 'Pixel da Meta e Conversions API para os anúncios, e os pedidos do iFood no PDV.',
    keywords:
      'integração ifood marketplace meta pixel facebook instagram anúncios anuncios conversions api capi rastreamento tráfego trafego leads',
    icon: 'plug',
    group: 'configuracoes',
    action: { kind: 'module', module: 'integrations' }
  },
  {
    id: 'support',
    slug: 'suporte',
    label: 'Suporte',
    description: 'Abra um chamado para a equipe Delivery das Quebradas e acompanhe a resposta.',
    keywords: 'suporte ajuda chamado problema duvida erro atendimento deliverydq contato',
    icon: 'chat',
    group: 'configuracoes',
    action: { kind: 'module', module: 'support' }
  },
  {
    id: 'whatsapp-robot',
    slug: 'robo-do-whatsapp',
    label: 'Robô do WhatsApp',
    description: 'Respostas automáticas, avisos do pedido e o atendente de IA, num lugar só.',
    keywords:
      'respostas automaticas avisos ao cliente avisos de status atendente de ia robô robo whatsapp boas vindas notificação inteligência artificial',
    icon: 'bot',
    group: 'configuracoes',
    action: { kind: 'module', module: 'whatsapp-robot' },
    hidden: !WHATSAPP
  },
  {
    id: 'printer',
    slug: 'impressora',
    label: 'Impressora',
    description: 'Comanda impressa direto, sem janela de impressão.',
    keywords: 'impressão comanda térmica',
    icon: 'printer',
    group: 'configuracoes',
    action: { kind: 'view', view: 'printer' }
  },
  {
    id: 'team',
    slug: 'equipe',
    label: 'Equipe',
    description: 'Funcionários com acesso ao sistema e o que cada um pode fazer.',
    keywords: 'funcionários permissões convite',
    icon: 'badge',
    group: 'configuracoes',
    action: { kind: 'module', module: 'team' }
  },
  {
    id: 'activity',
    slug: 'atividades',
    label: 'Atividades',
    description: 'Quem cancelou pedidos, mexeu em preços, caixa, equipe e configurações.',
    keywords: 'registro de atividades auditoria histórico',
    icon: 'pulse',
    group: 'configuracoes',
    action: { kind: 'module', module: 'activity' }
  },
  {
    id: 'account',
    slug: 'conta',
    label: 'Conta',
    description: 'Dados do estabelecimento, senha, privacidade e cópias de segurança.',
    keywords: 'conta e delivery perfil senha backup',
    icon: 'user',
    group: 'configuracoes',
    action: { kind: 'account' },
    sidebar: false
  },
  {
    id: 'plans',
    slug: 'planos',
    label: 'Planos',
    description: 'Seu plano e o que cada um libera.',
    keywords: 'assinatura preço',
    icon: 'shield',
    group: 'configuracoes',
    action: { kind: 'plans' },
    sidebar: false
  }
];

/**
 * Atalho para a análise dos pedidos importados (uma seção da Visão geral).
 * Só aparece no menu lateral, e só para quem já importou pedidos.
 */
export const ORDERS_INSIGHTS_ENTRY: ModuleEntry = {
  id: 'orders-insights',
  slug: 'seus-pedidos',
  label: 'Seus pedidos',
  description: 'O que os pedidos importados mostram sobre o seu delivery.',
  icon: 'bag',
  group: 'analises',
  action: { kind: 'section', id: 'pedidos' }
};

const ENTRY_BY_SLUG = new Map([...MODULES, ORDERS_INSIGHTS_ENTRY].map((entry) => [entry.slug, entry]));

/**
 * Telas que viraram abas de outras (2026-11-25). O endereço antigo continua valendo: abre a tela nova
 * já na aba certa (favoritos, Primeiros passos, mensagens antigas e o botão Voltar do navegador).
 */
const SLUG_ALIASES: Record<string, { slug: string; tab: string }> = {
  relacionamento: { slug: 'clientes', tab: 'quadro' },
  'respostas-automaticas': { slug: 'robo-do-whatsapp', tab: 'respostas' },
  avisos: { slug: 'robo-do-whatsapp', tab: 'avisos' },
  'atendente-ia': { slug: 'robo-do-whatsapp', tab: 'ia' },
  automacoes: { slug: 'mensagens-para-clientes', tab: 'automaticas' },
  campanhas: { slug: 'mensagens-para-clientes', tab: 'campanhas' },
  recuperador: { slug: 'mensagens-para-clientes', tab: 'carrinhos' },
  'engenharia-de-cardapio': { slug: 'desempenho-do-cardapio', tab: 'vendas' },
  'relatorio-do-cardapio': { slug: 'desempenho-do-cardapio', tab: 'visualizacoes' },
  'previsao-e-compras': { slug: 'estoque', tab: 'compras' },
  ifood: { slug: 'integracoes', tab: 'ifood' }
};

/** Aba que um endereço antigo abre (ex.: "avisos" → aba "avisos" do Robô do WhatsApp). */
export const aliasTab = (slug: string) => SLUG_ALIASES[slug]?.tab;

/** Módulo de um endereço (/dashboard?tela=<slug>), ou undefined se o endereço não existir. */
export const entryBySlug = (slug: string) =>
  ENTRY_BY_SLUG.get(slug) ?? ENTRY_BY_SLUG.get(SLUG_ALIASES[slug]?.slug ?? '');

/** Os módulos que aparecem no Início, no menu lateral e na busca (sem os escondidos). */
export const LISTED_MODULES = MODULES.filter((entry) => !entry.hidden);

const normalizeSearch = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Módulos que combinam com a busca (nome, descrição, grupo ou outros nomes, sem diferença de acento). */
export function searchModules(entries: ModuleEntry[], query: string) {
  const term = normalizeSearch(query.trim());
  return term
    ? entries.filter((entry) =>
        normalizeSearch(
          `${entry.label} ${entry.description} ${groupTitle(entry.group)} ${entry.keywords ?? ''}`
        ).includes(term)
      )
    : entries;
}

const PIN_EVENT = 'deliverydq:fixados';
const pinKey = (userId: string) => `deliverydq:fixados:${userId}`;

function readPins(userId: string): string[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(pinKey(userId)) || '[]');
    return Array.isArray(value) ? value.filter((id) => MODULES.some((entry) => entry.id === id)) : [];
  } catch {
    return [];
  }
}

/** Módulos fixados pelo usuário (neste navegador), em sincronia entre o Início e o menu. */
export function usePinnedModules(userId: string) {
  const [pins, setPins] = useState<string[]>(() => readPins(userId));
  useEffect(() => {
    const sync = () => setPins(readPins(userId));
    sync();
    window.addEventListener(PIN_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(PIN_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [userId]);
  const toggle = useCallback(
    (id: string) => {
      const current = readPins(userId);
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      try {
        window.localStorage.setItem(pinKey(userId), JSON.stringify(next));
      } catch {
        /* sem armazenamento: só nesta tela */
      }
      setPins(next);
      window.dispatchEvent(new Event(PIN_EVENT));
    },
    [userId]
  );
  return { pins, toggle };
}

/**
 * Permissão necessária em cada área do painel (telas, módulos e seções). A mesma
 * regra vale para o menu lateral, o Início e a abertura do módulo.
 */
export const AREA_PERMISSION: Record<string, Permission> = {
  whatsapp: 'orders',
  chat: 'orders',
  financeiro: 'reports',
  pdv: 'orders',
  delivery: 'settings',
  printer: 'orders',
  scheduled: 'orders',
  cash: 'orders',
  menu: 'menu',
  kds: 'kitchen',
  invoices: 'orders',
  advanced: 'reports',
  payment: 'settings',
  'salon-settings': 'settings',
  prazo: 'settings',
  robot: 'ai',
  coupons: 'marketing',
  promotions: 'marketing',
  couriers: 'settings',
  satisfaction: 'reports',
  'crm-customers': 'customers',
  'crm-relationship': 'customers',
  'crm-funnel': 'customers',
  'crm-campaigns': 'customers',
  'crm-automations': 'customers',
  recovery: 'customers',
  cashback: 'customers',
  hours: 'settings',
  'storefront-look': 'settings',
  'menu-report': 'reports',
  team: 'team',
  stock: 'menu',
  'menu-engineering': 'reports',
  forecast: 'reports',
  benchmark: 'reports',
  'subscription-club': 'customers',
  'status-notices': 'settings',
  'auto-replies': 'settings',
  'print-queue': 'orders',
  'whatsapp-robot': 'settings',
  'customer-messages': 'customers',
  'menu-performance': 'reports',
  activity: 'team',
  ifood: 'settings',
  integrations: 'settings',
  'visao-geral': 'reports',
  diagnostico: 'reports',
  pedidos: 'reports',
  equipe: 'ai',
  plans: 'team'
};

export const allowedArea = (permissions: readonly Permission[], area: string) =>
  !AREA_PERMISSION[area] || permissions.includes(AREA_PERMISSION[area]);

/** Área do módulo, para conferir a permissão. */
export function entryArea(entry: ModuleEntry) {
  const { action } = entry;
  if (action.kind === 'view') return action.view;
  if (action.kind === 'module') return action.module;
  if (action.kind === 'section') return action.id;
  if (action.kind === 'agent') return 'equipe';
  if (action.kind === 'plans') return 'plans';
  return 'account';
}
