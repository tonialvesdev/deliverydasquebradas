/**
 * Registro de atividades: quem fez o quê no sistema. As ações sensíveis ficam todas aqui, com o nome que
 * aparece na tela e o tipo usado no filtro, para o servidor (que grava) e o painel (que mostra) concordarem.
 */

import type { Business, MenuCategory, MenuProduct, StorefrontSettings } from '../types';

export type ActivityCategory =
  | 'pedidos'
  | 'promocoes'
  | 'caixa'
  | 'cardapio'
  | 'equipe'
  | 'configuracoes'
  | 'fiscal'
  | 'estoque'
  | 'pagamentos'
  | 'seguranca';

export const ACTIVITY_CATEGORIES: { id: ActivityCategory; label: string }[] = [
  { id: 'pedidos', label: 'Pedidos' },
  { id: 'promocoes', label: 'Cupons e promoções' },
  { id: 'caixa', label: 'Caixa' },
  { id: 'cardapio', label: 'Cardápio e preços' },
  { id: 'equipe', label: 'Equipe e permissões' },
  { id: 'configuracoes', label: 'Configurações' },
  { id: 'fiscal', label: 'Notas fiscais' },
  { id: 'estoque', label: 'Estoque' },
  { id: 'pagamentos', label: 'Pagamentos online' },
  { id: 'seguranca', label: 'Segurança e privacidade' }
];

export const ACTIVITY_ACTIONS = {
  'order.cancel': { label: 'Cancelou um pedido', category: 'pedidos' },
  'coupon.create': { label: 'Criou um cupom', category: 'promocoes' },
  'coupon.update': { label: 'Alterou um cupom', category: 'promocoes' },
  'coupon.delete': { label: 'Excluiu um cupom', category: 'promocoes' },
  'promotion.create': { label: 'Criou uma promoção', category: 'promocoes' },
  'promotion.update': { label: 'Alterou uma promoção', category: 'promocoes' },
  'promotion.delete': { label: 'Excluiu uma promoção', category: 'promocoes' },
  'cash.open': { label: 'Abriu o caixa', category: 'caixa' },
  'cash.withdrawal': { label: 'Fez uma sangria', category: 'caixa' },
  'cash.deposit': { label: 'Fez um reforço de caixa', category: 'caixa' },
  'cash.close': { label: 'Fechou o caixa', category: 'caixa' },
  'menu.update': { label: 'Alterou o cardápio', category: 'cardapio' },
  'team.invite': { label: 'Cadastrou um funcionário', category: 'equipe' },
  'team.role': { label: 'Mudou o papel de um funcionário', category: 'equipe' },
  'team.link': { label: 'Gerou um link de acesso', category: 'equipe' },
  'team.remove': { label: 'Removeu um funcionário', category: 'equipe' },
  'settings.store': { label: 'Alterou as configurações da loja', category: 'configuracoes' },
  'settings.rushResume': { label: 'Encerrou a pausa automática da cozinha', category: 'configuracoes' },
  'settings.delivery': { label: 'Alterou as áreas de entrega', category: 'configuracoes' },
  'settings.business': { label: 'Alterou os dados do estabelecimento', category: 'configuracoes' },
  'settings.payment': { label: 'Alterou o pagamento (Pix)', category: 'configuracoes' },
  'settings.whatsapp': { label: 'Conectou o WhatsApp', category: 'configuracoes' },
  'settings.notices': { label: 'Alterou os avisos de status no WhatsApp', category: 'configuracoes' },
  'settings.automations': { label: 'Alterou as automações do CRM', category: 'configuracoes' },
  'fiscal.settings': { label: 'Alterou a configuração fiscal', category: 'fiscal' },
  'fiscal.issue': { label: 'Emitiu uma NFC-e', category: 'fiscal' },
  'fiscal.cancel': { label: 'Cancelou uma NFC-e', category: 'fiscal' },
  'stock.movement': { label: 'Lançou movimentação de estoque', category: 'estoque' },
  'stock.recipe': { label: 'Alterou uma ficha técnica', category: 'estoque' },
  'stock.ingredient': { label: 'Alterou um insumo', category: 'estoque' },
  'payment.gateway': { label: 'Alterou o gateway de pagamento (Pix automático/maquininha)', category: 'pagamentos' },
  'payment.point': { label: 'Cobrou um pedido na maquininha', category: 'pagamentos' },
  'payment.refund': { label: 'Estornou um pagamento online', category: 'pagamentos' },
  'ifood.link': { label: 'Vinculou a loja ao iFood', category: 'configuracoes' },
  'ifood.unlink': { label: 'Desvinculou a loja do iFood', category: 'configuracoes' },
  'ifood.dispute': { label: 'Respondeu a um pedido de cancelamento do iFood', category: 'pedidos' },
  'security.2fa.enable': { label: 'Ativou a verificação em duas etapas', category: 'seguranca' },
  'security.2fa.disable': { label: 'Desativou a verificação em duas etapas', category: 'seguranca' },
  'privacy.anonymize': { label: 'Excluiu os dados de um cliente (LGPD)', category: 'seguranca' },
  'privacy.retention': { label: 'Mudou o tempo de guarda das conversas (LGPD)', category: 'seguranca' },
  'support.access': { label: 'Suporte Delivery das Quebradas entrou na conta', category: 'seguranca' }
} as const satisfies Record<string, { label: string; category: ActivityCategory }>;

