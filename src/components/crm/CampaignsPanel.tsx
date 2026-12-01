import { useEffect, useMemo, useState } from 'react';
import { api, type CampaignView } from '../../services/api/client';
import type { Coupon } from '../../types';
import {
  CAMPAIGN_PRESETS,
  MAX_RECIPIENTS,
  NO_CAMPAIGN_TAG,
  RESULT_WINDOW_DAYS,
  renderCampaignMessage,
  selectRecipients
} from '../../utils/campanhas';
import { LIFECYCLE_LABEL, whatsappLink, type LifecycleStage } from '../../utils/crm';
import { useCrmCustomers } from './CustomersPanel';
import { LoadingRows } from '../ui';
import { EmptyState } from '../EmptyState';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dateOf = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'America/Sao_Paulo'
  });
const STAGES = Object.keys(LIFECYCLE_LABEL) as LifecycleStage[];
const emptyDraft = () => ({
  name: CAMPAIGN_PRESETS[0].name,
  message: CAMPAIGN_PRESETS[0].message,
  stages: [...CAMPAIGN_PRESETS[0].stages],
  tag: '',
  couponCode: ''
});

const segmentText = (campaign: Pick<CampaignView, 'stages' | 'tag'>) =>
  [campaign.stages.map((stage) => LIFECYCLE_LABEL[stage]).join(', '), campaign.tag ? `etiqueta "${campaign.tag}"` : '']
    .filter(Boolean)
    .join(' · ');

/**
 * CRM · Campanhas: mensagem para um segmento de clientes, enviada uma a uma pelo
 * WhatsApp da loja (sem disparo em massa, que a Meta bloqueia), com o retorno em pedidos.
 */
