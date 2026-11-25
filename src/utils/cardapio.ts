import type { MenuCategory, MenuProduct, MenuSchedule } from '../types';
import { weekMinute } from './horario';
import { sanitizePizzaConfig } from './pizza';

/**
 * Regras do cardápio usadas pelo servidor e pelas telas: categorias (ordem, pausa,
 * horário e canais), itens esgotados ou com horário próprio, e a qualidade do cadastro.
 * O horário é sempre o de São Paulo, como o horário de funcionamento.
 */

export type MenuChannel = 'storefront' | 'pdv';
/** O que as regras de exibição usam de uma categoria (serve também para a cópia local, sem id da loja). */
export type CategoryRule = Pick<MenuCategory, 'name' | 'paused' | 'schedule' | 'channels'>;

export const MAX_CATEGORIES = 80;
const DAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Horário vindo do painel: dias de 0 a 6 sem repetir e horas HH:MM diferentes. Inválido = sem horário. */
export function sanitizeSchedule(value: unknown): MenuSchedule | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Record<string, unknown>;
  const days = Array.isArray(input.days)
    ? [...new Set(input.days.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6))].sort()
    : [];
  const { start, end } = input;
  if (!days.length || typeof start !== 'string' || typeof end !== 'string') return undefined;
  if (!TIME.test(start) || !TIME.test(end) || start === end) return undefined;
  return { days, start, end };
}

/** O item ou categoria aparece agora? Sem horário, sempre. "18:00–02:00" de sexta vale até sábado às 2h. */
export function scheduleOpen(schedule: MenuSchedule | undefined, now = new Date()) {
  if (!schedule) return true;
  const current = weekMinute(now);
  const day = Math.floor(current / 1440);
  const minute = current % 1440;
  const start = minutes(schedule.start);
  const end = minutes(schedule.end);
  if (start < end) return schedule.days.includes(day) && minute >= start && minute < end;
  return (schedule.days.includes(day) && minute >= start) || (schedule.days.includes((day + 6) % 7) && minute < end);
}

/** "Seg a Sex · 11:00–15:00", "Todos os dias · 18:00–23:00" ou "Sáb e Dom · …". */
export function scheduleText(schedule: MenuSchedule) {
  const days = [...schedule.days].sort();
  const hours = `${schedule.start}–${schedule.end}`;
  if (days.length === 7) return `Todos os dias · ${hours}`;
  const sequence = days.length > 2 && days.every((day, index) => index === 0 || day === days[index - 1] + 1);
  const label = sequence
    ? `${DAY_SHORT[days[0]]} a ${DAY_SHORT[days[days.length - 1]]}`
    : days.length === 2 && days[0] === 0 && days[1] === 6
      ? 'Sáb e Dom'
      : days
          .map((day) => DAY_SHORT[day])
          .join(', ')
          .replace(/, ([^,]+)$/, ' e $1');
  return `${label} · ${hours}`;
}

const key = (name: string) => name.trim().toLocaleLowerCase('pt-BR');

/**
 * Categorias salvas pela loja, completadas com as que só existem nos produtos (cardápio
 * antigo ou importado). A ordem salva vale; as novas entram no fim, na ordem dos produtos.
 */
export function completeCategories<T extends { name: string }>(
  saved: T[],
  products: Pick<MenuProduct, 'category'>[],
  businessId: string,
  makeId: (name: string) => string
): (T | MenuCategory)[] {
  const list: (T | MenuCategory)[] = [...saved];
  const known = new Set(list.map((category) => key(category.name)));
  for (const product of products) {
    const name = product.category.trim();
    if (!name || known.has(key(name))) continue;
    known.add(key(name));
    list.push({ id: makeId(name), businessId, name });
  }
  return list;
}

/** Limpa as categorias vindas do painel: nome obrigatório e sem repetir, até 80 categorias. */
export function sanitizeCategories(value: unknown, businessId: string, makeId: () => string): MenuCategory[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const list: MenuCategory[] = [];
  for (const raw of value.slice(0, MAX_CATEGORIES)) {
    const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const name = typeof input.name === 'string' ? input.name.trim().slice(0, 80) : '';
    if (!name || seen.has(key(name))) continue;
    seen.add(key(name));
    const channels =
      input.channels && typeof input.channels === 'object' ? (input.channels as Record<string, unknown>) : null;
    const schedule = sanitizeSchedule(input.schedule);
    const pizza = sanitizePizzaConfig(input.pizza, makeId);
    list.push({
      id: typeof input.id === 'string' && input.id.trim() ? input.id.trim().slice(0, 100) : makeId(),
      businessId,
      name,
      ...(input.paused === true ? { paused: true } : {}),
      ...(schedule ? { schedule } : {}),
      // Só guarda os canais quando algum está desligado (o normal é aparecer em todos).
      ...(channels && (channels.storefront === false || channels.pdv === false)
        ? { channels: { storefront: channels.storefront !== false, pdv: channels.pdv !== false } }
        : {}),
      ...(pizza ? { pizza } : {})
    });
  }
  return list;
}

