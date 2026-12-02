import type { MenuProduct, StorefrontSettings } from '../../types';
import { comparable } from '../pdv/orders';
import type { PdvOrder } from '../pdv/types';

/** Regras do gestor de pedidos que não dependem de tela: entregas por entregador e o cardápio rápido. */

export type CourierPin = { courierId: string; name: string; latitude: number; longitude: number; at: string };

export type RouteGroup = {
  /** Id do entregador, ou vazio para pedidos em rota sem entregador escolhido. */
  courierId: string;
  name: string;
  /** Posição recente do entregador, quando ele está compartilhando pelo link. */
  location?: CourierPin;
  orders: PdvOrder[];
};

const hasPoint = (order: PdvOrder) =>
  Number.isFinite(order.deliveryAddress?.latitude) && Number.isFinite(order.deliveryAddress?.longitude);

/**
 * Entregas em andamento agrupadas por entregador (o de mais pedidos primeiro). Entram os pedidos de entrega em rota e
 * os prontos esperando o entregador. Os sem entregador ficam num grupo próprio, no fim.
 */
export function routeGroups(orders: PdvOrder[], locations: CourierPin[]): RouteGroup[] {
  const groups = new Map<string, RouteGroup>();
  for (const order of orders) {
    if (order.cancelled || order.fulfillment !== 'delivery') continue;
    if (order.stage !== 'delivery' && order.stage !== 'ready') continue;
    const key = order.courierId ?? '';
    const group = groups.get(key) ?? {
      courierId: key,
      name: order.courierName || (key ? 'Entregador' : 'Sem entregador'),
      orders: []
    };
    group.orders.push(order);
    groups.set(key, group);
  }
  for (const location of locations) {
    const group = groups.get(location.courierId);
    if (group) group.location = location;
    // Entregador com posição, mas sem pedido nesta lista (ex.: voltando para a loja): aparece no mapa também.
    else groups.set(location.courierId, { courierId: location.courierId, name: location.name, location, orders: [] });
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(!a.courierId) - Number(!b.courierId) || b.orders.length - a.orders.length || a.name.localeCompare(b.name)
  );
}

/** Pedidos do grupo que têm o endereço no mapa. */
export const mappedOrders = (group: RouteGroup) => group.orders.filter(hasPoint);

