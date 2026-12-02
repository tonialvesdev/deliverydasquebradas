import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../services/api/client';
import { TICKET_CATEGORIES, TICKET_STATUS_LABEL, type SupportTicket } from '../../utils/chamados';
import { TicketThread } from './TicketThread';

const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/**
 * Suporte (lado da loja): abrir um chamado para a equipe Delivery das Quebradas e acompanhar as respostas. A equipe é avisada
 * na hora no WhatsApp; a resposta chega aqui e no WhatsApp do responsável pela loja.
 */
export function SupportPanel({ onBack }: { onBack: () => void }) {
  const [tickets, setTickets] = useState<SupportTicket[] | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState('');
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [created, setCreated] = useState(0);

  const load = () =>
    api
      .supportTickets()
      .then((result) => setTickets(result.tickets))
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
  useEffect(() => {
    void load();
  }, []);

  const open = (ticket: SupportTicket) => {
    setOpenId(openId === ticket.id ? '' : ticket.id);
    if (ticket.unreadByStore)
      void api
        .seenSupportTicket(ticket.id)
        .then(load)
        .catch(() => undefined);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setSending(true);
    setError('');
    try {
      const { ticket } = await api.openSupportTicket({
        category: String(data.get('category') ?? 'question'),
        subject: String(data.get('subject') ?? ''),
        message: String(data.get('message') ?? ''),
        page: document.referrer ? new URL(document.referrer).pathname : window.location.pathname,
        app: window.deliverydqDesktop ? 'App do computador' : 'Navegador'
      });
      form.reset();
      setCreating(false);
      setCreated(ticket.number);
      setOpenId(ticket.id);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível abrir o chamado.');
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="operations-module store-tool support-panel">
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Ajuda</p>
        <h1>Suporte</h1>
        <span>
          Algo não funciona ou ficou com dúvida? Abra um chamado: a equipe Delivery das Quebradas é avisada na hora e a
          resposta chega aqui e no WhatsApp do responsável pela loja.
        </span>
      </header>

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {created > 0 && (
        <p className="support-created" role="status">
          Chamado #{created} aberto. A equipe já foi avisada.
        </p>
      )}

      {creating ? (
        <form className="support-new" onSubmit={submit}>
          <label>
            <span>Sobre o quê?</span>
            <select name="category" defaultValue="problem">
              {TICKET_CATEGORIES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Assunto</span>
            <input name="subject" required minLength={3} maxLength={120} placeholder="Ex.: Impressora não imprime" />
          </label>
          <label>
            <span>Conte o que aconteceu</span>
            <textarea
              name="message"
              required
              minLength={5}
              maxLength={4000}
              rows={5}
              placeholder="O que você estava fazendo, o que apareceu na tela e desde quando acontece."
            />
          </label>
          <div className="support-actions">
            <button type="submit" className="button" disabled={sending}>
              {sending ? 'Enviando…' : 'Abrir chamado'}
            </button>
            <button type="button" className="button secondary" onClick={() => setCreating(false)}>
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="support-actions">
          <button
            type="button"
            className="button"
            onClick={() => {
              setCreated(0);
              setCreating(true);
            }}
          >
            Abrir chamado
          </button>
        </div>
      )}

      <h2 className="support-title">Seus chamados</h2>
      {!tickets && !error && <p className="ui-loading">Carregando…</p>}
      {tickets && !tickets.length && <p className="ui-empty is-compact">Nenhum chamado aberto até agora.</p>}
      <ul className="support-list">
        {tickets?.map((ticket) => (
          <li key={ticket.id} className={openId === ticket.id ? 'is-open' : ''}>
            <button
              type="button"
              className="support-row"
              onClick={() => open(ticket)}
              aria-expanded={openId === ticket.id}
            >
              <span>
                <b>
                  #{ticket.number} · {ticket.subject}
                </b>
                <small>
                  Aberto em {day(ticket.createdAt)} · {ticket.messages.length}{' '}
                  {ticket.messages.length === 1 ? 'mensagem' : 'mensagens'}
                </small>
              </span>
              {ticket.unreadByStore && <em className="support-new-reply">Resposta nova</em>}
              <span className={`ticket-status is-${ticket.status}`}>{TICKET_STATUS_LABEL[ticket.status]}</span>
            </button>
            {openId === ticket.id && (
              <TicketThread
                ticket={ticket}
                side="store"
                onReply={async (text) => {
                  await api.replySupportTicket(ticket.id, text);
                  await load();
                }}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
