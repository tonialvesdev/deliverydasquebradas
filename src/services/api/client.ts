import type { PainelOperacional } from '../../utils/painelOperacional';
import type { ConversaChat, MensagemChat } from '../../utils/chatPedido';
import type {
  MarketplaceBanner,
  MarketplaceCategoryId,
  MarketplaceConfig,
  MarketplaceDish,
  MarketplaceStore
} from '../../utils/marketplace';
import type { AutoReplySettings } from '../../utils/respostasAutomaticas';
import type {
  AccessSummary,
  Business,
  Coupon,
  Courier,
  CrmCustomer,
  CrmCustomerProfile,
  CrmLead,
  DashboardData,
  WhatsappLeadSuggestion,
  PublicCoupon,
  Diagnostic,
  MenuCategory,
  MenuProduct,
  MetaIntegrationStatus,
  MetaLead,
  OrderFulfillment,
  OrderImportResult,
  PublicStorefront,
  SalesPeriodSummary,
  StorefrontCustomerAddress,
  StorefrontDelivery,
  StorefrontOrder,
  StorefrontOrderStatus,
  StorefrontSettings,
  Subscription,
  SubscriptionPlanId,
  SubscriptionStatus,
  SessionUser,
  User,
  WhatsAppMessage,
  WhatsAppStatus
} from '../../types';
import {
  authHeaders,
  clearStoredSession,
  getActiveStore,
  getStoredSession,
  getStoredToken,
  leaveSupportSession,
  markSessionExpired
} from '../session/store';
import { readOfflineResponse, saveOfflineResponse } from './offlineCache';
import { offlineDenied, offlineVerdict } from '../offlineLicense';
import type { AbandonedCheckout, OrderSource, PrintJob } from '../../types';
import type { CancelReasonId } from '../../utils/cancelamento';
import type { CustomerHistory } from '../../utils/clienteFrequente';
import type { CashSession, CashSummary } from '../../utils/caixa';
import type { Campaign, CampaignResults } from '../../utils/campanhas';
import type { Promotion, PromotionInput } from '../../utils/promocoes';
import type { LifecycleStage } from '../../utils/crm';
import type { AutomationKind, AutomationSettings } from '../../utils/automacoes';
import type { AgentId, OptionLibraryGroup, OwnerAlerts, StoreContacts } from '../../types';
import type { SoftwarePlanId } from '../../config/planos';
import type { LiveEstimate, RushSettings } from '../../utils/prazo';

/** Um envio das automações, como o painel mostra. */
export type AutomationSendRow = {
  id: string;
  kind: AutomationKind;
  name: string;
  status: 'sending' | 'sent' | 'failed' | 'skipped';
  mode?: 'text' | 'template' | 'email';
  error?: string;
  couponCode?: string;
  at: string;
  convertedOrderNumber?: number;
  revenue?: number;
};
export type AutomationsResponse = {
  settings: AutomationSettings;
  stats: Record<AutomationKind, { sent: number; failed: number; skipped: number; orders: number; revenue: number }>;
  recent: AutomationSendRow[];
  whatsappConnected: boolean;
  emailConfigured: boolean;
};
import type { CashbackBalance, CashbackConfig } from '../../utils/cashback';
import type { ParsedMenu } from '../../utils/importarCardapio';
import type { CmvReport, Ingredient, Recipe, RecipeLine, StockMovement } from '../../utils/estoque';
import type { ActivityRecord } from '../../utils/atividades';
import type { NoticeSettings, NoticeStep } from '../../utils/avisos';
import type { OnlinePaymentProvider, OnlinePaymentStatus } from '../../types';
import type { IfoodIntegrationStatus } from '../../types';

/** Cupom de desconto dos planos (criado no admin). */
export type AdminPlanCoupon = {
  id: string;
  code: string;
  percentOff: number;
  plans: ('essential' | 'crm' | 'crm_ai' | 'meta_pixel')[];
  firstPaymentOnly: boolean;
  maxUses?: number;
  uses: number;
  expiresOn?: string;
  active: boolean;
  createdAt: string;
};

/** Motivo de cancelamento aceito pelo iFood para um pedido (fallback: lista comum, sem consultar o iFood). */
export type IfoodCancellationReasonView = { cancelCodeId: string; description: string };

/** Erro de API com o status HTTP, para o chamador decidir o que fazer (401, 404, 400...). */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** Chamada de um entregador da rede, como o gestor de pedidos vê. */
export type ChamadaDaRede = {
  situacao: 'nenhuma' | 'procurando' | 'aceita' | 'sem_entregador' | 'cancelada' | 'entregue';
  tentativas?: number;
  expiraEm?: string;
  entregador?: { nome: string; etapa: string };
  repasse?: number;
  motivo?: string;
  disponiveis?: number;
  /** Nota que a loja deu ao entregador (depois da entrega). */
  notaDaLoja?: number;
};

async function request<T>(url: string, options?: RequestInit, handlesSessionExpiration = true): Promise<T> {
  const token = getStoredToken();
  // Leituras do painel guardam a última resposta boa: sem conexão, a tela abre com ela (ver offlineCache.ts).
  // A licença do uso sem internet nunca sai de uma cópia: ela precisa vir do servidor agora.
  const offlineUser =
    (options?.method ?? 'GET').toUpperCase() === 'GET' &&
    handlesSessionExpiration &&
    token &&
    !url.includes('/offline-license')
      ? (getStoredSession()?.id ?? '')
      : '';
  // Cada loja da conta tem a sua cópia guardada.
  const activeStore = getActiveStore();
  const cacheUrl = activeStore ? `${url}#loja=${activeStore}` : url;
  const offlineFallback = async () => {
    const cached = offlineUser ? await readOfflineResponse<T>(offlineUser, cacheUrl) : undefined;
    if (cached !== undefined) {
      // Cópia guardada só vale com a licença em dia: sem ela (prazo sem internet passou, plano vencido, conta
      // bloqueada, relógio voltado), a tela pede conexão em vez de abrir dados antigos.
      const verdict = await offlineVerdict(offlineUser);
      if (!verdict.ok) throw new ApiError(offlineDenied(verdict.reason), 0);
      return cached;
    }
    throw new ApiError('Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.', 0);
  };
  let response: Response;

  try {
    response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(token),
        ...options?.headers
      }
    });
  } catch {
    return offlineFallback();
  }

  const body = (await response.json().catch(() => null)) as { message?: string } | null;

  // 502/503/504 sem mensagem nossa vêm do proxy (Nginx, Cloudflare), com o servidor fora do ar: é falta de conexão.
  // Com mensagem, quem respondeu foi o servidor, contando que um serviço externo falhou: a pessoa precisa ler o motivo.
  if ((response.status === 502 || response.status === 503 || response.status === 504) && !body?.message) {
    return offlineFallback();
  }

  // Sessão inválida (servidor reiniciou, token expirado): limpa o estado local
  // uma única vez para que a aplicação redirecione em vez de travar numa tela sem saída.
  if (response.status === 401 && handlesSessionExpiration) {
    // Acesso de suporte acabou (2 horas): volta para a conta do administrador em vez de sair.
    if (getStoredSession()?.support && leaveSupportSession())
      throw new ApiError('O acesso de suporte terminou. Você voltou para a sua conta.', 401);
    clearStoredSession();
    markSessionExpired();
    throw new ApiError('Sua sessão expirou. Entre novamente.', 401);
  }

  if (!response.ok) {
    throw new ApiError(body?.message || 'Não foi possível concluir a solicitação.', response.status);
  }

  if (offlineUser) void saveOfflineResponse(offlineUser, cacheUrl, body);
  return body as T;
}

type AuthResponse = { user: User; business?: Business; token: string };

/** Funcionário da equipe interna (ou administrador), como o painel de administração mostra. */
export type StaffMember = {
  id: string;
  name: string;
  email: string;
  role?: 'admin' | import('../../config/equipeInterna').StaffRole;
  /** Função na equipe interna (volta a valer se deixar de ser administrador). */
  staffRole?: import('../../config/equipeInterna').StaffRole;
  /** Administrador principal (configuração do servidor) ou promovido no painel. */
  adminSource?: 'server' | 'panel';
  adminGrantedAt?: string;
  /** E-mail de quem promoveu. */
  adminGrantedBy?: string;
  createdAt: string;
  senhaProvisoria: boolean;
};

/** Painel "Assinaturas" do administrador (ver server/services/assinaturasAdmin.ts). */
export type AdminCategoryId = import('../../config/planos').SoftwarePlanId | 'meta_pixel' | 'traffic_management';
export type AdminSubscriptionAccount = {
  id: string;
  name: string;
  email: string;
  businessName: string;
  createdAt: string;
  /** active: plano pago pelo sistema; manual: ligado à mão no painel, sem pagamento pelo sistema. */
  situation: 'active' | 'manual' | 'trial' | 'inactive';
  reason?: 'trial_ended' | 'expired' | 'cancelled' | 'past_due' | 'pending';
  planId: import('../../config/planos').SoftwarePlanId | null;
  endsAt?: string;
  trialEndsAt?: string;
  pixel: boolean;
  traffic: boolean;
  monthlyBrl: number;
  billing?: 'card' | 'card_cancelled' | 'manual';
  /** WhatsApp do responsável (ou da loja), só dígitos com 55. */
  phone?: string;
  /** Último pedido da loja. */
  lastOrderAt?: string;
  /** Implantação: o que a loja já configurou para vender. */
  setup?: { menu: boolean; whatsapp: boolean; delivery: boolean; firstOrder: boolean };
  /** Quanto já pagou pelo sistema, desde sempre. */
  paidTotalBrl?: number;
  firstPaidAt?: string;
};
/** Recebimento fora do sistema lançado no painel (tráfego pago, dinheiro, transferência). */
export type AdminExternalIncome = {
  id: string;
  receivedOn: string;
  description: string;
  category: AdminCategoryId;
  amountBrl: number;
  createdAt: string;
};
/** Conversão de um mês (AAAA-MM). */
export type AdminFunnel = {
  month: string;
  newAccounts: number;
  trialsEnded: number;
  trialsConverted: number;
  firstPayments: number;
  lost: number;
};
export type AdminFixedCost = { id: string; name: string; monthlyBrl: number };
/** Um mês do histórico do painel de Assinaturas (ver server/services/historicoMensal.ts). */
export type AdminMonthlyResult = {
  month: string;
  revenueBrl: number;
  /** IA até agora (mês em andamento) ou o custo final (mês fechado). */
  aiCostBrl: number;
  /** IA do mês inteiro: a previsão no mês em andamento. */
  aiCostProjectedBrl: number;
  fixedCostsBrl: number;
  profitBrl: number;
  accounts: { active: number; manual?: number; trial: number; inactive: number };
  closed: boolean;
};
export type AdminSubscriptions = {
  month: string;
  monthElapsed: number;
  usdBrl: number;
  accounts: AdminSubscriptionAccount[];
  categories: { id: AdminCategoryId; name: string; price: number; active: number; ever: number; revenueBrl: number }[];
  counts: { active: number; manual?: number; trial: number; inactive: number };
  /** O que entrou no mês pelo sistema (Pix e cartão dos planos). */
  revenueBrl: number;
  aiCostBrl: number;
  aiCostProjectedBrl: number;
  fixedCosts: AdminFixedCost[];
  fixedCostsBrl: number;
  profitBrl: number;
  /** Do mês mais antigo ao mês em andamento (o último). */
  history: AdminMonthlyResult[];
  /** Mês passado e o mês em andamento. */
  funnel?: AdminFunnel[];
  externalIncome?: AdminExternalIncome[];
};

