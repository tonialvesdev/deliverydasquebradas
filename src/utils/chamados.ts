/**
 * Chamados de suporte: a loja abre pelo painel (Configurações → Suporte), a equipe Delivery das Quebradas recebe o aviso no
 * WhatsApp/e-mail e responde pelo painel de administração. A conversa fica no chamado, dos dois lados.
 */

export type TicketCategory = 'problem' | 'question' | 'billing' | 'suggestion';
export type TicketStatus = 'open' | 'in_progress' | 'resolved';

export const TICKET_CATEGORIES: { id: TicketCategory; label: string }[] = [
  { id: 'problem', label: 'Algo não funciona' },
  { id: 'question', label: 'Dúvida de como usar' },
  { id: 'billing', label: 'Plano e pagamento' },
  { id: 'suggestion', label: 'Sugestão' }
];

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Aberto',
  in_progress: 'Em andamento',
  resolved: 'Resolvido'
};

export type TicketMessage = {
  id: string;
  /** Quem escreveu: a loja ou a equipe Delivery das Quebradas. */
  from: 'store' | 'team';
  authorName: string;
  text: string;
  at: string;
};

export type SupportTicket = {
  id: string;
  /** Número curto para falar do chamado ("chamado #12"). */
  number: number;
  businessId: string;
  businessName: string;
  userId: string;
  userName: string;
  category: TicketCategory;
  subject: string;
  status: TicketStatus;
  messages: TicketMessage[];
  /** Onde a pessoa estava e de onde abriu (ajuda a achar o problema). */
  context?: { page?: string; app?: string };
  createdAt: string;
  updatedAt: string;
  /** Última resposta da equipe que a loja ainda não viu. */
  unreadByStore?: boolean;
};

export const TICKET_LIMITS = { subject: 120, message: 4000 };

const clip = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** Confere o que a loja mandou para abrir um chamado. */
export function ticketInput(body: unknown): { category: TicketCategory; subject: string; message: string } | string {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const category = TICKET_CATEGORIES.some((item) => item.id === input.category)
    ? (input.category as TicketCategory)
    : 'question';
  const subject = clip(input.subject, TICKET_LIMITS.subject);
  const message = clip(input.message, TICKET_LIMITS.message);
  if (subject.length < 3) return 'Escreva um assunto curto (ex.: "Impressora não imprime").';
  if (message.length < 5) return 'Conte o que aconteceu ou o que você precisa.';
  return { category, subject, message };
}

export const ticketText = (value: unknown) => clip(value, TICKET_LIMITS.message);
