import type {
  IfoodOrderInfo,
  MenuProduct,
  OrderItemOption,
  StorefrontCustomerAddress,
  StorefrontOrder,
  StorefrontOrderItem
} from '../../../src/types';
import type { IfoodAddress, IfoodItem, IfoodOrderDetails, IfoodPaymentMethod } from './api';

/**
 * Conversão do pedido do iFood para o formato de pedido da loja (o mesmo do
 * cardápio digital, do PDV e do WhatsApp), sem tocar no banco: fácil de testar.
 */

export const cents = (value: number) => Math.round((Number(value) || 0) * 100) / 100;
const clip = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const comparable = (value: string) =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Nomes das formas de pagamento do iFood (campo `method`). */
const METHOD_LABELS: Record<string, string> = {
  CREDIT: 'Cartão de crédito',
  DEBIT: 'Cartão de débito',
  MEAL_VOUCHER: 'Vale-refeição',
  FOOD_VOUCHER: 'Vale-alimentação',
  PIX: 'Pix',
  CASH: 'Dinheiro',
  DIGITAL_WALLET: 'Carteira digital',
  GIFT_CARD: 'Cartão-presente',
  BANK_PAY: 'Pagamento bancário',
  OTHER: 'Outra forma',
  CREDIT_DEBIT: 'Cartão'
};

function methodLabel(method: IfoodPaymentMethod) {
  const base = METHOD_LABELS[method.method] ?? 'Pagamento';
  const brand = method.card?.brand?.trim();
  const wallet = method.wallet?.name?.trim();
  return [base, brand && !/^(unknown|outro)/i.test(brand) ? brand : '', wallet].filter(Boolean).join(' ');
}

const isOnline = (method: IfoodPaymentMethod) => method.type === 'ONLINE' || method.prepaid === true;

/**
 * Pagamento: pago online no iFood (nada a cobrar) ou a receber na entrega/retirada
 * (dinheiro com troco, maquininha). O tipo (`payment`) segue o resto do sistema.
 */
export function ifoodPayment(
  details: IfoodOrderDetails
): Pick<StorefrontOrder, 'payment' | 'paymentLabel' | 'changeFor' | 'paidAt'> & { prepaid: boolean } {
  const methods = details.payments?.methods ?? [];
  const pending = cents(
    details.payments?.pending ??
      methods.filter((method) => !isOnline(method)).reduce((sum, method) => sum + method.value, 0)
  );
  const offline = methods.filter((method) => !isOnline(method));
  const online = methods.filter(isOnline);
  const main = offline[0] ?? online[0];
  const payment: StorefrontOrder['payment'] =
    main?.method === 'CASH' ? 'cash' : main?.method === 'PIX' ? 'pix' : 'card';
  const changeFor = offline.find((method) => method.method === 'CASH')?.cash?.changeFor;

  if (pending <= 0) {
    const names = [...new Set(online.map(methodLabel))].join(' + ');
    return {
      payment,
      paymentLabel: `Pago online no iFood${names ? ` (${names})` : ''}`,
      prepaid: true,
      paidAt: details.createdAt
    };
  }
  const due = offline.map((method) =>
    method.method === 'CASH' && method.cash?.changeFor && method.cash.changeFor > method.value
      ? `Dinheiro · troco para ${money(cents(method.cash.changeFor))}`
      : methodLabel(method)
  );
  const partial = online.length ? ` (parte paga online: ${money(cents(details.payments?.prepaid ?? 0))})` : '';
  return {
    payment,
    prepaid: false,
    paymentLabel: `A receber na entrega: ${[...new Set(due)].join(' + ') || 'confirmar com o cliente'}${partial}`,
    ...(changeFor && changeFor > 0 ? { changeFor: cents(changeFor) } : {})
  };
}

/** Endereço estruturado quando vem completo; senão, o texto formatado do iFood. */
export function ifoodAddress(address: IfoodAddress | undefined): {
  address?: StorefrontCustomerAddress;
  addressText?: string;
} {
  if (!address) return { addressText: 'Endereço não informado pelo iFood' };
  const complement = [clip(address.complement, 60), address.reference ? `Ref.: ${clip(address.reference, 60)}` : '']
    .filter(Boolean)
    .join(' · ')
    .slice(0, 120);
  const structured: StorefrontCustomerAddress = {
    cep: clip(address.postalCode, 12).replace(/\D/g, '').slice(0, 8),
    street: clip(address.streetName, 160),
    number: clip(address.streetNumber, 20) || 'S/N',
    complement,
    neighborhood: clip(address.neighborhood, 80),
    city: clip(address.city, 80),
    state: clip(address.state, 2).toUpperCase(),
    ...(Number.isFinite(address.coordinates?.latitude) && Number.isFinite(address.coordinates?.longitude)
      ? { latitude: address.coordinates!.latitude, longitude: address.coordinates!.longitude }
      : {})
  };
  if (structured.street && structured.city) return { address: structured };
  return {
    addressText:
      [clip(address.formattedAddress, 200), complement].filter(Boolean).join(' · ') ||
      'Endereço não informado pelo iFood'
  };
}

