import { useCallback, useEffect, useState } from 'react';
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
  { id: 'vendas', title: 'Cardápio' },
  { id: 'configuracoes', title: 'Configurações' }
];

export const groupTitle = (id: ModuleGroupId) => MODULE_GROUPS.find((group) => group.id === id)?.title ?? '';

/**
 * Módulos do painel da loja. O sistema é o gestor de pedidos da loja: recebe os pedidos que os clientes fazem pela
 * vitrine do app (e pelo iFood, se vinculado) e leva cada um até a entrega. O resto é o que a operação precisa.
 */
export const MODULES: ModuleEntry[] = [
  // Operação: o que fica aberto durante o expediente.
  {
    id: 'pdv',
    slug: 'pdv',
    label: 'Gestor de pedidos',
    description: 'Os pedidos dos clientes do novo ao entregue, com entregas no mapa, cardápio rápido e conversas.',
    keywords: 'pdv pedidos gestor central de pedidos em rota entregas mapa esgotar item conversas chat',
    icon: 'receipt',
    group: 'operacao',
    action: { kind: 'view', view: 'pdv' },
    counter: 'waiting'
  },
  {
    id: 'history',
    slug: 'historico',
    label: 'Histórico',
    description: 'Pedidos de qualquer dia, com busca, filtros e o total vendido no período.',
    keywords: 'histórico pedidos anteriores relatório vendas período',
    icon: 'doc',
    group: 'operacao',
    action: { kind: 'module', module: 'history' }
  },
  {
    id: 'kds',
    slug: 'cozinha',
    label: 'Cozinha',
    description: 'Tela da cozinha: os pedidos em preparo por ordem de prazo, com o botão Pronto.',
    keywords: 'kds tela da cozinha preparo',
    icon: 'flame',
    group: 'operacao',
    action: { kind: 'module', module: 'kds' },
    counter: 'preparing'
  },
  {
    id: 'scheduled',
    slug: 'agendados',
    label: 'Agendados',
    description: 'Pedidos marcados para outro horário ou outro dia.',
    keywords: 'agendamento encomenda',
    icon: 'calendar',
    group: 'operacao',
    action: { kind: 'module', module: 'scheduled' }
  },
  {
    id: 'couriers',
    slug: 'entregadores',
    label: 'Entregadores',
    description: 'Cadastro dos entregadores, o link de cada um e as entregas feitas.',
    keywords: 'motoboy entregador link',
    icon: 'scooter',
    group: 'operacao',
    action: { kind: 'module', module: 'couriers' }
  },
  {
    id: 'print-queue',
    slug: 'fila-de-impressao',
    label: 'Fila de impressão',
    description: 'Comandas impressas, as que estão na fila e as que deram problema.',
    keywords: 'impressão comanda fila',
    icon: 'printer',
    group: 'operacao',
    action: { kind: 'module', module: 'print-queue' },
    counter: 'printProblems'
  },
  {
    id: 'chat',
    slug: 'chat',
    label: 'Conversas',
    description: 'Conversas com os clientes durante o pedido.',
    keywords: 'chat mensagens cliente',
    icon: 'chat',
    group: 'operacao',
    action: { kind: 'module', module: 'chat' },
    // Fica dentro do gestor de pedidos (botão Conversas); o endereço continua abrindo a tela.
    hidden: true
  },

  // Cardápio: o que a vitrine do app mostra.
  {
    id: 'menu',
    slug: 'cardapio',
    label: 'Cardápio',
    description: 'Produtos, categorias, preços, fotos e complementos que aparecem na vitrine do app.',
    keywords: 'produtos preços categorias complementos fotos',
    icon: 'list',
    group: 'vendas',
    action: { kind: 'module', module: 'menu' }
  },

  // Configurações: o que se ajusta uma vez e raramente muda.
  {
    id: 'settings',
    slug: 'configuracoes',
    label: 'Ajustes',
    description: 'Aceite e tempo de preparo, agendamento, impressão, áreas de entrega e iFood.',
    keywords: 'configurações ajustes aceite automático tempo de preparo impressora agendamento',
    icon: 'gear',
    group: 'configuracoes',
    action: { kind: 'module', module: 'settings' }
  },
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
    id: 'hours',
    slug: 'horarios',
    label: 'Horários',
    description: 'A loja abre e fecha sozinha nos horários de funcionamento.',
    keywords: 'horário de funcionamento abrir fechar',
    icon: 'clock',
    group: 'configuracoes',
    action: { kind: 'module', module: 'hours' }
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
    id: 'integrations',
    slug: 'integracoes',
    label: 'iFood',
    description: 'Vincule a loja do iFood para os pedidos de lá entrarem no gestor.',
    keywords: 'ifood integração integrações',
    icon: 'plug',
    group: 'configuracoes',
    action: { kind: 'module', module: 'integrations' }
  },
  {
    id: 'support',
    slug: 'suporte',
    label: 'Suporte',
    description: 'Abra um chamado para a equipe do Delivery das Quebradas.',
    keywords: 'ajuda chamado problema',
    icon: 'inbox',
    group: 'configuracoes',
    action: { kind: 'module', module: 'support' }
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

const ENTRY_BY_SLUG = new Map(MODULES.map((entry) => [entry.slug, entry]));

/**
 * Telas que viraram abas de outras (2026-11-25). O endereço antigo continua valendo: abre a tela nova
 * já na aba certa (favoritos, Primeiros passos, mensagens antigas e o botão Voltar do navegador).
 */
const SLUG_ALIASES: Record<string, { slug: string; tab: string }> = {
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
  history: 'orders',
  settings: 'settings',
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
