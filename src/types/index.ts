export type ScoreCategory = 'marketing' | 'ticket' | 'sales' | 'loyalty' | 'traffic' | 'offer';
export type ScoreCategories = Record<ScoreCategory, number>;
export type UserRole = 'user' | 'traffic_client' | 'admin';
export type SubscriptionPlanId = 'traffic_management' | 'crm_ai';
export type SubscriptionStatus = 'pending' | 'active' | 'past_due' | 'cancelled' | 'expired';
export type AgentId = 'delivery_diagnostic' | 'leo' | 'bia' | 'nina' | 'max' | 'lia' | 'dante' | 'bruno';

export interface User { id: string; name: string; email: string; password?: string; businessId: string; createdAt: string; role?: UserRole; avatarUrl?: string; }
export interface SessionUser extends User { token: string; }
export interface Subscription {
  id: string;
  userId: string;
  planId: SubscriptionPlanId;
  status: SubscriptionStatus;
  startedAt?: string;
  currentPeriodEndsAt?: string;
  cancelledAt?: string;
  externalReference?: string;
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
  currentPlans: SubscriptionPlanId[];
  trafficStatus: SubscriptionStatus | 'none';
  crmAiStatus: SubscriptionStatus | 'none';
  isAdmin: boolean;
  periodStart: string;
  periodEnd: string;
  agents: AgentAccess[];
}
export interface Business { id: string; userId: string; name: string; segment: string; city: string; state: string; description: string; averageTicket: number; monthlyRevenue: number; monthlyOrders: number; monthlyAdsInvestment: number; mainSalesChannel: string; secondarySalesChannels: string[]; instagram: string; whatsapp: string; website: string; goal: string; createdAt: string; updatedAt: string; }
export interface Product { id: string; businessId: string; name: string; category: string; price: number; cost: number; active: boolean; salesVolume: number; createdAt: string; }
export interface Customer { id: string; businessId: string; name: string; phone: string; totalOrders: number; totalSpent: number; averageTicket: number; lastOrderAt: string; createdAt: string; }
export interface Order { id: string; businessId: string; customerId: string; total: number; items: string[]; channel: string; status: string; createdAt: string; }

export interface Recommendation { title: string; description: string; category: ScoreCategory; }

/** Aviso sobre dado informado que não bate com o resto — ver coherence.ts. */
export interface CoherenceIssue {
  field?: string;
  severity: 'atencao' | 'erro';
  message: string;
  suggestion?: string;
}

export interface WeekdayShare { weekday: number; label: string; short: string; orders: number; share: number; index: number; }
export interface ChannelShare { channel: string; orders: number; share: number; }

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

export interface DashboardData { user: User; business: Business; diagnostic: Diagnostic; access: AccessSummary; }
export interface OrderImportIssue { line: number; message: string; }
export interface OrderImportResult { imported: number; skipped: number; issues: OrderImportIssue[]; diagnostic: Diagnostic; }
export interface SalesPeriodMetrics { from: string; to: string; revenue: number; orders: number; averageTicket: number; }
export interface SalesPeriodSummary { current: SalesPeriodMetrics; previous: SalesPeriodMetrics; }

export interface WhatsAppStatus {
  configured: boolean;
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
  capiReady: boolean;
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
