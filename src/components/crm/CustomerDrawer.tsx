import { useEffect, useState, type FormEvent } from 'react';
import { SALES_CHANNEL_LABEL } from '../../utils/canalDeVenda';
import { api } from '../../services/api/client';
import type { CrmCustomer, CrmCustomerProfile } from '../../types';
import { daysAgoText, LIFECYCLE_LABEL, whatsappLink } from '../../utils/crm';
import { CustomerPrivacy } from './CustomerPrivacy';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '—');
const STATUS_LABEL: Record<string, string> = {
  waiting: 'Aguardando',
  preparing: 'Em preparo',
  delivery: 'Em entrega',
  finished: 'Concluído',
  cancelled: 'Cancelado'
};

/** Ficha do cliente: números, histórico de pedidos, etiquetas e anotações. */
export function CustomerDrawer({
  customerId,
  businessName,
  onClose,
  onSaved,
  onRemoved
}: {
  customerId: string;
  businessName: string;
  onClose: () => void;
  onSaved: (customer: CrmCustomer) => void;
  onRemoved?: (customerId: string) => void;
}) {
  const [profile, setProfile] = useState<CrmCustomerProfile | null>(null);
  const [error, setError] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  // Dados excluídos (LGPD): a ficha mostra só a confirmação.
  const [removedMessage, setRemovedMessage] = useState('');

  useEffect(() => {
    let active = true;
    setProfile(null);
    setError('');
    api
      .crmCustomer(customerId)
      .then((value) => {
        if (!active) return;
        setProfile(value);
        setTags(value.customer.tags);
        setNotes(value.customer.notes);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Não foi possível abrir o cliente.');
      });
    return () => {
      active = false;
    };
  }, [customerId]);

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  const addTag = () => {
    const tag = tagInput.trim().slice(0, 24);
    setTagInput('');
    if (
      !tag ||
      tags.some((item) => item.toLocaleLowerCase('pt-BR') === tag.toLocaleLowerCase('pt-BR')) ||
      tags.length >= 10
    )
      return;
    setTags((current) => [...current, tag]);
    setFeedback('');
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile) return;
    setSaving(true);
    setFeedback('');
    try {
      const saved = await api.saveCrmCustomer(profile.customer.id, tags, notes);
      setTags(saved.tags);
      setNotes(saved.notes);
      onSaved({ ...profile.customer, tags: saved.tags, notes: saved.notes });
      setFeedback('Anotações salvas.');
    } catch (reason) {
      setFeedback(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const customer = profile?.customer;
  const firstName = customer?.name.split(/\s+/)[0] ?? '';
  const link = customer ? whatsappLink(customer.phone, `Oi, ${firstName}! Aqui é da ${businessName}.`) : '';

  return (
    <div className="crm-drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="crm-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Ficha do cliente"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <small>Ficha do cliente</small>
            <h2>{customer?.name ?? 'Carregando…'}</h2>
            {customer && (
              <p>
                {customer.phone || 'Sem telefone'} ·{' '}
                <span className={`crm-stage is-${customer.stage}`}>{LIFECYCLE_LABEL[customer.stage]}</span>
              </p>
            )}
          </div>
          <button type="button" className="crm-drawer-close" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </header>

        {removedMessage && (
          <div className="crm-privacy-done" role="status">
            <strong>Dados excluídos</strong>
            <p>{removedMessage}</p>
            <button type="button" className="store-tool-primary" onClick={onClose}>
              Fechar
            </button>
          </div>
        )}
        {error && (
          <p className="store-tool-error" role="alert">
            {error}
          </p>
        )}
        {!profile && !error && <p className="crm-muted ui-loading">Carregando a ficha…</p>}

        {customer && profile && !removedMessage && (
          <>
            {link && (
              <a className="crm-whatsapp-button" href={link} target="_blank" rel="noreferrer">
                Chamar no WhatsApp
              </a>
            )}
            <dl className="crm-drawer-stats">
              <div>
                <dt>Pedidos</dt>
                <dd>{customer.totalOrders}</dd>
              </div>
              <div>
                <dt>Total gasto</dt>
                <dd>{money(customer.totalSpent)}</dd>
              </div>
              <div>
                <dt>Ticket médio</dt>
                <dd>{money(customer.averageTicket)}</dd>
              </div>
              <div>
                <dt>Último pedido</dt>
                <dd>{daysAgoText(customer.daysSinceLast)}</dd>
              </div>
              <div>
                <dt>Cliente desde</dt>
                <dd>{day(customer.firstOrderAt)}</dd>
              </div>
            </dl>
            {profile.lastAddress && (
              <p className="crm-address">
                <b>Último endereço:</b> {profile.lastAddress}
              </p>
            )}
            {profile.cashback && profile.cashback.balance > 0 && (
              <p className="crm-address">
                <b>Cashback:</b> {money(profile.cashback.balance)} de saldo
                {profile.cashback.nextExpiry
                  ? ` · ${money(profile.cashback.nextExpiry.amount)} vence em ${new Date(profile.cashback.nextExpiry.expiresAt).toLocaleDateString('pt-BR')}`
                  : ''}
              </p>
            )}

            <form className="crm-notes" onSubmit={save}>
              <label>
                <span>Etiquetas</span>
              </label>
              <div className="crm-tags">
                {tags.map((tag) => (
                  <span key={tag} className="crm-tag">
                    {tag}
                    <button
                      type="button"
                      aria-label={`Remover ${tag}`}
                      onClick={() => {
                        setTags((current) => current.filter((item) => item !== tag));
                        setFeedback('');
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
                {tags.length < 10 && (
                  <input
                    value={tagInput}
                    onChange={(event) => setTagInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ',') {
                        event.preventDefault();
                        addTag();
                      }
                    }}
                    onBlur={addTag}
                    placeholder={tags.length ? 'Nova etiqueta' : 'Ex.: VIP, alérgico a camarão'}
                    maxLength={24}
                    aria-label="Nova etiqueta"
                  />
                )}
              </div>
              <label>
                <span>Anotações</span>
                <textarea
                  value={notes}
                  onChange={(event) => {
                    setNotes(event.target.value);
                    setFeedback('');
                  }}
                  maxLength={1000}
                  rows={3}
                  placeholder="Preferências, combinados, observações da equipe…"
                />
              </label>
              <div className="crm-notes-actions">
                <button type="submit" className="store-tool-primary" disabled={saving}>
                  {saving ? 'Salvando…' : 'Salvar anotações'}
                </button>
                {feedback && <small role="status">{feedback}</small>}
              </div>
            </form>

            <section className="crm-history" aria-label="Histórico de pedidos">
              <h3>Pedidos ({profile.orders.length})</h3>
              {profile.orders.length === 0 && (
                <p className="crm-muted">Os pedidos deste cliente vieram de uma planilha importada.</p>
              )}
              {profile.orders.map((order) => (
                <article key={order.id} className={order.status === 'cancelled' ? 'is-cancelled' : ''}>
                  <div>
                    <strong>#{order.orderNumber}</strong>
                    <small>
                      {day(order.createdAt)} · {order.channel ? SALES_CHANNEL_LABEL[order.channel] : order.source}
                      {order.fromAd ? ' (anúncio)' : ''} · {STATUS_LABEL[order.status] ?? order.status}
                    </small>
                  </div>
                  <p>{order.items}</p>
                  <footer>
                    <b>{money(order.total)}</b>
                    {order.couponCode && <em>Cupom {order.couponCode}</em>}
                    {order.review && (
                      <span className="crm-review" aria-label={`${order.review.rating} de 5 estrelas`}>
                        {'★'.repeat(order.review.rating)}
                        <i>{'★'.repeat(5 - order.review.rating)}</i>
                      </span>
                    )}
                  </footer>
                  {order.review?.comment && <blockquote>“{order.review.comment}”</blockquote>}
                </article>
              ))}
            </section>

            <CustomerPrivacy
              customerId={customer.id}
              onRemoved={(message) => {
                setRemovedMessage(message);
                onRemoved?.(customer.id);
              }}
            />
          </>
        )}
      </aside>
    </div>
  );
}
