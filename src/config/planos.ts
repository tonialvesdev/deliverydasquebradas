/**
 * Planos do Delivery das Quebradas. Um único lugar com nomes, preços, o que cada plano libera
 * e a tabela de comparação: o servidor usa para liberar os recursos e a tela de
 * planos usa para explicar. Para mudar um preço, mude aqui.
 *
 * O sistema tem três planos em escada (cada um inclui o anterior). A gestão de
 * tráfego pago é um serviço à parte, que se soma a qualquer um deles.
 */

import type { AccessSummary } from '../types';

export type SoftwarePlanId = 'essential' | 'crm' | 'crm_ai';
/** O que cada plano libera: operação do delivery, CRM, IA e o Pixel da Meta no cardápio. */
export type PlanFeature = 'operations' | 'crm' | 'ai' | 'pixel';

export const SOFTWARE_PLANS: SoftwarePlanId[] = ['essential', 'crm', 'crm_ai'];

export const PLAN_FEATURES: Record<SoftwarePlanId, PlanFeature[]> = {
  essential: ['operations'],
  crm: ['operations', 'crm', 'pixel'],
  crm_ai: ['operations', 'crm', 'ai', 'pixel']
};

/**
 * Pixel da Meta: já vem no CRM e no CRM AI; no Essencial é um adicional pago à parte, que pode ser
 * renovado junto com o plano (o mesmo Pix).
 */
export const PIXEL_ADDON = {
  id: 'meta_pixel' as const,
  name: 'Pixel da Meta',
  price: 30,
  tagline: 'Seus anúncios no Instagram e no Facebook medem os pedidos feitos no cardápio digital.'
};

/** Conta nova testa o plano CRM por este tempo, sem cartão. */
export const TRIAL_DAYS = 14;
export const TRIAL_PLAN: SoftwarePlanId = 'crm';

export const PLAN_NAMES: Record<SoftwarePlanId | 'traffic_management' | 'meta_pixel', string> = {
  essential: 'Essencial',
  crm: 'CRM',
  crm_ai: 'CRM AI',
  traffic_management: 'Gestão de tráfego pago',
  meta_pixel: 'Pixel da Meta'
};

/** Plano mais simples que libera o recurso. */
export const FEATURE_PLAN: Record<PlanFeature, SoftwarePlanId> = {
  operations: 'essential',
  crm: 'crm',
  ai: 'crm_ai',
  pixel: 'crm'
};

export type PlanInfo = {
  id: SoftwarePlanId;
  name: string;
  price: number;
  tagline: string;
  highlights: string[];
  recommended?: boolean;
};

export const PLAN_CATALOG: PlanInfo[] = [
  {
    id: 'essential',
    name: PLAN_NAMES.essential,
    price: 99.9,
    tagline: 'Para receber e entregar pedidos sem complicação.',
    highlights: [
      'Cardápio digital com taxa de entrega automática',
      'PDV, pedidos de salão e cozinha (KDS)',
      'Impressão direta da comanda',
      'Entregadores, cupons e avaliações',
      'Relatórios de vendas e backup'
    ]
  },
  {
    id: 'crm',
    name: PLAN_NAMES.crm,
    price: 169.9,
    recommended: true,
    tagline: 'Para fazer o cliente voltar a pedir.',
    highlights: [
      'Tudo do Essencial',
      'Base de clientes com histórico, etiquetas e anotações',
      'Funil de relacionamento e funil de vendas',
      'Recuperador de vendas',
      'Pixel da Meta incluído',
      'IAs Nina (fidelização), Bruno (financeiro) e Lia (criativos e imagens)',
      'Cashback (programa de fidelidade) (Em pausa)'
    ]
  },
  {
    id: 'crm_ai',
    name: PLAN_NAMES.crm_ai,
    price: 299.9,
    tagline: 'Para ter uma equipe de IA trabalhando com você.',
    highlights: [
      'Tudo do CRM',
      'Uso das IAs dobrado ou mais: Leo 150, Nina 100, Lia 60 e Bruno 60 por mês',
      'Mais imagens para as redes sociais com a Lia (ChatGPT)',
      'Bia (marketing), Max (tráfego) e Dante (gestão) (Em desenvolvimento)',
      'Diagnóstico aprofundado do delivery'
    ]
  }
];

