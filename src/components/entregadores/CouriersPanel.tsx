import { useEffect, useState, type FormEvent } from 'react';
import { whatsappLink } from '../../utils/crm';
import { api, type CourierPayload, type CourierReport } from '../../services/api/client';
import type { Courier, CourierVehicle } from '../../types';
import { localDay } from '../../utils/coupons';
import { parseBrl } from '../../utils/money';
import { LoadingRows } from '../ui';
import { EmptyState } from '../EmptyState';

type Draft = { name: string; phone: string; vehicle: CourierVehicle; paymentPerDelivery: string; active: boolean };
type Tab = 'cadastro' | 'relatorio';
type Period = 'today' | 'week' | 'month' | 'custom';

const EMPTY: Draft = { name: '', phone: '', vehicle: 'moto', paymentPerDelivery: '', active: true };
export const VEHICLE_LABEL: Record<CourierVehicle, string> = {
  moto: 'Moto',
  bike: 'Bicicleta',
  carro: 'Carro',
  outro: 'Outro'
};
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const payloadOf = (draft: Draft): CourierPayload => ({
  name: draft.name,
  phone: draft.phone,
  vehicle: draft.vehicle,
  paymentPerDelivery: draft.paymentPerDelivery ? parseBrl(draft.paymentPerDelivery) : 0,
  active: draft.active
});
const draftOf = (courier: Courier): Draft => ({
  name: courier.name,
  phone: courier.phone,
  vehicle: courier.vehicle,
  paymentPerDelivery: courier.paymentPerDelivery ? String(courier.paymentPerDelivery).replace('.', ',') : '',
  active: courier.active
});

/** Primeiro e último dia (inclusive) de cada atalho de período. */
export function periodRange(period: Exclude<Period, 'custom'>, now = new Date()) {
  const end = localDay(now);
  if (period === 'today') return { from: end, to: end };
  if (period === 'week') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { from: localDay(start), to: end };
  }
  return { from: localDay(new Date(now.getFullYear(), now.getMonth(), 1)), to: end };
}

