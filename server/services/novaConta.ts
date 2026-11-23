import { randomInt, randomUUID } from 'node:crypto';
import type { Business, User } from '../../src/types';
import { mutateCollection } from '../database/repository';
import { hashPassword } from '../auth/password';

/**
 * Cadastro aberto ao público? No servidor da nuvem fica fechado (compose.prod.yaml): quem cria as
 * contas é o consultor, pelo painel do administrador. No app instalado "só neste computador" e no
 * desenvolvimento continua aberto, porque lá a primeira conta é criada pela própria tela.
 */
export const cadastroAberto = () => process.env.CADASTRO_ABERTO?.trim() !== '0';

/** Sem letras e números que se confundem (0/O, 1/l/I), para o cliente digitar sem errar. */
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** Senha provisória para o consultor passar ao cliente: 3 blocos de 4 (cerca de 70 bits). */
export function gerarSenhaProvisoria() {
  const bloco = () => Array.from({ length: 4 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
  return `${bloco()}-${bloco()}-${bloco()}`;
}

export interface DadosNovaConta {
  name: string;
  email: string;
  password: string;
  businessName: string;
  emailPendingSince?: string;
  senhaProvisoria?: boolean;
  /** Quem da equipe interna cadastrou. */
  createdBy?: string;
}

/** Cria o dono e o estabelecimento. Devolve null se o e-mail já tem conta. */
export async function criarConta(dados: DadosNovaConta) {
  const agora = new Date().toISOString();
  const businessId = randomUUID();
  const user: User = {
    id: randomUUID(),
    name: dados.name,
    email: dados.email,
    password: hashPassword(dados.password),
    businessId,
    createdAt: agora,
    ...(dados.emailPendingSince ? { emailPendingSince: dados.emailPendingSince } : {}),
    ...(dados.senhaProvisoria ? { senhaProvisoria: true } : {}),
    ...(dados.createdBy ? { createdBy: dados.createdBy } : {})
  };
  const business: Business = {
    id: businessId,
    userId: user.id,
    name: dados.businessName,
    segment: '',
    city: '',
    state: '',
    description: '',
    averageTicket: 0,
    monthlyRevenue: 0,
    monthlyOrders: 0,
    monthlyAdsInvestment: 0,
    mainSalesChannel: '',
    secondarySalesChannels: [],
    instagram: '',
    whatsapp: '',
    website: '',
    goal: '',
    createdAt: agora,
    updatedAt: agora
  };

  // A checagem de email duplicado faz parte da seção crítica: dois cadastros
  // simultâneos com o mesmo email não podem passar os dois pela verificação.
  const criado = await mutateCollection<User, boolean>('users', (users) => {
    if (users.some((item) => item.email === dados.email)) return null;
    return { items: [...users, user], result: true };
  });
  if (!criado) return null;

  await mutateCollection<Business, true>('businesses', (businesses) => ({
    items: [...businesses, business],
    result: true
  }));
  return { user, business };
}