export const TRAFFIC_PLAN = {
  id: 'traffic_management' as const,
  name: PLAN_NAMES.traffic_management,
  /** Preço com desconto (metade do cheio). O cheio aparece riscado ao lado. */
  price: 750,
  fullPrice: 1500,
  tagline: 'Nossa equipe cuida dos seus anúncios no Instagram e no Facebook.',
  highlights: [
    'Criação e gestão das campanhas na Meta',
    'Criativos (artes e vídeos curtos) para os anúncios',
    'Acompanhamento dos pedidos e contatos que vieram dos anúncios',
    'Relatório mensal com reunião de resultados'
  ],
  note: 'A verba dos anúncios é paga direto à Meta e não está incluída. Precisa de um plano do sistema ativo (a partir do Essencial) para medir os resultados. Quer que o cliente volte depois do primeiro pedido? Some o plano CRM ou CRM AI.'
};

type FeatureRow = {
  label: string;
  from: SoftwarePlanId;
  soon?: boolean;
  paused?: boolean;
  /** Uso por mês em cada plano (aparece no lugar do ✓). */
  limits?: Partial<Record<SoftwarePlanId, string>>;
};

/** Tabela de comparação da tela de planos. */
export const FEATURE_TABLE: { group: string; rows: FeatureRow[] }[] = [
  {
    group: 'Pedidos e operação',
    rows: [
      { label: 'Cardápio digital com link próprio', from: 'essential' },
      { label: 'Taxa de entrega calculada sozinha pelo endereço', from: 'essential' },
      { label: 'PDV: balcão, delivery e salão', from: 'essential' },
      { label: 'Cardápio na mesa por QR Code', from: 'essential' },
      { label: 'Cozinha (KDS)', from: 'essential' },
      { label: 'Impressão direta da comanda', from: 'essential' },
      { label: 'Áreas de entrega e entregadores', from: 'essential' },
      { label: 'Atendimento no WhatsApp pelo painel', from: 'essential' },
      { label: 'Pedidos agendados', from: 'essential' },
      { label: 'Pix no cardápio (QR Code e copia e cola com o valor)', from: 'essential' }
    ]
  },
  {
    group: 'Vendas e análises',
    rows: [
      { label: 'Cupons de desconto', from: 'essential' },
      { label: 'Avaliação dos pedidos (satisfação)', from: 'essential' },
      { label: 'Relatórios de vendas e diagnóstico do delivery', from: 'essential' },
      { label: 'Backup automático', from: 'essential' },
      { label: 'Equipe com usuários e permissões (gerente, atendente, cozinha)', from: 'essential' },
      { label: 'Horário de funcionamento automático', from: 'essential' }
    ]
  },
  {
    group: 'CRM e fidelização',
    rows: [
      { label: 'Base de clientes com ficha completa', from: 'crm' },
      { label: 'Funil de relacionamento (em risco, inativos, recorrentes)', from: 'crm' },
      { label: 'Funil de vendas com leads da Meta e do WhatsApp', from: 'crm' },
      { label: 'Recuperador de vendas (pedidos não finalizados)', from: 'crm' },
      {
        label: 'Pixel da Meta no cardápio (anúncios medem os pedidos)',
        from: 'crm',
        limits: { essential: '+R$ 30/mês' }
      },
      { label: 'Cashback', from: 'crm', paused: true }
    ]
  },
  {
    group: 'Inteligência artificial',
    rows: [
      { label: 'Leo (vendas)', from: 'essential', limits: { essential: '30/mês', crm: '80/mês', crm_ai: '150/mês' } },
      { label: 'Nina (fidelização)', from: 'crm', limits: { crm: '50/mês', crm_ai: '100/mês' } },
      { label: 'Bruno (financeiro)', from: 'crm', limits: { crm: '30/mês', crm_ai: '60/mês' } },
      { label: 'Lia (criativos)', from: 'crm', limits: { crm: '15/mês', crm_ai: '60/mês' } },
      { label: 'Imagens para as redes sociais com a Lia (ChatGPT)', from: 'crm' },
      {
        label: 'Bia (marketing)',
        from: 'essential',
        soon: true,
        limits: { essential: '30/mês', crm: '80/mês', crm_ai: '150/mês' }
      },
      { label: 'Max (tráfego) e Dante (gestão)', from: 'crm_ai', soon: true, limits: { crm_ai: '40/mês cada' } },
      { label: 'Diagnóstico aprofundado', from: 'crm_ai' }
    ]
  }
];

