import { useCallback, useEffect, useState } from 'react';
import { CASHBACK_PAUSED } from '../../utils/cashback';
import type { IconName } from '../../components/Icon';
import type { OperationsModule } from '../../components/OperationsModulePanel';
import type { AgentId } from '../../types';
import type { Permission } from '../../config/equipe';

/** O que acontece ao abrir um módulo da tela Início. */
export type ModuleAction =
  | { kind: 'view'; view: 'whatsapp' | 'pdv' | 'delivery' | 'printer' }
  | { kind: 'module'; module: OperationsModule }
  | { kind: 'section'; id: string }
  | { kind: 'agent'; agent: AgentId }
  | { kind: 'account' }
  | { kind: 'plans' };

/** Números ao vivo mostrados no cartão. */
export type ModuleCounter = 'waiting' | 'preparing' | 'recovery' | 'atRisk' | 'lowStock';

export type ModuleEntry = {
  id: string;
  label: string;
  description: string;
  icon: IconName;
  color: string;
  group: string;
  action: ModuleAction;
  /** Recurso do plano que o módulo exige. */
  requires?: 'crm' | 'ai';
  soon?: boolean;
  /** Texto do selo quando `soon` não é "Em breve". */
  soonLabel?: string;
  /** Nome mais curto para o menu lateral (o cartão do Início usa o completo). */
  navLabel?: string;
  counter?: ModuleCounter;
};

export const MODULE_GROUPS = [
  'Pedidos e operação',
  'Salão',
  'CRM',
  'Venda mais',
  'Análises',
  'Inteligência artificial',
  'Configurações'
];

