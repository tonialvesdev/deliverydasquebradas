import { useState, type FormEvent } from 'react';
import { TICKET_STATUS_LABEL, type SupportTicket } from '../../utils/chamados';

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Conversa do chamado (loja e equipe Delivery das Quebradas) com a caixa de resposta. Usada nos dois lados. */
export function TicketThread({
  ticket,
  side,
  onReply
}: {
  ticket: SupportTicket;
  /** Quem está vendo: a mensagem do próprio lado fica à direita. */
  side: 'store' | 'team';
  onReply: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (text.trim().length < 2) return;
    setSending(true);
    setError('');
    try {
      await onReply(text.trim());
      setText('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível enviar.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="ticket-thread">
      <ol className="ticket-messages">
        {ticket.messages.map((message) => (
          <li key={message.id} className={message.from === side ? 'is-mine' : 'is-theirs'}>
            <small>
              <b>{message.authorName}</b> · {when(message.at)}
            </small>
            <p>{message.text}</p>
          </li>
        ))}
      </ol>
      <form className="ticket-reply" onSubmit={submit}>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={3}
          maxLength={4000}
          placeholder={
            side === 'store'
              ? ticket.status === 'resolved'
                ? 'Ainda precisa de ajuda? Escreva aqui e o chamado volta a ficar aberto.'
                : 'Escreva para a equipe Delivery das Quebradas…'
              : 'Resposta para a loja (ela recebe um aviso no WhatsApp)…'
          }
          aria-label="Mensagem"
        />
        <div>
          <span className={`ticket-status is-${ticket.status}`}>{TICKET_STATUS_LABEL[ticket.status]}</span>
          <button type="submit" className="button" disabled={sending || text.trim().length < 2}>
            {sending ? 'Enviando…' : 'Enviar'}
          </button>
        </div>
        {error && (
          <p className="store-tool-error" role="alert">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