/** Painel "Custo de IA" do administrador: uma linha por loja que usou IA no mês. */
export type AdminAiCosts = {
  month: string;
  usdBrl: number;
  totalCostBrl: number;
  stores: {
    userId: string;
    name: string;
    email: string;
    plan: SoftwarePlanId | null;
    trial: boolean;
    uses: Partial<Record<AgentId, number>>;
    totalUses: number;
    costBrl: number;
    priceBrl: number;
  }[];
};

/** Impressora da loja, como o computador dela informou na última impressão. */
export type AdminPrinterStatus = {
  name: string;
  connection: 'windows' | 'port' | '';
  paperMm: 58 | 80;
  driverPaperMm?: 58 | 80;
  autoFixedAt?: string;
  appVersion?: string;
  updatedAt: string;
};
export type AdminUser = Omit<User, 'password'> & {
  /** Nome da loja (ou das lojas) da conta. */
  businessName?: string;
  subscriptions: Subscription[];
  interests: { planId: SubscriptionPlanId; createdAt: string }[];
  printer?: AdminPrinterStatus;
};

/** NFC-e (server/services/fiscal): configuração como o painel vê (token mascarado), notas e pedidos recentes. */
export type NfcePaymentCode = '01' | '03' | '04' | '17' | '99';
export type FiscalSettingsView = {
  environment: 'homologacao' | 'producao';
  tokenHint: string;
  configured: boolean;
  cnpj: string;
  defaultNcm: string;
  productNcm: Record<string, string>;
  cfop: string;
  icmsSituation: string;
  cardCode: '03' | '04';
  autoIssue: boolean;
  updatedAt: string;
};
export type FiscalSettingsPayload = Omit<FiscalSettingsView, 'tokenHint' | 'configured' | 'updatedAt'> & {
  token?: string;
};
export type FiscalInvoiceView = {
  id: string;
  orderId: string;
  orderNumber: number;
  environment: 'homologacao' | 'producao';
  status: 'processing' | 'authorized' | 'rejected' | 'cancelled' | 'error';
  total: number;
  number?: string;
  series?: string;
  accessKey?: string;
  danfeUrl?: string;
  xmlUrl?: string;
  consultUrl?: string;
  message?: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string;
};
export type FiscalOrderView = Pick<
  StorefrontOrder,
  'id' | 'orderNumber' | 'customerName' | 'total' | 'totalPending' | 'payment' | 'paymentLabel' | 'status' | 'createdAt'
>;

/** Erro registrado (server/services/errorReports.ts), como o administrador vê. */
export type AdminErrorReport = {
  id: string;
  source: 'server' | 'client' | 'desktop';
  message: string;
  stack?: string;
  url?: string;
  release?: string;
  origin?: string;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
};

export type CouponWithUses = Coupon & { uses: number };
export type CouponPayload = Pick<
  Coupon,
  'code' | 'kind' | 'value' | 'minimumOrder' | 'onePerCustomer' | 'firstOrderOnly' | 'active'
> & {
  maxUses?: number | null;
  expiresOn?: string;
};
/** Pedidos, vendas e comissão do app num período. */
export type NumerosDoApp = { pedidos: number; vendas: number; comissao: number };
export type CentralVisaoGeral = {
  comissaoPercentual: number;
  /** Vendas e comissão: null para quem não vê dinheiro (atendimento). */
  hoje: NumerosDoApp | null;
  semana: NumerosDoApp | null;
  mes: NumerosDoApp | null;
  serie: (NumerosDoApp & { dia: string })[];
  lojas: { cadastradas: number; noApp: number; abertasAgora: number; semPedidoNaSemana: number };
  rede: { emAnalise: number; aprovados: number };
};
export type CentralLoja = {
  id: string;
  nome: string;
  cidade: string;
  slug?: string;
  donoId?: string;
  donoNome?: string;
  donoEmail?: string;
  donoCriadoPor?: string;
  criadaEm?: string;
  noApp: boolean;
  aberta: boolean;
  /** Sem vendas e comissão para quem não vê dinheiro. */
  ultimos30: { pedidos: number; vendas?: number; comissao?: number };
  ultimoPedidoEm?: string;
  percentualHoje?: number;
  percentualProprio?: number;
  isentoAte?: string;
};
/** Operação ao vivo da rede de entregadores (Central). */
export type RedeAoVivo = {
  resumo: {
    online: number;
    emEntrega: number;
    procurando: number;
    semEntregador: number;
    paradas: number;
    entreguesHoje: number;
  };
  online: {
    id: string;
    nome: string;
    veiculo?: string;
    teste: boolean;
    latitude?: number;
    longitude?: number;
    em?: string;
    ocupado: boolean;
    etapa?: string;
  }[];
  chamadas: {
    pedido: string;
    loja: string;
    situacao: 'procurando' | 'aceita' | 'sem_entregador' | 'cancelada' | 'entregue';
    tentativas: number;
    recusas: number;
    expiraEm?: string;
    entregador?: string;
    etapa?: string;
    kmEntrega: number;
    repasseCentavos: number;
    parada: boolean;
    motivo?: string;
    criadaEm: string;
    atualizadaEm: string;
  }[];
};
/** Conversa do suporte da rede na Central. */
/** Check-in por QR da loja e a situação dele (server/routes/redeLoja.ts). */
export type CheckinNoGestor = {
  checkin: import('../../utils/checkinQr').CheckinDaLoja | null;
  situacao: 'desligado' | 'valendo' | 'vencendo' | 'vencido';
};

/** Margem das entregas da rede nos últimos 30 dias (server/routes/freteRede.ts). */
export type MargemDaRede = {
  entregas: number;
  freteCentavos: number;
  repasseCentavos: number;
  margemCentavos: number;
  negativas: number;
  gorjetasCentavos: number;
  campanhas: { id: string; nome: string; usos: number; ddqCentavos: number; lojaCentavos: number }[];
};

/** Linha do fechamento semanal dos repasses (server/services/repassesRede.ts). */
export type LinhaDoRepasse = {
  entregadorId: string;
  nome: string;
  pix: string;
  quarta: string;
  entregas: number;
  gorjetasCentavos: number;
  brutoCentavos: number;
  acumuladoCentavos: number;
  debitoAbertoCentavos: number;
  abatidoCentavos: number;
  liquidoCentavos: number;
  acumula: boolean;
  situacao: 'aberto' | 'pago' | 'acumulado';
  pausado: boolean;
  pagoEm?: string;
};

/** Monitor de entregadores do gestor (server/routes/redeLoja.ts). */
export type EntregadorNoMonitor = {
  pedidoId: string;
  numero?: number;
  nome: string;
  veiculo?: 'moto' | 'carro' | 'bike' | 'pe';
  etapa: string;
  grupo: 'chegando' | 'na_rua';
  naLoja: boolean;
  cliente?: string;
  km?: number;
  minutos?: number;
  semSinalMin?: number;
};

export type ContatoDoSite = {
  id: string;
  nome: string;
  telefone: string;
  email?: string;
  loja?: string;
  mensagem: string;
  origem: string;
  situacao: 'novo' | 'respondido';
  criadoEm: string;
  respondidoEm?: string;
  respondidoPor?: string;
};

/** Provas da entrega numa contestação do cliente (server/services/despachoRede.ts). */
export type ProvasDaEntrega = {
  pedido: string;
  numero?: number;
  cliente: string;
  total: number;
  entregador: string;
  tipo: 'ausente' | 'recusou';
  chegouEm?: string;
  esperouDesde?: string;
  fotoEm: string;
  distanciaM?: number;
  publicToken: string;
  comProvas: boolean;
  recomendacao: 'manter' | 'reembolso_ddq' | 'reembolso_debito';
  decisao?: { decisao: 'manter' | 'reembolso_ddq' | 'reembolso_debito'; por: string; em: string };
};

export type ConversaDoSuporte = {
  id: string;
  pedido: string;
  numero?: number;
  canal: 'suporte' | 'contestacao';
  quem: string;
  ultimaMensagem: string;
  ultimaEm: string;
  aguardando: boolean;
  resolvida: boolean;
  clienteAusente: boolean;
  publicToken?: string;
};
export type FichaDoEntregador = {
  online: boolean;
  vistoEm?: string;
  ultimos30: {
    entregas: number;
    ganhosCentavos: number;
    ofertas: number;
    aceitas: number;
    recusadas: number;
    expiradas: number;
    taxaDeAceite: number | null;
  };
  totalDeEntregas: number;
  nota: { media: number | null; total: number; lojas: number; clientes: number };
  ultimas: { pedido: string; loja: string; entregueEm?: string; kmEntrega: number; repasseCentavos: number }[];
};
export type CentralFechamento = {
  mes: string;
  fechado: boolean;
  linhas: import('../../utils/comissao').LinhaDoFechamento[];
  total: { pedidos: number; vendas: number; comissao: number; recebido: number; aReceber: number };
};

/** Cadastro na fila de verificação da Central (resumo). */
export type RedeItemDaFila = {
  id: string;
  nome: string;
  veiculo?: import('../../utils/redeEntregadores').VeiculoRede;
  bairros: string[];
  cidade?: string;
  situacao: import('../../utils/redeEntregadores').SituacaoRede;
  enviadoEm?: string;
  atualizadoEm: string;
  /** Cadastro de teste aberto com a conta do gestor. */
  teste: boolean;
};
export type CourierPayload = Pick<Courier, 'name' | 'phone' | 'vehicle' | 'paymentPerDelivery' | 'active'>;
export type CourierReport = {
  rows: {
    courierId: string;
    name: string;
    deliveries: number;
    /** Minutos entre sair da loja e entregar (média); null sem horários. */
    averageMinutes: number | null;
    deliveryFees: number;
    ordersTotal: number;
    payout: number;
  }[];
  unassigned: number;
};
export type ReviewSummary = {
  count: number;
  average: number | null;
  distribution: [number, number, number, number, number];
  recent: { orderNumber: number; customerName: string; rating: number; comment?: string; createdAt: string }[];
};

export type RecoveryCheckout = AbandonedCheckout & { idleMinutes: number };
export type RecoverySummary = {
  carts: RecoveryCheckout[];
  inProgress: number;
  stats: { abandoned: number; contacted: number; recovered: number; recoveredValue: number };
};
export type CashbackOverview = {
  config: CashbackConfig;
  customers: { name: string; phone: string; balance: number; nextExpiry: CashbackBalance['nextExpiry'] }[];
  totals: { openBalance: number; customersWithBalance: number; earned30d: number; used30d: number };
};

