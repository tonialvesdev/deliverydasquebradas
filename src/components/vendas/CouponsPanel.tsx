import { useEffect, useState, type FormEvent } from 'react';
import { api, type CouponPayload, type CouponWithUses } from '../../services/api/client';
import type { CouponKind } from '../../types';
import { describeCoupon, localDay, normalizeCouponCode } from '../../utils/coupons';
import { parseBrl } from '../../utils/money';
import { LoadingRows } from '../ui';
import { EmptyState } from '../EmptyState';

type Draft = {
  code: string;
  kind: CouponKind;
  value: string;
  minimumOrder: string;
  maxUses: string;
  expiresOn: string;
  onePerCustomer: boolean;
  firstOrderOnly: boolean;
  active: boolean;
};

const EMPTY: Draft = {
  code: '',
  kind: 'percent',
  value: '',
  minimumOrder: '',
  maxUses: '',
  expiresOn: '',
  onePerCustomer: false,
  firstOrderOnly: false,
  active: true
};
const KIND_LABEL: Record<CouponKind, string> = {
  percent: '% de desconto',
  fixed: 'Valor em R$',
  free_delivery: 'Entrega grátis'
};
const decimal = (value: number) => (value ? String(value).replace('.', ',') : '');

const draftOf = (coupon: CouponWithUses): Draft => ({
  code: coupon.code,
  kind: coupon.kind,
  value: coupon.kind === 'free_delivery' ? '' : decimal(coupon.value),
  minimumOrder: decimal(coupon.minimumOrder),
  maxUses: coupon.maxUses ? String(coupon.maxUses) : '',
  expiresOn: coupon.expiresOn ?? '',
  onePerCustomer: coupon.onePerCustomer,
  firstOrderOnly: Boolean(coupon.firstOrderOnly),
  active: coupon.active
});

const payloadOf = (draft: Draft): CouponPayload => ({
  code: normalizeCouponCode(draft.code),
  kind: draft.kind,
  value: draft.kind === 'free_delivery' ? 0 : parseBrl(draft.value),
  minimumOrder: draft.minimumOrder ? parseBrl(draft.minimumOrder) : 0,
  maxUses: draft.maxUses ? Number(draft.maxUses) : null,
  expiresOn: draft.expiresOn || undefined,
  onePerCustomer: draft.onePerCustomer,
  firstOrderOnly: draft.firstOrderOnly,
  active: draft.active
});

/** Situação do cupom como o cliente vai encontrar hoje. */
function statusOf(coupon: CouponWithUses) {
  if (coupon.expiresOn && localDay(new Date()) > coupon.expiresOn) return { label: 'Expirado', tone: 'muted' };
  if (coupon.maxUses !== undefined && coupon.uses >= coupon.maxUses) return { label: 'Esgotado', tone: 'muted' };
  return coupon.active ? { label: 'Ativo', tone: 'ok' } : { label: 'Pausado', tone: 'paused' };
}