export const planIncludes = (plan: SoftwarePlanId, from: SoftwarePlanId) =>
  SOFTWARE_PLANS.indexOf(plan) >= SOFTWARE_PLANS.indexOf(from);

export const formatPlanPrice = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

type PlanSituation = Pick<
  AccessSummary,
  'plan' | 'planStatus' | 'trialEndsAt' | 'planEndsAt' | 'enforced' | 'currentPlans'
> &
  Partial<Pick<AccessSummary, 'renewalCancelled' | 'planAutomatic'>>;

const shortDay = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');
export const daysLeft = (iso: string, now = Date.now()) => Math.max(0, Math.ceil((Date.parse(iso) - now) / 86_400_000));

/** Plano pago mês a mês: o painel avisa para pagar quando faltam estes dias. */
export const PAY_REMINDER_DAYS = 5;

/** Plano da conta em palavras, para o painel, a conta e a tela de planos. */
export function describePlan(access: PlanSituation, now = Date.now()) {
  const traffic = access.currentPlans.includes('traffic_management') ? ' + Tráfego pago' : '';
  if (!access.enforced && !access.planAutomatic)
    return {
      title: `Todos os recursos liberados${traffic}`,
      detail: 'Esta instalação não cobra planos. As IAs seguem os limites de cada plano.',
      tone: 'ok' as const
    };
  if (access.planStatus === 'trial' && access.plan && access.trialEndsAt) {
    const left = daysLeft(access.trialEndsAt, now);
    return {
      title: `Teste grátis do plano ${PLAN_NAMES[access.plan]}${traffic}`,
      detail: `${left === 0 ? 'Termina hoje' : left === 1 ? 'Falta 1 dia' : `Faltam ${left} dias`} (até ${shortDay(access.trialEndsAt)}). Escolha um plano para continuar sem interrupção.`,
      tone: left <= 3 ? ('warn' as const) : ('ok' as const)
    };
  }
  if (access.plan) {
    // Pago mês a mês (Pix): avisa nos últimos dias para pagar de novo.
    if (!access.planAutomatic && access.planEndsAt && daysLeft(access.planEndsAt, now) <= PAY_REMINDER_DAYS) {
      const left = daysLeft(access.planEndsAt, now);
      return {
        title: `Plano ${PLAN_NAMES[access.plan]}${traffic}`,
        detail: `${left === 0 ? 'Vence hoje' : left === 1 ? 'Vence amanhã' : `Vence em ${left} dias`} (${shortDay(access.planEndsAt)}). Pague para continuar sem interrupção.`,
        tone: 'warn' as const,
        dueSoon: true
      };
    }
    const detail =
      access.renewalCancelled && access.planEndsAt
        ? `Renovação cancelada: vale até ${shortDay(access.planEndsAt)}.`
        : access.planEndsAt
          ? `${access.planAutomatic ? 'Renova sozinho; pago' : 'Pago'} até ${shortDay(access.planEndsAt)}.`
          : 'Ativo.';
    return {
      title: `Plano ${PLAN_NAMES[access.plan]}${traffic}`,
      detail,
      tone: access.renewalCancelled ? ('warn' as const) : ('ok' as const)
    };
  }
  const detail =
    access.planStatus === 'past_due'
      ? 'Pagamento em atraso.'
      : access.planStatus === 'expired'
        ? 'O plano venceu.'
        : access.planStatus === 'cancelled'
          ? 'O plano foi cancelado.'
          : 'O teste grátis terminou.';
  return {
    title: `Sem plano ativo${traffic}`,
    detail: `${detail} Os pedidos novos estão pausados; seus dados continuam guardados.`,
    tone: 'danger' as const
  };
}

/** Texto que fala da Equipe de IA: some das telas enquanto ela estiver desligada (EQUIPE_IA em recursos.ts). */
export const mencionaIA = (texto: string) =>
  /IAs?|inteligência artificial|(Leo|Bia|Nina|Lia|Bruno|Max|Dante)|[Dd]iagnóstico aprofundado/.test(texto);
