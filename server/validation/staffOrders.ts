import type {
  MenuProduct,
  OrderFulfillment,
  OrderItemOption,
  StorefrontCustomerAddress,
  StorefrontOrder,
  StorefrontOrderItem
} from '../../src/types';

/**
 * Validação dos pedidos lançados pela equipe (PDV) ou importados do WhatsApp.
 * Diferente do cardápio público, quem envia é o próprio estabelecimento
 * autenticado: o preço digitado vale (pode haver desconto ou item avulso),
 * mas formato, limites e totais são conferidos e recalculados aqui.
 */

export type StaffOrderFields = Pick<
  StorefrontOrder,
  | 'customerName'
  | 'customerPhone'
  | 'fulfillment'
  | 'tableNumber'
  | 'address'
  | 'addressText'
  | 'items'
  | 'subtotal'
  | 'deliveryFee'
  | 'total'
  | 'payment'
  | 'paymentLabel'
  | 'note'
  | 'totalPending'
>;

type Parsed<T> = { value: T } | { error: string };

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : NaN);
const money = (value: number) => Math.round(value * 100) / 100;

const PAYMENT_LABELS = ['Pix', 'Dinheiro', 'Cartão', 'Cartão na entrega', 'Cartão online', 'Pagamento a confirmar'];

/** Converte o rótulo livre do PDV no tipo de pagamento usado no resto do sistema. */
export function paymentKind(label: string): StorefrontOrder['payment'] {
  if (/dinheiro/i.test(label)) return 'cash';
  if (/cart[aã]o/i.test(label)) return 'card';
  return 'pix';
}

function parseAddress(value: unknown): StorefrontCustomerAddress | undefined {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const address: StorefrontCustomerAddress = {
    cep: text(input.cep, 9).replace(/\D/g, ''),
    street: text(input.street, 160),
    number: text(input.number, 20),
    complement: text(input.complement, 80),
    neighborhood: text(input.neighborhood, 80),
    city: text(input.city, 80),
    state: text(input.state, 2).toUpperCase()
  };
  return address.cep.length === 8 && address.street && address.number && address.city && address.state.length === 2
    ? address
    : undefined;
}

/** Complementos escolhidos no PDV: só o formato é conferido (o preço do item já vem da equipe). */
function parseOptions(value: unknown): OrderItemOption[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).flatMap((raw) => {
    const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const name = text(input.name, 80);
    const price = finite(input.price);
    // "2x Bacon": grupos com quantidade por opção.
    const quantity = Math.floor(finite(input.quantity));
    return name
      ? [
          {
            groupId: text(input.groupId, 100),
            group: text(input.group, 60),
            optionId: text(input.optionId, 100),
            name,
            price: price >= 0 && price <= 100_000 ? money(price) : 0,
            ...(quantity > 1 && quantity <= 200 ? { quantity } : {})
          }
        ]
      : [];
  });
}

function parseItems(value: unknown, catalog: MenuProduct[]): Parsed<StorefrontOrderItem[]> {
  if (!Array.isArray(value) || !value.length) return { error: 'Adicione pelo menos um item ao pedido.' };
  if (value.length > 60) return { error: 'O pedido pode ter no máximo 60 itens.' };
  const items: StorefrontOrderItem[] = [];
  for (const raw of value) {
    const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const name = text(input.name, 120);
    const quantity = finite(input.quantity);
    const unitPrice = finite(input.unitPrice);
    if (!name) return { error: 'Todos os itens precisam de nome.' };
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99)
      return { error: `Quantidade inválida em "${name}".` };
    if (!(unitPrice >= 0) || unitPrice > 100_000) return { error: `Preço inválido em "${name}".` };
    const productId = text(input.productId, 100);
    // Só referencia produtos que existem no cardápio; o resto é item avulso.
    const known = productId && catalog.some((product) => product.id === productId) ? productId : '';
    const options = parseOptions(input.options);
    const note = text(input.note, 140);
    items.push({
      productId: known,
      name,
      quantity,
      unitPrice: money(unitPrice),
      total: money(unitPrice * quantity),
      ...(options.length ? { options } : {}),
      ...(note ? { note } : {})
    });
  }
  return { value: items };
}

/** Campos comuns a criar e editar um pedido da equipe. */
export function parseStaffOrder(
  body: unknown,
  catalog: MenuProduct[],
  options: { allowPendingTotal?: boolean } = {}
): Parsed<StaffOrderFields> {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const customerName = text(input.customerName, 80);
  if (!customerName) return { error: 'Informe o nome do cliente.' };
  const customerPhone = text(input.customerPhone, 24);

  const fulfillment: OrderFulfillment =
    input.fulfillment === 'pickup' || input.fulfillment === 'table' ? input.fulfillment : 'delivery';
  const tableNumber = fulfillment === 'table' ? finite(input.tableNumber) : undefined;
  if (fulfillment === 'table' && (!Number.isInteger(tableNumber) || tableNumber! < 1 || tableNumber! > 200))
    return { error: 'Escolha uma mesa válida.' };

  const address = fulfillment === 'delivery' ? parseAddress(input.address) : undefined;
  const addressText = fulfillment === 'delivery' && !address ? text(input.addressText, 240) : undefined;
  if (fulfillment === 'delivery' && !address && !addressText)
    return { error: 'Informe CEP, rua, número, cidade e UF.' };

  const items = parseItems(input.items, catalog);
  if ('error' in items) return items;

  const fee = fulfillment === 'delivery' ? finite(input.deliveryFee ?? 0) : 0;
  if (!(fee >= 0) || fee > 1000) return { error: 'Taxa de entrega inválida.' };

  const subtotal = money(items.value.reduce((sum, item) => sum + item.total, 0));
  const totalPending = Boolean(options.allowPendingTotal && input.totalPending === true && subtotal === 0);
  if (subtotal <= 0 && !totalPending) return { error: 'O pedido precisa ter valor maior que zero.' };

  const requestedLabel = text(input.paymentLabel, 60);
  const paymentLabel = PAYMENT_LABELS.includes(requestedLabel) ? requestedLabel : 'Pagamento a confirmar';

  return {
    value: {
      customerName,
      customerPhone,
      fulfillment,
      tableNumber,
      address,
      addressText: addressText || undefined,
      items: items.value,
      subtotal,
      deliveryFee: money(fee),
      total: money(subtotal + fee),
      payment: paymentKind(paymentLabel),
      paymentLabel,
      note: text(input.note, 500) || undefined,
      totalPending: totalPending || undefined
    }
  };
}