/** Cupons de desconto do cardápio digital. */
export function CouponsPanel({ onBack }: { onBack: () => void }) {
  const [coupons, setCoupons] = useState<CouponWithUses[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  useEffect(() => {
    api
      .coupons()
      .then(setCoupons)
      .catch((error) => {
        setCoupons([]);
        setMessage(error instanceof Error ? error.message : 'Não foi possível carregar os cupons.');
      });
  }, []);

  const openForm = (coupon?: CouponWithUses) => {
    setDraft(coupon ? draftOf(coupon) : EMPTY);
    setEditingId(coupon?.id ?? null);
    setFormError('');
    setMessage('');
  };

  const closeForm = () => {
    setDraft(null);
    setEditingId(null);
    setFormError('');
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setFormError('');
    try {
      const saved = editingId
        ? await api.updateCoupon(editingId, payloadOf(draft))
        : await api.createCoupon(payloadOf(draft));
      setCoupons((current) =>
        editingId ? (current ?? []).map((item) => (item.id === saved.id ? saved : item)) : [saved, ...(current ?? [])]
      );
      setMessage(
        editingId
          ? `Cupom ${saved.code} atualizado.`
          : `Cupom ${saved.code} criado. Ele já pode ser usado no cardápio digital.`
      );
      closeForm();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Não foi possível salvar o cupom.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (coupon: CouponWithUses) => {
    setMessage('');
    try {
      const saved = await api.updateCoupon(coupon.id, { ...payloadOf(draftOf(coupon)), active: !coupon.active });
      setCoupons((current) => (current ?? []).map((item) => (item.id === saved.id ? saved : item)));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível alterar o cupom.');
    }
  };

  const remove = async (coupon: CouponWithUses) => {
    setMessage('');
    try {
      await api.deleteCoupon(coupon.id);
      setCoupons((current) => (current ?? []).filter((item) => item.id !== coupon.id));
      setMessage(`Cupom ${coupon.code} excluído.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível excluir o cupom.');
    } finally {
      setConfirmDelete(null);
    }
  };

  const update = (changes: Partial<Draft>) => {
    setDraft((current) => current && { ...current, ...changes });
    setFormError('');
  };

  return (
    <section className="operations-module store-tool" style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}>
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Venda mais</p>
        <h1>Cupons de desconto</h1>
        <span>
          Crie códigos para o cliente digitar no cardápio digital. O campo de cupom só aparece no checkout enquanto
          houver algum cupom ativo.
        </span>
      </header>

      <div className="store-tool-toolbar">
        <button type="button" className="store-tool-primary" onClick={() => openForm()} disabled={Boolean(draft)}>
          + Novo cupom
        </button>
        {message && (
          <p className="store-tool-message" role="status">
            {message}
          </p>
        )}
      </div>

      {draft && (
        <form className="store-tool-form" onSubmit={save}>
          <h2>{editingId ? 'Editar cupom' : 'Novo cupom'}</h2>
          <div className="store-tool-grid">
            <label>
              <span>Código</span>
              <input
                value={draft.code}
                onChange={(event) => update({ code: event.target.value.toUpperCase() })}
                placeholder="BEMVINDO10"
                maxLength={24}
                required
                autoFocus
              />
            </label>
            <fieldset className="store-tool-segmented">
              <legend>Tipo</legend>
              {(Object.keys(KIND_LABEL) as CouponKind[]).map((kind) => (
                <label key={kind} className={draft.kind === kind ? 'active' : ''}>
                  <input type="radio" name="kind" checked={draft.kind === kind} onChange={() => update({ kind })} />
                  {KIND_LABEL[kind]}
                </label>
              ))}
            </fieldset>
            {draft.kind !== 'free_delivery' && (
              <label>
                <span>{draft.kind === 'percent' ? 'Percentual (%)' : 'Desconto (R$)'}</span>
                <input
                  value={draft.value}
                  onChange={(event) => update({ value: event.target.value })}
                  inputMode="decimal"
                  placeholder={draft.kind === 'percent' ? '10' : '5,00'}
                  required
                />
              </label>
            )}
            <label>
              <span>Pedido mínimo (R$)</span>
              <input
                value={draft.minimumOrder}
                onChange={(event) => update({ minimumOrder: event.target.value })}
                inputMode="decimal"
                placeholder="Sem mínimo"
              />
            </label>
            <label>
              <span>Limite de usos</span>
              <input
                value={draft.maxUses}
                onChange={(event) => update({ maxUses: event.target.value.replace(/\D/g, '') })}
                inputMode="numeric"
                placeholder="Sem limite"
              />
            </label>
            <label>
              <span>Válido até</span>
              <input
                type="date"
                value={draft.expiresOn}
                min={editingId ? undefined : localDay(new Date())}
                onChange={(event) => update({ expiresOn: event.target.value })}
              />
            </label>
          </div>
          <div className="store-tool-checks">
            <label>
              <input
                type="checkbox"
                checked={draft.onePerCustomer}
                onChange={(event) => update({ onePerCustomer: event.target.checked })}
              />{' '}
              Uma vez por cliente (pelo WhatsApp)
            </label>
            <label>
              <input
                type="checkbox"
                checked={draft.firstOrderOnly}
                onChange={(event) => update({ firstOrderOnly: event.target.checked })}
              />{' '}
              Só na primeira compra (o cardápio mostra o cupom para quem ainda não pediu)
            </label>
            <label>
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(event) => update({ active: event.target.checked })}
              />{' '}
              Ativo
            </label>
          </div>
          {formError && (
            <p className="store-tool-error" role="alert">
              {formError}
            </p>
          )}
          <div className="store-tool-actions">
            <button type="button" onClick={closeForm} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="store-tool-primary" disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar cupom'}
            </button>
          </div>
        </form>
      )}

      {coupons === null && <LoadingRows label="Carregando cupons…" />}
      {coupons?.length === 0 && !draft && (
        <EmptyState icon="tag" title="Nenhum cupom ainda.">
          Que tal um “BEMVINDO10” com 10% de desconto para quem pede pela primeira vez?
        </EmptyState>
      )}

      <div className="coupon-list">
        {coupons?.map((coupon) => {
          const status = statusOf(coupon);
          return (
            <article key={coupon.id} className={`coupon-card is-${status.tone}`}>
              <div className="coupon-code">
                <strong>{coupon.code}</strong>
                <em className={`store-tool-badge is-${status.tone}`}>{status.label}</em>
              </div>
              <p>{describeCoupon(coupon)}</p>
              <dl>
                <div>
                  <dt>Usos</dt>
                  <dd>
                    {coupon.uses}
                    {coupon.maxUses ? ` de ${coupon.maxUses}` : ''}
                  </dd>
                </div>
                <div>
                  <dt>Validade</dt>
                  <dd>
                    {coupon.expiresOn
                      ? new Date(`${coupon.expiresOn}T12:00:00`).toLocaleDateString('pt-BR')
                      : 'Sem prazo'}
                  </dd>
                </div>
                <div>
                  <dt>Por cliente</dt>
                  <dd>{coupon.firstOrderOnly ? 'Primeira compra' : coupon.onePerCustomer ? '1 vez' : 'Livre'}</dd>
                </div>
              </dl>
              {confirmDelete === coupon.id ? (
                <div className="store-tool-confirm">
                  <span>Excluir o cupom {coupon.code}? Pedidos que já usaram continuam com o desconto.</span>
                  <button type="button" onClick={() => setConfirmDelete(null)}>
                    Cancelar
                  </button>
                  <button type="button" className="danger" onClick={() => void remove(coupon)}>
                    Excluir
                  </button>
                </div>
              ) : (
                <div className="store-tool-row-actions">
                  <button type="button" onClick={() => openForm(coupon)} disabled={Boolean(draft)}>
                    Editar
                  </button>
                  <button type="button" onClick={() => void toggleActive(coupon)}>
                    {coupon.active ? 'Pausar' : 'Ativar'}
                  </button>
                  <button type="button" className="danger-text" onClick={() => setConfirmDelete(coupon.id)}>
                    Excluir
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {coupons && coupons.length > 0 && (
        <p className="store-tool-hint">
          Os usos contam os pedidos do cardápio digital que não foram cancelados. O desconto de cada pedido aparece no
          detalhe do pedido no PDV.
        </p>
      )}
    </section>
  );
}
