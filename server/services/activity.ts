import { randomUUID } from 'node:crypto';
import type { MenuCategory, MenuProduct, StorefrontSettings, User } from '../../src/types';
import {
  ACTIVITY_ACTIONS,
  ACTIVITY_MAX_PER_BUSINESS,
  ACTIVITY_RETENTION_DAYS,
  categoryChangeSummary,
  menuChangeSummary,
  settingsChangeSummary,
  type ActivityAction,
  type ActivityRecord
} from '../../src/utils/atividades';
import { mutateCollection, readCollectionBy } from '../database/repository';
import type { AuthenticatedRequest } from '../middleware/requireAuth';
import { teamContext } from './team';

/** Registro de atividades (auditoria) das ações sensíveis do painel. */
export const ACTIVITY_COLLECTION = 'activity-log';

/**
 * Grava quem fez o quê. Nunca lança: o registro é um complemento e não pode impedir a ação que ele descreve.
 * `details` é um resumo curto — nunca coloque senha, token, chave Pix ou dados do cartão.
 * Os registros com mais de 180 dias e os que passam de 2.000 por loja saem a cada gravação.
 */
export async function recordActivity(
  req: Pick<AuthenticatedRequest, 'userId' | 'supportBy'>,
  action: ActivityAction,
  details = ''
) {
  try {
    const [user] = req.userId ? await readCollectionBy<User>('users', 'id', req.userId) : [];
    if (!user) return;
    const context = await teamContext(user);
    if (!context.business) return;
    const businessId = context.business.id;
    const now = new Date();
    const record: ActivityRecord = {
      id: randomUUID(),
      businessId,
      userId: user.id,
      // Feito pelo suporte (acesso do administrador): a loja vê quem foi, não o nome do dono.
      userName: req.supportBy ? `Suporte Delivery das Quebradas (${req.supportBy.name})` : user.name?.trim() || 'Equipe',
      userRole: context.role,
      action,
      category: ACTIVITY_ACTIONS[action].category,
      details: details.trim().slice(0, 300),
      at: now.toISOString()
    };
    const limit = now.getTime() - ACTIVITY_RETENTION_DAYS * 86_400_000;
    await mutateCollection<ActivityRecord, true>(ACTIVITY_COLLECTION, (items) => {
      let next = [...items.filter((item) => Date.parse(item.at) >= limit), record];
      const own = next.filter((item) => item.businessId === businessId).length;
      if (own > ACTIVITY_MAX_PER_BUSINESS) {
        let excess = own - ACTIVITY_MAX_PER_BUSINESS;
        next = next.filter((item) => item.businessId !== businessId || excess-- <= 0);
      }
      return { items: next, result: true };
    });
  } catch (error) {
    console.warn(
      '[deliverydq] não foi possível registrar a atividade:',
      error instanceof Error ? error.message : error
    );
  }
}

/** Registra a mudança do cardápio (preços, disponibilidade, produtos novos ou removidos); sem mudança, não registra. */
export async function recordMenuChange(
  req: Pick<AuthenticatedRequest, 'userId'>,
  before: MenuProduct[],
  after: MenuProduct[]
) {
  const summary = menuChangeSummary(before, after);
  if (summary) await recordActivity(req, 'menu.update', summary);
}

export async function recordCategoryChange(
  req: Pick<AuthenticatedRequest, 'userId'>,
  before: MenuCategory[],
  after: MenuCategory[]
) {
  const summary = categoryChangeSummary(before, after);
  if (summary) await recordActivity(req, 'menu.update', summary);
}

/** Registra a mudança nas configurações da loja e, separado, no pagamento (Pix, sem a chave). */
export async function recordSettingsChange(
  req: Pick<AuthenticatedRequest, 'userId'>,
  before: StorefrontSettings,
  after: StorefrontSettings
) {
  const { store, pix } = settingsChangeSummary(before, after);
  if (store) await recordActivity(req, 'settings.store', store);
  if (pix) await recordActivity(req, 'settings.payment', pix);
}

export type ActivityFilter = { from?: string; to?: string; userId?: string; category?: string; limit?: number };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Meia-noite de Brasília (UTC-3, sem horário de verão desde 2019) do dia AAAA-MM-DD. */
const dayStart = (day: string) => Date.parse(`${day}T00:00:00-03:00`);

/** Lista os registros da loja, do mais recente para o mais antigo, com os filtros do painel. */
export async function listActivity(businessId: string, filter: ActivityFilter) {
  const all = await readCollectionBy<ActivityRecord>(ACTIVITY_COLLECTION, 'businessId', businessId);
  const from = filter.from && DAY.test(filter.from) ? dayStart(filter.from) : -Infinity;
  const to = filter.to && DAY.test(filter.to) ? dayStart(filter.to) + 86_400_000 : Infinity;
  const limit = Math.min(500, Math.max(1, Math.floor(filter.limit ?? 200)));
  const sorted = all.sort((a, b) => b.at.localeCompare(a.at));
  const items = sorted.filter((item) => {
    const time = Date.parse(item.at);
    return (
      time >= from &&
      time < to &&
      (!filter.userId || item.userId === filter.userId) &&
      (!filter.category || item.category === filter.category)
    );
  });
  const people = new Map<string, string>();
  for (const item of sorted) if (!people.has(item.userId)) people.set(item.userId, item.userName);
  return {
    items: items.slice(0, limit),
    total: items.length,
    people: [...people.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  };
}