export const findCategory = (categories: CategoryRule[], name: string) =>
  categories.find((category) => key(category.name) === key(name));

/** A categoria aparece neste canal agora? */
export function categoryVisible(category: CategoryRule | undefined, channel: MenuChannel, now = new Date()) {
  if (!category) return true;
  if (category.paused || category.channels?.[channel] === false) return false;
  return scheduleOpen(category.schedule, now);
}

/** O item aparece neste canal agora? (Esgotado aparece, apagado; pausado ou fora do horário, não.) */
export function productVisible(
  product: MenuProduct | Omit<MenuProduct, 'businessId'>,
  categories: CategoryRule[],
  channel: MenuChannel,
  now = new Date()
) {
  return (
    product.available !== false &&
    scheduleOpen(product.schedule, now) &&
    categoryVisible(findCategory(categories, product.category), channel, now)
  );
}

/** Produtos na ordem do cardápio: pela ordem das categorias e, dentro delas, pela ordem cadastrada. */
export function sortByCategory<T extends Pick<MenuProduct, 'category'>>(products: T[], categories: CategoryRule[]) {
  const position = new Map(categories.map((category, index) => [key(category.name), index]));
  return products
    .map((product, index) => ({ product, index, at: position.get(key(product.category)) ?? categories.length }))
    .sort((a, b) => a.at - b.at || a.index - b.index)
    .map(({ product }) => product);
}

/** O cardápio que um canal mostra agora: só o que aparece, na ordem das categorias. */
export function menuFor<T extends MenuProduct | Omit<MenuProduct, 'businessId'>>(
  products: T[],
  categories: CategoryRule[],
  channel: MenuChannel,
  now = new Date()
) {
  return sortByCategory(
    products.filter((product) => productVisible(product, categories, channel, now)),
    categories
  );
}

/** Por que este item não pode ser pedido agora (ou null se pode). */
export function orderBlock(
  product: MenuProduct | undefined,
  categories: CategoryRule[],
  channel: MenuChannel,
  now = new Date()
): string | null {
  if (!product || !productVisible(product, categories, channel, now)) return 'não está disponível agora';
  if (product.soldOut) return 'esgotou';
  return null;
}

export type MenuProblem = 'photo' | 'description';

export const PROBLEM_LABEL: Record<MenuProblem, string> = { photo: 'Sem foto', description: 'Sem descrição' };

export function menuProblems(product: Pick<MenuProduct, 'image' | 'description'>): MenuProblem[] {
  return [
    ...(!product.image ? (['photo'] as const) : []),
    ...(product.description.trim().length < 10 ? (['description'] as const) : [])
  ];
}

/** Qualidade do cadastro: quanto do cardápio tem foto e descrição (o que mais vende no cardápio digital). */
export function menuQuality(products: Pick<MenuProduct, 'image' | 'description'>[]) {
  const total = products.length;
  const withPhoto = products.filter((product) => !menuProblems(product).includes('photo')).length;
  const withDescription = products.filter((product) => !menuProblems(product).includes('description')).length;
  const percent = (count: number) => (total ? Math.round((count / total) * 100) : 0);
  return {
    total,
    photoPercent: percent(withPhoto),
    descriptionPercent: percent(withDescription),
    score: total ? Math.round((percent(withPhoto) + percent(withDescription)) / 2) : 0
  };
}

/** Novo preço depois de um reajuste em massa: "10" = +10%, "-5" = -5%; ou valor fixo somado. */
export function adjustPrice(price: number, mode: 'percent' | 'amount', value: number) {
  const next = mode === 'percent' ? price * (1 + value / 100) : price + value;
  // toPrecision tira o erro do ponto flutuante: 39,90 − 5% = 37,905 (e não 37,90499…) vira 37,91.
  return Math.max(0, Math.round(Number((next * 100).toPrecision(12))) / 100);
}
