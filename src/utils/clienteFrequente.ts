import type {
  MenuProduct,
  OrderItemOption,
  StorefrontCustomerAddress,
  StorefrontOrder,
  StorefrontOrderItem
} from '../types';

/** Quantos endereços diferentes do cliente o PDV oferece para escolher. */
export const MAX_SAVED_ADDRESSES = 4;

export type CustomerHistory = {
  /** Pedidos que valeram (sem cancelados). */
  orders: number;
  /** Soma dos pedidos que valeram, sem os de valor ainda a confirmar. */
  spent: number;
  /** Valor médio por pedido. */
  average: number;
  lastOrderAt?: string;
  /** Endereços diferentes já usados, do mais recente para o mais antigo. */
  addresses: StorefrontCustomerAddress[];
  /** Itens do último pedido que valeu, para "Repetir último pedido". */
  lastItems: StorefrontOrderItem[];
};

const clean = (value?: string) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Mesmo endereço mesmo escrito com acento, maiúscula ou espaço diferente. */
export const addressIdentity = (address: Partial<StorefrontCustomerAddress>) =>
  [
    String(address.cep ?? '').replace(/\D/g, ''),
    clean(address.street),
    clean(address.number),
    clean(address.complement)
  ].join('|');

/** Histórico de um cliente na loja a partir dos pedidos dele (qualquer ordem). */
export function customerHistory(orders: StorefrontOrder[]): CustomerHistory {
  const valid = orders
    .filter((order) => order.status !== 'cancelled')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const counted = valid.filter((order) => !order.totalPending);
  const spent = Math.round(counted.reduce((sum, order) => sum + (Number(order.total) || 0), 0) * 100) / 100;
  const seen = new Set<string>();
  const addresses: StorefrontCustomerAddress[] = [];
  for (const order of valid) {
    if (!order.address?.street?.trim()) continue;
    const key = addressIdentity(order.address);
    if (seen.has(key)) continue;
    seen.add(key);
    addresses.push(order.address);
    if (addresses.length >= MAX_SAVED_ADDRESSES) break;
  }
  return {
    orders: valid.length,
    spent,
    average: counted.length ? Math.round((spent / counted.length) * 100) / 100 : 0,
    lastOrderAt: valid[0]?.createdAt,
    addresses,
    lastItems: (valid[0]?.items ?? []).map((item) => ({
      productId: item.productId,
      name: item.name,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      total: item.total,
      options: item.options,
      note: item.note
    }))
  };
}

/** "hoje", "ontem", "há 5 dias", "há 2 meses". */
export function sinceLabel(iso: string | undefined, now = new Date()) {
  if (!iso) return '';
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((day(now) - day(new Date(iso))) / 86_400_000);
  if (days <= 0) return 'hoje';
  if (days === 1) return 'ontem';
  if (days < 60) return `há ${days} dias`;
  const months = Math.floor(days / 30);
  if (months < 24) return `há ${months} meses`;
  return `há ${Math.floor(days / 365)} anos`;
}

/** Endereço curto para o botão: "Rua das Flores, 120 · Centro". */
export function shortAddress(address: StorefrontCustomerAddress) {
  const main = [address.street, address.number].filter((part) => part?.trim()).join(', ');
  const extra = [address.complement, address.neighborhood].filter((part) => part?.trim()).join(' · ');
  return extra ? `${main} · ${extra}` : main;
}

export type RepeatedItem = {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  options?: OrderItemOption[];
  note?: string;
};

/**
 * Itens do último pedido que ainda podem entrar no carrinho hoje. Produto simples volta com o preço de hoje;
 * produto com escolhas (tamanho, sabores, borda) volta com as mesmas escolhas e o valor cobrado da última vez.
 * O que saiu do cardápio, está pausado ou esgotado fica de fora e é avisado.
 */
export function repeatOrder(items: StorefrontOrderItem[], available: Pick<MenuProduct, 'id' | 'name' | 'price'>[]) {
  const simple: { productId: string; quantity: number }[] = [];
  const withChoices: RepeatedItem[] = [];
  const missing: string[] = [];
  for (const item of items) {
    const product = item.productId ? available.find((candidate) => candidate.id === item.productId) : undefined;
    if (!product) {
      missing.push(item.name);
      continue;
    }
    if (item.options?.length || item.note)
      withChoices.push({
        productId: product.id,
        name: item.name,
        price: item.unitPrice,
        quantity: item.quantity,
        options: item.options,
        note: item.note
      });
    else simple.push({ productId: product.id, quantity: item.quantity });
  }
  return { simple, withChoices, missing };
}