export const MODULES: ModuleEntry[] = [
  {
    id: 'pdv',
    label: 'Pedidos (PDV)',
    navLabel: 'Pedidos e salão',
    description: 'Balcão, delivery, mesas do salão e pedidos do cardápio digital num quadro só.',
    icon: 'receipt',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'view', view: 'pdv' },
    counter: 'waiting'
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    description: 'Conversas com os clientes, que podem virar pedido.',
    icon: 'chat',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'view', view: 'whatsapp' }
  },
  {
    id: 'kds',
    label: 'Cozinha · KDS',
    description: 'A fila de preparo na tela da cozinha.',
    icon: 'flame',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'module', module: 'kds' },
    counter: 'preparing'
  },
  {
    id: 'menu',
    label: 'Gestor de cardápio',
    description: 'Produtos, preços, fotos e o que está disponível.',
    icon: 'list',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'module', module: 'menu' }
  },
  {
    id: 'delivery',
    label: 'Áreas de entrega',
    description: 'Onde você entrega e quanto custa a taxa.',
    icon: 'pin',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'view', view: 'delivery' }
  },
  {
    id: 'couriers',
    label: 'Entregadores',
    description: 'Equipe de entrega e o acerto de cada um.',
    icon: 'scooter',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'module', module: 'couriers' }
  },
  {
    id: 'scheduled',
    label: 'Pedidos agendados',
    description: 'O cliente escolhe dia e horário no cardápio; você vê a agenda.',
    icon: 'calendar',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'module', module: 'scheduled' }
  },
  {
    id: 'cash',
    label: 'Controle de caixa',
    description: 'Abertura com troco, sangrias e o fechamento conferido.',
    navLabel: 'Caixa',
    icon: 'wallet',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'module', module: 'cash' }
  },
  {
    id: 'stock',
    label: 'Ficha técnica e estoque',
    description: 'Insumos, receitas dos produtos, baixa automática nos pedidos, custo (CMV) e margem.',
    icon: 'inbox',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'module', module: 'stock' },
    counter: 'lowStock'
  },
  {
    id: 'payment',
    label: 'Pagamentos (Pix e maquininha)',
    navLabel: 'Pagamentos',
    description: 'Pix no cardápio (com confirmação automática por gateway) e maquininha integrada ao PDV.',
    icon: 'card',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'module', module: 'payment' }
  },
  {
    id: 'ifood',
    label: 'iFood',
    description: 'Pedidos do iFood no mesmo quadro do PDV, com as etapas atualizadas no iFood.',
    icon: 'plug',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'module', module: 'ifood' }
  },
  {
    id: 'invoices',
    label: 'Notas fiscais',
    description: 'Emissão de NFC-e a partir dos pedidos.',
    icon: 'doc',
    color: '#c5fc14',
    group: 'Pedidos e operação',
    action: { kind: 'module', module: 'invoices' }
  },
  {
    id: 'salon-settings',
    label: 'Mesas e QR Code',
    description: 'Um QR por mesa: o cliente pede pelo celular, direto para a cozinha.',
    icon: 'table',
    color: '#c5fc14',
    group: 'Salão',
    action: { kind: 'module', module: 'salon-settings' }
  },
  {
    id: 'crm-customers',
    label: 'Clientes',
    description: 'Ficha de cada cliente com histórico, etiquetas e anotações.',
    icon: 'users',
    color: '#c5fc14',
    group: 'CRM',
    action: { kind: 'module', module: 'crm-customers' },
    requires: 'crm'
  },
  {
    id: 'crm-relationship',
    label: 'Relacionamento',
    description: 'Quem pede sempre, quem sumiu e quem está em risco.',
    icon: 'repeat',
    color: '#c5fc14',
    group: 'CRM',
    action: { kind: 'module', module: 'crm-relationship' },
    requires: 'crm',
    counter: 'atRisk'
  },
  {
    id: 'crm-funnel',
    label: 'Funil de vendas',
    description: 'Contatos da Meta e do WhatsApp até o primeiro pedido.',
    icon: 'funnel',
    color: '#c5fc14',
    group: 'CRM',
    action: { kind: 'module', module: 'crm-funnel' },
    requires: 'crm'
  },
  {
    id: 'crm-campaigns',
    label: 'Campanhas no WhatsApp',
    navLabel: 'Campanhas',
    description: 'Mensagem com cupom para quem sumiu, para o segundo pedido ou para os fiéis.',
    icon: 'megaphone',
    color: '#c5fc14',
    group: 'CRM',
    action: { kind: 'module', module: 'crm-campaigns' },
    requires: 'crm'
  },
  {
    id: 'crm-automations',
    label: 'Automações no WhatsApp',
    navLabel: 'Automações',
    description: 'Carrinho abandonado, cliente sumido, avaliação e resumo do dia, saindo sozinhos.',
    icon: 'repeat',
    color: '#c5fc14',
    group: 'CRM',
    action: { kind: 'module', module: 'crm-automations' },
    requires: 'crm'
  },
  {
    id: 'promotions',
    label: 'Promoções programadas',
    navLabel: 'Promoções',
    description: 'Desconto automático por dia e horário, como a terça da pizza ou o combo do dia.',
    icon: 'percent',
    color: '#c5fc14',
    group: 'Venda mais',
    action: { kind: 'module', module: 'promotions' }
  },
  {
    id: 'coupons',
    label: 'Cupons',
    description: 'Códigos de desconto para o cardápio digital.',
    icon: 'tag',
    color: '#c5fc14',
    group: 'Venda mais',
    action: { kind: 'module', module: 'coupons' }
  },
  {
    id: 'recovery',
    label: 'Recuperador de vendas',
    description: 'Pedidos começados no cardápio e não finalizados.',
    icon: 'cart',
    color: '#c5fc14',
    group: 'Venda mais',
    action: { kind: 'module', module: 'recovery' },
    requires: 'crm',
    counter: 'recovery'
  },
  {
    id: 'cashback',
    label: 'Cashback',
    description: 'Crédito de volta para o cliente pedir de novo.',
    icon: 'coins',
    color: '#c5fc14',
    group: 'Venda mais',
    action: { kind: 'module', module: 'cashback' },
    requires: 'crm',
    soon: CASHBACK_PAUSED,
    soonLabel: 'Em pausa'
  },
  {
    id: 'overview',
    label: 'Visão geral',
    description: 'Faturamento, ticket médio e a nota do seu delivery.',
    icon: 'gauge',
    color: '#c5fc14',
    group: 'Análises',
    action: { kind: 'section', id: 'visao-geral' }
  },
  {
    id: 'diagnostic',
    label: 'Diagnóstico',
    description: 'Onde o delivery pode ganhar mais força.',
    icon: 'trend',
    color: '#c5fc14',
    group: 'Análises',
    action: { kind: 'section', id: 'diagnostico' }
  },
  {
    id: 'satisfaction',
    label: 'Satisfação',
    description: 'Notas e comentários dos pedidos.',
    icon: 'star',
    color: '#c5fc14',
    group: 'Análises',
    action: { kind: 'module', module: 'satisfaction' }
  },
  {
    id: 'ai-team',
    label: 'Equipe de IA',
    description: 'Bia, Leo e os agentes de fidelização, tráfego, criativos, gestão e financeiro.',
    icon: 'sparkles',
    color: '#c5fc14',
    group: 'Inteligência artificial',
    action: { kind: 'agent', agent: 'bia' }
  },
  {
    id: 'robot',
    label: 'Atendente de IA',
    description: 'Responde as dúvidas no WhatsApp e manda o link do cardápio.',
    icon: 'bot',
    color: '#c5fc14',
    group: 'Inteligência artificial',
    action: { kind: 'module', module: 'robot' },
    requires: 'ai'
  },
  {
    id: 'hours',
    label: 'Horário de funcionamento',
    description: 'O cardápio digital abre e fecha sozinho nos seus horários.',
    icon: 'clock',
    color: '#c5fc14',
    group: 'Configurações',
    action: { kind: 'module', module: 'hours' }
  },
  {
    id: 'team',
    label: 'Equipe',
    description: 'Funcionários com acesso ao sistema e o que cada um pode fazer.',
    icon: 'badge',
    color: '#c5fc14',
    group: 'Configurações',
    action: { kind: 'module', module: 'team' }
  },
  {
    id: 'status-notices',
    label: 'Avisos de status no WhatsApp',
    navLabel: 'Avisos no WhatsApp',
    description: 'Avisa o cliente quando o pedido é aceito, sai para entrega, fica pronto ou é concluído.',
    icon: 'bell',
    color: '#c5fc14',
    group: 'Configurações',
    action: { kind: 'module', module: 'status-notices' }
  },
  {
    id: 'activity',
    label: 'Registro de atividades',
    description: 'Quem cancelou pedidos, mexeu em preços, caixa, equipe e configurações.',
    icon: 'pulse',
    color: '#c5fc14',
    group: 'Configurações',
    action: { kind: 'module', module: 'activity' }
  },
  {
    id: 'printer',
    label: 'Impressora',
    description: 'Comanda impressa direto, sem janela de impressão.',
    icon: 'printer',
    color: '#c5fc14',
    group: 'Configurações',
    action: { kind: 'view', view: 'printer' }
  },
  {
    id: 'account',
    label: 'Conta e delivery',
    description: 'Dados do estabelecimento, equipe, senha e cópias de segurança.',
    icon: 'user',
    color: '#c5fc14',
    group: 'Configurações',
    action: { kind: 'account' }
  },
  {
    id: 'plans',
    label: 'Planos',
    description: 'Seu plano e o que cada um libera.',
    icon: 'shield',
    color: '#c5fc14',
    group: 'Configurações',
    action: { kind: 'plans' }
  }
];