/** Pedido como o cliente vê no acompanhamento, com o Pix copia e cola quando falta pagar. */
export type PublicOrder = StorefrontOrder & {
  /** Entregador da rede no endereço esperando o cliente descer (até `ate`). */
  esperaNaPorta?: { desde: string; ate: string };
  /** Entregador em rota com a página aberta: última posição conhecida. */
  courierLocation?: { latitude: number; longitude: number; at: string };
  pix?: { code: string; receiver: string; key: string; amount: number };
  pixCharge?: PublicPixCharge;
  pixAutomatic?: { provider: OnlinePaymentProvider };
  storeSlug?: string;
  /** WhatsApp da loja (só dígitos, com 55) para o botão "Acompanhar pelo WhatsApp". */
  storeWhatsapp?: string;
  /** Pixel da Meta da loja: a compra é marcada aqui, quando o pedido é pago ou concluído. */
  metaPixelId?: string;
};

/** Pix automático (gateway da loja) como o cliente vê: QR dinâmico enquanto está pendente. */
export type PublicPixCharge = {
  provider: OnlinePaymentProvider;
  status: OnlinePaymentStatus;
  code?: string;
  expiresAt?: string;
  amount: number;
  message?: string;
};

/** Gateways de pagamento da loja (server/services/payments): credenciais só mascaradas. */
export type PaymentGatewayView = {
  pixProvider: 'none' | OnlinePaymentProvider;
  mercadoPago: {
    configured: boolean;
    accessTokenHint: string;
    webhookSecretHint: string;
    terminalId: string;
    terminalName?: string;
  };
  pixReady: boolean;
  pointReady: boolean;
  webhookUrls: { mercadopago: string };
  updatedAt: string;
};
export type PaymentGatewayPayload = {
  pixProvider?: 'none' | OnlinePaymentProvider;
  mercadoPago?: {
    accessToken?: string;
    webhookSecret?: string;
    terminalId?: string;
    terminalName?: string;
    remove?: boolean;
  };
};
export type PointTerminal = { id: string; operatingMode: string; posId?: number; storeId?: string };
/** Cobrança online como o PDV vê (maquininha ou estorno). */
export type OnlineChargeView = {
  id: string;
  provider: OnlinePaymentProvider;
  kind: 'pix' | 'point';
  status: OnlinePaymentStatus;
  amount: number;
  method?: 'credit_card' | 'debit_card';
  expiresAt?: string;
  paidAt?: string;
  refundedAt?: string;
  message?: string;
  providerStatus?: string;
};

/** O que o entregador vê pelo link pessoal. */
export type PrintSettingsView = {
  enabled: boolean;
  sources: OrderSource[];
  /** Logo da loja na comanda (data URL); vazio = sem logo. */
  logo?: string;
  /** Comanda por setor (opcional). */
  mode?: 'single' | 'sectors';
  sectors?: import('../../utils/setoresImpressao').PrintSector[];
  fullCopy?: boolean;
};

export type AttendantStatus = {
  enabled: boolean;
  instructions: string;
  takeOrders: boolean;
  configured: boolean;
  whatsappConnected: boolean;
  repliesWeek: number;
  handoffs: { contact: string; name: string; lastText: string; lastAt: string; until: string }[];
};

export type CampaignView = Campaign & { results: CampaignResults };
export type CampaignPayload = {
  name: string;
  message: string;
  stages: LifecycleStage[];
  tag?: string;
  couponCode?: string;
};

export type CashSessionView = CashSession & { summary: CashSummary };

/** Ficha técnica e estoque (server/routes/stock.ts), registro de atividades e avisos de status no WhatsApp. */
export type StockOverview = { ingredients: Ingredient[]; recipes: Recipe[]; products: MenuProduct[] };
export type StockAlerts = { count: number; items: Pick<Ingredient, 'id' | 'name' | 'unit' | 'stock' | 'minStock'>[] };
export type IngredientPayload = Pick<Ingredient, 'name' | 'unit' | 'cost' | 'minStock'> & { stock?: number };
export type StockMovementPayload = {
  type: 'purchase' | 'adjustment' | 'loss';
  quantity: number;
  unitCost?: number;
  reason?: string;
};
export type ActivityList = { items: ActivityRecord[]; total: number; people: { id: string; name: string }[] };
export type StatusNoticesView = {
  steps: NoticeSettings['steps'];
  whatsappConnected: boolean;
  recent: {
    id: string;
    orderNumber: number;
    step: NoticeStep;
    mode?: 'text' | 'template';
    status: 'sending' | 'sent' | 'failed' | 'skipped';
    error?: string;
    at: string;
  }[];
};

export type CourierView = {
  courier: { name: string; paymentPerDelivery: number };
  business: { name: string; whatsapp: string };
  deliveredToday: number;
  orders: (Pick<
    StorefrontOrder,
    | 'id'
    | 'orderNumber'
    | 'status'
    | 'customerName'
    | 'customerPhone'
    | 'address'
    | 'addressText'
    | 'total'
    | 'totalPending'
    | 'payment'
    | 'paymentLabel'
    | 'changeFor'
    | 'note'
    | 'createdAt'
    | 'deliveredAt'
  > & { paid: boolean; itemCount: number })[];
};

export type MemberRole = 'manager' | 'attendant' | 'kitchen';
export type TeamMember = {
  id: string;
  name: string;
  email: string;
  role: 'owner' | MemberRole;
  createdAt: string;
  pending: boolean;
  isYou: boolean;
};

/** Para rotas que respondem 204 (sem corpo), como as exclusões. */
async function requestNoContent(url: string): Promise<void> {
  const token = getStoredToken();
  let response: Response;
  try {
    response = await fetch(url, { method: 'DELETE', headers: authHeaders(token) });
  } catch {
    throw new ApiError('Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.', 0);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(body?.message || 'Não foi possível concluir a solicitação.', response.status);
  }
}

export type BackupFile = { name: string; kind: 'daily' | 'manual' | 'before-restore'; createdAt: string; size: number };
export type BackupSettings = { extraDirectory: string; lastExtraCopyAt?: string; lastExtraError?: string };
export type BackupRestoreResult = { records: number; collections: number; safetyBackup: string };

/** Planilha do fechamento de uma quarta (CSV), com a sessão da Central. */
async function planilhaDeRepasses(quarta?: string): Promise<Blob> {
  const response = await fetch(`/api/admin/repasses/planilha${quarta ? `?quarta=${quarta}` : ''}`, {
    headers: authHeaders(getStoredToken())
  }).catch(() => null);
  if (!response?.ok) throw new ApiError('Não foi possível baixar a planilha.', response?.status ?? 0);
  return response.blob();
}

/** Baixa o banco inteiro como arquivo (a resposta é binária, não JSON). */
async function downloadBackup(): Promise<{ blob: Blob; fileName: string }> {
  const token = getStoredToken();
  let response: Response;
  try {
    response = await fetch('/api/backup/download', { headers: authHeaders(token) });
  } catch {
    throw new ApiError('Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.', 0);
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(body?.message || 'Não foi possível baixar a cópia.', response.status);
  }
  const fileName =
    /filename="?([^";]+)"?/.exec(response.headers.get('content-disposition') || '')?.[1] || 'deliverydq-backup.db';
  return { blob: await response.blob(), fileName };
}

/** Pedido lançado pelo PDV ou importado do WhatsApp; o servidor recalcula os totais. */
export type StaffOrderPayload = {
  source?: 'pdv' | 'whatsapp';
  externalId?: string;
  /** Só para pedido lançado sem internet: a hora em que foi feito no balcão. */
  createdAt?: string;
  status?: 'waiting' | 'preparing';
  customerName: string;
  customerPhone: string;
  fulfillment: OrderFulfillment;
  tableNumber?: number;
  address?: StorefrontCustomerAddress;
  addressText?: string;
  items: {
    productId?: string;
    name: string;
    quantity: number;
    unitPrice: number;
    options?: import('../../types').OrderItemOption[];
    note?: string;
  }[];
  deliveryFee: number;
  paymentLabel: string;
  note?: string;
  totalPending?: boolean;
};

