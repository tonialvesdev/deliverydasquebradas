/**
 * Equipe interna da Delivery das Quebradas (não confundir com a equipe de cada loja, em equipe.ts).
 *
 * O administrador (e-mail em ADMIN_EMAILS) vê tudo e cadastra os funcionários. Cada funcionário só vê a área
 * da sua função no painel de administração.
 */

export type StaffRole = 'attendant' | 'finance' | 'frontend' | 'backend';

/** Áreas do painel de administração. */
export type StaffArea =
  /** Lista de contas com planos, cobrança e 2FA (só administrador). */
  | 'plans'
  /** Cadastrar lojas novas e reenviar o acesso delas. */
  | 'stores'
  /** Erros do navegador e do app desktop. */
  | 'errors-front'
  /** Erros do servidor. */
  | 'errors-back'
  /** Consulta ao banco (só leitura, dados pessoais mascarados). */
  | 'database'
  /** Cadastrar e remover funcionários. */
  | 'staff'
  /** Chamados de suporte abertos pelas lojas. */
  | 'support'
  /** Verificação dos entregadores da rede (cadastros, documentos, aprovação). */
  | 'couriers'
  /** Dinheiro do marketplace: comissão das lojas (percentual de cada uma) e o fechamento mensal. */
  | 'finance';

export const STAFF_ROLES: { id: StaffRole; label: string; description: string }[] = [
  {
    id: 'attendant',
    label: 'Atendente',
    description:
      'Cadastra lojas novas, reenvia o acesso das que cadastrou, responde os chamados das lojas e verifica os entregadores da rede.'
  },
  {
    id: 'finance',
    label: 'Financeiro',
    description:
      'Vê as vendas e a comissão das lojas, ajusta a comissão de cada loja e cuida do fechamento mensal e da cobrança.'
  },
  {
    id: 'frontend',
    label: 'Dev frontend',
    description: 'Vê os erros do navegador e do app desktop.'
  },
  {
    id: 'backend',
    label: 'Dev backend',
    description: 'Vê os erros do servidor e consulta o banco (só leitura, dados pessoais escondidos).'
  }
];

export const staffRoleLabel = (role?: StaffRole) => STAFF_ROLES.find((item) => item.id === role)?.label ?? '';

const AREAS_BY_ROLE: Record<StaffRole, StaffArea[]> = {
  attendant: ['stores', 'support', 'couriers'],
  finance: ['stores', 'finance'],
  frontend: ['errors-front'],
  backend: ['errors-back', 'database']
};
const ALL_AREAS: StaffArea[] = [
  'plans',
  'stores',
  'support',
  'couriers',
  'finance',
  'errors-front',
  'errors-back',
  'database',
  'staff'
];

export const isStaffRole = (value: unknown): value is StaffRole =>
  value === 'attendant' || value === 'finance' || value === 'frontend' || value === 'backend';

/** Quem vê dinheiro (vendas e comissão): administrador e financeiro. O atendimento vê só o operacional. */
export const veDinheiro = (areas: StaffArea[]) => areas.includes('plans') || areas.includes('finance');

/** Áreas que a pessoa pode abrir: tudo para o administrador; a da função para o funcionário; nada para o resto. */
export function staffAreas(user: { role?: string; staffRole?: StaffRole } | null | undefined): StaffArea[] {
  if (!user) return [];
  if (user.role === 'admin') return ALL_AREAS;
  return user.staffRole && isStaffRole(user.staffRole) ? AREAS_BY_ROLE[user.staffRole] : [];
}

/** De onde vêm os erros que cada área mostra. */
export function errorSourcesFor(areas: StaffArea[]): ('server' | 'client' | 'desktop')[] {
  return [
    ...(areas.includes('errors-back') ? (['server'] as const) : []),
    ...(areas.includes('errors-front') ? (['client', 'desktop'] as const) : [])
  ];
}
