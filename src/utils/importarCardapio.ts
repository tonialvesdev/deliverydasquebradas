import type { MenuProduct, ProductOptionGroup } from '../types';
import type { MenuCatalogProduct } from '../services/menuCatalog';
import { hasRequiredChoice, sanitizeOptionGroups } from './productOptions';

/**
 * Importação do cardápio com IA: a IA lê a foto/PDF/texto do cardápio e devolve um JSON.
 * Este arquivo é a parte que NÃO confia nessa resposta: valida cada campo, descarta o que
 * não faz sentido (preço negativo, absurdo, item sem nome) e mescla o resultado com o
 * cardápio atual sem apagar nem duplicar nada. Roda no servidor (validação) e no painel
 * (prévia editável e mescla).
 */

/** Mesmo limite de produtos da rota PUT /api/storefront/catalog. */
export const MAX_CATALOG_PRODUCTS = 250;
/** Preço acima disso em um item de restaurante é leitura errada (ex.: "12,90" lido como "1290"). */
export const MAX_IMPORTED_PRICE = 5000;

export type ImportedProduct = {
  name: string;
  description: string;
  category: string;
  price: number;
  optionGroups?: ProductOptionGroup[];
};

export type DiscardedItem = { name: string; reason: string };
export type ParsedMenu = { products: ImportedProduct[]; discarded: DiscardedItem[]; notes: string[] };

/** Resposta da IA que não dá para aproveitar (JSON quebrado, formato inesperado). */
export class MenuImportError extends Error {}

const cents = (value: number) => Math.round(value * 100) / 100;
const clean = (value: unknown, max: number) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** Nome comparável: sem acento, sem maiúsculas e sem espaços sobrando. */
export const normalizeName = (value: string) =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Preço em reais a partir do que a IA devolveu. Aceita número ou texto ("R$ 12,90", "1.234,50", "12.9").
 * Devolve null para o que não é preço utilizável: vazio, negativo, texto qualquer ou acima do limite.
 */
export function toPrice(value: unknown): number | null {
  let parsed: number;
  if (typeof value === 'number') parsed = value;
  else if (typeof value === 'string') {
    let text = value.replace(/R\$|\s/gi, '');
    if (!/^\d[\d.,]*$/.test(text)) return null;
    // "1.234,50" (milhar com ponto, centavos com vírgula) e "1,234.50" (formato inglês).
    if (text.includes(',') && text.includes('.'))
      text =
        text.lastIndexOf(',') > text.lastIndexOf('.')
          ? text.replace(/\./g, '').replace(',', '.')
          : text.replace(/,/g, '');
    else if (text.includes(',')) text = text.replace(',', '.');
    parsed = Number(text);
  } else return null;
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_IMPORTED_PRICE) return null;
  return cents(parsed);
}

/** Converte o texto da resposta em JSON; a IA às vezes envolve o JSON em ```json. */
export function parseModelJson(text: string): unknown {
  const body = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(body);
  } catch {
    throw new MenuImportError('A IA devolveu uma resposta que não deu para ler.');
  }
}