export function CampaignsPanel({
  businessName,
  onBack,
  embedded = false
}: {
  businessName: string;
  onBack: () => void;
  embedded?: boolean;
}) {
  const { customers, error: customersError } = useCrmCustomers();
  const [campaigns, setCampaigns] = useState<CampaignView[] | null>(null);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [menuUrl, setMenuUrl] = useState('');
  const [draft, setDraft] = useState<ReturnType<typeof emptyDraft> | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .campaigns()
      .then(setCampaigns)
      .catch((reason) => {
        setCampaigns([]);
        setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as campanhas.');
      });
    api
      .coupons()
      .then((list) => setCoupons(list.filter((coupon) => coupon.active)))
      .catch(() => setCoupons([]));
    api
      .storefrontAdmin()
      .then(({ settings }) =>
        setMenuUrl(
          `${String(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '')}/pedido/${settings.slug}`
        )
      )
      .catch(() => setMenuUrl(''));
  }, []);

  const tags = useMemo(
    () =>
      [
        ...new Set(
          (customers ?? []).flatMap((customer) => customer.tags).filter((tag) => tag.toLowerCase() !== NO_CAMPAIGN_TAG)
        )
      ].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [customers]
  );
  const audience = useMemo(
    () =>
      draft && customers ? selectRecipients(customers, { stages: draft.stages, tag: draft.tag || undefined }) : [],
    [draft, customers]
  );
  const open = campaigns?.find((campaign) => campaign.id === openId) ?? null;
  const messageFor = (campaign: Pick<CampaignView, 'message' | 'couponCode'>, name: string) =>
    renderCampaignMessage(campaign.message, { name, business: businessName, coupon: campaign.couponCode, menuUrl });

  const create = async () => {
    if (!draft) return;
    setBusy(true);
    setError('');
    try {
      const created = await api.createCampaign({
        name: draft.name,
        message: draft.message,
        stages: draft.stages,
        tag: draft.tag || undefined,
        couponCode: draft.couponCode || undefined
      });
      setCampaigns((current) => [created, ...(current ?? [])]);
      setDraft(null);
      setOpenId(created.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível criar a campanha.');
    } finally {
      setBusy(false);
    }
  };

  const mark = async (campaign: CampaignView, customerId: string, sent: boolean) => {
    setError('');
    try {
      const updated = await api.markCampaignSent(campaign.id, customerId, sent);
      setCampaigns((current) => current?.map((item) => (item.id === updated.id ? updated : item)) ?? current);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível marcar o envio.');
    }
  };

  const remove = async (id: string) => {
    setError('');
    try {
      await api.deleteCampaign(id);
      setCampaigns((current) => current?.filter((item) => item.id !== id) ?? current);
      setConfirmDelete(null);
      if (openId === id) setOpenId(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível excluir.');
    }
  };

  const applyPreset = (id: string) => {
    const preset = CAMPAIGN_PRESETS.find((item) => item.id === id);
    if (preset && draft) setDraft({ ...draft, name: preset.name, message: preset.message, stages: [...preset.stages] });
  };

  return (
    <section
      className={`operations-module store-tool crm campaigns-panel${embedded ? ' is-embedded' : ''}`}
      style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}
    >
      {!embedded && (
        <header className="operations-module-header">
          <button type="button" onClick={open ? () => setOpenId(null) : onBack}>
            ‹ {open ? 'Campanhas' : 'Início'}
          </button>
          <p>CRM</p>
          <h1>{open ? open.name : 'Campanhas no WhatsApp'}</h1>
          <span>
            {open
              ? `${segmentText(open)} · criada em ${dateOf(open.createdAt)}`
              : 'Escolha um grupo de clientes, escreva a mensagem e envie pelo WhatsApp da loja, um por um. Depois veja quem voltou a pedir.'}
          </span>
        </header>
      )}
      {/* Dentro da aba: a campanha aberta ganha a volta para a lista (o cabeçalho próprio não aparece). */}
      {embedded && open && (
        <div className="module-tab-back">
          <button type="button" onClick={() => setOpenId(null)}>
            ‹ Campanhas
          </button>
          <strong>{open.name}</strong>
          <small>
            {segmentText(open)} · criada em {dateOf(open.createdAt)}
          </small>
        </div>
      )}

      {(error || customersError) && (
        <p className="store-tool-error" role="alert">
          {error || customersError}
        </p>
      )}

      {!open && !draft && (
        <>
          <div className="store-tool-toolbar">
            <button
              type="button"
              className="store-tool-primary"
              onClick={() => {
                setDraft(emptyDraft());
                setError('');
              }}
            >
              Nova campanha
            </button>
          </div>
          {campaigns === null && <LoadingRows />}
          {campaigns?.length === 0 && (
            <EmptyState icon="chat" title="Nenhuma campanha ainda.">
              Comece chamando de volta os clientes em risco: é o que dá retorno mais rápido.
            </EmptyState>
          )}
          <div className="campaign-list">
            {campaigns?.map((campaign) => {
              const total = campaign.recipients.length;
              return (
                <article key={campaign.id} className="campaign-card">
                  <button
                    type="button"
                    className="campaign-card-open"
                    onClick={() => {
                      setOpenId(campaign.id);
                      setError('');
                    }}
                  >
                    <strong>{campaign.name}</strong>
                    <small>
                      {segmentText(campaign)}
                      {campaign.couponCode ? ` · cupom ${campaign.couponCode}` : ''} · {dateOf(campaign.createdAt)}
                    </small>
                    <span className="campaign-progress" aria-label={`${campaign.results.sent} de ${total} enviadas`}>
                      <i style={{ width: `${(campaign.results.sent / total) * 100}%` }} />
                    </span>
                    <span>
                      {campaign.results.sent} de {total} enviadas ·{' '}
                      <b>
                        {campaign.results.ordered} {campaign.results.ordered === 1 ? 'voltou' : 'voltaram'} a pedir
                      </b>
                      {campaign.results.revenue > 0 ? ` (${money(campaign.results.revenue)})` : ''}
                    </span>
                  </button>
                  {confirmDelete === campaign.id ? (
                    <div className="store-tool-confirm">
                      <span>Excluir esta campanha?</span>
                      <button type="button" onClick={() => setConfirmDelete(null)}>
                        Não
                      </button>
                      <button type="button" className="danger" onClick={() => void remove(campaign.id)}>
                        Excluir
                      </button>
                    </div>
                  ) : (
                    <div className="store-tool-row-actions">
                      <button type="button" className="danger-text" onClick={() => setConfirmDelete(campaign.id)}>
                        Excluir
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      {draft && (
        <div className="store-tool-form campaign-form">
          <h2>Nova campanha</h2>
          <div className="store-tool-tabs campaign-presets" role="group" aria-label="Modelos">
            {CAMPAIGN_PRESETS.map((preset) => (
              <button
                type="button"
                key={preset.id}
                className={draft.name === preset.name ? 'active' : ''}
                onClick={() => applyPreset(preset.id)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="store-tool-grid">
            <label>
              <span>Nome da campanha</span>
              <input
                maxLength={60}
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </label>
            <label>
              <span>Cupom (opcional)</span>
              <select
                value={draft.couponCode}
                onChange={(event) => setDraft({ ...draft, couponCode: event.target.value })}
              >
                <option value="">Sem cupom</option>
                {coupons.map((coupon) => (
                  <option key={coupon.id} value={coupon.code}>
                    {coupon.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Etiqueta (opcional)</span>
              <select value={draft.tag} onChange={(event) => setDraft({ ...draft, tag: event.target.value })}>
                <option value="">Qualquer etiqueta</option>
                {tags.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="campaign-stages">
            <legend>Quem recebe</legend>
            {STAGES.map((stage) => {
              const count = customers
                ? selectRecipients(customers, { stages: [stage], tag: draft.tag || undefined }).length
                : 0;
              return (
                <label key={stage}>
                  <input
                    type="checkbox"
                    checked={draft.stages.includes(stage)}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        stages: event.target.checked
                          ? [...draft.stages, stage]
                          : draft.stages.filter((item) => item !== stage)
                      })
                    }
                  />{' '}
                  {LIFECYCLE_LABEL[stage]} <small>{count}</small>
                </label>
              );
            })}
          </fieldset>
          <label className="campaign-message">
            <span>Mensagem</span>
            <textarea
              rows={4}
              maxLength={700}
              value={draft.message}
              onChange={(event) => setDraft({ ...draft, message: event.target.value })}
            />
          </label>
          <p className="store-tool-hint">
            Use {'{nome}'} (primeiro nome do cliente), {'{loja}'}, {'{cupom}'} e {'{cardapio}'} (link do cardápio). Sem
            cupom escolhido, a frase com {'{cupom}'} sai da mensagem. Clientes com a etiqueta "{NO_CAMPAIGN_TAG}" nunca
            entram.
          </p>
          {audience.length > 0 && (
            <div className="campaign-preview">
              <small>Como {audience[0].name.split(/\s+/)[0]} vai receber:</small>
              <p>
                {renderCampaignMessage(draft.message, {
                  name: audience[0].name,
                  business: businessName,
                  coupon: draft.couponCode || undefined,
                  menuUrl
                })}
              </p>
            </div>
          )}
          <p className={`campaign-audience${audience.length > MAX_RECIPIENTS ? ' is-over' : ''}`}>
            <b>{audience.length}</b> {audience.length === 1 ? 'cliente recebe' : 'clientes recebem'} esta campanha
            {audience.length > MAX_RECIPIENTS
              ? ` (limite de ${MAX_RECIPIENTS}: escolha uma etiqueta para dividir)`
              : ''}
            .
          </p>
          <div className="store-tool-actions">
            <button type="button" onClick={() => setDraft(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className="store-tool-primary"
              disabled={busy || !audience.length || audience.length > MAX_RECIPIENTS}
              onClick={() => void create()}
            >
              {busy ? 'Criando…' : 'Criar campanha'}
            </button>
          </div>
        </div>
      )}

      {open &&
        (() => {
          const next = open.recipients.find((item) => !item.sentAt);
          return (
            <>
              <div className="store-tool-metrics">
                <article>
                  <span>Enviadas</span>
                  <strong>
                    {open.results.sent} <small>de {open.recipients.length}</small>
                  </strong>
                  <small>Marque cada envio para acompanhar</small>
                </article>
                <article>
                  <span>Voltaram a pedir</span>
                  <strong>{open.results.ordered}</strong>
                  <small>Até {RESULT_WINDOW_DAYS} dias depois do envio</small>
                </article>
                <article>
                  <span>Vendas da campanha</span>
                  <strong>{money(open.results.revenue)}</strong>
                  <small>{open.couponCode ? `Cupom ${open.couponCode}` : 'Sem cupom'}</small>
                </article>
              </div>
              {next && whatsappLink(next.phone) && (
                <div className="campaign-next">
                  <div>
                    <small>Próximo envio</small>
                    <strong>{next.name}</strong>
                    <p>{messageFor(open, next.name)}</p>
                  </div>
                  <a
                    className="store-tool-primary"
                    href={whatsappLink(next.phone, messageFor(open, next.name))}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => void mark(open, next.customerId, true)}
                  >
                    Enviar no WhatsApp
                  </a>
                </div>
              )}
              {!next && (
                <p className="store-tool-message campaign-done" role="status">
                  Todas as mensagens foram enviadas. Os pedidos dos próximos {RESULT_WINDOW_DAYS} dias entram no
                  resultado.
                </p>
              )}
              <p className="store-tool-hint">
                O WhatsApp abre com a mensagem pronta; é só tocar em enviar. Mandar uma por vez, pelo número da loja,
                evita que o WhatsApp bloqueie o número por disparo em massa.
              </p>
              <div className="campaign-recipients">
                {open.recipients.map((recipient) => (
                  <article key={recipient.customerId} className={recipient.sentAt ? 'is-sent' : ''}>
                    <div>
                      <strong>{recipient.name}</strong>
                      <small>
                        {recipient.phone}
                        {recipient.sentAt ? ` · enviada em ${dateOf(recipient.sentAt)}` : ''}
                      </small>
                    </div>
                    <div className="store-tool-row-actions">
                      {whatsappLink(recipient.phone) && (
                        <a
                          href={whatsappLink(recipient.phone, messageFor(open, recipient.name))}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => {
                            if (!recipient.sentAt) void mark(open, recipient.customerId, true);
                          }}
                        >
                          WhatsApp
                        </a>
                      )}
                      <button type="button" onClick={() => void mark(open, recipient.customerId, !recipient.sentAt)}>
                        {recipient.sentAt ? 'Desmarcar' : 'Marcar enviada'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          );
        })()}
    </section>
  );
}
