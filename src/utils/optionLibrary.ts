import type { MenuProduct, OptionLibraryGroup, OptionLibraryItem, ProductOptionGroup } from '../types';
import { MAX_OPTIONS_PER_GROUP } from './productOptions';

/**
 * Biblioteca de complementos: listas cadastradas uma vez ("Sabores de pizza", "Bordas", "Complementos do açaí")
 * e ligadas a grupos de vários produtos. Ao salvar o cardápio, as opções da biblioteca são copiadas para cada
 * grupo ligado, com o preço da coluna escolhida (Broto, Média, Grande…). Assim o cardápio do cliente, o PDV,
 * o atendente de IA e a conferência do pedido no servidor continuam lendo só os produtos, sem passo extra.
 */

export const MAX_LIBRARY_GROUPS = 50;
export const MAX_LIBRARY_SIZES = 8;

const cents = (value: number) => Math.round(value * 100) / 100;
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const amount = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? cents(Math.min(parsed, 100_000)) : 0;
};

/** Limpa a biblioteca vinda do gestor de cardápio. Listas sem nome ou sem opção são descartadas. */
export function sanitizeOptionLibrary(value: unknown, newId: () => string): OptionLibraryGroup[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_LIBRARY_GROUPS).flatMap((raw): OptionLibraryGroup[] => {
    const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const name = text(input.name, 60);
    const sizes = [
      ...new Set((Array.isArray(input.sizes) ? input.sizes : []).map((size) => text(size, 30)).filter(Boolean))
    ].slice(0, MAX_LIBRARY_SIZES);
    const options = (Array.isArray(input.options) ? input.options : [])
      .slice(0, MAX_OPTIONS_PER_GROUP)
      .flatMap((rawOption): OptionLibraryItem[] => {
        const option = rawOption && typeof rawOption === 'object' ? (rawOption as Record<string, unknown>) : {};
        const optionName = text(option.name, 80);
        if (!optionName) return [];
        const rawPrices =
          option.prices && typeof option.prices === 'object' ? (option.prices as Record<string, unknown>) : {};
        const prices = Object.fromEntries(
          sizes.filter((size) => rawPrices[size] !== undefined).map((size) => [size, amount(rawPrices[size])])
        );
        return [
          {
            id: text(option.id, 100) || newId(),
            name: optionName,
            price: amount(option.price),
            ...(Object.keys(prices).length ? { prices } : {}),
            ...(option.available === false ? { available: false } : {})
          }
        ];
      });
    if (!name || !options.length) return [];
    return [{ id: text(input.id, 100) || newId(), name, ...(sizes.length ? { sizes } : {}), options }];
  });
}

/** Preço da opção na coluna escolhida (sem coluna, ou sem preço nela, vale o preço único). */
export const libraryPrice = (option: OptionLibraryItem, size?: string) =>
  size && option.prices?.[size] !== undefined ? option.prices[size] : option.price;

/** Opções de um grupo ligado à biblioteca, já com o preço da coluna. */
export function libraryOptions(library: OptionLibraryGroup, size?: string): ProductOptionGroup['options'] {
  return library.options.map((option) => ({
    id: option.id,
    name: option.name,
    price: libraryPrice(option, size),
    ...(option.available === false ? { available: false } : {})
  }));
}

/**
 * Copia as opções da biblioteca para os grupos ligados a ela. Grupo ligado a uma lista que não existe mais
 * fica com as opções que já tinha e deixa de ser ligado. Devolve produtos novos (não altera os de entrada).
 */
export function applyOptionLibrary<T extends Pick<MenuProduct, 'optionGroups'>>(
  products: T[],
  library: OptionLibraryGroup[]
): T[] {
  return products.map((product) => {
    if (!product.optionGroups?.some((group) => group.libraryId)) return product;
    const optionGroups = product.optionGroups.map((group) => {
      // Cópia: o ajuste da condição logo abaixo não pode mexer nos produtos de entrada.
      if (!group.libraryId) return { ...group };
      const source = library.find((item) => item.id === group.libraryId);
      if (!source) {
        const { libraryId: _libraryId, librarySize: _librarySize, ...rest } = group;
        return rest;
      }
      const size = group.librarySize && source.sizes?.includes(group.librarySize) ? group.librarySize : undefined;
      const options = libraryOptions(source, size);
      const linked: ProductOptionGroup = { ...group, options, libraryId: source.id };
      if (size) linked.librarySize = size;
      else delete linked.librarySize;
      // Sem repetir opções, o máximo não passa do número de opções.
      if (!linked.repeat) {
        linked.max = Math.max(1, Math.min(linked.max, options.length));
        linked.min = Math.min(linked.min, linked.max);
      }
      return linked;
    });
    // Condição apontando para opção que saiu da lista: a condição cai (o grupo volta a aparecer sempre).
    for (const group of optionGroups) {
      if (!group.showIf) continue;
      const target = optionGroups.find((candidate) => candidate.id === group.showIf!.groupId);
      const optionIds = group.showIf.optionIds.filter((id) => target?.options.some((option) => option.id === id));
      if (!optionIds.length) delete group.showIf;
      else group.showIf = { ...group.showIf, optionIds };
    }
    return { ...product, optionGroups };
  });
}

/** Quantos produtos usam cada lista da biblioteca (para avisar antes de apagar). */
export function libraryUsage(products: Pick<MenuProduct, 'name' | 'optionGroups'>[], libraryId: string) {
  return products.filter((product) => product.optionGroups?.some((group) => group.libraryId === libraryId));
}