/** Valida o JSON da IA e devolve só o que pode virar produto, mais o que foi descartado e por quê. */
export function parseImportedMenu(raw: unknown, newId: () => string): ParsedMenu {
  const root = typeof raw === 'string' ? parseModelJson(raw) : raw;
  if (
    !root ||
    typeof root !== 'object' ||
    Array.isArray(root) ||
    !Array.isArray((root as { products?: unknown }).products)
  ) {
    throw new MenuImportError('A IA devolveu uma resposta fora do formato esperado.');
  }
  const { products: rawProducts, notes: rawNotes } = root as { products: unknown[]; notes?: unknown };
  const products: ImportedProduct[] = [];
  const discarded: DiscardedItem[] = [];
  const categories = new Map<string, string>();

  for (const item of rawProducts) {
    const entry = item && typeof item === 'object' && !Array.isArray(item) ? (item as Record<string, unknown>) : {};
    const name = clean(entry.name, 100);
    if (!name) {
      discarded.push({ name: '(sem nome)', reason: 'Item sem nome.' });
      continue;
    }
    if (products.length >= MAX_CATALOG_PRODUCTS) {
      discarded.push({ name, reason: `O cardápio comporta até ${MAX_CATALOG_PRODUCTS} produtos.` });
      continue;
    }

    const optionGroups = sanitizeOptionGroups(prepareGroups(entry.optionGroups), newId);
    const price = toPrice(entry.price);
    // Preço zero (ou ilegível) só vale quando o preço vem de uma escolha obrigatória, como o tamanho.
    const priceFromChoice = hasRequiredChoice({ optionGroups });
    if (price === null && !priceFromChoice) {
      discarded.push({ name, reason: 'Preço ausente ou fora do normal.' });
      continue;
    }
    if (price === 0 && !priceFromChoice) {
      discarded.push({ name, reason: 'Item sem preço.' });
      continue;
    }

    // Uma só grafia por categoria ("Pizzas" e "pizzas" viram a primeira que apareceu).
    const category = clean(entry.category, 80) || 'Outros';
    const canonical = categories.get(normalizeName(category)) ?? category;
    categories.set(normalizeName(category), canonical);
    products.push({
      name,
      description: clean(entry.description, 500),
      category: canonical,
      price: price ?? 0,
      ...(optionGroups ? { optionGroups } : {})
    });
  }

  const notes = (Array.isArray(rawNotes) ? rawNotes : [])
    .map((note) => clean(note, 240))
    .filter(Boolean)
    .slice(0, 6);
  return { products, discarded, notes };
}

/** Prepara os grupos da IA para o sanitizeOptionGroups: preços ilegíveis tiram a opção, não viram R$ 0,00. */
function prepareGroups(value: unknown): unknown {
  if (!Array.isArray(value)) return undefined;
  return value.map((group) => {
    const entry = group && typeof group === 'object' ? (group as Record<string, unknown>) : {};
    const options = (Array.isArray(entry.options) ? entry.options : []).flatMap((option) => {
      const data = option && typeof option === 'object' ? (option as Record<string, unknown>) : {};
      const price = toPrice(data.price ?? 0);
      return price === null ? [] : [{ name: data.name, price }];
    });
    return { name: entry.name, min: entry.min, max: entry.max, pricing: entry.pricing, options };
  });
}

/** Produtos que a prévia mostra: o item da IA mais o que o lojista marcou e corrigiu. */
export type ImportPreviewItem = ImportedProduct & { key: string; selected: boolean };

/** Nomes (normalizados) que já existem no cardápio. */
export const existingNames = (existing: Pick<MenuProduct, 'name'>[]) =>
  new Set(existing.map((product) => normalizeName(product.name)));

/** Quais itens da lista repetem um nome do cardápio atual ou de um item anterior da própria lista. */
export function duplicateKeys(existing: Pick<MenuProduct, 'name'>[], items: { key: string; name: string }[]) {
  const seen = existingNames(existing);
  const duplicates = new Set<string>();
  for (const item of items) {
    const name = normalizeName(item.name);
    if (!name) continue;
    if (seen.has(name)) duplicates.add(item.key);
    else seen.add(name);
  }
  return duplicates;
}

export type MergeResult = {
  products: MenuCatalogProduct[];
  added: number;
  skipped: ImportedProduct[];
  overflow: number;
};

/**
 * Junta os itens importados ao cardápio atual. Nada do que existe é apagado ou alterado;
 * item cujo nome já existe (ou que se repete na importação) é pulado, e o total respeita o limite do catálogo.
 */
export function mergeImported(
  existing: MenuCatalogProduct[],
  incoming: ImportedProduct[],
  newId: () => string
): MergeResult {
  const seen = existingNames(existing);
  const added: MenuCatalogProduct[] = [];
  const skipped: ImportedProduct[] = [];
  let overflow = 0;
  for (const item of incoming) {
    const name = normalizeName(item.name);
    if (!name || seen.has(name)) {
      skipped.push(item);
      continue;
    }
    if (existing.length + added.length >= MAX_CATALOG_PRODUCTS) {
      overflow += 1;
      continue;
    }
    seen.add(name);
    added.push({
      id: newId(),
      name: item.name.trim(),
      description: item.description.trim(),
      category: item.category.trim() || 'Outros',
      price: item.price,
      available: true,
      ...(item.optionGroups?.length ? { optionGroups: item.optionGroups } : {})
    });
  }
  return { products: [...existing, ...added], added: added.length, skipped, overflow };
}
