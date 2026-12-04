export type ScoreCategory = 'marketing' | 'ticket' | 'sales' | 'loyalty' | 'traffic' | 'offer';
export type ScoreCategories = Record<ScoreCategory, number>;
export type UserRole = 'user' | 'traffic_client' | 'admin';
/** Planos do sistema (essential, crm, crm_ai) e o serviço de tráfego pago. Ver src/config/planos.ts. */
export type SubscriptionPlanId = 'essential' | 'crm' | 'crm_ai' | 'traffic_management' | 'meta_pixel';
export type SubscriptionStatus = 'pending' | 'active' | 'past_due' | 'cancelled' | 'expired';
export type AgentId = 'delivery_diagnostic' | 'leo' | 'bia' | 'nina' | 'max' | 'lia' | 'dante' | 'bruno';

export interface User {
  id: string;
  name: string;
  email: string;
  password?: string;
  businessId: string;
  createdAt: string;
  role?: UserRole;
  avatarUrl?: string;
  /** Conta nova que ainda não confirmou o e-mail: o cardápio não abre até lá. */
  emailPendingSince?: string;
  /** Calculado pelo servidor para o painel mostrar o aviso. */
  emailPending?: boolean;
  /** Última troca de senha: sessões abertas antes dela deixam de valer. */ passwordChangedAt?: string;
  /** Funcionário do estabelecimento (o dono não tem este campo). */ teamRole?: 'manager' | 'attendant' | 'kitchen';
  /** Conta criada pelo consultor com senha gerada: o painel sugere trocar até o cliente escolher a dele. */
  senhaProvisoria?: boolean;
  /** Funcionário da Delivery das Quebradas (atendente, dev frontend, dev backend): só usa o painel de administração. */
  staffRole?: import('../config/equipeInterna').StaffRole;
  /** Quem da equipe interna criou esta conta (loja cadastrada por um atendente, funcionário pelo administrador). */
  createdBy?: string;
  /** Quantas lojas o dono pode ter nesta conta (liberado pelo administrador; sem isso, 1). */
  storeLimit?: number;
  /**
   * Administrador promovido no painel por outro administrador (id de quem promoveu e quando). Não depende de
   * ADMIN_EMAILS: o servidor não tira o papel ao reiniciar. Sem estes campos, o administrador veio de ADMIN_EMAILS.
   */
  adminGrantedBy?: string;
  adminGrantedAt?: string;
}
export interface SessionUser extends User {
  token: string;
  /** Acesso de suporte: o administrador está dentro desta conta até `expiresAt`. */
  support?: { expiresAt: string };
}
export interface Subscription {
  id: string;
  userId: string;
  planId: SubscriptionPlanId;
  status: SubscriptionStatus;
  startedAt?: string;
  currentPeriodEndsAt?: string;
  cancelledAt?: string;
  /** Cartão com cobrança automática no Mercado Pago (mp-cartao:<id>). Sem ela, o plano foi pago por Pix ou ativado à mão. */
  externalReference?: string;
  /** O cliente cancelou a renovação: o plano vale até o fim do período pago. */
  renewalCancelled?: boolean;
  limits?: Partial<Record<AgentId, number>>;
  createdAt: string;
  updatedAt: string;
}
export interface AgentAccess {
  id: AgentId;
  name: string;
  description: string;
  access: 'free' | 'basic' | 'advanced' | 'future';
  available: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
  upgradeMessage?: string;
}
export interface AccessSummary {
  /** Assinaturas ativas agora (sem contar o teste grátis). */
  currentPlans: SubscriptionPlanId[];
  /** Plano do sistema em uso (o do teste grátis, se for o caso); null quando não há nenhum. */
  plan: 'essential' | 'crm' | 'crm_ai' | null;
  planStatus: SubscriptionStatus | 'none' | 'trial';
  trialEndsAt?: string;
  /** Data até quando o plano atual está pago. */
  planEndsAt?: string;
  /** Plano pago pela cobrança automática (cartão no Mercado Pago) e se a renovação foi cancelada. */
  planAutomatic?: boolean;
  renewalCancelled?: boolean;
  /** Plano escolhido aguardando a confirmação do pagamento. */
  pendingPlan?: 'essential' | 'crm' | 'crm_ai';
  /** Recursos liberados para esta conta. */
  features: ('operations' | 'crm' | 'ai' | 'pixel')[];
  /** Pixel da Meta comprado à parte (adicional do Essencial): se está pago e até quando. */
  pixelAddon?: { active: boolean; endsAt?: string };
  /** false quando esta instalação não cobra planos (tudo liberado, como no app local). */
  enforced: boolean;
  trafficStatus: SubscriptionStatus | 'none';
  isAdmin: boolean;
  periodStart: string;
  periodEnd: string;
  agents: AgentAccess[];
  /** Papel na equipe e o que pode fazer (ver src/config/equipe.ts). */
  teamRole: import('../config/equipe').TeamRole;
  permissions: import('../config/equipe').Permission[];
}
export interface Business {
  id: string;
  userId: string;
  name: string;
  segment: string;
  city: string;
  state: string;
  description: string;
  averageTicket: number;
  monthlyRevenue: number;
  monthlyOrders: number;
  monthlyAdsInvestment: number;
  mainSalesChannel: string;
  secondarySalesChannels: string[];
  instagram: string;
  whatsapp: string;
  /** WhatsApp da loja confirmado por código: a partir daí só muda com outro código. */
  whatsappVerifiedAt?: string;
  /** WhatsApp do responsável (só com código): recebe do Dante o resumo do dia e os cancelamentos. */
  ownerWhatsapp?: string;
  ownerWhatsappVerifiedAt?: string;
  ownerAlerts?: OwnerAlerts;
  website: string;
  goal: string;
  createdAt: string;
  updatedAt: string;
}
/** O que o Dante (gestor da Equipe de IA) manda no WhatsApp do responsável. */
export interface OwnerAlerts {
  /** Resumo do dia quando a loja fecha. */
  dailyReport: boolean;
  /** Pedido cancelado: motivo e valor, na hora. */
  cancellations: boolean;
}
/** WhatsApp da loja e do responsável, como a tela da Conta mostra. */
export interface StoreContacts {
  whatsapp: string;
  whatsappVerifiedAt?: string;
  ownerWhatsapp: string;
  ownerWhatsappVerifiedAt?: string;
  ownerAlerts: OwnerAlerts;
  /** Último resumo enviado pelo Dante e o último erro de envio, se houver. */
  lastReportAt?: string;
  lastError?: string;
}
export interface Product {
  id: string;
  businessId: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  active: boolean;
  salesVolume: number;
  createdAt: string;
}
export interface Customer {
  id: string;
  businessId: string;
  name: string;
  phone: string;
  totalOrders: number;
  totalSpent: number;
  averageTicket: number;
  lastOrderAt: string;
  createdAt: string;
  /** Etiquetas e anotações do CRM. */ tags?: string[];
  notes?: string;
}

