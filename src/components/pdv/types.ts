import type {
  IfoodOrderInfo,
  OrderItemOption,
  OrderOnlinePayment,
  StorefrontCustomerAddress,
  StorefrontOrderItem
} from '../../types';
import type { CancelReasonId } from '../../utils/cancelamento';
import type { StatusStep } from '../../utils/linhaDoTempo';

export type OrderStage = 'waiting' | 'preparing' | 'ready' | 'delivery' | 'finished';
export type PdvView = 'board' | 'new-order' | 'order-detail';
export type PdvFulfillment = 'delivery' | 'pickup' | 'table';

/** Pedido como o quadro do PDV o exibe (derivado do pedido do servidor). */
export type PdvOrder = {
  /** Número do pedido, igual para todas as origens. */
  id: number;
  customer: string;
  customerOrders: number;
  /** Desde quando o cliente pede na loja (ISO do pedido mais antigo dele). */
  customerSince?: string;
  phone: string;
  address: string;
  items: string[];
  total: string;
  payment: string;
  time: string;
  stage: OrderStage;
  tableNumber?: number;
  source?: 'PDV' | 'WhatsApp' | 'Site' | 'iFood';
  subtotal?: number;
  deliveryFee?: number;
  fulfillment?: PdvFulfillment;
  preparingStartedAt?: number;
  prepDeadlineAt?: number;
  complement?: string;
  note?: string;
  /** Id do pedido no servidor (diferente do número exibido). */
  storefrontOrderId?: string;
  /** Lançado sem conexão: guardado neste computador, aguardando envio (src/services/offlineOrders.ts). */
  offline?: boolean;
  deliveryAddress?: StorefrontCustomerAddress;
  /** Quando o pedido foi feito (ISO), para a comanda. */
  createdAt?: string;
  /** A comanda já saiu: a próxima impressão é reimpressão. */
  printedAt?: string;
  /** Limpo da coluna de finalizados (continua no histórico, CRM e relatórios). */
  boardClearedAt?: string;
  /** Número da comanda quando a numeração recomeça todo dia (o id continua sendo o número do pedido). */
  ticketNumber?: number;
  lineItems?: StorefrontOrderItem[];
  totalPending?: boolean;
  /** Desconto do cupom do cardápio digital, já abatido do total. */
  discount?: number;
  couponCode?: string;
  /** Saldo de cashback usado pelo cliente, já abatido do total. */
  cashbackUsed?: number;
  /** Pedido cancelado (fica na coluna de finalizados, marcado). */
  cancelled?: boolean;
  cancelReason?: CancelReasonId;
  cancelMessage?: string;
  cancelNotifiedAt?: string;
  /** Pix do cardápio: aguardando, cliente avisou que pagou, ou pago (confirmado pela loja). */
  pixStatus?: 'pending' | 'claimed' | 'paid';
  /** Forma de pagamento do pedido no servidor (o rótulo exibido fica em `payment`). */
  paymentMethod?: 'pix' | 'cash' | 'card';
  /** Dinheiro: o cliente paga com esta nota (para calcular o troco na comanda). */
  changeFor?: number;
  /** Quando o pagamento foi confirmado (pela loja, pelo gateway ou pela maquininha). */
  paidAt?: string;
  /** Pagamento pelo gateway da loja (Pix automático ou maquininha): aguardando, pago, expirado, estornado… */
  onlinePayment?: OrderOnlinePayment;
  /** Pedido agendado: quando entregar/retirar (ISO). */
  scheduledFor?: string;
  courierId?: string;
  courierName?: string;
  /** Pedido do iFood: código de exibição, avisos e solicitação do cliente. */
  ifood?: IfoodOrderInfo;
  /** Horas de cada etapa (linha do tempo do detalhe e termômetro da operação). */
  statusHistory?: StatusStep[];
  acceptedAt?: string;
  deliveredAt?: string;
  cancelledAt?: string;
};

export type PrepTimes = { counterMin: number; counterMax: number; deliveryMin: number; deliveryMax: number };

/**
 * Item que não é um simples "produto x quantidade": produto com complementos (preço por
 * unidade + escolhas) ou item preservado de um pedido editado (preço total, quantidade 1).
 */
export type DraftExtraItem = {
  id: string;
  name: string;
  price: number;
  productId?: string;
  quantity?: number;
  options?: OrderItemOption[];
  note?: string;
};

/** Tudo o que o formulário de novo pedido guarda; também serve de rascunho e de ponto de partida da edição. */
export type PdvDraft = {
  cart: Record<string, number>;
  extraItems: DraftExtraItem[];
  customer: string;
  phone: string;
  address: string;
  addressNumber: string;
  cep: string;
  neighborhood: string;
  city: string;
  state: string;
  complement: string;
  fulfillment: PdvFulfillment;
  selectedTable: number | null;
  payment: string;
  note: string;
  deliveryFee: number | null;
  deliveryFeedback: string;
  savedAt: string;
};

export const DEFAULT_PREP_TIMES: PrepTimes = { counterMin: 20, counterMax: 40, deliveryMin: 30, deliveryMax: 90 };