/**
 * Grupos do menu lateral (por uso, não por plano). Cada módulo aparece uma vez só;
 * Visão geral e Diagnóstico ficam nos links do topo do menu.
 */
export const SIDEBAR_GROUPS: { id: string; title: string; modules: string[] }[] = [
  {
    id: 'operacao',
    title: 'Operação',
    modules: ['pdv', 'whatsapp', 'kds', 'cash', 'scheduled', 'couriers', 'salon-settings']
  },
  {
    id: 'vendas',
    title: 'Cardápio e vendas',
    modules: ['menu', 'stock', 'promotions', 'coupons', 'cashback', 'recovery']
  },
  {
    id: 'clientes',
    title: 'Clientes',
    modules: [
      'crm-customers',
      'crm-relationship',
      'crm-funnel',
      'crm-campaigns',
      'crm-automations',
      'satisfaction',
      'robot'
    ]
  },
  { id: 'integracoes', title: 'Pagamentos e integrações', modules: ['payment', 'ifood', 'invoices', 'status-notices'] },
  { id: 'configuracoes', title: 'Configurações', modules: ['delivery', 'hours', 'printer', 'team', 'activity'] }
];

const normalizeSearch = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Módulos que combinam com a busca (nome, descrição ou grupo, sem diferença de acento). */
export function searchModules(entries: ModuleEntry[], query: string) {
  const term = normalizeSearch(query.trim());
  return term
    ? entries.filter((entry) =>
        normalizeSearch(`${entry.label} ${entry.navLabel ?? ''} ${entry.description} ${entry.group}`).includes(term)
      )
    : entries;
}

const PIN_EVENT = 'maispedido:fixados';
const pinKey = (userId: string) => `maispedido:fixados:${userId}`;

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
  team: 'team',
  stock: 'menu',
  'status-notices': 'settings',
  activity: 'team',
  ifood: 'settings',
  'visao-geral': 'reports',
  diagnostico: 'reports',
  pedidos: 'reports',
  equipe: 'ai',
  plans: 'team'
};

export const allowedArea = (permissions: readonly Permission[], area: string) =>
  !AREA_PERMISSION[area] || permissions.includes(AREA_PERMISSION[area]);

/** Área do cartão do Início, para conferir a permissão. */
export function entryArea(entry: ModuleEntry) {
  const { action } = entry;
  if (action.kind === 'view') return action.view;
  if (action.kind === 'module') return action.module;
  if (action.kind === 'section') return action.id;
  if (action.kind === 'agent') return 'equipe';
  if (action.kind === 'plans') return 'plans';
  return 'account';
}