/** Busca da lista de entregas: cliente, número do pedido, bairro ou entregador. */
export function matchesRouteSearch(group: RouteGroup, order: PdvOrder | undefined, query: string) {
  const wanted = comparable(query.trim()).replace(/^#/, '');
  if (!wanted) return true;
  const fields = [
    group.name,
    ...(order ? [order.customer, String(order.id), order.deliveryAddress?.neighborhood ?? ''] : [])
  ];
  return fields.some((field) => comparable(field).includes(wanted));
}

/* ---------- cardápio rápido ---------- */

export type QuickMenuFilter = 'all' | 'paused' | 'soldOut';

export type QuickMenuCategory = {
  name: string;
  products: MenuProduct[];
  /** Todos os produtos da categoria (não só os filtrados) estão pausados ou esgotados. */
  allOff: boolean;
};

/** Produto indisponível para o cliente: pausado (some do cardápio) ou esgotado (aparece, mas não dá para pedir). */
export const isOff = (product: MenuProduct) => !product.available || Boolean(product.soldOut);

/** Produtos por categoria, na ordem do cardápio, filtrados pela busca e pela situação. */
export function quickMenu(products: MenuProduct[], query: string, filter: QuickMenuFilter): QuickMenuCategory[] {
  const wanted = comparable(query.trim());
  const byCategory = new Map<string, MenuProduct[]>();
  for (const product of products)
    byCategory.set(product.category, [...(byCategory.get(product.category) ?? []), product]);
  return [...byCategory.entries()]
    .map(([name, items]) => ({
      name,
      allOff: items.every(isOff),
      products: items.filter(
        (product) =>
          (!wanted || comparable(product.name).includes(wanted) || comparable(name).includes(wanted)) &&
          (filter === 'all' || (filter === 'paused' ? !product.available : Boolean(product.soldOut)))
      )
    }))
    .filter((category) => category.products.length > 0);
}

/** Quantos produtos estão pausados e esgotados agora. */
export function menuCounts(products: MenuProduct[]) {
  return {
    paused: products.filter((product) => !product.available).length,
    soldOut: products.filter((product) => product.available && product.soldOut).length
  };
}

/* ---------- status da loja ---------- */

export type StoreCheck = { id: string; ok: boolean; label: string; detail: string; fix?: string };

export type StoreState = {
  /** Situação geral para o selo do topo. */
  state: 'open' | 'paused' | 'closed' | 'off' | 'loading';
  label: string;
  checks: StoreCheck[];
};

/**
 * O que precisa estar certo para a loja receber pedidos: conexão, cardápio ligado, horário, pedidos não pausados e
 * ao menos uma forma de receber (entrega com área ou retirada). `fix` é a tela do painel onde se resolve.
 */
export function storeState(input: {
  online: boolean;
  settings: Pick<StorefrontSettings, 'enabled' | 'acceptingOrders' | 'deliveryEnabled' | 'pickupEnabled'> | null;
  opening: { open: boolean; text: string } | null;
  activeZones: number | null;
}): StoreState {
  const { online, settings, opening, activeZones } = input;
  if (!settings) return { state: 'loading', label: 'Carregando…', checks: [] };
  const delivers = settings.deliveryEnabled !== false && (activeZones ?? 0) > 0;
  const pickup = settings.pickupEnabled !== false;
  const checks: StoreCheck[] = [
    {
      id: 'online',
      ok: online,
      label: online ? 'Conectada ao Delivery das Quebradas' : 'Sem conexão com a internet',
      detail: online ? 'Os pedidos chegam na hora.' : 'Os pedidos novos aparecem assim que a conexão voltar.'
    },
    {
      id: 'menu',
      ok: settings.enabled,
      label: settings.enabled ? 'Cardápio digital no ar' : 'Cardápio digital desligado',
      detail: settings.enabled ? 'Os clientes encontram a loja na vitrine.' : 'Ninguém consegue ver nem pedir.',
      fix: settings.enabled ? undefined : 'cardapio'
    },
    {
      id: 'hours',
      ok: opening?.open ?? true,
      label: opening?.open === false ? 'Fora do horário de funcionamento' : 'Dentro do horário de funcionamento',
      detail: opening?.text || 'Sem horário cadastrado: a loja fica aberta enquanto não for pausada.',
      fix: opening?.open === false ? 'horarios' : undefined
    },
    {
      id: 'accepting',
      ok: settings.acceptingOrders,
      label: settings.acceptingOrders ? 'Recebendo pedidos' : 'Pedidos pausados',
      detail: settings.acceptingOrders
        ? 'Pedidos novos entram no gestor.'
        : 'O cardápio aparece, mas ninguém consegue pedir.'
    },
    {
      id: 'service',
      ok: delivers || pickup,
      label: delivers ? 'Entrega ligada' : pickup ? 'Só retirada' : 'Sem entrega nem retirada',
      detail: delivers
        ? `${activeZones} ${activeZones === 1 ? 'área de entrega ativa' : 'áreas de entrega ativas'}.`
        : 'Cadastre uma área de entrega para o cliente receber em casa.',
      fix: delivers ? undefined : 'areas-de-entrega'
    }
  ];
  const state: StoreState['state'] = !settings.enabled
    ? 'off'
    : !settings.acceptingOrders
      ? 'paused'
      : opening?.open === false || !(delivers || pickup)
        ? 'closed'
        : 'open';
  const label = { open: 'Loja aberta', paused: 'Pedidos pausados', closed: 'Loja fechada', off: 'Cardápio desligado' }[
    state
  ];
  return { state, label, checks };
}
