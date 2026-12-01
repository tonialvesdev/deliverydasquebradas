import { EQUIPE_IA } from '../../config/recursos';
import { useEffect, useState, type DragEvent, type FormEvent } from 'react';
import { api } from '../../services/api/client';
import type { CrmLead, WhatsappLeadSuggestion } from '../../types';
import { daysAgoText, daysSince, LEAD_STATUS_LABEL, whatsappLink, type LeadStatus } from '../../utils/crm';
import { ApiError } from '../../services/api/client';
import { leadMessage } from '../../utils/mensagemLead';
import { LoadingRows } from '../ui';

const STATUSES: LeadStatus[] = ['new', 'contacted', 'qualified', 'won', 'lost'];
const SOURCE_LABEL: Record<CrmLead['source'], string> = {
  meta: 'Anúncio Meta',
  whatsapp: 'WhatsApp',
  manual: 'Cadastro'
};
const HINT: Record<LeadStatus, string> = {
  new: 'Chegou agora: ainda ninguém falou com ele.',
  contacted: 'Já recebeu mensagem ou ligação.',
  qualified: 'Mostrou interesse de verdade.',
  won: 'Fez pedido. Muda sozinho quando o telefone faz o primeiro pedido.',
  lost: 'Não vai comprar agora.'
};

type Draft = { name: string; phone: string; notes: string };
const EMPTY: Draft = { name: '', phone: '', notes: '' };

/**
 * CRM · Funil de vendas: leads dos anúncios da Meta, das conversas do WhatsApp e do
 * cadastro manual, arrastados entre as etapas. Quem faz pedido vira "Ganhou" sozinho.
 */
