import type { Customer, Order } from '../../types';
import { isCompletedOrderStatus, saoPauloDay } from '../../utils/orderStatus';

const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export interface WeekdayShare {
  /** 0 = domingo … 6 = sábado */
  weekday: number;
  label: string;
  short: string;
  orders: number;
  /** Participação nos pedidos, em % (0–100). */
  share: number;
  /** Índice em relação à média: 1 significa "na média", 1,5 significa 50% acima. */
  index: number;
}

export interface ChannelShare {
  channel: string;
  orders: number;
  share: number;
}

export interface OrdersInsights {
  /** Período realmente coberto pelos pedidos entregues. */
  from: string;
  to: string;
  days: number;
  totalOrders: number;
  usableOrders: number;
  revenue: number;
  averageTicket: number;
  ordersPerDay: number;
  weekdays: WeekdayShare[];
  busiest: WeekdayShare;
  quietest: WeekdayShare;
  /** Horário de maior movimento, no formato "20h". */
  peakHour: string;
  peakHourShare: number;
  /** Almoço (11h–14h) e jantar (18h–22h) como participação dos pedidos. */
  lunchShare: number;
  dinnerShare: number;
  channels: ChannelShare[];
  mainChannelShare: number;
  /** Clientes que voltaram a comprar dentro do período. */
  returningCustomers: number;
  totalCustomers: number;
  returningRate: number;
  /** Sinaliza que a base é pequena demais para conclusões firmes. */
  lowVolume: boolean;
}

/** Considera apenas os últimos N dias com movimento, para a leitura ser atual. */
const JANELA_DIAS = 30;
const MINIMO_PARA_CONCLUSAO = 60;

const arredondar = (valor: number, casas = 1) => Number(valor.toFixed(casas));
const porcentagem = (parte: number, todo: number) => (todo > 0 ? arredondar((parte / todo) * 100) : 0);

/** Dia no horário de Brasília (um pedido das 22h não passa para o dia seguinte). */
const isoDoDia = (data: Date) => saoPauloDay(data);

/**
 * Lê os pedidos entregues e devolve os padrões que um dono de delivery não
 * enxerga sozinho: dia forte, dia fraco, horário de pico e concentração de canal.
 * Devolve null quando não há pedido suficiente para dizer qualquer coisa.
 */
export function analyzeOrders(orders: Order[], customers: Customer[] = []): OrdersInsights | null {
  const validos = (orders ?? [])
    .filter((pedido) => pedido && pedido.createdAt && Number.isFinite(pedido.total))
    .filter((pedido) => isCompletedOrderStatus(pedido.status))
    .map((pedido) => ({ ...pedido, data: new Date(pedido.createdAt) }))
    .filter((pedido) => !Number.isNaN(pedido.data.getTime()))
    .sort((a, b) => a.data.getTime() - b.data.getTime());

  if (validos.length === 0) return null;

  // Recorta a janela mais recente.
  const ultimo = validos[validos.length - 1].data;
  const inicio = new Date(ultimo.getTime() - (JANELA_DIAS - 1) * 24 * 60 * 60 * 1000);
  const recorte = validos.filter((pedido) => pedido.data >= inicio);

  const total = recorte.length;
  const receita = recorte.reduce((soma, pedido) => soma + pedido.total, 0);

  const contagemDia = new Array(7).fill(0);
  const contagemHora = new Array(24).fill(0);
  const porCanal = new Map<string, number>();
  const clientesUnicos = new Set<string>();
  const repeticoes = new Map<string, number>();

  for (const pedido of recorte) {
    contagemDia[pedido.data.getDay()] += 1;
    contagemHora[pedido.data.getHours()] += 1;
    const canal = pedido.channel?.trim() || 'Não informado';
    porCanal.set(canal, (porCanal.get(canal) ?? 0) + 1);
    if (pedido.customerId) {
      clientesUnicos.add(pedido.customerId);
      repeticoes.set(pedido.customerId, (repeticoes.get(pedido.customerId) ?? 0) + 1);
    }
  }

  // Só faz sentido comparar dias que existem no período.
  const diasNoPeriodo = new Set(recorte.map((pedido) => isoDoDia(pedido.data))).size || 1;
  const diasDistintos = new Set(recorte.map((pedido) => pedido.data.getDay())).size;
  const mediaPorDia = total / diasDistintos;

  const weekdays: WeekdayShare[] = Array.from({ length: 7 }, (_, dia) => {
    const pedidos = contagemDia[dia];
    return {
      weekday: dia,
      label: DIAS[dia],
      short: DIAS_CURTOS[dia],
      orders: pedidos,
      share: porcentagem(pedidos, total),
      index: mediaPorDia > 0 ? arredondar(pedidos / mediaPorDia, 2) : 0
    };
  }).filter((dia) => dia.orders > 0);

  const ordenados = [...weekdays].sort((a, b) => b.orders - a.orders);
  const busiest = ordenados[0];
  const quietest = ordenados[ordenados.length - 1];

  const horarioPico = contagemHora.indexOf(Math.max(...contagemHora));
  const pedidosPico = contagemHora[horarioPico];
  const almoco = contagemHora.slice(11, 15).reduce((a, b) => a + b, 0);
  const jantar = contagemHora.slice(18, 23).reduce((a, b) => a + b, 0);

  const channels: ChannelShare[] = [...porCanal.entries()]
    .map(([channel, pedidos]) => ({ channel, orders: pedidos, share: porcentagem(pedidos, total) }))
    .sort((a, b) => b.orders - a.orders);

  // Recompra: quem pediu mais de uma vez dentro do próprio período.
  const comRepeticao = [...repeticoes.values()].filter((quantidade) => quantidade >= 2).length;
  const totalClientes = clientesUnicos.size || customers.length;

  return {
    from: isoDoDia(recorte[0].data),
    to: isoDoDia(ultimo),
    days: diasNoPeriodo,
    totalOrders: total,
    usableOrders: total,
    revenue: arredondar(receita, 2),
    averageTicket: arredondar(receita / total, 2),
    ordersPerDay: arredondar(total / diasNoPeriodo),
    weekdays,
    busiest,
    quietest,
    peakHour: `${String(horarioPico).padStart(2, '0')}h`,
    peakHourShare: porcentagem(pedidosPico, total),
    lunchShare: porcentagem(almoco, total),
    dinnerShare: porcentagem(jantar, total),
    channels,
    mainChannelShare: channels[0]?.share ?? 0,
    returningCustomers: comRepeticao,
    totalCustomers: totalClientes,
    returningRate: porcentagem(comRepeticao, totalClientes),
    lowVolume: total < MINIMO_PARA_CONCLUSAO
  };
}