/** Cliente como o CRM mostra: números, etapa no relacionamento e anotações. */
export interface CrmCustomer {
  id: string;
  name: string;
  phone: string;
  totalOrders: number;
  totalSpent: number;
  averageTicket: number;
  firstOrderAt: string;
  lastOrderAt: string;
  stage: import('../utils/crm').LifecycleStage;
  daysSinceLast: number | null;
  tags: string[];
  notes: string;
  /** Plataformas por onde o cliente já pediu (Instagram e Facebook só com o Pixel no plano). */
  channels: import('../utils/canalDeVenda').SalesChannel[];
}

export interface CrmCustomerOrder {
  id: string;
  orderNumber: number;
  createdAt: string;
  total: number;
  status: StorefrontOrderStatus;
  source: OrderSource;
  /** Plataforma da venda (Instagram, iFood, 99Food...). */
  channel: import('../utils/canalDeVenda').SalesChannel;
  /** Veio de um anúncio pago (link com a marcação do anúncio). */
  fromAd?: boolean;
  fulfillment: OrderFulfillment;
  items: string;
  couponCode?: string;
  review?: OrderReview;
}

export interface CrmCustomerProfile {
  customer: CrmCustomer;
  orders: CrmCustomerOrder[];
  /** Último endereço de entrega usado. */
  lastAddress: string;
  /** Saldo de cashback do cliente (pelo telefone). */
  cashback?: { balance: number; nextExpiry: { amount: number; expiresAt: string } | null };
}

/** Lead no funil de vendas: dos formulários da Meta, de uma conversa do WhatsApp ou cadastrado à mão. */
export interface CrmLead {
  /** "meta:<id>" para leads da Meta; id próprio para os demais. */
  id: string;
  source: 'meta' | 'whatsapp' | 'manual';
  name: string;
  phone: string;
  email: string;
  status: import('../utils/crm').LeadStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
  /** Pedido que transformou o lead em cliente (marcado sozinho como "Ganhou"). */
  wonOrderNumber?: number;
  /** Respostas do formulário da Meta. */
  details?: Record<string, string>;
}