export type ActivityAction = keyof typeof ACTIVITY_ACTIONS;

export const isActivityAction = (value: unknown): value is ActivityAction =>
  typeof value === 'string' && Object.hasOwn(ACTIVITY_ACTIONS, value);
export const isActivityCategory = (value: unknown): value is ActivityCategory =>
  ACTIVITY_CATEGORIES.some((category) => category.id === value);

export interface ActivityRecord {
  id: string;
  businessId: string;
  userId: string;
  /** Nome de quem fez, gravado na hora: continua certo mesmo se a pessoa for removida ou mudar de nome. */
  userName: string;
  userRole: string;
  action: ActivityAction;
  category: ActivityCategory;
  /** Resumo curto do que mudou (sem senhas, chaves ou tokens). */
  details: string;
  at: string;
}

/** Retenção: o registro guarda os últimos 180 dias e no máximo 2.000 lançamentos por loja. */
export const ACTIVITY_RETENTION_DAYS = 180;
export const ACTIVITY_MAX_PER_BUSINESS = 2000;

export const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const BUSINESS_LABELS: Partial<Record<keyof Business, string>> = {
  name: 'nome',
  segment: 'segmento',
  city: 'cidade',
  state: 'estado',
  description: 'descrição',
  averageTicket: 'ticket médio',
  monthlyRevenue: 'faturamento mensal',
  monthlyOrders: 'pedidos por mês',
  monthlyAdsInvestment: 'investimento em anúncios',
  mainSalesChannel: 'canal principal',
  secondarySalesChannels: 'outros canais',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  website: 'site',
  goal: 'meta'
};

/** Quais dados do estabelecimento mudaram (só os nomes dos campos, sem repetir os valores). */
export function businessChangeSummary(before: Business, after: Business) {
  const changed = (Object.keys(BUSINESS_LABELS) as (keyof Business)[])
    .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => BUSINESS_LABELS[key]!);
  return changed.length ? `Alterou: ${changed.join(', ')}` : '';
}

/** Resumo do que mudou no cardápio: produtos novos e removidos, preços e disponibilidade. Vazio se nada mudou. */
export function menuChangeSummary(before: MenuProduct[], after: MenuProduct[]) {
  const previous = new Map(before.map((product) => [product.id, product]));
  const current = new Set(after.map((product) => product.id));
  const lines: string[] = [];
  for (const product of after) {
    const old = previous.get(product.id);
    if (!old) {
      lines.push(`novo: ${product.name} (${brl(product.price)})`);
      continue;
    }
    if (old.price !== product.price) lines.push(`${product.name}: preço ${brl(old.price)} → ${brl(product.price)}`);
    if (old.available !== product.available)
      lines.push(`${product.name}: ${product.available ? 'disponível' : 'indisponível'}`);
    else if (Boolean(old.soldOut) !== Boolean(product.soldOut))
      lines.push(`${product.name}: ${product.soldOut ? 'esgotado' : 'à venda de novo'}`);
    else if (
      old.price === product.price &&
      JSON.stringify([old.name, old.description, old.category, old.optionGroups ?? [], old.schedule, old.image]) !==
        JSON.stringify([
          product.name,
          product.description,
          product.category,
          product.optionGroups ?? [],
          product.schedule,
          product.image
        ])
    )
      lines.push(`${product.name}: editado`);
  }
  for (const product of before) if (!current.has(product.id)) lines.push(`removido: ${product.name}`);
  return lines.length > 4
    ? `${lines.slice(0, 4).join(' · ')} · e mais ${lines.length - 4}`.slice(0, 300)
    : lines.join(' · ').slice(0, 300);
}