/** Entregadores: cadastro e relatório de entregas por período. */
export function CouriersPanel({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<Tab>('cadastro');
  const [couriers, setCouriers] = useState<Courier[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  /** Link pessoal aberto para copiar ou enviar. */
  const [courierLink, setCourierLink] = useState<{ id: string; url: string } | null>(null);

  const openLink = async (courier: Courier, renew = false) => {
    setMessage('');
    try {
      const { token } = await api.courierLink(courier.id, renew);
      setCourierLink({
        id: courier.id,
        url: `${String(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '')}/entregador/${token}`
      });
      if (renew) setMessage(`Link novo para ${courier.name}. O link anterior deixou de funcionar.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível gerar o link.');
    }
  };
  const [period, setPeriod] = useState<Period>('today');
  const [range, setRange] = useState(() => periodRange('today'));
  const [report, setReport] = useState<CourierReport | null>(null);
  const [reportError, setReportError] = useState('');

  useEffect(() => {
    api
      .couriers()
      .then(setCouriers)
      .catch((error) => {
        setCouriers([]);
        setMessage(error instanceof Error ? error.message : 'Não foi possível carregar os entregadores.');
      });
  }, []);

  useEffect(() => {
    if (tab !== 'relatorio' || !range.from || !range.to || range.from > range.to) return;
    let active = true;
    setReport(null);
    setReportError('');
    api
      .courierReport(range.from, range.to)
      .then((value) => {
        if (active) setReport(value);
      })
      .catch((error) => {
        if (active) setReportError(error instanceof Error ? error.message : 'Não foi possível gerar o relatório.');
      });
    return () => {
      active = false;
    };
  }, [tab, range]);

  const choosePeriod = (next: Period) => {
    setPeriod(next);
    if (next !== 'custom') setRange(periodRange(next));
  };

  const openForm = (courier?: Courier) => {
    setDraft(courier ? draftOf(courier) : EMPTY);
    setEditingId(courier?.id ?? null);
    setFormError('');
    setMessage('');
  };
  const closeForm = () => {
    setDraft(null);
    setEditingId(null);
    setFormError('');
  };
  const update = (changes: Partial<Draft>) => {
    setDraft((current) => current && { ...current, ...changes });
    setFormError('');
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setFormError('');
    try {
      const saved = editingId
        ? await api.updateCourier(editingId, payloadOf(draft))
        : await api.createCourier(payloadOf(draft));
      setCouriers((current) =>
        editingId ? (current ?? []).map((item) => (item.id === saved.id ? saved : item)) : [...(current ?? []), saved]
      );
      setMessage(
        editingId
          ? `${saved.name} atualizado.`
          : `${saved.name} cadastrado. Escolha o entregador no detalhe do pedido de entrega, no PDV.`
      );
      closeForm();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (courier: Courier) => {
    try {
      const saved = await api.updateCourier(courier.id, { ...payloadOf(draftOf(courier)), active: !courier.active });
      setCouriers((current) => (current ?? []).map((item) => (item.id === saved.id ? saved : item)));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível alterar o entregador.');
    }
  };

  const remove = async (courier: Courier) => {
    try {
      await api.deleteCourier(courier.id);
      setCouriers((current) => (current ?? []).filter((item) => item.id !== courier.id));
      setMessage(`${courier.name} removido.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível remover.');
    } finally {
      setConfirmDelete(null);
    }
  };

  const totals = report?.rows.reduce(
    (sum, row) => ({
      deliveries: sum.deliveries + row.deliveries,
      deliveryFees: sum.deliveryFees + row.deliveryFees,
      payout: sum.payout + row.payout
    }),
    { deliveries: 0, deliveryFees: 0, payout: 0 }
  );

  return (
    <section className="operations-module store-tool" style={{ '--module-accent': '#c5fc14' } as React.CSSProperties}>
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Entregas</p>
        <h1>Entregadores</h1>
        <span>
          Cadastre quem faz as entregas, escolha o entregador de cada pedido no PDV e veja quanto cada um entregou e tem
          a receber.
        </span>
      </header>

      <nav className="store-tool-tabs" aria-label="Entregadores">
        <button type="button" className={tab === 'cadastro' ? 'active' : ''} onClick={() => setTab('cadastro')}>
          Cadastro
        </button>
        <button type="button" className={tab === 'relatorio' ? 'active' : ''} onClick={() => setTab('relatorio')}>
          Relatório de entregas
        </button>
      </nav>

      {tab === 'cadastro' && (
        <>
          <div className="store-tool-toolbar">
            <button type="button" className="store-tool-primary" onClick={() => openForm()} disabled={Boolean(draft)}>
              + Novo entregador
            </button>
            {message && (
              <p className="store-tool-message" role="status">
                {message}
              </p>
            )}
          </div>

          {draft && (
            <form className="store-tool-form" onSubmit={save}>
              <h2>{editingId ? 'Editar entregador' : 'Novo entregador'}</h2>
              <div className="store-tool-grid">
                <label>
                  <span>Nome</span>
                  <input
                    value={draft.name}
                    onChange={(event) => update({ name: event.target.value })}
                    maxLength={80}
                    required
                    autoFocus
                  />
                </label>
                <label>
                  <span>WhatsApp</span>
                  <input
                    value={draft.phone}
                    onChange={(event) => update({ phone: event.target.value })}
                    inputMode="tel"
                    placeholder="(21) 99999-9999"
                    maxLength={24}
                  />
                </label>
                <label>
                  <span>Veículo</span>
                  <select
                    value={draft.vehicle}
                    onChange={(event) => update({ vehicle: event.target.value as CourierVehicle })}
                  >
                    {(Object.keys(VEHICLE_LABEL) as CourierVehicle[]).map((vehicle) => (
                      <option key={vehicle} value={vehicle}>
                        {VEHICLE_LABEL[vehicle]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Valor pago por entrega (R$)</span>
                  <input
                    value={draft.paymentPerDelivery}
                    onChange={(event) => update({ paymentPerDelivery: event.target.value })}
                    inputMode="decimal"
                    placeholder="Ex.: 6,00"
                  />
                </label>
              </div>
              <div className="store-tool-checks">
                <label>
                  <input
                    type="checkbox"
                    checked={draft.active}
                    onChange={(event) => update({ active: event.target.checked })}
                  />{' '}
                  Disponível para entregas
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
                  {saving ? 'Salvando…' : 'Salvar'}
                </button>
              </div>
            </form>
          )}

          {couriers === null && <LoadingRows label="Carregando entregadores…" />}
          {couriers?.length === 0 && !draft && (
            <EmptyState icon="scooter" title="Nenhum entregador cadastrado.">
              Cadastre a equipe para escolher quem leva cada pedido.
            </EmptyState>
          )}

          <div className="courier-list">
            {couriers?.map((courier) => (
              <article key={courier.id} className={`courier-card${courier.active ? '' : ' is-paused'}`}>
                <span className="courier-avatar" aria-hidden="true">
                  {courier.name.trim().charAt(0).toUpperCase()}
                </span>
                <div className="courier-info">
                  <strong>{courier.name}</strong>
                  <small>
                    {VEHICLE_LABEL[courier.vehicle]}
                    {courier.phone ? ` · ${courier.phone}` : ''}
                    {courier.paymentPerDelivery ? ` · ${money(courier.paymentPerDelivery)} por entrega` : ''}
                  </small>
                </div>
                <em className={`store-tool-badge is-${courier.active ? 'ok' : 'paused'}`}>
                  {courier.active ? 'Disponível' : 'Pausado'}
                </em>
                {confirmDelete === courier.id ? (
                  <div className="store-tool-confirm">
                    <span>Remover {courier.name}? As entregas já feitas continuam no relatório.</span>
                    <button type="button" onClick={() => setConfirmDelete(null)}>
                      Cancelar
                    </button>
                    <button type="button" className="danger" onClick={() => void remove(courier)}>
                      Remover
                    </button>
                  </div>
                ) : (
                  <div className="store-tool-row-actions">
                    <button type="button" onClick={() => void openLink(courier)}>
                      Link do entregador
                    </button>
                    <button type="button" onClick={() => openForm(courier)} disabled={Boolean(draft)}>
                      Editar
                    </button>
                    <button type="button" onClick={() => void toggleActive(courier)}>
                      {courier.active ? 'Pausar' : 'Ativar'}
                    </button>
                    <button type="button" className="danger-text" onClick={() => setConfirmDelete(courier.id)}>
                      Remover
                    </button>
                  </div>
                )}
                {courierLink?.id === courier.id && (
                  <div className="courier-link-box">
                    <input
                      readOnly
                      value={courierLink.url}
                      onFocus={(event) => event.target.select()}
                      aria-label="Link do entregador"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(courierLink.url);
                        setMessage('Link copiado.');
                      }}
                    >
                      Copiar
                    </button>
                    {whatsappLink(courier.phone) && (
                      <a
                        href={whatsappLink(
                          courier.phone,
                          `Olá, ${courier.name.split(' ')[0]}! Este é o seu link de entregas: ${courierLink.url}`
                        )}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Enviar no WhatsApp
                      </a>
                    )}
                    <button type="button" className="danger-text" onClick={() => void openLink(courier, true)}>
                      Gerar link novo
                    </button>
                    <small>
                      Pelo link, o entregador vê as entregas atribuídas a ele no PDV, abre a rota e marca "Entreguei".
                    </small>
                  </div>
                )}
              </article>
            ))}
          </div>
        </>
      )}

      {tab === 'relatorio' && (
        <>
          <div className="store-tool-periods">
            {(
              [
                ['today', 'Hoje'],
                ['week', 'Últimos 7 dias'],
                ['month', 'Este mês'],
                ['custom', 'Escolher datas']
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={period === value ? 'active' : ''}
                onClick={() => choosePeriod(value)}
              >
                {label}
              </button>
            ))}
            {period === 'custom' && (
              <span className="store-tool-dates">
                <input
                  type="date"
                  value={range.from}
                  max={range.to}
                  onChange={(event) => setRange((current) => ({ ...current, from: event.target.value }))}
                  aria-label="De"
                />
                <span>até</span>
                <input
                  type="date"
                  value={range.to}
                  min={range.from}
                  onChange={(event) => setRange((current) => ({ ...current, to: event.target.value }))}
                  aria-label="Até"
                />
              </span>
            )}
          </div>
          {reportError && (
            <p className="store-tool-error" role="alert">
              {reportError}
            </p>
          )}
          {!report && !reportError && <LoadingRows label="Gerando relatório…" />}
          {report && totals && (
            <>
              <div className="store-tool-metrics">
                <article>
                  <span>Entregas</span>
                  <strong>{totals.deliveries}</strong>
                </article>
                <article>
                  <span>Taxas cobradas</span>
                  <strong>{money(totals.deliveryFees)}</strong>
                </article>
                <article>
                  <span>A pagar aos entregadores</span>
                  <strong>{money(totals.payout)}</strong>
                </article>
              </div>
              {report.rows.length === 0 ? (
                <EmptyState icon="receipt" title="Nenhuma entrega com entregador neste período." compact>
                  Escolha o entregador no detalhe de cada pedido de entrega, no PDV.
                </EmptyState>
              ) : (
                <div className="store-tool-table-wrap">
                  <table className="store-tool-table">
                    <thead>
                      <tr>
                        <th>Entregador</th>
                        <th>Entregas</th>
                        <th>Taxas cobradas</th>
                        <th>Valor dos pedidos</th>
                        <th>A pagar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.rows.map((row) => (
                        <tr key={row.courierId}>
                          <td>{row.name}</td>
                          <td>{row.deliveries}</td>
                          <td>{money(row.deliveryFees)}</td>
                          <td>{money(row.ordersTotal)}</td>
                          <td>
                            <b>{money(row.payout)}</b>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {report.unassigned > 0 && (
                <p className="store-tool-hint">
                  {report.unassigned} {report.unassigned === 1 ? 'entrega ficou' : 'entregas ficaram'} sem entregador
                  neste período.
                </p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
