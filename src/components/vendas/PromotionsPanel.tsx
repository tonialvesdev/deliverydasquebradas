import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '../../services/api/client';
import type { MenuProduct } from '../../types';
import { parseBrl } from '../../utils/money';
import { promotionActive, promotionSchedule, type Promotion, type PromotionInput } from '../../utils/promocoes';
import { LoadingRows } from '../ui';
import { EmptyState } from '../EmptyState';

type Draft = {
  name: string;
  kind: Promotion['kind'];
  value: string;
  productIds: string[];
  days: number[];
  start: string;
  end: string;
  active: boolean;
};

const EMPTY: Draft = {
  name: '',
  kind: 'percent',
  value: '',
  productIds: [],
  days: [],
  start: '18:00',
  end: '23:00',
  active: true
};
const KIND_LABEL: Record<Promotion['kind'], string> = { percent: '% de desconto', price: 'Preço promocional' };
const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const decimal = (value: number) => String(value).replace('.', ',');

const draftOf = (promotion: Promotion): Draft => ({
  name: promotion.name,
  kind: promotion.kind,
  value: decimal(promotion.value),
  productIds: promotion.productIds,
  days: promotion.days,
  start: promotion.start,
  end: promotion.end,
  active: promotion.active
});

const payloadOf = (draft: Draft): PromotionInput => ({
  name: draft.name,
  kind: draft.kind,
  value: draft.kind === 'percent' ? Number(draft.value.replace(',', '.')) : parseBrl(draft.value),
  productIds: draft.productIds,
  days: draft.days,
  start: draft.start,
  end: draft.end,
  active: draft.active
});

/** Situação da promoção agora: no ar, programada (fora do horário) ou pausada. */
function statusOf(promotion: Promotion) {
  if (!promotion.active) return { label: 'Pausada', tone: 'paused' };
  return promotionActive(promotion) ? { label: 'No ar agora', tone: 'ok' } : { label: 'Programada', tone: 'muted' };
}