/**
 * Itens: o produto do cardápio da loja é reconhecido pelo código externo (o id do
 * produto aqui, se a loja cadastrou assim no iFood) ou pelo mesmo nome. O resto entra
 * como item avulso, com nome e preço do iFood. O valor é sempre o do iFood.
 */
export function ifoodItems(items: IfoodItem[], catalog: MenuProduct[]): StorefrontOrderItem[] {
  const byId = new Map(catalog.map((product) => [product.id, product]));
  const byName = new Map(catalog.map((product) => [comparable(product.name), product]));
  return items.slice(0, 60).map((item) => {
    const quantity = Math.max(1, Math.round(Number(item.quantity) || 1));
    const total = cents(item.totalPrice ?? (item.unitPrice || 0) * quantity + (item.optionsPrice || 0));
    const product = (item.externalCode && byId.get(item.externalCode)) || byName.get(comparable(item.name || ''));
    const options: OrderItemOption[] = (item.options ?? []).slice(0, 40).map((option, index) => {
      // A quantidade do complemento vem somada para todas as unidades do item.
      const perUnit = Math.max(1, Math.round((Number(option.quantity) || 1) / quantity));
      const name = clip(option.name, 70) || 'Complemento';
      return {
        groupId: 'ifood',
        group: 'Complementos',
        optionId: clip(option.id, 100) || `ifood-${index}`,
        name: perUnit > 1 ? `${perUnit}x ${name}` : name,
        price: cents((option.price ?? option.unitPrice * option.quantity) / quantity)
      };
    });
    const note = clip(item.observations, 140);
    return {
      productId: product?.id ?? '',
      name: clip(item.name, 120) || 'Item do iFood',
      quantity,
      unitPrice: cents(total / quantity),
      total,
      ...(options.length ? { options } : {}),
      ...(note ? { note } : {})
    };
  });
}

const FULFILLMENT: Record<string, StorefrontOrder['fulfillment']> = {
  DELIVERY: 'delivery',
  TAKEOUT: 'pickup',
  DINE_IN: 'table',
  INDOOR: 'table'
};

/** Campos do pedido da loja a partir dos detalhes do iFood (sem id, número e etapa, que o serviço decide). */
export function mapIfoodOrder(
  details: IfoodOrderDetails,
  catalog: MenuProduct[]
): Omit<StorefrontOrder, 'id' | 'publicToken' | 'businessId' | 'orderNumber' | 'status' | 'createdAt' | 'updatedAt'> & {
  ifood: IfoodOrderInfo;
} {
  const tableNumber = Number.parseInt(details.indoor?.table ?? '', 10);
  let fulfillment = FULFILLMENT[details.orderType] ?? 'delivery';
  // Mesa sem número reconhecível entra como retirada no balcão: o quadro precisa de um número de mesa.
  if (fulfillment === 'table' && !(tableNumber > 0)) fulfillment = 'pickup';
  const { prepaid, ...payment } = ifoodPayment(details);
  const delivery = fulfillment === 'delivery' ? ifoodAddress(details.delivery?.deliveryAddress) : {};
  const additionalFees = cents(
    details.total.additionalFees ?? (details.additionalFees ?? []).reduce((sum, fee) => sum + (fee.value ?? 0), 0)
  );
  const discount = cents(details.total.benefits ?? 0);
  const scheduled =
    details.orderTiming === 'SCHEDULED'
      ? details.schedule?.deliveryDateTimeStart ||
        details.takeout?.takeoutDateTime ||
        details.delivery?.deliveryDateTime
      : undefined;
  const phone = clip(details.customer?.phone?.number, 30);
  const localizer = clip(details.customer?.phone?.localizer, 20);
  const notes = [clip(details.delivery?.observations, 300), clip(details.extraInfo, 300)].filter(Boolean).join(' · ');
  return {
    source: 'ifood',
    externalId: `ifood:${details.id}`,
    customerName: clip(details.customer?.name, 80) || 'Cliente iFood',
    // O telefone do iFood é um 0800 com localizador, igual para todos: não identifica o cliente no CRM.
    customerPhone: '',
    fulfillment,
    ...(fulfillment === 'table' ? { tableNumber } : {}),
    ...delivery,
    items: ifoodItems(details.items ?? [], catalog),
    subtotal: cents(details.total.subTotal),
    deliveryFee: cents(details.total.deliveryFee ?? 0),
    total: cents(details.total.orderAmount),
    ...payment,
    ...(discount > 0 ? { discount } : {}),
    ...(notes ? { note: notes.slice(0, 500) } : {}),
    ...(scheduled ? { scheduledFor: new Date(scheduled).toISOString() } : {}),
    ifood: {
      orderId: details.id,
      merchantId: details.merchant?.id ?? '',
      displayId: clip(details.displayId, 20) || details.id.slice(0, 8),
      orderType: details.orderType,
      deliveredBy: details.delivery?.deliveredBy,
      prepaid,
      ...(phone ? { phone } : {}),
      ...(localizer ? { phoneLocalizer: localizer } : {}),
      ...(details.delivery?.pickupCode ? { pickupCode: clip(details.delivery.pickupCode, 20) } : {}),
      ...(additionalFees > 0 ? { additionalFees } : {}),
      status: 'PLACED'
    }
  };
}