export const api = {
  register: (payload: Record<string, string>) =>
    request<AuthResponse>('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (email: string, password: string) =>
    request<AuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }, false),
  /** Se a tela mostra "Criar conta" e o botão do Google (sem o ID do Google, o botão fica escondido). */
  authOptions: () =>
    request<{ cadastroAberto: boolean; googleClientId: string | null }>('/api/auth/options', {}, false),
  loginGoogle: (credential: string) =>
    request<AuthResponse>('/api/auth/google', { method: 'POST', body: JSON.stringify({ credential }) }, false),
  confirmEmail: (token: string) =>
    request<{ message: string }>('/api/auth/email/confirm', { method: 'POST', body: JSON.stringify({ token }) }),
  resendEmailConfirmation: () => request<{ message: string }>('/api/auth/email/resend', { method: 'POST' }),
  forgotPassword: (email: string) =>
    request<{ emailSent: boolean; message: string }>(
      '/api/auth/password/forgot',
      { method: 'POST', body: JSON.stringify({ email }) },
      false
    ),
  resetPassword: (token: string, password: string) =>
    request<{ message: string }>(
      '/api/auth/password/reset',
      { method: 'POST', body: JSON.stringify({ token, password }) },
      false
    ),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ message: string; token: string }>('/api/auth/password/change', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    }),
  adminUsers: () => request<{ users: AdminUser[] }>('/api/access/admin/users'),
  adminAiCosts: (month?: string) =>
    request<AdminAiCosts>(`/api/access/admin/ai-costs${month ? `?mes=${encodeURIComponent(month)}` : ''}`),
  /** Consultor cria a conta do cliente; a senha provisória volta uma única vez. */
  adminCreateUser: (payload: { name: string; email: string; businessName: string }) =>
    request<{ user: User; password: string }>('/api/access/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  adminSetSubscription: (
    userId: string,
    planId: SubscriptionPlanId,
    status: SubscriptionStatus,
    currentPeriodEndsAt?: string
  ) =>
    request<{ subscription: Subscription }>(`/api/access/admin/users/${userId}/subscriptions/${planId}`, {
      method: 'PUT',
      body: JSON.stringify({ status, currentPeriodEndsAt })
    }),
  ifoodStatus: () => request<IfoodIntegrationStatus>('/api/ifood/status'),
  startIfoodLink: () => request<IfoodIntegrationStatus>('/api/ifood/link/start', { method: 'POST' }),
  finishIfoodLink: (authorizationCode: string) =>
    request<IfoodIntegrationStatus>('/api/ifood/link/finish', {
      method: 'POST',
      body: JSON.stringify({ authorizationCode })
    }),
  chooseIfoodMerchant: (merchantId: string) =>
    request<IfoodIntegrationStatus>('/api/ifood/merchant', { method: 'POST', body: JSON.stringify({ merchantId }) }),
  unlinkIfood: () => request<IfoodIntegrationStatus>('/api/ifood/link', { method: 'DELETE' }),
  ifoodCancellationReasons: (orderId: string) =>
    request<{ reasons: IfoodCancellationReasonView[]; fallback: boolean }>(
      `/api/ifood/orders/${encodeURIComponent(orderId)}/cancellation-reasons`
    ),
  retryIfoodSync: (orderId: string) =>
    request<StorefrontOrder>(`/api/ifood/orders/${encodeURIComponent(orderId)}/retry`, { method: 'POST' }),
  answerIfoodDispute: (orderId: string, accept: boolean) =>
    request<StorefrontOrder>(`/api/ifood/orders/${encodeURIComponent(orderId)}/dispute`, {
      method: 'POST',
      body: JSON.stringify({ accept })
    }),
  fiscalSettings: () => request<FiscalSettingsView>('/api/fiscal/settings'),
  saveFiscalSettings: (payload: FiscalSettingsPayload) =>
    request<FiscalSettingsView>('/api/fiscal/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  fiscalInvoices: () => request<{ invoices: FiscalInvoiceView[]; orders: FiscalOrderView[] }>('/api/fiscal/invoices'),
  issueInvoice: (orderId: string, options: { cpf?: string; paymentCode?: NfcePaymentCode }) =>
    request<FiscalInvoiceView>('/api/fiscal/invoices', {
      method: 'POST',
      body: JSON.stringify({ orderId, ...options })
    }),
  refreshInvoice: (id: string) =>
    request<FiscalInvoiceView>(`/api/fiscal/invoices/${encodeURIComponent(id)}/refresh`, { method: 'POST' }),
  cancelInvoice: (id: string, justification: string) =>
    request<FiscalInvoiceView>(`/api/fiscal/invoices/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ justification })
    }),
  /** Chamados de suporte da loja (Configurações → Suporte). */
  supportTickets: () => request<{ tickets: import('../../utils/chamados').SupportTicket[] }>('/api/support'),
  openSupportTicket: (payload: { category: string; subject: string; message: string; page?: string; app?: string }) =>
    request<{ ticket: import('../../utils/chamados').SupportTicket }>('/api/support', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  replySupportTicket: (id: string, text: string) =>
    request<{ ticket: import('../../utils/chamados').SupportTicket }>(
      `/api/support/${encodeURIComponent(id)}/messages`,
      { method: 'POST', body: JSON.stringify({ text }) }
    ),
  seenSupportTicket: (id: string) =>
    request<{ ok: boolean }>(`/api/support/${encodeURIComponent(id)}/seen`, { method: 'POST' }),
  /** Chamados de todas as lojas (painel de administração). */
  /* ---------- Central: marketplace (comissão) ---------- */
  centralVisaoGeral: () => request<CentralVisaoGeral>('/api/marketplace/admin/visao-geral'),
  centralLojas: () =>
    request<{ veDinheiro: boolean; comissaoPercentual?: number; lojas: CentralLoja[] }>('/api/marketplace/admin/lojas'),
  centralComissaoLoja: (id: string, regra: { percentual: number | null; isentoAte: string | null }) =>
    request<{ regra: unknown }>(`/api/marketplace/admin/lojas/${encodeURIComponent(id)}/comissao`, {
      method: 'PUT',
      body: JSON.stringify(regra)
    }),
  centralFechamento: (mes: string) =>
    request<CentralFechamento>(`/api/marketplace/admin/fechamento?mes=${encodeURIComponent(mes)}`),
  centralMarcarFechamento: (businessId: string, mes: string, situacao: 'aberto' | 'a_cobrar' | 'pago') =>
    request<unknown>(`/api/marketplace/admin/fechamento/${encodeURIComponent(businessId)}/${encodeURIComponent(mes)}`, {
      method: 'PATCH',
      body: JSON.stringify({ situacao })
    }),
  inicioDoDia: () => request<import('../../utils/inicioDoDia').ResumoDoInicio>('/api/storefront/inicio'),
  sugestaoDePreparo: () =>
    request<{ suggestion: import('../../utils/linhaDoTempo').PrepSuggestion | null; minSamples: number }>(
      '/api/storefront/prep-suggestion'
    ),
  /* ---------- Fale com a gente (site) ---------- */
  enviarContato: (dados: {
    nome: string;
    telefone: string;
    email?: string;
    loja?: string;
    mensagem: string;
    origem: string;
    site?: string;
  }) => request<{ ok: true }>('/api/contato', { method: 'POST', body: JSON.stringify(dados) }, false),
  contatosDoSite: () => request<{ contatos: ContatoDoSite[] }>('/api/contato/central'),
  marcarContatoRespondido: (id: string) =>
    request<unknown>(`/api/contato/central/${encodeURIComponent(id)}/respondido`, { method: 'POST' }),
  /* ---------- Central: rede de entregadores ---------- */
  conversasDoSuporte: () => request<{ conversas: ConversaDoSuporte[] }>('/api/rede-chat/suporte'),
  conversaDoSuporte: (id: string) =>
    request<import('../../components/chat/ConversaRede').ConversaCarregada>(
      `/api/rede-chat/suporte/${encodeURIComponent(id)}`
    ),
  responderConversa: (id: string, texto: string) =>
    request<unknown>(`/api/rede-chat/suporte/${encodeURIComponent(id)}`, {
      method: 'POST',
      body: JSON.stringify({ texto })
    }),
  provasDaContestacao: (id: string) =>
    request<{ provas: ProvasDaEntrega }>(`/api/rede-chat/suporte/${encodeURIComponent(id)}/provas`),
  decidirContestacao: (id: string, decisao: ProvasDaEntrega['recomendacao']) =>
    request<{ provas: ProvasDaEntrega }>(`/api/rede-chat/suporte/${encodeURIComponent(id)}/decidir`, {
      method: 'POST',
      body: JSON.stringify({ decisao })
    }),
  resolverConversa: (id: string) =>
    request<unknown>(`/api/rede-chat/suporte/${encodeURIComponent(id)}/resolver`, { method: 'POST' }),
  redeAoVivo: () => request<RedeAoVivo>('/api/admin/rede/ao-vivo'),
  redeFicha: (id: string) => request<FichaDoEntregador>(`/api/admin/rede/entregadores/${encodeURIComponent(id)}/ficha`),
  redeFila: (situacao: import('../../utils/redeEntregadores').SituacaoRede) =>
    request<{ contagem: Record<string, number>; lista: RedeItemDaFila[] }>(
      `/api/admin/rede/entregadores?situacao=${encodeURIComponent(situacao)}`
    ),
  redeEntregador: (id: string) =>
    request<import('../../utils/redeEntregadores').EntregadorRede>(
      `/api/admin/rede/entregadores/${encodeURIComponent(id)}`
    ),
  redeLinkDocumento: (id: string, arquivo: string) =>
    request<{ url: string }>(
      `/api/admin/rede/entregadores/${encodeURIComponent(id)}/documentos/${encodeURIComponent(arquivo)}/link`,
      { method: 'POST', body: '{}' }
    ),
  redeConferirDocumento: (
    id: string,
    arquivo: string,
    situacao: 'aprovado' | 'reprovado',
    motivo = '',
    validoAte?: string
  ) =>
    request<{ ok: true }>(
      `/api/admin/rede/entregadores/${encodeURIComponent(id)}/documentos/${encodeURIComponent(arquivo)}`,
      { method: 'PATCH', body: JSON.stringify({ situacao, motivo, validoAte }) }
    ),
  redeAcao: (id: string, acao: import('../../utils/redeEntregadores').AcaoCentral, motivo = '') =>
    request<{ situacao: import('../../utils/redeEntregadores').SituacaoRede }>(
      `/api/admin/rede/entregadores/${encodeURIComponent(id)}/acao`,
      { method: 'POST', body: JSON.stringify({ acao, motivo }) }
    ),
  redeCobertura: () =>
    request<{ bairros: { cidade: string; bairro: string; aprovados: number; emAnalise: number }[] }>(
      '/api/admin/rede/cobertura'
    ),
  adminTickets: () => request<{ tickets: import('../../utils/chamados').SupportTicket[] }>('/api/admin/support'),
  adminReplyTicket: (id: string, text: string) =>
    request<{ ticket: import('../../utils/chamados').SupportTicket }>(
      `/api/admin/support/${encodeURIComponent(id)}/messages`,
      { method: 'POST', body: JSON.stringify({ text }) }
    ),
  adminTicketStatus: (id: string, status: import('../../utils/chamados').TicketStatus) =>
    request<{ ticket: import('../../utils/chamados').SupportTicket }>(`/api/admin/support/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ status })
    }),
  /** Equipe interna: quem sou e o que posso abrir no painel de administração. */
  staffMe: () =>
    request<{
      name: string;
      email: string;
      role: 'admin' | import('../../config/equipeInterna').StaffRole;
      areas: import('../../config/equipeInterna').StaffArea[];
      needsTwoFactor?: boolean;
    }>('/api/admin/me'),
  staffList: () => request<{ staff: StaffMember[] }>('/api/admin/staff'),
  staffCreate: (payload: { name: string; email: string; role: import('../../config/equipeInterna').StaffRole }) =>
    request<{ staff: StaffMember; password: string }>('/api/admin/staff', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  staffChangeRole: (id: string, role: import('../../config/equipeInterna').StaffRole) =>
    request<{ staff: StaffMember }>(`/api/admin/staff/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ role })
    }),
  /** Torna a pessoa administradora (só administrador). */
  staffMakeAdmin: (id: string) =>
    request<{ staff: StaffMember }>(`/api/admin/staff/${encodeURIComponent(id)}/admin`, { method: 'POST' }),
  /** Tira o papel de administrador de quem foi promovido no painel. */
  staffRemoveAdmin: (id: string) =>
    request<{ staff: StaffMember }>(`/api/admin/staff/${encodeURIComponent(id)}/admin`, { method: 'DELETE' }),
  adminSubscriptions: () => request<AdminSubscriptions>('/api/access/admin/subscriptions'),
  reportPrinterStatus: (status: Omit<AdminPrinterStatus, 'updatedAt'>) =>
    request<{ ok: boolean }>('/api/access/printer-status', { method: 'POST', body: JSON.stringify(status) }),
  addExternalIncome: (item: Pick<AdminExternalIncome, 'receivedOn' | 'description' | 'category' | 'amountBrl'>) =>
    request<{ item: AdminExternalIncome }>('/api/access/admin/external-income', {
      method: 'POST',
      body: JSON.stringify(item)
    }),
  deleteExternalIncome: (id: string) =>
    request<{ ok: boolean }>(`/api/access/admin/external-income/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  saveFixedCosts: (items: { id?: string; name: string; monthlyBrl: number }[]) =>
    request<{ fixedCosts: AdminFixedCost[] }>('/api/access/admin/fixed-costs', {
      method: 'PUT',
      body: JSON.stringify({ items })
    }),
  staffRemove: (id: string) =>
    request<{ removed: boolean }>(`/api/admin/staff/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  staffAudit: () =>
    request<{ entries: { id: string; email: string; action: string; detail: string; at: string }[] }>(
      '/api/admin/audit'
    ),
  databaseCollections: () =>
    request<{ collections: { name: string; records: number; size: number; hidden: boolean }[] }>('/api/admin/database'),
  databaseRecords: (collection: string, page: number, query: string) =>
    request<{ collection: string; total: number; page: number; pages: number; records: unknown[] }>(
      `/api/admin/database/${encodeURIComponent(collection)}?page=${page}&q=${encodeURIComponent(query)}`
    ),
  adminErrors: () => request<AdminErrorReport[]>('/api/errors'),
  adminDeleteError: (id?: string) =>
    request<{ removed: number }>(id ? `/api/errors/${encodeURIComponent(id)}` : '/api/errors', { method: 'DELETE' }),
  adminPasswordLink: (userId: string) =>
    request<{ link: string; expiresInMinutes: number }>(`/api/access/admin/users/${userId}/password-link`, {
      method: 'POST'
    }),
  dashboard: () => request<DashboardData>('/api/dashboard'),
  localNetwork: () =>
    request<{ enabled: boolean; networks: { name: string; address: string; origin: string }[] }>(
      '/api/runtime/local-network'
    ),
  access: () => request<{ access: AccessSummary }>('/api/access'),
  aiAnalysis: (kind: 'reclamacoes' | 'cardapio' | 'previsao', days: number) =>
    request<{ reply: string; empty?: boolean; agent?: string; counts?: Record<string, number> }>(
      `/api/ai-agents/analysis/${kind}`,
      { method: 'POST', body: JSON.stringify({ days }) }
    ),
  menuEngineering: (days: number) =>
    request<import('../../utils/engenhariaCardapio').MenuEngineering>(`/api/stock/menu-engineering?days=${days}`),
  demandForecast: () => request<import('../../utils/previsao').DemandForecast>('/api/stock/forecast'),
  benchmark: () =>
    request<{
      own: import('../../utils/benchmark').StoreMetrics;
      comparison: import('../../utils/benchmark').Comparison | null;
    }>('/api/dashboard/benchmark'),
  offlineLicense: () =>
    request<{ license: string; publicKey: string; serverTime: number }>('/api/access/offline-license'),
  requestPlan: (planId: SubscriptionPlanId) =>
    request<{ message: string }>('/api/access/interest', { method: 'POST', body: JSON.stringify({ planId }) }),
  storeContacts: () => request<StoreContacts>('/api/store-contacts'),
  requestPhoneCode: (kind: 'store' | 'owner', phone: string) =>
    request<{ expiresAt: string; phone: string; resendAfterMs: number }>('/api/store-contacts/code', {
      method: 'POST',
      body: JSON.stringify({ kind, phone })
    }),
  confirmPhoneCode: (kind: 'store' | 'owner', code: string) =>
    request<{ contacts: StoreContacts; business: Business }>('/api/store-contacts/confirm', {
      method: 'POST',
      body: JSON.stringify({ kind, code })
    }),
  saveOwnerAlerts: (alerts: Partial<OwnerAlerts>) =>
    request<StoreContacts>('/api/store-contacts/alerts', { method: 'PUT', body: JSON.stringify(alerts) }),
  sendTestReport: () =>
    request<{ orders: number; revenue: number }>('/api/store-contacts/test-report', { method: 'POST' }),
  updateBusiness: (id: string, payload: Partial<Business>) =>
    request<{ business: Business; diagnostic: Diagnostic }>(`/api/businesses/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    }),
  updateProfile: (payload: { avatarUrl: string }) =>
    request<{ user: User }>('/api/profile', { method: 'PUT', body: JSON.stringify(payload) }),
  importOrders: (id: string, csv: string) =>
    request<OrderImportResult>(`/api/businesses/${id}/orders/import`, {
      method: 'POST',
      body: JSON.stringify({ csv })
    }),
  salesPeriod: (id: string, from: string, to: string) =>
    request<SalesPeriodSummary>(
      `/api/businesses/${id}/sales-period?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    ),
  /** Credenciais da demonstração; indisponível quando o servidor não as expõe. */
  demoCredentials: () => request<{ email: string; password: string }>('/api/demo'),
  whatsappStatus: () => request<WhatsAppStatus>('/api/whatsapp/status'),
  whatsappSignupConfig: () =>
    request<{ ready: boolean; appId: string; configId: string; graphVersion: string; missing: string[] }>(
      '/api/whatsapp/embedded-signup/config'
    ),
  completeWhatsAppSignup: (code: string, phoneNumberId: string, businessAccountId: string) =>
    request<WhatsAppStatus>('/api/whatsapp/embedded-signup/complete', {
      method: 'POST',
      body: JSON.stringify({ code, phoneNumberId, businessAccountId })
    }),
  whatsappMessages: () => request<WhatsAppMessage[]>('/api/whatsapp/messages'),
  /** Conexão pelo jeito do WhatsApp Web: QR Code ou código para digitar no celular. */
  startWhatsAppWeb: (metodo: 'qr' | 'numero', telefone?: string) =>
    request<WhatsAppStatus>('/api/whatsapp/web/start', {
      method: 'POST',
      body: JSON.stringify({ metodo, telefone })
    }),
  disconnectWhatsAppWeb: () => request<WhatsAppStatus>('/api/whatsapp/web/disconnect', { method: 'POST' }),
  sendWhatsAppMessage: (to: string, text: string) =>
    request<WhatsAppMessage>('/api/whatsapp/messages', { method: 'POST', body: JSON.stringify({ to, text }) }),
  metaStatus: () => request<MetaIntegrationStatus>('/api/meta/status'),
  connectMeta: (payload: { pixelId: string; pageId: string; accessToken: string; testEventCode: string }) =>
    request<MetaIntegrationStatus>('/api/meta/connect', { method: 'POST', body: JSON.stringify(payload) }),
  removeMetaConversionsToken: () => request<MetaIntegrationStatus>('/api/meta/conversions-token', { method: 'DELETE' }),
  sendMetaTestEvent: () =>
    request<{ eventsReceived: number; testEventCode?: string; status: MetaIntegrationStatus }>('/api/meta/test-event', {
      method: 'POST',
      body: JSON.stringify({ eventSourceUrl: window.location.origin })
    }),
  disconnectMeta: () => request<MetaIntegrationStatus>('/api/meta/connection', { method: 'DELETE' }),
  metaLeads: () => request<MetaLead[]>('/api/meta/leads'),
  sendMetaEvent: (payload: { eventName: string; leadId: string; value?: number; currency?: string }) =>
    request<{ events_received?: number }>('/api/meta/events', { method: 'POST', body: JSON.stringify(payload) }),
  /** Ponto da loja pelo link do Google Maps (ou coordenadas coladas). */
  pointFromMapLink: (link: string) =>
    request<{ latitude: number; longitude: number }>('/api/geocoding/map-link', {
      method: 'POST',
      body: JSON.stringify({ link })
    }),
  geocodeAddress: (payload: {
    cep: string;
    street: string;
    number: string;
    neighborhood: string;
    city: string;
    state: string;
  }) =>
    request<{ latitude: number; longitude: number; precision: 'house' | 'street'; displayName: string }>(
      '/api/geocoding/address',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  orderMilestone: () => request<{ orders: number; milestone: number | null }>('/api/storefront/milestone'),
  storefrontAdmin: () =>
    request<{
      settings: StorefrontSettings;
      products: MenuProduct[];
      delivery: StorefrontDelivery | null;
      categories: MenuCategory[];
      optionLibrary?: OptionLibraryGroup[];
    }>('/api/storefront'),
  /** Esgotar/repor ou pausar/ativar produtos sem regravar o cardápio inteiro (gestor de pedidos). */
  setProductsAvailability: (ids: string[], changes: { soldOut?: boolean; available?: boolean }) =>
    request<MenuProduct[]>('/api/storefront/products/availability', {
      method: 'PATCH',
      body: JSON.stringify({ ids, ...changes })
    }),
  saveStorefrontCatalog: (products: Array<Omit<MenuProduct, 'businessId'> | MenuProduct>) =>
    request<MenuProduct[]>('/api/storefront/catalog', { method: 'PUT', body: JSON.stringify({ products }) }),
  /** Produtos e categorias juntos (gestor de cardápio). */
  saveMenu: (
    products: Array<Omit<MenuProduct, 'businessId'> | MenuProduct>,
    categories: Array<Omit<MenuCategory, 'businessId'> | MenuCategory>,
    /** Biblioteca de complementos (só quando mudou; sem ela, a gravada continua valendo). */
    optionLibrary?: OptionLibraryGroup[]
  ) =>
    request<{ products: MenuProduct[]; categories: MenuCategory[]; optionLibrary?: OptionLibraryGroup[] }>(
      '/api/storefront/menu',
      { method: 'PUT', body: JSON.stringify({ products, categories, ...(optionLibrary ? { optionLibrary } : {}) }) }
    ),
  storeAddress: () => request<{ address: StorefrontDelivery['address'] }>('/api/storefront/delivery'),
  saveStorefrontDelivery: (
    delivery: Pick<StorefrontDelivery, 'address' | 'zones'> &
      Partial<Pick<StorefrontDelivery, 'maxRadiusKm' | 'radiusFee'>>
  ) => request<StorefrontDelivery>('/api/storefront/delivery', { method: 'PUT', body: JSON.stringify(delivery) }),
  rushStatus: () =>
    request<{
      rush: RushSettings;
      base: { delivery: number; pickup: number };
      estimate: LiveEstimate;
      pausedUntil?: string;
    }>('/api/storefront/settings/rush'),
  resumeRush: () => request<{ ended: boolean }>('/api/storefront/settings/rush/resume', { method: 'POST' }),
  saveStorefrontSettings: (settings: Partial<StorefrontSettings>) =>
    request<StorefrontSettings>('/api/storefront/settings', { method: 'PUT', body: JSON.stringify(settings) }),
  storefrontOrders: () => request<StorefrontOrder[]>('/api/storefront/orders'),
  /** Histórico de pedidos de um período (dias AAAA-MM-DD, horário de Brasília). */
  historicoDePedidos: (filtro: import('../../utils/historicoPedidos').HistoricoFiltro) =>
    request<import('../../utils/historicoPedidos').HistoricoResultado>(
      `/api/storefront/orders/history?${new URLSearchParams(
        Object.entries(filtro).filter((entry): entry is [string, string] => Boolean(entry[1]))
      ).toString()}`
    ),
  createStaffOrder: (payload: StaffOrderPayload) =>
    request<StorefrontOrder>('/api/storefront/orders', { method: 'POST', body: JSON.stringify(payload) }),
  updateStaffOrder: (id: string, payload: StaffOrderPayload) =>
    request<StorefrontOrder>(`/api/storefront/orders/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  cancelStorefrontOrder: (
    id: string,
    payload: { reason: CancelReasonId; message: string; notify: boolean; ifoodCancellationCode?: string }
  ) =>
    request<{
      order: StorefrontOrder;
      notification: 'sent' | 'whatsapp_off' | 'failed' | 'no_phone' | 'skipped';
      notificationError?: string;
    }>(`/api/storefront/orders/${id}/cancel`, { method: 'POST', body: JSON.stringify(payload) }),
  updateStorefrontOrder: (id: string, status: StorefrontOrderStatus) =>
    request<StorefrontOrder>(`/api/storefront/orders/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  publicStorefront: (slug: string) =>
    request<PublicStorefront>(`/api/storefront/public/${encodeURIComponent(slug)}`, undefined, false),
  /** App Delivery das Quebradas: lojas da vitrine (com taxa e distância para o ponto do cliente, se houver). */
  marketplaceStores: (point?: [number, number]) =>
    request<{ stores: MarketplaceStore[]; banners: MarketplaceBanner[] }>(
      `/api/marketplace/stores${point ? `?lat=${point[0]}&lng=${point[1]}` : ''}`,
      undefined,
      false
    ),
  marketplaceSearch: (query: string) =>
    request<{ dishes: MarketplaceDish[] }>(`/api/marketplace/search?q=${encodeURIComponent(query)}`, undefined, false),
  marketplaceLocate: (address: Record<string, string>) =>
    request<{ latitude: number; longitude: number }>(
      '/api/marketplace/locate',
      { method: 'POST', body: JSON.stringify(address) },
      false
    ),
  /** Ponto do GPS → rua, bairro, cidade e CEP (null se o mapa não achar). */
  marketplaceReverse: (point: [number, number]) =>
    request<{
      address: {
        cep: string;
        street: string;
        number: string;
        neighborhood: string;
        city: string;
        state: string;
      } | null;
    }>(
      '/api/marketplace/locate/reverse',
      { method: 'POST', body: JSON.stringify({ lat: point[0], lng: point[1] }) },
      false
    ).then((resposta) => resposta.address),
  marketplaceMyStore: () =>
    request<{ listed: boolean; category: MarketplaceCategoryId | null; segment: string; hasSettings: boolean }>(
      '/api/marketplace/minha-loja'
    ),
  saveMarketplaceMyStore: (payload: { listed: boolean; category: MarketplaceCategoryId | null }) =>
    request<{ listed: boolean; category: MarketplaceCategoryId | null }>('/api/marketplace/minha-loja', {
      method: 'PUT',
      body: JSON.stringify(payload)
    }),
  /** Gestor da loja: status com pausa rápida, painel operacional e financeiro do app. */
  statusDaLoja: () =>
    request<{
      situacao: 'aberta' | 'pausada' | 'fechada' | 'fora-do-horario' | 'sem-cardapio';
      ate?: string;
      horario?: string;
    }>('/api/gestor/status'),
  pausarLoja: (minutos: number) =>
    request<{ situacao: 'pausada'; ate: string }>('/api/gestor/pausa', {
      method: 'POST',
      body: JSON.stringify({ minutos })
    }),
  retomarLoja: () => request<{ ok: true }>('/api/gestor/pausa', { method: 'DELETE' }),
  painelOperacional: (dias: number) => request<PainelOperacional>(`/api/gestor/painel?dias=${dias}`),
  financeiroDoApp: (dias: number) =>
    request<{
      dias: number;
      comissaoPercentual: number;
      pedidos: number;
      vendas: number;
      comissao: number;
      liquido: number;
      lista: {
        id: string;
        numero: number;
        cliente: string;
        data: string;
        total: number;
        comissao: number;
        liquido: number;
      }[];
    }>(`/api/gestor/financeiro?dias=${dias}`),
  /** Chat do pedido: o cliente pela tela de acompanhamento (o link é a senha). */
  chatDoPedido: (token: string) =>
    request<{ mensagens: MensagemChat[]; aberto: boolean }>(
      `/api/chat/pedido/${encodeURIComponent(token)}`,
      undefined,
      false
    ),
  enviarChatDoPedido: (token: string, text: string) =>
    request<MensagemChat>(
      `/api/chat/pedido/${encodeURIComponent(token)}`,
      { method: 'POST', body: JSON.stringify({ text }) },
      false
    ),
  /** Chat do pedido: a loja pelo painel. */
  conversasDoChat: () => request<{ conversas: ConversaChat[] }>('/api/chat/conversas'),
  mensagensDoChat: (orderId: string) =>
    request<{ mensagens: MensagemChat[] }>(`/api/chat/${encodeURIComponent(orderId)}`),
  responderChat: (orderId: string, text: string) =>
    request<MensagemChat>(`/api/chat/${encodeURIComponent(orderId)}`, {
      method: 'POST',
      body: JSON.stringify({ text })
    }),
  marketplaceAdmin: () => request<MarketplaceConfig>('/api/marketplace/admin'),
  saveMarketplaceAdmin: (config: Omit<MarketplaceConfig, 'id' | 'updatedAt'>) =>
    request<MarketplaceConfig>('/api/marketplace/admin', { method: 'PUT', body: JSON.stringify(config) }),
  marketplaceReport: (days: number) =>
    request<{
      days: number;
      commissionPercent: number;
      orders: number;
      sales: number;
      commission: number;
      stores: { businessId: string; name: string; orders: number; sales: number; commission: number }[];
    }>(`/api/marketplace/admin/relatorio?days=${days}`),
  /** Itens do carrinho guardado (link da mensagem de carrinho abandonado). */
  publicCheckout: (slug: string, checkoutId: string) =>
    request<{ items: { productId: string; quantity: number }[] }>(
      `/api/storefront/public/${encodeURIComponent(slug)}/checkouts/${encodeURIComponent(checkoutId)}`,
      undefined,
      false
    ),
  /** Equipe de IA: qual IA cada agente usa e se está pronta. */
  aiAgents: () =>
    request<{
      agents: {
        id: AgentId;
        provider: string;
        providerLabel: string;
        model: string;
        live: boolean;
        ready: boolean;
        aggregateOnly: boolean;
      }[];
      images: { gpt: boolean; flux: boolean };
    }>('/api/ai-agents'),
  leoLeadMessage: (input: { name: string; status: string; notes: string; menuLink: string }) =>
    request<{ text: string }>('/api/ai-agents/leo/lead-message', { method: 'POST', body: JSON.stringify(input) }),
  agentChat: (agent: AgentId, messages: { role: 'user' | 'agent'; text: string }[]) =>
    request<{ reply: string; provider: string; model: string }>(`/api/ai-agents/${agent}/chat`, {
      method: 'POST',
      body: JSON.stringify({ messages })
    }),
  liaImage: (input: { prompt: string; engine: 'gpt' | 'flux'; format: 'square' | 'story' | 'wide' }) =>
    request<{ dataUrl: string; engine: 'gpt' | 'flux'; model: string }>('/api/ai-agents/lia/image', {
      method: 'POST',
      body: JSON.stringify(input)
    }),
  menuReport: (days: number) =>
    request<{ days: number; tracked: boolean; rows: import('../../utils/relatorioCardapio').MenuReportRow[] }>(
      `/api/storefront/menu-report?days=${days}`
    ),
  /** Lia gera a foto do produto a partir do nome e da descrição. */
  liaProductPhoto: (input: { name: string; description: string; category: string }) =>
    request<{ dataUrl: string; engine: 'gpt' | 'flux'; model: string }>('/api/ai-agents/lia/product-photo', {
      method: 'POST',
      body: JSON.stringify(input)
    }),
  automations: () => request<AutomationsResponse>('/api/automations'),
  saveAutomations: (settings: AutomationSettings) =>
    request<AutomationSettings>('/api/automations', { method: 'PUT', body: JSON.stringify(settings) }),
  storefrontQuote: (
    slug: string,
    payload: {
      fulfillment: 'delivery' | 'pickup';
      subtotal: number;
      address?: StorefrontCustomerAddress;
      couponCode?: string;
      customerPhone?: string;
    }
  ) =>
    request<{
      fee: number;
      minimumOrder: number;
      total: number;
      zoneId?: string;
      discount: number;
      couponError?: string;
    }>(
      `/api/storefront/public/${encodeURIComponent(slug)}/quote`,
      { method: 'POST', body: JSON.stringify(payload) },
      false
    ),
  checkStorefrontCoupon: (
    slug: string,
    payload: { code: string; subtotal: number; fulfillment: 'delivery' | 'pickup'; customerPhone: string }
  ) =>
    request<PublicCoupon>(
      `/api/storefront/public/${encodeURIComponent(slug)}/coupon`,
      { method: 'POST', body: JSON.stringify(payload) },
      false
    ),
  reviewStorefrontOrder: (token: string, rating: number, comment: string, entregador?: number) =>
    request<StorefrontOrder>(
      `/api/storefront/public/orders/${encodeURIComponent(token)}/review`,
      { method: 'POST', body: JSON.stringify({ rating, comment, entregador }) },
      false
    ),
  reviews: (days: number) => request<ReviewSummary>(`/api/storefront/reviews?days=${days}`),
  promotions: () => request<Promotion[]>('/api/promotions'),
  createPromotion: (payload: PromotionInput) =>
    request<Promotion>('/api/promotions', { method: 'POST', body: JSON.stringify(payload) }),
  updatePromotion: (id: string, payload: PromotionInput) =>
    request<Promotion>(`/api/promotions/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deletePromotion: (id: string) => requestNoContent(`/api/promotions/${encodeURIComponent(id)}`),
  coupons: () => request<CouponWithUses[]>('/api/coupons'),
  createCoupon: (payload: CouponPayload) =>
    request<CouponWithUses>('/api/coupons', { method: 'POST', body: JSON.stringify(payload) }),
  updateCoupon: (id: string, payload: CouponPayload) =>
    request<CouponWithUses>(`/api/coupons/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteCoupon: (id: string) => requestNoContent(`/api/coupons/${id}`),
  couriers: () => request<Courier[]>('/api/couriers'),
  /** Entregadores com posição recente (mapa "Em rota" do gestor de pedidos). */
  courierLocations: () =>
    request<{ courierId: string; name: string; latitude: number; longitude: number; at: string }[]>(
      '/api/couriers/locations'
    ),
  createCourier: (payload: CourierPayload) =>
    request<Courier>('/api/couriers', { method: 'POST', body: JSON.stringify(payload) }),
  updateCourier: (id: string, payload: CourierPayload) =>
    request<Courier>(`/api/couriers/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteCourier: (id: string) => requestNoContent(`/api/couriers/${id}`),
  /** Folga de hoje (some da escolha do entregador até o fim do dia). */
  setCourierDayOff: (id: string, today: boolean) =>
    request<Courier>(`/api/couriers/${encodeURIComponent(id)}/folga`, {
      method: 'POST',
      body: JSON.stringify({ today })
    }),
  courierReport: (from: string, to: string) => request<CourierReport>(`/api/couriers/report?from=${from}&to=${to}`),
  /** Escolhe o entregador; ele recebe os dados da entrega no WhatsApp (`resend`: manda de novo ao mesmo). */
  assignCourier: (orderId: string, courierId: string, resend = false) =>
    request<
      StorefrontOrder & {
        courierNotice?: { status: 'sent' } | { status: 'no-phone' | 'whatsapp-off' | 'failed'; message: string };
      }
    >(`/api/storefront/orders/${orderId}/courier`, {
      method: 'PATCH',
      body: JSON.stringify({ courierId, ...(resend ? { resend: true } : {}) })
    }),
  /** Entregador da rede para um pedido: situação da chamada, chamar e desistir. */
  redeDoPedido: (orderId: string) => request<ChamadaDaRede>(`/api/rede-loja/pedidos/${encodeURIComponent(orderId)}`),
  checkinDaLoja: () => request<CheckinNoGestor>('/api/rede-loja/checkin'),
  mudarCheckin: (ligado: boolean, dias: 7 | 30) =>
    request<CheckinNoGestor>('/api/rede-loja/checkin', { method: 'PUT', body: JSON.stringify({ ligado, dias }) }),
  novoCheckin: (dias: 7 | 30) =>
    request<CheckinNoGestor>('/api/rede-loja/checkin/novo', { method: 'POST', body: JSON.stringify({ dias }) }),
  freteDaRede: () =>
    request<{
      config: import('../../utils/freteRede').ConfigDaRede;
      campanhas: import('../../utils/freteRede').CampanhaDeFrete[];
    }>('/api/admin/frete-rede'),
  salvarFreteDaRede: (config: import('../../utils/freteRede').ConfigDaRede) =>
    request<{ config: import('../../utils/freteRede').ConfigDaRede }>('/api/admin/frete-rede/config', {
      method: 'PUT',
      body: JSON.stringify(config)
    }),
  salvarCampanhaDeFrete: (campanha: Record<string, unknown>) =>
    request<{ campanha: import('../../utils/freteRede').CampanhaDeFrete }>('/api/admin/frete-rede/campanhas', {
      method: 'POST',
      body: JSON.stringify(campanha)
    }),
  margemDaRede: () => request<MargemDaRede>('/api/admin/frete-rede/margem'),
  repasses: (quarta?: string) =>
    request<{ quarta: string; proxima: string; linhas: LinhaDoRepasse[] }>(
      `/api/admin/repasses${quarta ? `?quarta=${quarta}` : ''}`
    ),
  marcarRepasse: (entregadorId: string, quarta: string) =>
    request<{ linha: LinhaDoRepasse }>(
      `/api/admin/repasses/${encodeURIComponent(entregadorId)}/${encodeURIComponent(quarta)}/pagar`,
      { method: 'POST' }
    ),
  planilhaDeRepasses,
  monitorDeEntregadores: () => request<{ entregadores: EntregadorNoMonitor[] }>('/api/rede-loja/monitor'),
  avaliarEntregador: (orderId: string, nota: number) =>
    request<ChamadaDaRede>(`/api/rede-loja/pedidos/${encodeURIComponent(orderId)}/avaliar`, {
      method: 'POST',
      body: JSON.stringify({ nota })
    }),
  redeAutomatica: () => request<{ automatico: boolean }>('/api/rede-loja/automatico'),
  mudarRedeAutomatica: (automatico: boolean) =>
    request<{ automatico: boolean }>('/api/rede-loja/automatico', {
      method: 'PUT',
      body: JSON.stringify({ automatico })
    }),
  chamarRede: (orderId: string) =>
    request<ChamadaDaRede>(`/api/rede-loja/pedidos/${encodeURIComponent(orderId)}/chamar`, { method: 'POST' }),
  cancelarRede: (orderId: string) =>
    request<{ ok: true }>(`/api/rede-loja/pedidos/${encodeURIComponent(orderId)}`, { method: 'DELETE' }),
  conversaDaLoja: (orderId: string, ler = false) =>
    request<import('../../components/chat/ConversaRede').ConversaCarregada>(
      `/api/rede-chat/loja/${encodeURIComponent(orderId)}${ler ? '?ler=1' : ''}`
    ),
  enviarMensagemDaLoja: (orderId: string, texto: string) =>
    request<import('../../components/chat/ConversaRede').ConversaCarregada>(
      `/api/rede-chat/loja/${encodeURIComponent(orderId)}`,
      { method: 'POST', body: JSON.stringify({ texto }) }
    ),
  createStorefrontOrder: (slug: string, payload: Record<string, unknown>) =>
    request<StorefrontOrder>(
      `/api/storefront/public/${encodeURIComponent(slug)}/orders`,
      { method: 'POST', body: JSON.stringify(payload) },
      false
    ),
  confirmPixPayment: (token: string) =>
    request<{ ok: boolean }>(
      `/api/storefront/public/orders/${encodeURIComponent(token)}/pix-paid`,
      { method: 'POST' },
      false
    ),
  setOrderPaid: (id: string, paid: boolean) =>
    request<StorefrontOrder>(`/api/storefront/orders/${encodeURIComponent(id)}/payment`, {
      method: 'PATCH',
      body: JSON.stringify({ paid })
    }),
  menuImportStatus: () =>
    request<{ configured: boolean; dailyLimit: number; remainingToday: number }>('/api/storefront/catalog/ai-import'),
  importMenuWithAi: (payload: { files: { name: string; mediaType: string; data: string }[]; text?: string }) =>
    request<ParsedMenu>('/api/storefront/catalog/ai-import', { method: 'POST', body: JSON.stringify(payload) }),
  publicStorefrontOrder: (token: string) =>
    request<PublicOrder>(`/api/storefront/public/orders/${encodeURIComponent(token)}`, undefined, false),
  renewPixCharge: (token: string) =>
    request<PublicPixCharge>(
      `/api/storefront/public/orders/${encodeURIComponent(token)}/pix-charge`,
      { method: 'POST', body: '{}' },
      false
    ),
  paymentGateways: () => request<PaymentGatewayView>('/api/payments/settings'),
  savePaymentGateways: (payload: PaymentGatewayPayload) =>
    request<PaymentGatewayView>('/api/payments/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  testPaymentGateway: (provider: OnlinePaymentProvider, credential?: string) =>
    request<{ ok: boolean; message: string }>('/api/payments/settings/test', {
      method: 'POST',
      body: JSON.stringify({ provider, credential })
    }),
  pointTerminals: () => request<PointTerminal[]>('/api/payments/point/terminals'),
  setPointPdvMode: (id: string) =>
    request<PointTerminal>(`/api/payments/point/terminals/${encodeURIComponent(id)}/pdv-mode`, { method: 'POST' }),
  paymentStatus: () =>
    request<{ pixProvider: OnlinePaymentProvider | null; pointReady: boolean; terminalName?: string }>(
      '/api/payments/status'
    ),
  startPointCharge: (orderId: string, method: 'credit_card' | 'debit_card') =>
    request<OnlineChargeView>(`/api/payments/orders/${encodeURIComponent(orderId)}/point`, {
      method: 'POST',
      body: JSON.stringify({ method })
    }),
  pointCharge: (orderId: string) =>
    request<OnlineChargeView>(`/api/payments/orders/${encodeURIComponent(orderId)}/point`),
  cancelPointCharge: (orderId: string) =>
    request<OnlineChargeView>(`/api/payments/orders/${encodeURIComponent(orderId)}/point/cancel`, { method: 'POST' }),
  refundOrderPayment: (orderId: string) =>
    request<OnlineChargeView>(`/api/payments/orders/${encodeURIComponent(orderId)}/refund`, { method: 'POST' }),
  crmCustomers: () => request<CrmCustomer[]>('/api/crm/customers'),
  /** Vendas por plataforma nos últimos 7, 30 ou 90 dias. */
  crmChannels: (days: 7 | 30 | 90) =>
    request<{ days: number; socialTracking: boolean; channels: import('../../utils/canalDeVenda').ChannelSales[] }>(
      `/api/crm/channels?dias=${days}`
    ),
  /** Vendas do 99Food e do iFood lançadas à mão (só para o CRM, não viram comanda). */
  platformSales: () => request<import('../../utils/canalDeVenda').PlatformSale[]>('/api/crm/platform-sales'),
  createPlatformSale: (payload: {
    platform: import('../../utils/canalDeVenda').Marketplace;
    day: string;
    orders: number;
    total: number;
  }) =>
    request<import('../../utils/canalDeVenda').PlatformSale>('/api/crm/platform-sales', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deletePlatformSale: (id: string) => requestNoContent(`/api/crm/platform-sales/${encodeURIComponent(id)}`),
  printSettings: () => request<PrintSettingsView>('/api/printing/settings'),
  savePrintSettings: (payload: PrintSettingsView) =>
    request<PrintSettingsView>('/api/printing/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  printJobs: (limit?: number) => request<PrintJob[]>(`/api/printing/jobs${limit ? `?limit=${limit}` : ''}`),
  /** PDV: nome do WhatsApp (ou do último pedido), último endereço e histórico de um telefone. */
  customerLookup: (phone: string) =>
    request<{
      name?: string;
      source?: 'whatsapp' | 'order';
      orders?: number;
      address?: StorefrontCustomerAddress;
      history?: CustomerHistory;
    }>(`/api/storefront/customer-lookup?phone=${encodeURIComponent(phone)}`),
  /** Conversas recentes do WhatsApp com a situação do robô (painel ao lado do WhatsApp). */
  robotConversations: () =>
    request<{
      enabled: boolean;
      configured: boolean;
      /** Quem responde: a IA ou as respostas automáticas (sem IA). */
      mode?: 'ai' | 'rules';
      conversations: {
        contact: string;
        name: string;
        lastAt: string;
        lastText: string;
        robot: { state: 'on' | 'off' | 'paused' | 'human'; until?: string };
      }[];
    }>('/api/ai-attendant/conversations'),
  pauseRobot: (contact: string, hours = 12) =>
    request<{ contact: string; until: string }>(`/api/ai-attendant/handoffs/${encodeURIComponent(contact)}`, {
      method: 'POST',
      body: JSON.stringify({ hours })
    }),

  /** Tira os pedidos encerrados da coluna de finalizados (sem apagar nada). */
  clearFinishedOrders: () => request<{ cleared: number }>('/api/storefront/orders/clear-finished', { method: 'POST' }),
  claimPrintJob: (stationId: string) =>
    request<{ job: PrintJob; order: StorefrontOrder } | null>('/api/printing/jobs/claim', {
      method: 'POST',
      body: JSON.stringify({ stationId })
    }),
  reportPrintJob: (id: string, stationId: string, problem: string | null) =>
    request<PrintJob>(`/api/printing/jobs/${encodeURIComponent(id)}/result`, {
      method: 'POST',
      body: JSON.stringify({ stationId, problem })
    }),
  retryPrintJob: (id: string) =>
    request<PrintJob>(`/api/printing/jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
  cancelPrintJob: (id: string) =>
    request<PrintJob>(`/api/printing/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  markOrderPrinted: (id: string) =>
    request<{ printedAt: string }>(`/api/printing/orders/${encodeURIComponent(id)}/printed`, { method: 'POST' }),
  attendant: () => request<AttendantStatus>('/api/ai-attendant'),
  saveAttendant: (payload: { enabled: boolean; instructions: string; takeOrders: boolean }) =>
    request<{ enabled: boolean; instructions: string; takeOrders: boolean }>('/api/ai-attendant', {
      method: 'PUT',
      body: JSON.stringify(payload)
    }),
  testAttendant: (messages: { role: 'user' | 'assistant'; content: string }[], instructions: string) =>
    request<{ reply: string; handoff: boolean }>('/api/ai-attendant/test', {
      method: 'POST',
      body: JSON.stringify({ messages, instructions })
    }),
  releaseAttendantHandoff: (contact: string) =>
    requestNoContent(`/api/ai-attendant/handoffs/${encodeURIComponent(contact)}`),
  campaigns: () => request<CampaignView[]>('/api/crm/campaigns'),
  createCampaign: (payload: CampaignPayload) =>
    request<CampaignView>('/api/crm/campaigns', { method: 'POST', body: JSON.stringify(payload) }),
  markCampaignSent: (id: string, customerId: string, sent = true) =>
    request<CampaignView>(`/api/crm/campaigns/${encodeURIComponent(id)}/recipients/${encodeURIComponent(customerId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ sent })
    }),
  deleteCampaign: (id: string) => requestNoContent(`/api/crm/campaigns/${encodeURIComponent(id)}`),
  crmCustomer: (id: string) => request<CrmCustomerProfile>(`/api/crm/customers/${encodeURIComponent(id)}`),
  saveCrmCustomer: (id: string, tags: string[], notes: string) =>
    request<{ tags: string[]; notes: string }>(`/api/crm/customers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ tags, notes })
    }),
  crmLeads: () => request<{ leads: CrmLead[]; whatsappSuggestions: WhatsappLeadSuggestion[] }>('/api/crm/leads'),
  ignoreCrmSuggestion: (phone: string, name = '') =>
    request<void>('/api/crm/leads/ignore', { method: 'POST', body: JSON.stringify({ phone, name }) }),
  /** Várias lojas na mesma conta. */
  stores: () =>
    request<{
      stores: { id: string; name: string; city: string; main: boolean }[];
      activeId: string;
      limit: number;
      canSwitch: boolean;
    }>('/api/stores'),
  createStore: (input: { name: string; city: string }) =>
    request<{ id: string; name: string; city: string; main: boolean }>('/api/stores', {
      method: 'POST',
      body: JSON.stringify(input)
    }),
  /** Acesso de suporte: entra na conta do cliente por até 2 horas (só administrador). */
  startSupportSession: (userId: string) =>
    request<{ token: string; expiresAt: string; user: Omit<SessionUser, 'token' | 'support'> }>(
      `/api/access/admin/users/${encodeURIComponent(userId)}/support-session`,
      { method: 'POST' }
    ),
  setStoreLimit: (userId: string, limit: number) =>
    request<{ storeLimit: number }>(`/api/access/admin/users/${encodeURIComponent(userId)}/store-limit`, {
      method: 'PUT',
      body: JSON.stringify({ limit })
    }),
  crmIgnored: () => request<{ id: string; phone: string; name: string; createdAt: string }[]>('/api/crm/leads/ignored'),
  restoreCrmIgnored: (id: string) =>
    request<void>(`/api/crm/leads/ignored/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  createCrmLead: (payload: {
    name: string;
    phone: string;
    email?: string;
    notes?: string;
    source?: 'manual' | 'whatsapp';
  }) => request<CrmLead>('/api/crm/leads', { method: 'POST', body: JSON.stringify(payload) }),
  updateCrmLead: (id: string, changes: { status?: CrmLead['status']; notes?: string }) =>
    request<CrmLead>(`/api/crm/leads/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) }),
  deleteCrmLead: (id: string) => requestNoContent(`/api/crm/leads/${encodeURIComponent(id)}`),
  /** Aviso no celular do cliente (Web Push) na página de acompanhamento. */
  pushPublicKey: () => request<{ publicKey: string }>('/api/storefront/push/key', {}, false),
  subscribeOrderPush: (token: string, subscription: unknown) =>
    request<{ ok: boolean }>(
      `/api/storefront/public/orders/${encodeURIComponent(token)}/push`,
      { method: 'POST', body: JSON.stringify({ subscription }) },
      false
    ),
  unsubscribeOrderPush: (token: string, endpoint: string) =>
    request<{ ok: boolean }>(
      `/api/storefront/public/orders/${encodeURIComponent(token)}/push`,
      { method: 'DELETE', body: JSON.stringify({ endpoint }) },
      false
    ),
  /** Saldo de cashback: só aparece com o passe (o cliente confirmou o WhatsApp com o código). */
  storefrontCashback: (slug: string, customerPhone: string, pass?: string) =>
    request<CashbackBalance & { enabled: boolean; verified?: boolean; canVerify?: boolean }>(
      `/api/storefront/public/${encodeURIComponent(slug)}/cashback`,
      { method: 'POST', body: JSON.stringify({ customerPhone, pass }) },
      false
    ),
  storefrontCashbackCode: (slug: string, customerPhone: string) =>
    request<{ resendAfterMs: number }>(
      `/api/storefront/public/${encodeURIComponent(slug)}/cashback/code`,
      { method: 'POST', body: JSON.stringify({ customerPhone }) },
      false
    ),
  storefrontCashbackConfirm: (slug: string, customerPhone: string, code: string) =>
    request<CashbackBalance & { enabled: boolean; verified: boolean; pass: string; expiresAt: string }>(
      `/api/storefront/public/${encodeURIComponent(slug)}/cashback/confirm`,
      { method: 'POST', body: JSON.stringify({ customerPhone, code }) },
      false
    ),
  saveStorefrontCheckout: (slug: string, payload: Record<string, unknown>) =>
    request<null>(
      `/api/storefront/public/${encodeURIComponent(slug)}/checkouts`,
      { method: 'POST', body: JSON.stringify(payload) },
      false
    ),
  retentionRecovery: () => request<RecoverySummary>('/api/retention/recovery'),
  updateRecovery: (id: string, status: 'open' | 'contacted' | 'dismissed') =>
    request<AbandonedCheckout>(`/api/retention/recovery/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    }),
  cashbackOverview: () => request<CashbackOverview>('/api/retention/cashback'),
  adminPlanCoupons: () => request<{ coupons: AdminPlanCoupon[] }>('/api/access/admin/plan-coupons'),
  answerNps: (score: number, comment: string) =>
    request<{ ok: boolean }>('/api/access/nps', { method: 'POST', body: JSON.stringify({ score, comment }) }),
  adminNps: () =>
    request<{
      answers: number;
      promoters: number;
      passives: number;
      detractors: number;
      nps: number | null;
      responses: { id: string; businessName: string; score: number; comment?: string; createdAt: string }[];
    }>('/api/access/admin/nps'),
  createPlanCoupon: (
    coupon: Pick<AdminPlanCoupon, 'code' | 'percentOff' | 'plans' | 'firstPaymentOnly' | 'maxUses' | 'expiresOn'>
  ) =>
    request<{ coupon: AdminPlanCoupon }>('/api/access/admin/plan-coupons', {
      method: 'POST',
      body: JSON.stringify(coupon)
    }),
  setPlanCouponActive: (id: string, active: boolean) =>
    request<{ coupon: AdminPlanCoupon }>(`/api/access/admin/plan-coupons/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ active })
    }),
  cash: () => request<{ current: CashSessionView | null; history: CashSessionView[] }>('/api/cash'),
  openCash: (openingAmount: string) =>
    request<CashSessionView>('/api/cash/open', { method: 'POST', body: JSON.stringify({ openingAmount }) }),
  cashMovement: (type: 'withdrawal' | 'deposit', amount: string, note: string) =>
    request<CashSessionView>('/api/cash/movements', { method: 'POST', body: JSON.stringify({ type, amount, note }) }),
  closeCash: (countedCash: string, note: string) =>
    request<CashSessionView>('/api/cash/close', { method: 'POST', body: JSON.stringify({ countedCash, note }) }),
  courierLink: (id: string, renew = false) =>
    request<{ token: string }>(`/api/couriers/${encodeURIComponent(id)}/link`, {
      method: 'POST',
      body: JSON.stringify({ renew })
    }),
  publicCourier: (token: string) =>
    request<CourierView>(`/api/couriers/public/${encodeURIComponent(token)}`, undefined, false),
  courierAction: (token: string, orderId: string, action: 'picked' | 'delivered') =>
    request<unknown>(
      `/api/couriers/public/${encodeURIComponent(token)}/orders/${encodeURIComponent(orderId)}`,
      { method: 'POST', body: JSON.stringify({ action }) },
      false
    ),
  courierLocation: (token: string, point: { latitude: number; longitude: number; accuracy?: number }) =>
    request<{ sharing: boolean }>(
      `/api/couriers/public/${encodeURIComponent(token)}/location`,
      { method: 'POST', body: JSON.stringify(point) },
      false
    ),
  team: () => request<{ members: TeamMember[] }>('/api/team'),
  addTeamMember: (payload: { name: string; email: string; role: MemberRole }) =>
    request<{ member: TeamMember; link: string; expiresInDays: number }>('/api/team', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  updateTeamMember: (id: string, role: MemberRole) =>
    request<{ member: TeamMember }>(`/api/team/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ role })
    }),
  teamMemberLink: (id: string) =>
    request<{ link: string; expiresInDays: number }>(`/api/team/${encodeURIComponent(id)}/link`, { method: 'POST' }),
  removeTeamMember: (id: string) => requestNoContent(`/api/team/${encodeURIComponent(id)}`),
  backups: () => request<{ backups: BackupFile[]; settings: BackupSettings }>('/api/backup'),
  createBackup: () => request<{ backup: BackupFile }>('/api/backup', { method: 'POST' }),
  downloadBackup,
  restoreBackup: (name: string) =>
    request<BackupRestoreResult>('/api/backup/restore', { method: 'POST', body: JSON.stringify({ name }) }),
  restoreBackupFile: (file: File) =>
    request<BackupRestoreResult>('/api/backup/restore/upload', {
      method: 'POST',
      body: file,
      headers: { 'Content-Type': 'application/octet-stream' }
    }),
  saveBackupSettings: (extraDirectory: string) =>
    request<{ settings: BackupSettings }>('/api/backup/settings', {
      method: 'PUT',
      body: JSON.stringify({ extraDirectory })
    }),
  stock: () => request<StockOverview>('/api/stock'),
  stockAlerts: () => request<StockAlerts>('/api/stock/alerts'),
  createIngredient: (payload: IngredientPayload) =>
    request<Ingredient>('/api/stock/ingredients', { method: 'POST', body: JSON.stringify(payload) }),
  updateIngredient: (id: string, payload: IngredientPayload) =>
    request<Ingredient>(`/api/stock/ingredients/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    }),
  deleteIngredient: (id: string) => requestNoContent(`/api/stock/ingredients/${encodeURIComponent(id)}`),
  stockMovement: (id: string, payload: StockMovementPayload) =>
    request<{ ingredient: Ingredient; movement: StockMovement }>(
      `/api/stock/ingredients/${encodeURIComponent(id)}/movements`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  stockMovements: (ingredientId?: string) =>
    request<StockMovement[]>(
      `/api/stock/movements${ingredientId ? `?ingredientId=${encodeURIComponent(ingredientId)}` : ''}`
    ),
  saveRecipe: (payload: { productId: string; optionId?: string; lines: RecipeLine[] }) =>
    request<Recipe | null>('/api/stock/recipes', { method: 'PUT', body: JSON.stringify(payload) }),
  stockReport: (from: string, to: string) => request<CmvReport>(`/api/stock/report?from=${from}&to=${to}`),
  activity: (filter: { from?: string; to?: string; user?: string; category?: string }) =>
    request<ActivityList>(
      `/api/activity?${new URLSearchParams(Object.entries(filter).filter((entry): entry is [string, string] => Boolean(entry[1])))}`
    ),
  statusNotices: () => request<StatusNoticesView>('/api/status-notices'),
  /** Primeiros passos do Início: o que a loja já configurou. */
  firstSteps: () =>
    request<{ done: Partial<Record<import('../../utils/primeirosPassos').FirstStepId, boolean>> }>('/api/first-steps'),
  /** Respostas automáticas do WhatsApp sem IA (grátis). */
  autoReplies: () =>
    request<{ settings: AutoReplySettings; whatsappConnected: boolean; aiActive: boolean }>('/api/auto-replies'),
  saveAutoReplies: (settings: AutoReplySettings) =>
    request<{ settings: AutoReplySettings; whatsappConnected: boolean; aiActive: boolean }>('/api/auto-replies', {
      method: 'PUT',
      body: JSON.stringify(settings)
    }),
  saveStatusNotices: (steps: NoticeSettings['steps']) =>
    request<StatusNoticesView>('/api/status-notices', { method: 'PUT', body: JSON.stringify({ steps }) })
};

/** Para módulos de API em arquivos próprios (ex.: security.ts), sem inchar o objeto `api`. */
export { request as apiRequest };