/** Resumo das mudanças nas categorias: criadas, excluídas, renomeadas, pausadas, horário, canais e ordem. */
export function categoryChangeSummary(
  before: Pick<MenuCategory, 'id' | 'name' | 'paused' | 'schedule' | 'channels'>[],
  after: Pick<MenuCategory, 'id' | 'name' | 'paused' | 'schedule' | 'channels'>[]
) {
  const previous = new Map(before.map((category) => [category.id, category]));
  const current = new Set(after.map((category) => category.id));
  const lines: string[] = [];
  for (const category of after) {
    const old = previous.get(category.id);
    if (!old) {
      lines.push(`categoria nova: ${category.name}`);
      continue;
    }
    if (old.name !== category.name) lines.push(`categoria ${old.name} → ${category.name}`);
    if (Boolean(old.paused) !== Boolean(category.paused))
      lines.push(`${category.name}: ${category.paused ? 'categoria pausada' : 'categoria liberada'}`);
    if (JSON.stringify([old.schedule, old.channels]) !== JSON.stringify([category.schedule, category.channels]))
      lines.push(`${category.name}: horário ou canais alterados`);
  }
  for (const category of before) if (!current.has(category.id)) lines.push(`categoria removida: ${category.name}`);
  // Ordem: só conta entre as categorias que continuam (criar ou excluir não é "reordenar").
  const kept = (list: { id: string }[]) =>
    list.filter((item) => previous.has(item.id) && current.has(item.id)).map((item) => item.id);
  if (!lines.length && kept(before).join() !== kept(after).join()) lines.push('ordem das categorias alterada');
  return lines.length > 4
    ? `${lines.slice(0, 4).join(' · ')} · e mais ${lines.length - 4}`.slice(0, 300)
    : lines.join(' · ').slice(0, 300);
}

const SETTING_LABELS: Partial<Record<keyof StorefrontSettings, string>> = {
  slug: 'endereço do cardápio',
  enabled: 'cardápio publicado',
  acceptingOrders: 'receber pedidos',
  autoAcceptOrders: 'aceite automático',
  prepTimes: 'tempo de preparo do PDV',
  deliveryEnabled: 'entrega',
  pickupEnabled: 'retirada',
  defaultDeliveryFee: 'taxa de entrega',
  minimumOrder: 'pedido mínimo',
  estimatedDeliveryMinutes: 'prazo de entrega (min)',
  estimatedPickupMinutes: 'prazo de retirada (min)',
  cashbackEnabled: 'cashback',
  cashbackPercent: 'cashback (%)',
  cashbackMinimumOrder: 'cashback: pedido mínimo',
  cashbackValidityDays: 'cashback: validade (dias)',
  openingHours: 'horário de funcionamento',
  tableOrdering: 'pedido na mesa',
  scheduling: 'agendamento',
  rush: 'prazo pela fila da cozinha'
};

const shown = (value: unknown) =>
  typeof value === 'boolean'
    ? value
      ? 'ligado'
      : 'desligado'
    : typeof value === 'number' || typeof value === 'string'
      ? String(value)
      : '';

/** O que mudou nas configurações da loja; o Pix vem à parte (e sem a chave) por ser pagamento. */
export function settingsChangeSummary(before: StorefrontSettings, after: StorefrontSettings) {
  const changes: string[] = [];
  for (const key of Object.keys(SETTING_LABELS) as (keyof StorefrontSettings)[]) {
    const old = before[key] ?? (typeof after[key] === 'boolean' ? false : undefined);
    if (JSON.stringify(old) === JSON.stringify(after[key] ?? (typeof old === 'boolean' ? false : undefined))) continue;
    const to = shown(after[key]);
    changes.push(
      typeof after[key] === 'object'
        ? SETTING_LABELS[key]!
        : `${SETTING_LABELS[key]}: ${shown(old) ? `${shown(old)} → ` : ''}${to}`
    );
  }
  const pixChanged = JSON.stringify(before.pix ?? null) !== JSON.stringify(after.pix ?? null);
  const pix = pixChanged
    ? (before.pix?.enabled ?? false) !== (after.pix?.enabled ?? false)
      ? `Pix ${after.pix?.enabled ? 'ativado' : 'desativado'}`
      : 'dados do Pix alterados'
    : '';
  return { store: changes.join(' · ').slice(0, 300), pix };
}

/** Junta pedaços de detalhe ("Cupom: BEMVINDO10", "Valor: R$ 5,00") num texto só, ignorando o que está vazio. */
export function activityDetails(...parts: (string | undefined | false | null)[]) {
  return parts
    .filter((part): part is string => Boolean(part))
    .join(' · ')
    .slice(0, 300);
}
