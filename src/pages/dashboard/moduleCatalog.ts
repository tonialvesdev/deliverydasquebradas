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
};

/**
 * Grupos dos módulos, por uso. É uma lista só: o Início, o menu lateral e a busca mostram
 * os mesmos grupos, na mesma ordem, do que se usa todo dia para o que se configura uma vez.
 */
export const MODULE_GROUPS: { id: ModuleGroupId; title: string }[] = [
  { id: 'operacao', title: 'Operação' },
  { id: 'vendas', title: 'Cardápio e vendas' },
  { id: 'clientes', title: 'Clientes' },
  { id: 'analises', title: 'Análises e IA' },
  { id: 'configuracoes', title: 'Configurações' }
];

export const groupTitle = (id: ModuleGroupId) => MODULE_GROUPS.find((group) => group.id === id)?.title ?? '';

export const MODULES: ModuleEntry[] = [
  // Operação: o que fica aberto durante o expediente.
  {
    id: 'pdv',
    slug: 'pdv',
    label: 'PDV',
    description: 'Pedidos do balcão, do delivery, das mesas e do cardápio digital num quadro só.',
    keywords: 'pedidos salão central de pedidos balcão novo pedido',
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
    id: 'whatsapp',
    slug: 'whatsapp',
    label: 'WhatsApp',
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
    keywords: 'ficha técnica insumos cmv margem receita',
    icon: 'inbox',
    group: 'vendas',
    action: { kind: 'module', module: 'stock' },
    counter: 'lowStock'
  },
  {
    id: 'menu-engineering',
    slug: 'engenharia-de-cardapio',
    label: 'Engenharia de cardápio',
    description:
      'Pratos estrela, burro de carga, quebra-cabeça e abacaxi pela venda e pela margem, com análise do Bruno.',
    keywords: 'margem lucro preço prato matriz bruno cmv',
    icon: 'trend',
    group: 'vendas',
    action: { kind: 'module', module: 'menu-engineering' }
  },
  {
    id: 'forecast',
    slug: 'previsao-e-compras',
    label: 'Previsão e compras',
    description: 'Pedidos previstos para os próximos 7 dias e a lista de compras de insumos pelas fichas técnicas.',
    keywords: 'previsão demanda compras fornecedor insumos semana bruno',
    icon: 'calendar',
    group: 'vendas',
    action: { kind: 'module', module: 'forecast' }
  },
  {
    id: 'benchmark',
    slug: 'comparar-com-o-mercado',
    label: 'Comparar com o mercado',
    description: 'Seu ticket, pedidos, cancelamentos, nota e recompra ao lado da mediana de lojas parecidas (anônimo).',
    keywords: 'benchmark mercado concorrência comparação média segmento',
    icon: 'gauge',
    group: 'vendas',
    action: { kind: 'module', module: 'benchmark' }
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
    action: { kind: 'module', module: 'subscription-club' }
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
    id: 'recovery',
    slug: 'recuperador',
    label: 'Recuperador de vendas',
    description: 'Pedidos começados no cardápio e não finalizados.',
    keywords: 'carrinho abandonado checkout',
    icon: 'cart',
    group: 'vendas',
    action: { kind: 'module', module: 'recovery' },
    requires: 'crm',
    counter: 'recovery'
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
    soonLabel: 'Em pausa'
  },

  // Clientes
  {
    id: 'crm-customers',
    slug: 'clientes',
    label: 'Clientes',
    description: 'Ficha de cada cliente com histórico, etiquetas e anotações.',
    keywords: 'crm base de clientes',
    icon: 'users',
    group: 'clientes',
    action: { kind: 'module', module: 'crm-customers' },
    requires: 'crm'
  },
  {
    id: 'crm-relationship',
    slug: 'relacionamento',
    label: 'Relacionamento',
    description: 'Quem pede sempre, quem sumiu e quem está em risco.',
    keywords: 'crm recorrente inativo em risco',
    icon: 'repeat',
    group: 'clientes',
    action: { kind: 'module', module: 'crm-relationship' },
    requires: 'crm',
    counter: 'atRisk'
  },
  {
    id: 'crm-funnel',
    slug: 'funil',
    label: 'Funil de vendas',
    description: 'Contatos da Meta e do WhatsApp até o primeiro pedido.',
    keywords: 'crm leads meta',
    icon: 'funnel',
    group: 'clientes',
    action: { kind: 'module', module: 'crm-funnel' },
    requires: 'crm'
  },
  {
    id: 'crm-campaigns',
    slug: 'campanhas',
    label: 'Campanhas',
    description: 'Mensagem no WhatsApp com cupom para quem sumiu, para o segundo pedido ou para os fiéis.',
    keywords: 'campanhas no whatsapp crm',
    icon: 'megaphone',
    group: 'clientes',
    action: { kind: 'module', module: 'crm-campaigns' },
    requires: 'crm'
  },
  {
    id: 'crm-automations',
    slug: 'automacoes',
    label: 'Automações',
    description: 'Carrinho abandonado, cliente sumido, avaliação e resumo do dia, saindo sozinhos pelo WhatsApp.',
    keywords: 'automações no whatsapp crm',
    icon: 'repeat',
    group: 'clientes',
    action: { kind: 'module', module: 'crm-automations' },
    requires: 'crm'
  },
  {
    id: 'satisfaction',
    slug: 'satisfacao',
    label: 'Satisfação',
    description: 'Notas e comentários dos pedidos.',
    keywords: 'avaliação estrelas',
    icon: 'star',
    group: 'clientes',
    action: { kind: 'module', module: 'satisfaction' }
  },

  // Análises e IA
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
    action: { kind: 'section', id: 'diagnostico' }
  },
  {
    id: 'menu-report',
    slug: 'relatorio-do-cardapio',
    label: 'Relatório do cardápio',
    description: 'Produtos que muita gente abre e pouca gente pede, campeões e os que ninguém vê.',
    keywords: 'conversão visualizações aberturas produtos mais vendidos',
    icon: 'trend',
    group: 'analises',
    action: { kind: 'module', module: 'menu-report' }
  },
  {
    id: 'ai-team',
    slug: 'equipe-ia',
    label: 'Equipe de IA',
    description: 'Bia, Leo e os agentes de fidelização, tráfego, criativos, gestão e financeiro.',
    keywords: 'agentes inteligência artificial',
    icon: 'sparkles',
    group: 'analises',
    action: { kind: 'agent', agent: 'bia' }
  },
  {
    id: 'robot',
    slug: 'atendente-ia',
    label: 'Atendente de IA',
    description: 'Responde as dúvidas no WhatsApp e manda o link do cardápio.',
    keywords: 'robô whatsapp inteligência artificial',
    icon: 'bot',
    group: 'analises',
    action: { kind: 'module', module: 'robot' },
    requires: 'ai'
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
    keywords: 'pix maquininha mercado pago asaas',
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
    id: 'ifood',
    slug: 'ifood',
    label: 'iFood',
    description: 'Pedidos do iFood no mesmo quadro do PDV, com as etapas atualizadas no iFood.',
    keywords: 'integração marketplace',
    icon: 'plug',
    group: 'configuracoes',
    action: { kind: 'module', module: 'ifood' }
  },
  {
    id: 'support',
    slug: 'suporte',
    label: 'Suporte',
    description: 'Abra um chamado para a equipe MaisPedidos e acompanhe a resposta.',
    keywords: 'suporte ajuda chamado problema duvida erro atendimento maispedidos contato',
    icon: 'chat',
    group: 'configuracoes',
    action: { kind: 'module', module: 'support' }
  },
  {
    id: 'auto-replies',
    slug: 'respostas-automaticas',
    label: 'Respostas automáticas',
    description: 'Responde o cliente no WhatsApp na hora, sem IA e sem custo: cardápio, horário, entrega e pedido.',
    keywords: 'respostas automaticas whatsapp robo sem ia atendimento automatico boas vindas',
    icon: 'chat',
    group: 'configuracoes',
    action: { kind: 'module', module: 'auto-replies' }
  },
  {
    id: 'status-notices',
    slug: 'avisos',
    label: 'Avisos ao cliente',
    description:
      'Avisa o cliente pelo WhatsApp quando o pedido é aceito, sai para entrega, fica pronto ou é concluído.',
    keywords: 'avisos de status no whatsapp avisos de pedido notificação',
    icon: 'bell',
    group: 'configuracoes',
    action: { kind: 'module', module: 'status-notices' }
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

/** Módulo de um endereço (/dashboard?tela=<slug>), ou undefined se o endereço não existir. */
export const entryBySlug = (slug: string) => ENTRY_BY_SLUG.get(slug);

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