/** Promoções programadas do cardápio digital: desconto automático por dia e horário. */
export function PromotionsPanel({ onBack, canEdit }: { onBack: () => void; canEdit: boolean }) {
  const [promotions, setPromotions] = useState<Promotion[] | null>(null);
  const [products, setProducts] = useState<MenuProduct[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  useEffect(() => {
    api
      .promotions()
      .then(setPromotions)
      .catch((error) => {
        setPromotions([]);
        setMessage(error instanceof Error ? error.message : 'Não foi possível carregar as promoções.');
      });
    api
      .storefrontAdmin()
      .then((data) => setProducts(data.products))
      .catch(() => setProducts([]));
  }, []);

  const productName = useMemo(() => new Map(products.map((product) => [product.id, product.name])), [products]);
  const categories = useMemo(() => {
    const groups = new Map<string, MenuProduct[]>();
    for (const product of products)
      groups.set(product.category || 'Outros', [...(groups.get(product.category || 'Outros') ?? []), product]);
    return [...groups];
  }, [products]);

  const openForm = (promotion?: Promotion) => {
    setDraft(promotion ? draftOf(promotion) : EMPTY);
    setEditingId(promotion?.id ?? null);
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
        ? await api.updatePromotion(editingId, payloadOf(draft))
        : await api.createPromotion(payloadOf(draft));
      setPromotions((current) =>
        editingId ? (current ?? []).map((item) => (item.id === saved.id ? saved : item)) : [saved, ...(current ?? [])]
      );
      setMessage(
        editingId
          ? `Promoção “${saved.name}” atualizada.`
          : `Promoção “${saved.name}” criada. Ela entra no cardápio sozinha no dia e horário escolhidos.`
      );
      closeForm();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Não foi possível salvar a promoção.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (promotion: Promotion) => {
    setMessage('');
    try {
      const saved = await api.updatePromotion(promotion.id, {
        ...payloadOf(draftOf(promotion)),
        active: !promotion.active
      });
      setPromotions((current) => (current ?? []).map((item) => (item.id === saved.id ? saved : item)));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível alterar a promoção.');
    }
  };

  const remove = async (promotion: Promotion) => {
    setMessage('');
    try {
      await api.deletePromotion(promotion.id);
      setPromotions((current) => (current ?? []).filter((item) => item.id !== promotion.id));
      setMessage(`Promoção “${promotion.name}” excluída.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível excluir a promoção.');
    } finally {
      setConfirmDelete(null);
    }
  };

  const update = (changes: Partial<Draft>) => {
    setDraft((current) => current && { ...current, ...changes });
    setFormError('');
  };
  const toggleIn = (list: number[] | string[], item: number | string) =>
    (list as (number | string)[]).includes(item)
      ? (list as (number | string)[]).filter((value) => value !== item)
      : [...list, item];

  const describe = (promotion: Promotion) => {
    const names = promotion.productIds.map((id) => productName.get(id)).filter(Boolean) as string[];
    const target =
      names.length > 2
        ? `${names.slice(0, 2).join(', ')} e mais ${names.length - 2}`
        : names.join(' e ') || 'produtos removidos do cardápio';
    return promotion.kind === 'percent'
      ? `${decimal(promotion.value)}% de desconto em ${target}`
      : `${target} por ${money(promotion.value)}`;
  };

  return (
    <section className="operations-module store-tool" style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}>
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Venda mais</p>
        <h1>Promoções programadas</h1>
        <span>
          Desconto automático por dia e horário, como a terça da pizza ou o combo do dia. No horário, o cardápio digital
          mostra o preço promocional com o original riscado.
        </span>
      </header>

      <div className="store-tool-toolbar">
        {canEdit && (
          <button type="button" className="store-tool-primary" onClick={() => openForm()} disabled={Boolean(draft)}>
            + Nova promoção
          </button>
        )}
        {message && (
          <p className="store-tool-message" role="status">
            {message}
          </p>
        )}
      </div>

      {draft && (
        <form className="store-tool-form" onSubmit={save}>
          <h2>{editingId ? 'Editar promoção' : 'Nova promoção'}</h2>
          <div className="store-tool-grid">
            <label>
              <span>Nome</span>
              <input
                value={draft.name}
                onChange={(event) => update({ name: event.target.value })}
                placeholder="Terça da pizza"
                maxLength={50}
                required
                autoFocus
              />
            </label>
            <fieldset className="store-tool-segmented">
              <legend>Tipo</legend>
              {(Object.keys(KIND_LABEL) as Promotion['kind'][]).map((kind) => (
                <label key={kind} className={draft.kind === kind ? 'active' : ''}>
                  <input type="radio" name="kind" checked={draft.kind === kind} onChange={() => update({ kind })} />
                  {KIND_LABEL[kind]}
                </label>
              ))}
            </fieldset>
            <label>
              <span>{draft.kind === 'percent' ? 'Percentual (%)' : 'Preço promocional (R$)'}</span>
              <input
                value={draft.value}
                onChange={(event) => update({ value: event.target.value })}
                inputMode="decimal"
                placeholder={draft.kind === 'percent' ? '20' : '19,90'}
                required
              />
            </label>
            <label>
              <span>Começa às</span>
              <input
                type="time"
                value={draft.start}
                onChange={(event) => update({ start: event.target.value })}
                required
              />
            </label>
            <label>
              <span>Termina às</span>
              <input type="time" value={draft.end} onChange={(event) => update({ end: event.target.value })} required />
            </label>
          </div>
          <fieldset className="store-tool-segmented promotion-days">
            <legend>Dias da semana</legend>
            {DAYS.map((day, index) => (
              <label key={day} className={draft.days.includes(index) ? 'active' : ''}>
                <input
                  type="checkbox"
                  checked={draft.days.includes(index)}
                  onChange={() => update({ days: (toggleIn(draft.days, index) as number[]).sort() })}
                />
                {day}
              </label>
            ))}
          </fieldset>
          <fieldset className="promotion-products">
            <legend>
              Produtos{' '}
              <small>
                {draft.productIds.length
                  ? `${draft.productIds.length} escolhido${draft.productIds.length > 1 ? 's' : ''}`
                  : 'escolha pelo menos um'}
              </small>
            </legend>
            {!products.length && (
              <p className="store-tool-hint">Cadastre produtos no Gestor de cardápio para criar uma promoção.</p>
            )}
            {categories.map(([category, items]) => (
              <div key={category} className="promotion-category">
                <strong>{category}</strong>
                {items.map((product) => (
                  <label key={product.id} className={draft.productIds.includes(product.id) ? 'active' : ''}>
                    <input
                      type="checkbox"
                      checked={draft.productIds.includes(product.id)}
                      onChange={() => update({ productIds: toggleIn(draft.productIds, product.id) as string[] })}
                    />
                    <span>{product.name}</span>
                    <em>{money(product.price)}</em>
                  </label>
                ))}
              </div>
            ))}
          </fieldset>
          <div className="store-tool-checks">
            <label>
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(event) => update({ active: event.target.checked })}
              />{' '}
              Ativa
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
              {saving ? 'Salvando…' : 'Salvar promoção'}
            </button>
          </div>
        </form>
      )}

      {promotions === null && <LoadingRows label="Carregando promoções…" />}
      {promotions?.length === 0 && !draft && (
        <EmptyState icon="flame" title="Nenhuma promoção ainda.">
          Que tal uma “Terça da pizza” com 20% nas pizzas, das 18h às 23h?
        </EmptyState>
      )}

      <div className="coupon-list">
        {promotions?.map((promotion) => {
          const status = statusOf(promotion);
          return (
            <article key={promotion.id} className={`coupon-card is-${status.tone}`}>
              <div className="coupon-code">
                <strong>{promotion.name}</strong>
                <em className={`store-tool-badge is-${status.tone}`}>{status.label}</em>
              </div>
              <p>{describe(promotion)}</p>
              <p className="promotion-schedule">{promotionSchedule(promotion)}</p>
              {!canEdit ? null : confirmDelete === promotion.id ? (
                <div className="store-tool-confirm">
                  <span>Excluir a promoção “{promotion.name}”? Pedidos já feitos mantêm o preço.</span>
                  <button type="button" onClick={() => setConfirmDelete(null)}>
                    Cancelar
                  </button>
                  <button type="button" className="danger" onClick={() => void remove(promotion)}>
                    Excluir
                  </button>
                </div>
              ) : (
                <div className="store-tool-row-actions">
                  <button type="button" onClick={() => openForm(promotion)} disabled={Boolean(draft)}>
                    Editar
                  </button>
                  <button type="button" onClick={() => void toggleActive(promotion)}>
                    {promotion.active ? 'Pausar' : 'Ativar'}
                  </button>
                  <button type="button" className="danger-text" onClick={() => setConfirmDelete(promotion.id)}>
                    Excluir
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {promotions && promotions.length > 0 && (
        <p className="store-tool-hint">
          Os horários seguem o fuso de São Paulo. Um horário que termina depois da meia-noite (ex.: 22:00 às 02:00) vale
          a partir do dia escolhido. Quando duas promoções pegam o mesmo produto, vale a de menor preço.
        </p>
      )}
    </section>
  );
}
