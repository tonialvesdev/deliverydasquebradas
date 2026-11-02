/**
 * Equipe do estabelecimento: papéis e o que cada um pode fazer. Um lugar só,
 * usado pelo servidor (que bloqueia) e pelas telas (que escondem o que não pode).
 */

export type TeamRole = 'owner' | 'manager' | 'attendant' | 'kitchen';

/** Áreas do sistema. */
export type Permission =
  | 'orders' // PDV, WhatsApp, salão, cancelar pedido
  | 'kitchen' // tela da cozinha
  | 'menu' // gestor de cardápio
  | 'customers' // CRM, recuperador de vendas, cashback
  | 'marketing' // cupons, integrações de anúncios
  | 'reports' // visão geral, diagnóstico, relatórios, satisfação
  | 'settings' // entregas, entregadores, horário, impressora, dados do delivery
  | 'team' // equipe, plano, cópias de segurança
  | 'ai'; // equipe de IA

export const ALL_PERMISSIONS: Permission[] = [
  'orders',
  'kitchen',
  'menu',
  'customers',
  'marketing',
  'reports',
  'settings',
  'team',
  'ai'
];

export const ROLE_PERMISSIONS: Record<TeamRole, Permission[]> = {
  owner: ALL_PERMISSIONS,
  manager: ['orders', 'kitchen', 'menu', 'customers', 'marketing', 'reports', 'settings', 'ai'],
  attendant: ['orders', 'kitchen', 'customers'],
  kitchen: ['kitchen']
};

export const ROLE_INFO: Record<TeamRole, { name: string; description: string }> = {
  owner: { name: 'Dono', description: 'Acesso total, inclusive equipe, plano e cópias de segurança.' },
  manager: {
    name: 'Gerente',
    description:
      'Tudo da operação: pedidos, cardápio, clientes, vendas, relatórios e configurações. Não mexe na equipe nem no plano.'
  },
  attendant: {
    name: 'Atendente',
    description: 'Pedidos (PDV, WhatsApp e salão), cozinha e ficha dos clientes. Não vê relatórios nem configurações.'
  },
  kitchen: { name: 'Cozinha', description: 'Só a tela da cozinha, para acompanhar e marcar os pedidos prontos.' }
};

/** Papéis que o dono pode dar a um funcionário (dono há um só). */
export const MEMBER_ROLES: Exclude<TeamRole, 'owner'>[] = ['manager', 'attendant', 'kitchen'];

export const isTeamRole = (value: unknown): value is Exclude<TeamRole, 'owner'> =>
  MEMBER_ROLES.includes(value as Exclude<TeamRole, 'owner'>);

export const can = (permissions: readonly Permission[] | undefined, ...needed: Permission[]) =>
  needed.some((permission) => (permissions ?? []).includes(permission));
