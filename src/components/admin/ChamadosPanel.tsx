import { useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api/client';
import { TICKET_CATEGORIES, TICKET_STATUS_LABEL, type SupportTicket, type TicketStatus } from '../../utils/chamados';
import { TicketThread } from '../suporte/TicketThread';

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const categoryLabel = (id: string) => TICKET_CATEGORIES.find((item) => item.id === id)?.label ?? id;

/** Chamados das lojas (administrador e atendente): responder e mudar a situação. */
export function ChamadosPanel() {
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [openId, setOpenId] = useState('');

  const load = () =>
    api
      .adminTickets()
      .then((result) => setTickets(result.tickets))
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
  useEffect(() => {
    void load();
  }, []);

  const visible = useMemo(
    () => (tickets ?? []).filter((ticket) => filter === 'all' || ticket.status !== 'resolved'),
    [tickets, filter]
  );
  const pending = (tickets ?? []).filter((ticket) => ticket.status !== 'resolved').length;

  const setStatus = async (ticket: SupportTicket, status: TicketStatus) => {
    try {
      await api.adminTicketStatus(ticket.id, status);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível mudar.');
    }
  };

  return (
    <div className="admin-chamados">
      <div className="admin-toolbar">
        <span>
          {pending} {pending === 1 ? 'chamado pendente' : 'chamados pendentes'}
        </span>
        <button type="button" aria-pressed={filter === 'pending'} onClick={() => setFilter('pending')}>
          Pendentes
        </button>
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
          Todos
        </button>
      </div>
      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}
      {!tickets && !error && <p className="admin-empty ui-loading">Carregando…</p>}
      {tickets && !visible.length && (
        <p className="admin-empty">Nenhum chamado {filter === 'pending' ? 'pendente' : ''}.</p>
      )}
      <div className="admin-list">
        {visible.map((ticket) => (
          <article key={ticket.id} className="admin-user">
            <header>
              <button
                type="button"
                className="admin-chamado-abrir"
                onClick={() => setOpenId(openId === ticket.id ? '' : ticket.id)}
              >
                <strong>
                  #{ticket.number} · {ticket.subject}
                </strong>
                <small>
                  {ticket.businessName} · {ticket.userName} · {categoryLabel(ticket.category)} ·{' '}
                  {when(ticket.createdAt)}
                  {ticket.context?.app ? ` · ${ticket.context.app}` : ''}
                  {ticket.context?.page ? ` · ${ticket.context.page}` : ''}
                </small>
              </button>
              <span className="admin-badges">
                <em className={`ticket-status is-${ticket.status}`}>{TICKET_STATUS_LABEL[ticket.status]}</em>
              </span>
            </header>
            {openId === ticket.id && (
              <>
                <TicketThread
                  ticket={ticket}
                  side="team"
                  onReply={async (text) => {
                    await api.adminReplyTicket(ticket.id, text);
                    await load();
                  }}
                />
                <footer>
                  {ticket.status !== 'in_progress' && (
                    <button type="button" onClick={() => void setStatus(ticket, 'in_progress')}>
                      Em andamento
                    </button>
                  )}
                  {ticket.status !== 'resolved' && (
                    <button type="button" onClick={() => void setStatus(ticket, 'resolved')}>
                      Marcar como resolvido
                    </button>
                  )}
                  {ticket.status === 'resolved' && (
                    <button type="button" onClick={() => void setStatus(ticket, 'open')}>
                      Reabrir
                    </button>
                  )}
                </footer>
              </>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