/** Lead guardado pelo CRM (os da Meta continuam na coleção da integração). */
export interface StoredLead {
  id: string;
  businessId: string;
  source: 'whatsapp' | 'manual';
  name: string;
  phone: string;
  email: string;
  status: import('../utils/crm').LeadStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsappLeadSuggestion {
  phone: string;
  name: string;
  lastMessageAt: string;
  preview: string;
}
export interface Order {
  id: string;
  businessId: string;
  customerId: string;
  total: number;
  items: string[];
  channel: string;
  status: string;
  createdAt: string;
}

export interface MenuProduct {
  id: string;
  businessId: string;
  name: string;
  description: string;
  category: string;
  price: number;
  /** false = pausado: some do cardápio digital e do PDV. */
  available: boolean;
  /** Esgotado: continua aparecendo (apagado, com o selo "Esgotado"), mas não dá para pedir. */
  soldOut?: boolean;
  /** Só aparece nesses dias e horário (sem isso, sempre que a loja estiver aberta). */
  schedule?: MenuSchedule;
  image?: string;
  /** Complementos: tamanho, sabores, adicionais (ver src/utils/productOptions.ts). */
  optionGroups?: ProductOptionGroup[];
  /** Pizza: tamanhos, bordas, complementos e adicionais (ver src/utils/pizza.ts). */
  pizza?: ProductPizza;
  /** Promoção valendo agora (só no cardápio público, calculada pelo servidor). */
  discountPercent?: number;
  promotion?: { name: string; originalPrice: number; until: string };
}

/** Dias (0 = domingo) e horário em que um item ou categoria aparece. "18:00"–"02:00" passa da meia-noite. */
export interface MenuSchedule {
  days: number[];
  start: string;
  end: string;
}

/** Categoria do cardápio: a ordem da lista é a ordem no cardápio digital e no PDV. */
export interface MenuCategory {
  id: string;
  businessId: string;
  name: string;
  /** Pausada: a categoria inteira some do cardápio digital e do PDV. */
  paused?: boolean;
  schedule?: MenuSchedule;
  /** Onde a categoria aparece (sem isso, em todos). */
  channels?: { storefront: boolean; pdv: boolean };
  /** Categoria de pizza: os itens dela são cadastrados como pizza (tamanhos, bordas, complementos e adicionais). */
  pizza?: boolean;
}

/** Tamanho de uma pizza: nome (ex.: 35 cm), preço e quantos sabores cabem. */
export interface PizzaSizeOption {
  id: string;
  name: string;
  price: number;
  /** Quantos sabores o cliente pode escolher nesse tamanho (1 = só este sabor). */
  maxFlavors: number;
  soldOut?: boolean;
}
export interface PizzaChoice {
  id: string;
  name: string;
  price: number;
  soldOut?: boolean;
}
/** Bordas, complementos ou adicionais da pizza: mínimo (0 = opcional) e máximo de escolhas (borda: sempre 1). */
export interface PizzaChoiceList {
  min: number;
  max: number;
  items: PizzaChoice[];
}
/** Pizza: tamanhos com preço (pelo menos um) e as listas digitadas à mão. Os complementos saem daqui. */
export interface ProductPizza {
  sizes: PizzaSizeOption[];
  crusts?: PizzaChoiceList;
  complements?: PizzaChoiceList;
  extras?: PizzaChoiceList;
}

export interface ProductOption {
  id: string;
  name: string;
  price: number;
  available?: boolean;
}
export interface ProductOptionGroup {
  id: string;
  name: string;
  /** Mínimo e máximo de escolhas (mínimo 0 = opcional). Com `repeat`, conta as unidades (3x Bacon = 3). */
  min: number;
  max: number;
  /** Como as escolhas entram no preço: soma, a mais cara ou a média. */
  pricing: 'sum' | 'highest' | 'average';
  options: ProductOption[];
  /** Etapa em que o grupo aparece para o cliente (ex.: "Pizza 1", "Pizza 2", "Bebida"). */
  section?: string;
  /** Opções com quantidade (− / +): a mesma opção pode ser escolhida mais de uma vez. */
  repeat?: boolean;
  /** Com `repeat`: no máximo quantas unidades de cada opção (sem isso, até o máximo do grupo). */
  maxEach?: number;
  /** Faixa grátis (só na soma): as N escolhas mais baratas não são cobradas. */
  freeCount?: number;
  /** Depois da faixa grátis, cada escolha custa pelo menos isto (opções de R$ 0 passam a ser cobradas). */
  extraPrice?: number;
  /** Só aparece se, no grupo indicado, o cliente escolheu uma destas opções (ex.: "Quero combo"). */
  showIf?: { groupId: string; optionIds: string[] };
  /** Opções vindas da biblioteca de complementos: o servidor as copia daqui ao salvar o cardápio. */
  libraryId?: string;
  /** Coluna de preço da biblioteca usada aqui (ex.: "Grande"); sem ela, o preço único da opção. */
  librarySize?: string;
  /**
   * Sabores a mais de uma pizza: o sabor do próprio item já conta, com este preço. Na regra "a mais cara"
   * ou "a média", a conta inclui ele e o grupo soma só a diferença (pode ser negativa na média).
   */
  anchor?: number;
  /** Perguntar sempre: nada vem marcado, o cliente precisa responder (ex.: "Sem borda" ou uma borda). */
  ask?: boolean;
  /** Com quantidade 2 ou mais, a pergunta aparece para cada unidade (borda de cada pizza). */
  perUnit?: boolean;
}

/**
 * Biblioteca de complementos: uma lista cadastrada uma vez ("Sabores de pizza", "Bordas", "Complementos do açaí")
 * e usada em vários produtos. Pausar ou mudar o preço de uma opção aqui muda em todos os produtos que a usam.
 */
export interface OptionLibraryGroup {
  id: string;
  businessId?: string;
  name: string;
  /** Colunas de preço por tamanho (ex.: ["Broto", "Média", "Grande"]); vazio = um preço só. */
  sizes?: string[];
  options: OptionLibraryItem[];
}
export interface OptionLibraryItem {
  id: string;
  name: string;
  /** Preço único (ou de quem não escolheu coluna). */
  price: number;
  /** Preço por coluna de tamanho. */
  prices?: Record<string, number>;
  available?: boolean;
}
/** Complemento escolhido num item do pedido (com nome e preço da época do pedido). */
export interface OrderItemOption {
  groupId: string;
  group: string;
  optionId: string;
  name: string;
  price: number;
  /** Quantas vezes a opção foi escolhida (grupos com quantidade). Sem isso, 1. */
  quantity?: number;
}

export interface StoreAddress {
  cep: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  center: [number, number];
  geocodingPrecision?: 'house' | 'street' | 'manual';
}

export interface DeliveryZone {
  id: string;
  name: string;
  center: [number, number];
  radiusKm: number;
  fee: number;
  minimumOrder: number;
  active: boolean;
  color: string;
  points?: [number, number][];
  /** Quando o endereço cai em mais de uma região, vale a de maior prioridade (no empate, a menor). */
  priority?: number;
}

export interface StorefrontSettings {
  id: string;
  businessId: string;
  slug: string;
  /** Endereços que a loja já teve (o nome mudou): continuam abrindo o cardápio, que passa para o endereço atual. */
  previousSlugs?: string[];
  enabled: boolean;
  acceptingOrders: boolean;
  autoAcceptOrders?: boolean;
  /**
   * Número da comanda: "continuous" (padrão) usa o número do pedido; "daily" recomeça do 1 quando o caixa abre
   * (ou à meia-noite, sem caixa aberto).
   */
  ticketNumbering?: 'continuous' | 'daily';
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  defaultDeliveryFee: number;
  minimumOrder: number;
  estimatedDeliveryMinutes: number;
  estimatedPickupMinutes: number;
  /** Cashback: % do valor dos produtos que volta como crédito quando o pedido é concluído. */
  cashbackEnabled?: boolean;
  cashbackPercent?: number;
  /** Valor mínimo em produtos para o pedido gerar cashback. */
  cashbackMinimumOrder?: number;
  /** Dias até o crédito vencer. */
  cashbackValidityDays?: number;
  /** Horário de funcionamento: fora dele o cardápio digital fecha sozinho. */
  openingHours?: OpeningHours;
  /** Pix no cardápio: o cliente recebe o copia e cola com o valor do pedido. */
  pix?: StorePix;
  /** Formas de pagamento aceitas (cardápio e robô). Sem nada salvo, aceita Pix, cartão e dinheiro. */
  paymentMethods?: import('../utils/formasPagamento').StorePaymentMethods;
  /** Pedidos agendados no cardápio digital. */
  scheduling?: { enabled: boolean; minLeadMinutes: number; maxDays: number };
  /** Pedido na mesa pelo QR Code: o cardápio aberto com ?mesa=N pede só o nome. */
  tableOrdering?: { enabled: boolean; tables: number };
  /** Tempo de preparo do PDV (minutos), igual em todos os aparelhos da loja: o cronômetro de cada pedido sai dele. */
  prepTimes?: { counterMin: number; counterMax: number; deliveryMin: number; deliveryMax: number };
  /** Prazo calculado pela fila da cozinha e freio automático (src/utils/prazo.ts). */
  rush?: import('../utils/prazo').RushSettings;
  /** Pausa automática em andamento (cozinha cheia): a loja não aceita pedidos até `until`. */
  rushPause?: { until: string; startedAt: string; ifoodInterruptionId?: string };
  /** Aparência do cardápio digital (Configurações → Seu cardápio digital). */
  appearance?: StorefrontAppearance;
  /** Destaques no topo do cardápio: os mais pedidos (automático) ou os escolhidos pela loja, na ordem dela. */
  highlights?: { mode: 'auto' | 'manual'; productIds: string[]; title?: string };
  /** "Peça também": produtos sugeridos no carrinho, na ordem escolhida pela loja. */
  upsell?: { productIds: string[] };
  /** App Delivery das Quebradas: a loja aparece na vitrine (padrão: sim) e em qual categoria. */
  marketplace?: { listed: boolean; category?: import('../utils/marketplace').MarketplaceCategoryId };
  updatedAt: string;
}

/** Como o cardápio digital se apresenta ao cliente. Tudo opcional: sem nada, vale o padrão. */
export interface StorefrontAppearance {
  /** Logo da loja (data URL). Sem ele, o cardápio usa a foto de perfil da conta do dono. */
  logo?: string;
  /** Foto de capa no topo do cardápio (data URL, horizontal). */
  cover?: string;
  /** Título grande do topo (antigo; o topo da loja no app mostra o nome da loja). */
  headline?: string;
  /** Frase abaixo do título (padrão: a descrição da loja). */
  tagline?: string;
  /** Instagram da loja (só o nome de usuário, sem @): vira o ícone no topo do cardápio. */
  instagram?: string;
}

export interface StorePix {
  enabled: boolean;
  key: string;
  keyType: import('../utils/pix').PixKeyType;
  receiverName: string;
  city: string;
}

/** Turno de funcionamento ("18:00" às "02:00" passa da meia-noite). */
export interface OpeningShift {
  start: string;
  end: string;
}
export interface OpeningHours {
  enabled: boolean;
  /** Turnos de cada dia, de domingo (0) a sábado (6). Dia sem turno = fechado. */
  week: OpeningShift[][];
}

/** Pedido começado no cardápio digital: o cliente informou o WhatsApp mas pode não ter finalizado. */
export interface AbandonedCheckout {
  id: string;
  businessId: string;
  /** Identificador gerado no navegador do cliente: o mesmo checkout é atualizado, não duplicado. */
  checkoutId: string;
  customerName: string;
  customerPhone: string;
  items: { productId: string; name: string; quantity: number; unitPrice: number }[];
  subtotal: number;
  fulfillment: 'delivery' | 'pickup';
  status: 'open' | 'contacted' | 'converted' | 'dismissed';
  contactedAt?: string;
  convertedOrderNumber?: number;
  createdAt: string;
  updatedAt: string;
}

export interface StorefrontDelivery {
  id: string;
  businessId: string;
  address: StoreAddress | null;
  zones: DeliveryZone[];
  /** Raio geral (km) a partir da loja: fora das regiões, quem está nele paga a taxa padrão. 0 = só as regiões. */
  maxRadiusKm?: number;
  /** Taxa de quem está no raio geral, fora das regiões. */
  radiusFee?: number;
  updatedAt: string;
}

export type StorefrontOrderStatus = 'waiting' | 'preparing' | 'ready' | 'delivery' | 'finished' | 'cancelled';
export interface StorefrontOrderItem {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
  options?: OrderItemOption[];
  note?: string;
}
export interface StorefrontCustomerAddress {
  cep: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  latitude?: number;
  longitude?: number;
}
/** De onde o pedido entrou. Pedidos antigos, sem o campo, vieram do cardápio digital. */
export type OrderSource = 'site' | 'pdv' | 'whatsapp' | 'ifood';
export type OrderFulfillment = 'delivery' | 'pickup' | 'table';

/**
 * Pedido da loja, qualquer que seja a origem (cardápio digital, PDV ou WhatsApp).
 * Todos compartilham a mesma numeração por estabelecimento.
 */
/** Comanda automática: uma por pedido, consumida pelo app desktop ligado como computador de impressão. */
export interface PrintJob {
  id: string;
  businessId: string;
  orderId: string;
  orderNumber: number;
  /** Número da comanda (o que sai impresso e aparece no PDV), quando a loja numera por dia. */
  ticketNumber?: number;
  /** "sent": o Windows aceitou o trabalho. "skipped": o pedido foi cancelado ou já impresso à mão. */
  status: 'pending' | 'printing' | 'sent' | 'failed' | 'skipped';
  attempts: number;
  /** Sai com a marca REIMPRESSÃO: já saiu antes, ou pode ter saído (o computador sumiu no meio). */
  reprint: boolean;
  /** Comanda por setor: só os itens deste setor (Cozinha, Bar…). Sem isso, a comanda completa. */
  sectorId?: string;
  sectorName?: string;
  claimedBy?: string;
  claimedUntil?: number;
  nextAttemptAt?: number;
  error?: string;
  sentAt?: string;
  /** Impressão cancelada no painel enquanto esperava na fila (a reimpressão não sai). */
  cancelledAt?: string;
  createdAt: string;
}

export interface PrintSettings {
  id: string;
  businessId: string;
  enabled: boolean;
  /** De quais origens a comanda sai sozinha. */
  sources: OrderSource[];
  /** Logo da loja na comanda (data URL PNG/JPEG/WebP, até ~300 KB). */
  logo?: string;
  /** "single" (padrão): uma comanda com tudo. "sectors": uma via por setor, com os itens dele. */
  mode?: 'single' | 'sectors';
  sectors?: import('../utils/setoresImpressao').PrintSector[];
  /** No modo por setor, imprime também a comanda completa (para o caixa ou a entrega). */
  fullCopy?: boolean;
  updatedAt: string;
}

export interface StorefrontOrder {
  /** Pedido feito pela vitrine do app Delivery das Quebradas: entra no relatório de comissão. */
  marketplace?: boolean;
  /** Percentual de comissão da plataforma na hora do pedido (só pedidos do app): mudar a regra não muda o histórico. */
  commissionPercent?: number;
  /** Quantos pedidos o cliente (pelo telefone) já fez na loja, contando este: 1 é o primeiro. Sai na comanda. */
  customerOrderCount?: number;
  /** Campanha de frete aplicada: o desconto e quanto cabe ao DDQ e à loja (centavos). */
  campanhaFrete?: { id: string; nome: string; descontoCentavos: number; ddqCentavos: number; lojaCentavos: number };
  /** Gorjeta do cliente (R$), já somada no total: vai para o entregador da rede. */
  gorjeta?: number;
  /** Data do pedido mais antigo do cliente na loja (pelo telefone), antes deste. Mostra "cliente desde". */
  customerSince?: string;
  id: string;
  publicToken: string;
  businessId: string;
  orderNumber: number;
  source?: OrderSource;
  /** Identificador na origem (id da mensagem do WhatsApp): evita registrar o mesmo pedido duas vezes. */
  externalId?: string;
  /** Cardápio digital: o cliente chegou pelo Instagram ou Facebook (só gravado com o Pixel no plano). */
  socialOrigin?: import('../utils/canalDeVenda').SocialNetwork;
  /** E chegou por um anúncio pago. */
  socialAd?: boolean;
  customerName: string;
  customerPhone: string;
  fulfillment: OrderFulfillment;
  tableNumber?: number;
  address?: StorefrontCustomerAddress;
  /** Endereço em texto livre, quando não há endereço estruturado (pedidos do WhatsApp). */
  addressText?: string;
  /** Forma de pagamento como o atendente registrou (ex.: "Cartão na entrega"). */
  paymentLabel?: string;
  /** Valor ainda não confirmado com o cliente. */
  totalPending?: boolean;
  /** Pedido gravado, mas ainda faltam etapas seguintes (cliente, estoque, cobrança, avisos): o servidor conclui depois. */
  effectsPending?: boolean;
  /** Pix automático ainda não pago: o pedido não vai para a cozinha até o pagamento ser confirmado. */
  awaitingPayment?: boolean;
  /** Primeira vez que a comanda saiu (automática ou pelo botão): as próximas são reimpressão. */
  printedAt?: string;
  /** Saiu da coluna de finalizados pelo botão "Limpar" (continua no histórico, CRM e relatórios). */
  boardClearedAt?: string;
  /** Número da comanda quando a loja recomeça a numeração todo dia (o orderNumber continua único). */
  ticketNumber?: number;
  /** Momento em que o pedido foi aceito e entrou em preparo. */
  acceptedAt?: string;
  /** Cada mudança de etapa com a hora (linha do tempo do pedido e tempo de preparo sugerido). */
  statusHistory?: import('../utils/linhaDoTempo').StatusStep[];
  zoneId?: string;
  items: StorefrontOrderItem[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  payment: 'pix' | 'cash' | 'card';
  changeFor?: number;
  note?: string;
  status: StorefrontOrderStatus;
  /** Cupom usado no cardápio digital e o desconto que ele deu (já descontado do total). */
  couponCode?: string;
  discount?: number;
  /** Tipo do cupom usado: o de entrega grátis desconta a taxa, não os produtos. */
  discountKind?: CouponKind;
  /**
   * Quem entrega: "own" = motoboy da própria loja; "network" = entregador da rede do Delivery das Quebradas (fase 3).
   * Os três valores da entrega ficam separados: o frete (`deliveryFee`, pago pelo cliente), o repasse ao entregador
   * (`courierPayout`) e a margem da plataforma (`platformMargin`). Pedidos antigos não têm esses campos.
   */
  deliveryMode?: 'own' | 'network';
  /** Repasse ao entregador, congelado quando ele é escolhido (mudar o cadastro depois não muda pedidos antigos). */
  courierPayout?: number;
  /** O que fica com a plataforma nesta entrega (0 na entrega própria). */
  platformMargin?: number;
  /** Entregador escolhido no PDV; o nome fica gravado para o histórico mesmo se o cadastro mudar. */
  courierId?: string;
  courierName?: string;
  /** WhatsApp do entregador na hora da escolha: vai nos avisos para o cliente falar com ele. */
  courierPhone?: string;
  courierAssignedAt?: string;
  /**
   * Entrega da rede com o cliente ausente: o entregador esteve no endereço, esperou 10 minutos e tirou a foto. O
   * pedido volta para a loja; o cliente vê a foto no acompanhamento e pode contestar com um atendente.
   */
  clienteAusente?: {
    chegouEm?: string;
    esperouDesde: string;
    fotoEm: string;
    /** "recusou": o cliente atendeu e não quis o pedido (sem a espera de 10 minutos). */
    tipo?: 'recusou';
  };
  /** Entrega pela rede paga pelo app: código de 4 dígitos que o cliente vê no acompanhamento e diz ao entregador. */
  deliveryCode?: string;
  /** Avaliação deixada pelo cliente na página de acompanhamento. */
  review?: OrderReview;
  /** O cliente marcou "quero receber ofertas no WhatsApp" neste pedido (consentimento para as automações de oferta). */
  marketingOptIn?: boolean;
  /** Cashback usado para pagar parte deste pedido (já descontado do total). */
  cashbackUsed?: number;
  /** Cashback ganho quando o pedido foi concluído, e até quando vale. */
  cashbackEarned?: number;
  cashbackEarnedAt?: string;
  cashbackExpiresAt?: string;
  /** Checkout do cardápio digital que virou este pedido (recuperador de vendas). */
  checkoutId?: string;
  /** Cancelamento: motivo, mensagem enviada ao cliente e quando. */
  cancelReason?: import('../utils/cancelamento').CancelReasonId;
  cancelMessage?: string;
  cancelledAt?: string;
  /** Se o cliente foi avisado pelo WhatsApp automático. */
  cancelNotifiedAt?: string;
  /** Pix: o cliente avisou que pagou / a loja confirmou o recebimento. */
  pixClaimedAt?: string;
  paidAt?: string;
  /** Pedido feito com o Pix online da loja ativo (o cliente recebe o QR Code). */
  pixOnline?: boolean;
  /** Pagamento pelo gateway da loja (Pix automático ou maquininha): situação para o PDV e o cliente. */
  onlinePayment?: OrderOnlinePayment;
  /** Pedido agendado: quando o cliente quer receber ou retirar. */
  scheduledFor?: string;
  /** Entregue pelo entregador (pelo link dele). */
  deliveredAt?: string;
  /** Pedido que veio do iFood (server/services/ifood): código de exibição e sincronização das etapas. */
  ifood?: IfoodOrderInfo;
  createdAt: string;
  updatedAt: string;
}

/** Situação de um pedido do iFood: o que já foi avisado ao iFood e os alertas para a equipe. */
export interface IfoodOrderInfo {
  orderId: string;
  merchantId: string;
  /** Código curto que o iFood mostra ao cliente e ao entregador (ex.: "4821"). */
  displayId: string;
  orderType: 'DELIVERY' | 'TAKEOUT' | 'DINE_IN' | 'INDOOR' | string;
  /** Quem entrega: o iFood (entregador parceiro) ou a própria loja. */
  deliveredBy?: 'IFOOD' | 'MERCHANT' | string;
  /** Pago online pelo iFood (nada a cobrar na entrega). */
  prepaid: boolean;
  /** Telefone do iFood (0800) e o localizador que o cliente informa. */
  phone?: string;
  phoneLocalizer?: string;
  /** Código que o entregador do iFood informa para retirar o pedido. */
  pickupCode?: string;
  /** Taxas adicionais cobradas pelo iFood (ex.: pedido mínimo), já incluídas no total. */
  additionalFees?: number;
  /** Última situação informada pelo iFood (PLACED, CONFIRMED, DISPATCHED, CONCLUDED, CANCELLED…). */
  status?: string;
  confirmedAt?: string;
  preparationStartedAt?: string;
  readyAt?: string;
  dispatchedAt?: string;
  /** Pedido de cancelamento enviado pela loja e a etapa em que o pedido estava (para voltar se o iFood recusar). */
  cancelRequestedAt?: string;
  cancelPreviousStatus?: StorefrontOrderStatus;
  cancellationCode?: string;
  /** Cancelado pelo iFood ou pelo cliente no app do iFood. */
  cancelledByIfood?: boolean;
  /** Cliente pediu cancelamento ou reembolso pelo app (plataforma de negociação do iFood). */
  dispute?: {
    id: string;
    action?: string;
    message?: string;
    expiresAt?: string;
    timeoutAction?: string;
    createdAt: string;
  };
  /** Aviso para a equipe (ex.: "O iFood cancelou o pedido") e falha da última sincronização. */
  notice?: string;
  syncError?: string;
  syncErrorAt?: string;
}

/** Vínculo da loja com o iFood, como o painel vê (sem tokens). */
export interface IfoodIntegrationStatus {
  /** O servidor tem as credenciais do aplicativo (IFOOD_CLIENT_ID e IFOOD_CLIENT_SECRET). */
  serverReady: boolean;
  pollingEnabled: boolean;
  status: 'disconnected' | 'pending_code' | 'choose_merchant' | 'waiting_permission' | 'connected' | 'reauth';
  merchantId?: string;
  merchantName?: string;
  merchants?: { id: string; name: string }[];
  userCode?: string;
  verificationUrl?: string;
  verificationUrlComplete?: string;
  userCodeExpiresAt?: string;
  linkedAt?: string;
  lastPollAt?: string;
  lastPollOk?: boolean;
  lastEventAt?: string;
  lastError?: string;
  ordersImported: number;
  autoAccept: boolean;
  /** true: o pedido do iFood vira comanda no PDV (IFOOD_COMANDA=1). false (padrão): só soma no CRM. */
  ticketMode: boolean;
}

export interface OrderReview {
  rating: number;
  comment?: string;
  /** Nota do cliente ao entregador da rede (1 a 5), quando a entrega foi pela rede. */
  entregador?: number;
  createdAt: string;
}

/** Gateways que a loja pode conectar para receber dos clientes (cada loja usa a própria conta). */
export type OnlinePaymentProvider = 'mercadopago';
export type OnlinePaymentStatus =
  | 'creating'
  | 'pending'
  | 'paid'
  | 'expired'
  | 'cancelled'
  | 'failed'
  | 'refund_pending'
  | 'refunded';
/** Resumo do pagamento online gravado no pedido (o detalhe fica em server/services/payments). */
export interface OrderOnlinePayment {
  provider: OnlinePaymentProvider;
  /** Pix automático (QR dinâmico) ou cobrança na maquininha (Mercado Pago Point). */
  kind: 'pix' | 'point';
  status: OnlinePaymentStatus;
  /** Valor cobrado, em reais (o servidor trabalha em centavos). */
  amount: number;
  expiresAt?: string;
  paidAt?: string;
  refundedAt?: string;
  /** Maquininha: crédito ou débito. */
  method?: 'credit_card' | 'debit_card';
  message?: string;
}

export type CouponKind = 'percent' | 'fixed' | 'free_delivery';

/** Cupom de desconto do cardápio digital. */
export interface Coupon {
  id: string;
  businessId: string;
  /** Sempre em maiúsculas, sem espaços. */
  code: string;
  kind: CouponKind;
  /** Percentual (1–100) ou valor em reais; ignorado em entrega grátis. */
  value: number;
  minimumOrder: number;
  /** Limite de usos no total; sem limite quando ausente. */
  maxUses?: number;
  onePerCustomer: boolean;
  /** Só vale na primeira compra do cliente na loja (pelo WhatsApp do pedido). */
  firstOrderOnly?: boolean;
  active: boolean;
  /** Último dia válido (AAAA-MM-DD), inclusive. */
  expiresOn?: string;
  createdAt: string;
  updatedAt: string;
}

export type CourierVehicle = 'moto' | 'bike' | 'carro' | 'outro';

export interface Courier {
  id: string;
  businessId: string;
  name: string;
  phone: string;
  vehicle: CourierVehicle;
  /** Quanto a loja paga ao entregador por entrega (para o relatório). */
  paymentPerDelivery: number;
  active: boolean;
  /** Código do link pessoal do entregador (/entregador/código). */
  accessToken?: string;
  /** Dia (AAAA-MM-DD, Brasília) em que o entregador está de folga: some da escolha do pedido só nesse dia. */
  dayOff?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicStorefront {
  business: Pick<Business, 'name' | 'description' | 'city' | 'state' | 'whatsapp' | 'instagram'> & {
    /** Logo do cardápio ou, sem ele, a foto de perfil do dono. */
    logo?: string;
  };
  settings: StorefrontSettings;
  /** Pixel da Meta da loja: o cardápio carrega o Pixel e marca as visitas, os itens e as compras. */
  metaPixelId?: string;
  products: MenuProduct[];
  /** Há cupom ativo: o checkout mostra o campo de cupom. */
  couponsAvailable?: boolean;
  /** Cupom de primeira compra ativo: o cardápio sugere ao cliente novo. */
  welcomeCoupon?: { code: string; description: string };
  /** Situação pelo horário de funcionamento (só quando ele está ligado). */
  opening?: { open: boolean; text: string };
  /** A loja pode receber pedidos agendados agora (não está pausada), mesmo fora do horário. */
  orderable?: boolean;
  /** Pausa automática por cozinha cheia: a loja volta a aceitar pedidos neste horário. */
  busyUntil?: string;
  /** Pix automático (gateway da loja): o QR com o valor do pedido, que confirma o pagamento sozinho. */
  pixAutomatic?: { provider: OnlinePaymentProvider };
  /** Gorjeta ligada na Central: valores sugeridos (centavos). Vai 100% para o entregador. */
  gorjeta?: { opcoesCentavos: number[] };
  /** Campanha de frete que vale agora para esta loja (o desconto já vem na cotação da entrega). */
  campanhaFrete?: { nome: string; tipo: 'gratis' | 'desconto'; descontoCentavos?: number };
  /** Destaques do topo, já resolvidos (ids na ordem) e o título da faixa. */
  highlights?: { title: string; productIds: string[] };
  /** "Peça também" do carrinho (ids na ordem da loja). */
  upsellIds?: string[];
}

/** Cupom como o cliente vê no checkout (sem limites nem contagem de uso). */
export type PublicCoupon = Pick<Coupon, 'code' | 'kind' | 'value' | 'minimumOrder'> & { description: string };

export interface Recommendation {
  title: string;
  description: string;
  category: ScoreCategory;
}

/** Aviso sobre dado informado que não bate com o resto — ver coherence.ts. */
export interface CoherenceIssue {
  field?: string;
  severity: 'atencao' | 'erro';
  message: string;
  suggestion?: string;
}

export interface WeekdayShare {
  weekday: number;
  label: string;
  short: string;
  orders: number;
  share: number;
  index: number;
}
export interface ChannelShare {
  channel: string;
  orders: number;
  share: number;
}

/** Padrões extraídos dos pedidos reais — ver orders.ts. */
export interface OrdersInsights {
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
  peakHour: string;
  peakHourShare: number;
  lunchShare: number;
  dinnerShare: number;
  channels: ChannelShare[];
  mainChannelShare: number;
  returningCustomers: number;
  totalCustomers: number;
  returningRate: number;
  lowVolume: boolean;
}

export interface Diagnostic {
  id: string;
  businessId: string;
  score: number;
  categories: ScoreCategories;
  mainProblem: ScoreCategory;
  secondaryProblems: ScoreCategory[];
  recommendations: Recommendation[];
  /** Problemas de coerência entre os dados informados. */
  issues: CoherenceIssue[];
  /** Padrões dos pedidos; null quando não há pedido suficiente. */
  orders: OrdersInsights | null;
  createdAt: string;
}

export interface DashboardData {
  user: User;
  business: Business;
  diagnostic: Diagnostic;
  access: AccessSummary;
}
export interface OrderImportIssue {
  line: number;
  message: string;
}
export interface OrderImportResult {
  imported: number;
  skipped: number;
  issues: OrderImportIssue[];
  diagnostic: Diagnostic;
}
export interface SalesPeriodMetrics {
  from: string;
  to: string;
  revenue: number;
  orders: number;
  averageTicket: number;
}
export interface SalesPeriodSummary {
  current: SalesPeriodMetrics;
  previous: SalesPeriodMetrics;
}

/** Conexão pelo jeito do WhatsApp Web (QR Code ou número), como o servidor informa à tela. */
export interface WhatsAppWebState {
  status: 'desconectado' | 'iniciando' | 'qr' | 'codigo' | 'conectado' | 'reconectando' | 'expirado' | 'erro';
  metodo?: 'qr' | 'numero';
  qr?: string;
  codigo?: string;
  telefone?: string;
  nome?: string;
  mensagem?: string;
  atualizadoEm: string;
}

export interface WhatsAppStatus {
  configured: boolean;
  /** Qual conexão a loja usa: 'meta' (oficial) ou 'web' (QR Code ou número). */
  provider?: 'meta' | 'web';
  web?: WhatsAppWebState;
  /** A conexão pelo QR Code ou pelo número caiu sem a loja pedir: o painel mostra a faixa até reconectar. */
  queda?: { motivo: 'celular' | 'outro-lugar' | 'sem-conexao'; desde: string };
  signupReady?: boolean;
  missing: string[];
  phoneNumberId?: string;
  businessAccountId?: string;
  displayPhoneNumber?: string;
  verifiedName?: string;
}

export interface WhatsAppMessage {
  id: string;
  businessId: string;
  providerId: string;
  direction: 'incoming' | 'outgoing';
  from: string;
  to: string;
  contactName?: string;
  text: string;
  status: 'received' | 'sent' | 'delivered' | 'read' | 'failed';
  createdAt: string;
  /** Resposta do atendente de IA. */
  bot?: boolean;
  /** A IA passou a conversa para a equipe. */
  handoff?: boolean;
  /** Tipo da mensagem recebida; `text` é sempre o que aparece no painel. Sem tipo: texto (mensagens antigas). */
  kind?: 'text' | 'button' | 'location' | 'audio' | 'media';
  /** Botão ou item de lista escolhido pelo cliente. */
  replyId?: string;
  location?: { latitude: number; longitude: number };
  /** Identificador do arquivo na Meta (áudio, imagem…). */
  mediaId?: string;
  /**
   * Áudio passado para texto: `done` (o `text` passa a ser o que o cliente falou) ou `failed` (não deu para
   * entender ou baixar; o `text` continua "Áudio enviado pelo cliente").
   */
  transcription?: 'done' | 'failed';
}

export interface MetaIntegrationStatus {
  configured: boolean;
  serverReady: boolean;
  missing: string[];
  pixelId?: string;
  pixelName?: string;
  pageId?: string;
  pageName?: string;
  leadWebhookActive: boolean;
  /** Há token da Conversions API: os eventos também saem pelo servidor. */
  capiReady: boolean;
  /** Final do token salvo (••••abcd), para a loja saber qual está valendo. */
  capiTokenHint?: string;
  /** Código de teste do Gerenciador de Eventos em uso. */
  testEventCode?: string;
  eventsSent: number;
  lastEventAt?: string;
  lastEventName?: string;
  /** Último erro da Meta, quando é mais novo que o último envio aceito. */
  lastEventError?: string;
  lastEventErrorAt?: string;
  leadsReceived: number;
  lastLeadAt?: string;
  webhookPath: string;
  webhookUrl?: string;
}

export interface MetaLead {
  id: string;
  businessId: string;
  providerId: string;
  pageId: string;
  formId?: string;
  adId?: string;
  fields: Record<string, string>;
  status: 'new' | 'contacted' | 'qualified' | 'won' | 'lost';
  createdAt: string;
  receivedAt: string;
}