export function SalesFunnelPanel({ onBack, businessName = '' }: { onBack: () => void; businessName?: string }) {
  const [leads, setLeads] = useState<CrmLead[] | null>(null);
  const [suggestions, setSuggestions] = useState<WhatsappLeadSuggestion[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<LeadStatus | null>(null);
  const [open, setOpen] = useState<CrmLead | null>(null);
  const [writing, setWriting] = useState<CrmLead | null>(null);
  const [menuLink, setMenuLink] = useState('');
  const store = { name: businessName, menuLink };

  useEffect(() => {
    api
      .storefrontAdmin()
      .then(({ settings }) => setMenuLink(settings.slug ? `${window.location.origin}/pedido/${settings.slug}` : ''))
      .catch(() => undefined);
  }, []);

  const load = () =>
    api
      .crmLeads()
      .then((value) => {
        setLeads(value.leads);
        setSuggestions(value.whatsappSuggestions);
      })
      .catch((reason) => {
        setLeads((current) => current ?? []);
        setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o funil.');
      });

  useEffect(() => {
    void load();
  }, []);

  const replace = (lead: CrmLead) =>
    setLeads((current) => current?.map((item) => (item.id === lead.id ? lead : item)) ?? current);

  const move = async (lead: CrmLead, status: LeadStatus) => {
    if (lead.status === status) return;
    setMessage('');
    replace({ ...lead, status });
    try {
      const saved = await api.updateCrmLead(lead.id, { status });
      replace(saved);
      // Um lead que já pediu continua "Ganhou" (a não ser que vá para "Perdeu").
      if (saved.status !== status)
        setMessage(`${saved.name} já fez o pedido #${saved.wonOrderNumber}, por isso continua em "Ganhou".`);
    } catch (reason) {
      replace(lead);
      setMessage(reason instanceof Error ? reason.message : 'Não foi possível mover o lead.');
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setMessage('');
    try {
      const lead = await api.createCrmLead({ ...draft, source: 'manual' });
      setLeads((current) => [lead, ...(current ?? [])]);
      setDraft(null);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Não foi possível cadastrar o lead.');
    } finally {
      setSaving(false);
    }
  };

  const addSuggestion = async (suggestion: WhatsappLeadSuggestion) => {
    setMessage('');
    try {
      const lead = await api.createCrmLead({
        name: suggestion.name || 'Contato do WhatsApp',
        phone: suggestion.phone,
        notes: suggestion.preview,
        source: 'whatsapp'
      });
      setLeads((current) => [lead, ...(current ?? [])]);
      setSuggestions((current) => current.filter((item) => item.phone !== suggestion.phone));
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Não foi possível adicionar.');
    }
  };

  const ignoreSuggestion = async (suggestion: WhatsappLeadSuggestion) => {
    setMessage('');
    setSuggestions((current) => current.filter((item) => item.phone !== suggestion.phone));
    try {
      await api.ignoreCrmSuggestion(suggestion.phone, suggestion.name);
    } catch (reason) {
      setSuggestions((current) => [suggestion, ...current]);
      setMessage(reason instanceof Error ? reason.message : 'Não foi possível ignorar.');
    }
  };

  const onDrop = (event: DragEvent, status: LeadStatus) => {
    event.preventDefault();
    const lead = leads?.find((item) => item.id === (dragging ?? event.dataTransfer.getData('text/plain')));
    setDragging(null);
    setOver(null);
    if (lead) void move(lead, status);
  };

  return (
    <section
      className="operations-module store-tool crm crm-board-page"
      style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>CRM</p>
        <h1>Funil de vendas</h1>
        <span>
          Pessoas interessadas que ainda não pediram: leads dos anúncios da Meta, conversas do WhatsApp e contatos que
          você cadastrar. Arraste os cards entre as etapas.
        </span>
      </header>

      <div className="store-tool-toolbar">
        <button type="button" className="store-tool-primary" onClick={() => setDraft(EMPTY)} disabled={Boolean(draft)}>
          + Novo lead
        </button>
        {message && (
          <p className="store-tool-message" role="status">
            {message}
          </p>
        )}
      </div>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}

      {draft && (
        <form className="store-tool-form" onSubmit={create}>
          <h2>Novo lead</h2>
          <div className="store-tool-grid">
            <label>
              <span>Nome</span>
              <input
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                maxLength={80}
                required
                autoFocus
              />
            </label>
            <label>
              <span>WhatsApp</span>
              <input
                value={draft.phone}
                onChange={(event) => setDraft({ ...draft, phone: event.target.value })}
                inputMode="tel"
                placeholder="(21) 99999-9999"
                maxLength={24}
              />
            </label>
            <label className="crm-wide">
              <span>Anotação</span>
              <input
                value={draft.notes}
                onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
                maxLength={300}
                placeholder="Ex.: perguntou sobre festa para 30 pessoas"
              />
            </label>
          </div>
          <div className="store-tool-actions">
            <button type="button" onClick={() => setDraft(null)} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="store-tool-primary" disabled={saving}>
              {saving ? 'Salvando…' : 'Adicionar ao funil'}
            </button>
          </div>
        </form>
      )}

      {suggestions.length > 0 && (
        <section className="crm-suggestions" aria-label="Possíveis clientes no WhatsApp">
          <h2>
            Possíveis clientes no WhatsApp <small>últimos 7 dias</small>
          </h2>
          <p className="crm-suggestions-hint">
            Quem perguntou de cardápio, preço, entrega ou horário e ainda não pediu. Ninguém entra no funil sozinho:
            adicione quem vale acompanhar ou ignore quem não é cliente.
          </p>
          {suggestions.map((suggestion) => (
            <article key={suggestion.phone}>
              <div>
                <strong>{suggestion.name || suggestion.phone}</strong>
                <small>
                  {daysAgoText(daysSince(suggestion.lastMessageAt))} · “{suggestion.preview}”
                </small>
              </div>
              <div className="crm-suggestion-actions">
                <button type="button" className="is-quiet" onClick={() => void ignoreSuggestion(suggestion)}>
                  Ignorar
                </button>
                <button type="button" onClick={() => void addSuggestion(suggestion)}>
                  Adicionar ao funil
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      <IgnoredList onRestored={() => void load()} />

      {leads === null && <LoadingRows label="Carregando o funil…" />}
      {leads && (
        <div className="crm-board" role="list" aria-label="Etapas do funil de vendas">
          {STATUSES.map((status) => {
            const list = leads.filter((lead) => lead.status === status);
            return (
              <section
                key={status}
                className={`crm-column is-lead-${status}${over === status ? ' is-over' : ''}`}
                role="listitem"
                aria-label={LEAD_STATUS_LABEL[status]}
                onDragOver={(event) => {
                  event.preventDefault();
                  setOver(status);
                }}
                onDragLeave={() => setOver((current) => (current === status ? null : current))}
                onDrop={(event) => onDrop(event, status)}
              >
                <header>
                  <div>
                    <h2>{LEAD_STATUS_LABEL[status]}</h2>
                    <b>{list.length}</b>
                  </div>
                  <small>{HINT[status]}</small>
                </header>
                <div className="crm-column-cards">
                  {list.length === 0 && (
                    <p className="crm-muted">
                      {status === 'new' ? 'Os leads novos aparecem aqui.' : 'Arraste um card para cá.'}
                    </p>
                  )}
                  {list.map((lead) => {
                    const link = whatsappLink(lead.phone);
                    return (
                      <article
                        key={lead.id}
                        className={`crm-card${dragging === lead.id ? ' is-dragging' : ''}`}
                        draggable
                        onDragStart={(event) => {
                          setDragging(lead.id);
                          event.dataTransfer.setData('text/plain', lead.id);
                          event.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragEnd={() => {
                          setDragging(null);
                          setOver(null);
                        }}
                      >
                        <button type="button" className="crm-card-open" onClick={() => setOpen(lead)}>
                          <strong>{lead.name}</strong>
                          <small>
                            <span className={`crm-source is-${lead.source}`}>{SOURCE_LABEL[lead.source]}</span>{' '}
                            {daysAgoText(daysSince(lead.createdAt))}
                          </small>
                          {lead.wonOrderNumber && <span className="crm-won">Pedido #{lead.wonOrderNumber}</span>}
                          {lead.notes && <span className="crm-card-note">{lead.notes}</span>}
                        </button>
                        <div className="crm-card-actions">
                          <select
                            value={lead.status}
                            onChange={(event) => void move(lead, event.target.value as LeadStatus)}
                            aria-label={`Etapa de ${lead.name}`}
                          >
                            {STATUSES.map((item) => (
                              <option key={item} value={item}>
                                {LEAD_STATUS_LABEL[item]}
                              </option>
                            ))}
                          </select>
                          {link && (
                            <button
                              type="button"
                              className="crm-card-message"
                              onClick={() => setWriting(lead)}
                              aria-label={`Escrever mensagem para ${lead.name}`}
                            >
                              Mensagem
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {writing && (
        <LeadMessageDialog
          lead={writing}
          store={store}
          onClose={() => setWriting(null)}
          onSent={(lead) => {
            setWriting(null);
            // Chamou um lead novo: ele passa para "Contatado" sozinho.
            if (lead.status === 'new') void move(lead, 'contacted');
          }}
        />
      )}

      {open && (
        <LeadDialog
          lead={open}
          onClose={() => setOpen(null)}
          onSaved={(lead) => {
            replace(lead);
            setOpen(null);
          }}
          onDeleted={(id) => {
            setLeads((current) => current?.filter((item) => item.id !== id) ?? current);
            setOpen(null);
          }}
        />
      )}
    </section>
  );
}

/** Ignorados do funil: some por padrão; abre para desfazer um "Ignorar". */
function IgnoredList({ onRestored }: { onRestored: () => void }) {
  const [items, setItems] = useState<{ id: string; phone: string; name: string; createdAt: string }[] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const toggle = async () => {
    if (open) return setOpen(false);
    setOpen(true);
    setError('');
    try {
      setItems(await api.crmIgnored());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível carregar.');
    }
  };

  const restore = async (id: string) => {
    setError('');
    try {
      await api.restoreCrmIgnored(id);
      setItems((current) => current?.filter((item) => item.id !== id) ?? current);
      onRestored();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível desfazer.');
    }
  };

  return (
    <div className="crm-ignored">
      <button type="button" className="crm-ignored-toggle" onClick={() => void toggle()} aria-expanded={open}>
        {open ? 'Esconder os ignorados' : 'Ver os ignorados'}
      </button>
      {open && (
        <div className="crm-ignored-list">
          {error && (
            <p className="store-tool-error" role="alert">
              {error}
            </p>
          )}
          {items === null && !error && <small>Carregando…</small>}
          {items?.length === 0 && <small>Ninguém ignorado.</small>}
          {items?.map((item) => (
            <article key={item.id}>
              <span>
                <strong>{item.name || item.phone}</strong>
                {item.name && <small>{item.phone}</small>}
              </span>
              <button type="button" onClick={() => void restore(item.id)}>
                Desfazer
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

/** Mensagem pronta para o lead: texto automático pela etapa, versão do Leo e o botão que abre o WhatsApp. */
function LeadMessageDialog({
  lead,
  store,
  onClose,
  onSent
}: {
  lead: CrmLead;
  store: { name: string; menuLink: string };
  onClose: () => void;
  onSent: (lead: CrmLead) => void;
}) {
  const [text, setText] = useState(() =>
    leadMessage({ name: lead.name, status: lead.status, store: store.name, menuLink: store.menuLink })
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  const askLeo = async () => {
    setBusy(true);
    setNotice('');
    try {
      const result = await api.leoLeadMessage({
        name: lead.name,
        status: lead.status,
        notes: lead.notes,
        menuLink: store.menuLink
      });
      setText(result.text);
    } catch (reason) {
      const notConfigured = reason instanceof ApiError && reason.status === 503;
      setNotice(
        notConfigured
          ? 'O Leo ainda não está ligado no sistema. Use a mensagem pronta abaixo: ela já funciona.'
          : reason instanceof Error
            ? reason.message
            : 'O Leo não conseguiu escrever agora.'
      );
    } finally {
      setBusy(false);
    }
  };

  const link = whatsappLink(lead.phone, text.trim());

  return (
    <div className="crm-drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="crm-drawer crm-lead-dialog crm-message-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`Mensagem para ${lead.name}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <small>
              {LEAD_STATUS_LABEL[lead.status]} · {lead.phone}
            </small>
            <h2>Mensagem para {lead.name}</h2>
            <p>Confira o texto, ajuste se quiser e abra o WhatsApp para enviar.</p>
          </div>
          <button type="button" className="crm-drawer-close" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </header>
        <label className="crm-notes">
          <span>Mensagem</span>
          <textarea value={text} onChange={(event) => setText(event.target.value)} rows={6} maxLength={1000} />
        </label>
        {notice && (
          <p className="store-tool-message" role="status">
            {notice}
          </p>
        )}
        <div className="store-tool-actions">
          {EQUIPE_IA && (
            <button type="button" disabled={busy} onClick={() => void askLeo()}>
              {busy ? 'O Leo está escrevendo…' : 'Escrever com o Leo'}
            </button>
          )}
          <a
            className={`store-tool-primary${text.trim() ? '' : ' is-disabled'}`}
            href={text.trim() ? link : undefined}
            target="_blank"
            rel="noreferrer"
            onClick={() => text.trim() && onSent(lead)}
          >
            Abrir no WhatsApp
          </a>
        </div>
      </aside>
    </div>
  );
}

/** Detalhes do lead: anotação (leads próprios), respostas do formulário (Meta) e exclusão. */
function LeadDialog({
  lead,
  onClose,
  onSaved,
  onDeleted
}: {
  lead: CrmLead;
  onClose: () => void;
  onSaved: (lead: CrmLead) => void;
  onDeleted: (id: string) => void;
}) {
  const [notes, setNotes] = useState(lead.notes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const meta = lead.source === 'meta';

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      onSaved(await api.updateCrmLead(lead.id, { notes }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await api.deleteCrmLead(lead.id);
      onDeleted(lead.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível excluir.');
      setBusy(false);
    }
  };

  return (
    <div className="crm-drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="crm-drawer crm-lead-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`Lead ${lead.name}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <small>
              {SOURCE_LABEL[lead.source]} · {LEAD_STATUS_LABEL[lead.status]}
            </small>
            <h2>{lead.name}</h2>
            <p>{[lead.phone, lead.email].filter(Boolean).join(' · ') || 'Sem contato informado'}</p>
          </div>
          <button type="button" className="crm-drawer-close" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </header>
        {lead.wonOrderNumber && <p className="crm-won-banner">Virou cliente com o pedido #{lead.wonOrderNumber}.</p>}
        {meta && lead.details && (
          <dl className="crm-lead-details">
            {Object.entries(lead.details).map(([key, value]) => (
              <div key={key}>
                <dt>{key.replace(/_/g, ' ')}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {!meta && (
          <form className="crm-notes" onSubmit={save}>
            <label>
              <span>Anotações</span>
              <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} rows={4} />
            </label>
            <div className="crm-notes-actions">
              <button type="submit" className="store-tool-primary" disabled={busy}>
                Salvar
              </button>
            </div>
          </form>
        )}
        {error && (
          <p className="store-tool-error" role="alert">
            {error}
          </p>
        )}
        {!meta &&
          (confirm ? (
            <div className="store-tool-confirm">
              <span>Excluir este lead do funil?</span>
              <button type="button" onClick={() => setConfirm(false)}>
                Cancelar
              </button>
              <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>
                Excluir
              </button>
            </div>
          ) : (
            <button type="button" className="crm-delete" onClick={() => setConfirm(true)}>
              Excluir lead
            </button>
          ))}
      </aside>
    </div>
  );
}
