import { Fragment, useEffect, useState, type FormEvent } from 'react';
import { whatsappLink } from '../../utils/crm';
import { api, type CourierPayload, type CourierReport } from '../../services/api/client';
import type { Courier, CourierVehicle } from '../../types';
import { localDay } from '../../utils/coupons';
import { parseBrl } from '../../utils/money';
import { saoPauloDay } from '../../utils/orderStatus';

type Draft = { name: string; phone: string; vehicle: CourierVehicle; paymentPerDelivery: string; active: boolean };
type Aba = 'equipe' | 'desempenho';
type Period = 'today' | 'week' | 'month' | 'custom';

const EMPTY: Draft = { name: '', phone: '', vehicle: 'moto', paymentPerDelivery: '', active: true };
export const VEHICLE_LABEL: Record<CourierVehicle, string> = {
  moto: 'Moto',
  bike: 'Bicicleta',
  carro: 'Carro',
  outro: 'Outro'
};
const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const minutos = (value: number | null) => (value === null ? '—' : `${value} min`);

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

/** Situação do motoboy hoje: pausado (cadastro), de folga (só hoje) ou disponível. */
export function situacaoHoje(courier: Pick<Courier, 'active' | 'dayOff'>, hoje: string) {
  if (!courier.active) return 'pausado' as const;
  return courier.dayOff === hoje ? ('folga' as const) : ('disponivel' as const);
}
const NOME_SITUACAO = { disponivel: 'Disponível hoje', folga: 'De folga hoje', pausado: 'Pausado' };

/**
 * Entregadores próprios da loja: a equipe (cadastro, folga do dia e link pessoal) e o desempenho por período
 * (entregas, tempo médio e quanto pagar a cada um).
 */
export function CouriersPanel({ onBack: _onBack }: { onBack: () => void }) {
  const [aba, setAba] = useState<Aba>('equipe');
  const [couriers, setCouriers] = useState<Courier[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [message, setMessage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  /** Link pessoal aberto para copiar ou enviar. */
  const [courierLink, setCourierLink] = useState<{ id: string; url: string } | null>(null);
  const [period, setPeriod] = useState<Period>('today');
  const [range, setRange] = useState(() => periodRange('today'));
  const [report, setReport] = useState<CourierReport | null>(null);
  const [reportError, setReportError] = useState('');
  const hoje = saoPauloDay(new Date());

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
    if (aba !== 'desempenho' || !range.from || !range.to || range.from > range.to) return;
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
  }, [aba, range]);

  const choosePeriod = (next: Period) => {
    setPeriod(next);
    if (next !== 'custom') setRange(periodRange(next));
  };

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
  const replace = (saved: Courier) =>
    setCouriers((current) => (current ?? []).map((item) => (item.id === saved.id ? saved : item)));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setFormError('');
    try {
      const saved = editingId
        ? await api.updateCourier(editingId, payloadOf(draft))
        : await api.createCourier(payloadOf(draft));
      if (editingId) replace(saved);
      else setCouriers((current) => [...(current ?? []), saved]);
      setMessage(
        editingId
          ? `${saved.name} atualizado.`
          : `${saved.name} cadastrado. Escolha o entregador no pedido de entrega, no gestor de pedidos.`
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
      replace(await api.updateCourier(courier.id, { ...payloadOf(draftOf(courier)), active: !courier.active }));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível alterar o entregador.');
    }
  };

  const toggleFolga = async (courier: Courier) => {
    const folga = courier.dayOff !== hoje;
    try {
      replace(await api.setCourierDayOff(courier.id, folga));
      setMessage(
        folga
          ? `${courier.name} de folga hoje: não aparece na escolha do entregador até amanhã.`
          : `${courier.name} disponível hoje.`
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível alterar a folga.');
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

  const contagem = (couriers ?? []).reduce(
    (soma, courier) => ({ ...soma, [situacaoHoje(courier, hoje)]: soma[situacaoHoje(courier, hoje)] + 1 }),
    { disponivel: 0, folga: 0, pausado: 0 }
  );
  const totals = report?.rows.reduce(
    (sum, row) => ({
      deliveries: sum.deliveries + row.deliveries,
      deliveryFees: sum.deliveryFees + row.deliveryFees,
      payout: sum.payout + row.payout,
      minutes: row.averageMinutes === null ? sum.minutes : [...sum.minutes, [row.averageMinutes, row.deliveries]]
    }),
    { deliveries: 0, deliveryFees: 0, payout: 0, minutes: [] as number[][] }
  );
  // Tempo médio geral ponderado pelas entregas de cada um.
  const pesoTotal = totals?.minutes.reduce((soma, [, peso]) => soma + peso, 0) ?? 0;
  const tempoGeral =
    totals && pesoTotal
      ? Math.round(totals.minutes.reduce((soma, [valor, peso]) => soma + valor * peso, 0) / pesoTotal)
      : null;

  return (
    <section className="tela entregadores">
      <header className="tela-cabecalho">
        <div>
          <h1>Entregadores</h1>
          <p>Os motoboys da sua loja. Escolha quem leva cada pedido no gestor de pedidos.</p>
        </div>
        {aba === 'equipe' && (
          <button type="button" className="botao-principal" onClick={() => openForm()} disabled={Boolean(draft)}>
            Novo entregador
          </button>
        )}
      </header>

      <nav className="abas" role="tablist" aria-label="Entregadores">
        <button
          type="button"
          role="tab"
          aria-selected={aba === 'equipe'}
          className={aba === 'equipe' ? 'is-ativa' : ''}
          onClick={() => setAba('equipe')}
        >
          Equipe{couriers ? ` (${couriers.length})` : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={aba === 'desempenho'}
          className={aba === 'desempenho' ? 'is-ativa' : ''}
          onClick={() => setAba('desempenho')}
        >
          Desempenho
        </button>
      </nav>

      {message && (
        <p className="tela-nota entregadores-aviso" role="status">
          {message}
        </p>
      )}

      {aba === 'equipe' && (
        <>
          {draft && (
            <form
              className="entregadores-form"
              onSubmit={save}
              aria-label={editingId ? 'Editar entregador' : 'Novo entregador'}
            >
              <h2>{editingId ? 'Editar entregador' : 'Novo entregador'}</h2>
              <div className="entregadores-form-campos">
                <label className="campo">
                  <span>Nome</span>
                  <input
                    value={draft.name}
                    onChange={(event) => update({ name: event.target.value })}
                    maxLength={80}
                    required
                    autoFocus
                  />
                </label>
                <label className="campo">
                  <span>WhatsApp</span>
                  <input
                    value={draft.phone}
                    onChange={(event) => update({ phone: event.target.value })}
                    inputMode="tel"
                    placeholder="(21) 99999-9999"
                    maxLength={24}
                  />
                </label>
                <label className="campo">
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
                <label className="campo">
                  <span>Repasse por entrega (R$)</span>
                  <input
                    value={draft.paymentPerDelivery}
                    onChange={(event) => update({ paymentPerDelivery: event.target.value })}
                    inputMode="decimal"
                    placeholder="Ex.: 6,00"
                  />
                </label>
              </div>
              <label className="entregadores-check">
                <input
                  type="checkbox"
                  checked={draft.active}
                  onChange={(event) => update({ active: event.target.checked })}
                />
                Faz entregas para a loja (desmarque para pausar o cadastro)
              </label>
              {formError && (
                <p className="tela-erro" role="alert">
                  {formError}
                </p>
              )}
              <div className="entregadores-form-acoes">
                <button type="button" className="botao-secundario" onClick={closeForm} disabled={saving}>
                  Cancelar
                </button>
                <button type="submit" className="botao-principal" disabled={saving}>
                  {saving ? 'Salvando…' : 'Salvar'}
                </button>
              </div>
            </form>
          )}

          {couriers === null && <p className="tela-vazio">Carregando entregadores…</p>}
          {couriers?.length === 0 && !draft && (
            <p className="tela-vazio">
              Nenhum entregador cadastrado. Use “Novo entregador” para escolher quem leva cada pedido.
            </p>
          )}

          {Boolean(couriers?.length) && (
            <>
              <ul className="entregadores-resumo" aria-label="Situação da equipe hoje">
                <li className="is-disponivel">
                  <b>{contagem.disponivel}</b> {contagem.disponivel === 1 ? 'disponível' : 'disponíveis'}
                </li>
                <li className="is-folga">
                  <b>{contagem.folga}</b> de folga
                </li>
                <li className="is-pausado">
                  <b>{contagem.pausado}</b> {contagem.pausado === 1 ? 'pausado' : 'pausados'}
                </li>
              </ul>
              <div className="tabela-rolagem">
                <table className="tabela entregadores-tabela">
                  <thead>
                    <tr>
                      <th scope="col">Entregador</th>
                      <th scope="col" className="is-numero">
                        Repasse
                      </th>
                      <th scope="col">Hoje</th>
                      <th scope="col">
                        <span className="sr-only">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {couriers!.map((courier) => {
                      const situacao = situacaoHoje(courier, hoje);
                      return (
                        <Fragment key={courier.id}>
                          <tr className={`is-${situacao}`}>
                            <td>
                              <span className="entregadores-pessoa">
                                <span className="entregadores-avatar" aria-hidden="true">
                                  {courier.name.trim().charAt(0).toUpperCase()}
                                </span>
                                <span>
                                  <strong>{courier.name}</strong>
                                  <small>
                                    {VEHICLE_LABEL[courier.vehicle]}
                                    {courier.phone ? ` · ${courier.phone}` : ''}
                                  </small>
                                </span>
                              </span>
                            </td>
                            <td className="is-numero">
                              {courier.paymentPerDelivery ? money(courier.paymentPerDelivery) : '—'}
                            </td>
                            <td>
                              <span className="entregadores-hoje">
                                <button
                                  type="button"
                                  role="switch"
                                  className={`interruptor${situacao === 'disponivel' ? ' is-on' : ''}`}
                                  aria-checked={situacao === 'disponivel'}
                                  aria-label={`${courier.name} trabalha hoje`}
                                  disabled={!courier.active}
                                  onClick={() => void toggleFolga(courier)}
                                >
                                  <i />
                                </button>
                                <span className={`entregadores-situacao is-${situacao}`}>
                                  {NOME_SITUACAO[situacao]}
                                </span>
                              </span>
                            </td>
                            <td>
                              {confirmDelete === courier.id ? (
                                <span className="entregadores-acoes">
                                  <span>Remover? As entregas feitas continuam no desempenho.</span>
                                  <button type="button" onClick={() => setConfirmDelete(null)}>
                                    Não
                                  </button>
                                  <button type="button" className="is-perigo" onClick={() => void remove(courier)}>
                                    Remover
                                  </button>
                                </span>
                              ) : (
                                <span className="entregadores-acoes">
                                  <button type="button" onClick={() => void openLink(courier)}>
                                    Link
                                  </button>
                                  <button type="button" onClick={() => openForm(courier)} disabled={Boolean(draft)}>
                                    Editar
                                  </button>
                                  <button type="button" onClick={() => void toggleActive(courier)}>
                                    {courier.active ? 'Pausar' : 'Reativar'}
                                  </button>
                                  <button
                                    type="button"
                                    className="is-perigo"
                                    onClick={() => setConfirmDelete(courier.id)}
                                    aria-label={`Remover ${courier.name}`}
                                  >
                                    Remover
                                  </button>
                                </span>
                              )}
                            </td>
                          </tr>
                          {courierLink?.id === courier.id && (
                            <tr className="entregadores-link-linha">
                              <td colSpan={4}>
                                <div className="entregadores-link">
                                  <input
                                    readOnly
                                    value={courierLink.url}
                                    onFocus={(event) => event.target.select()}
                                    aria-label="Link do entregador"
                                  />
                                  <button
                                    type="button"
                                    className="botao-secundario"
                                    onClick={() => {
                                      void navigator.clipboard?.writeText(courierLink.url);
                                      setMessage('Link copiado.');
                                    }}
                                  >
                                    Copiar
                                  </button>
                                  {whatsappLink(courier.phone) && (
                                    <a
                                      className="botao-secundario"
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
                                  <button
                                    type="button"
                                    className="is-perigo"
                                    onClick={() => void openLink(courier, true)}
                                  >
                                    Gerar link novo
                                  </button>
                                  <small>
                                    Pelo link, o entregador vê as entregas dele, abre a rota e marca “Entreguei”.
                                  </small>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="tela-nota">
                De folga vale só para hoje: amanhã o entregador volta sozinho para a lista. Pausar tira o cadastro da
                escolha até você reativar.
              </p>
            </>
          )}
        </>
      )}

      {aba === 'desempenho' && (
        <>
          <div className="entregadores-periodo" role="group" aria-label="Período">
            {(
              [
                ['today', 'Hoje'],
                ['week', '7 dias'],
                ['month', 'Este mês'],
                ['custom', 'Escolher datas']
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={period === value}
                className={period === value ? 'is-ativo' : ''}
                onClick={() => choosePeriod(value)}
              >
                {label}
              </button>
            ))}
            {period === 'custom' && (
              <span className="entregadores-datas">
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
            <p className="tela-erro" role="alert">
              {reportError}
            </p>
          )}
          {!report && !reportError && <p className="tela-vazio">Calculando…</p>}
          {report && totals && (
            <>
              <dl className="historico-totais">
                <div>
                  <dt>Entregas</dt>
                  <dd>{totals.deliveries}</dd>
                </div>
                <div>
                  <dt>Tempo médio na rua</dt>
                  <dd>{minutos(tempoGeral)}</dd>
                </div>
                <div>
                  <dt>Frete cobrado</dt>
                  <dd>{money(totals.deliveryFees)}</dd>
                </div>
                <div>
                  <dt>A pagar aos entregadores</dt>
                  <dd>{money(totals.payout)}</dd>
                </div>
              </dl>
              {report.rows.length === 0 ? (
                <p className="tela-vazio">
                  Nenhuma entrega com entregador neste período. Escolha o entregador no pedido de entrega, no gestor.
                </p>
              ) : (
                <div className="tabela-rolagem">
                  <table className="tabela">
                    <thead>
                      <tr>
                        <th scope="col">Entregador</th>
                        <th scope="col" className="is-numero">
                          Entregas
                        </th>
                        <th scope="col" className="is-numero">
                          Tempo médio
                        </th>
                        <th scope="col" className="is-numero">
                          Frete cobrado
                        </th>
                        <th scope="col" className="is-numero">
                          Valor dos pedidos
                        </th>
                        <th scope="col" className="is-numero">
                          A pagar
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.rows.map((row) => (
                        <tr key={row.courierId}>
                          <td>{row.name}</td>
                          <td className="is-numero">{row.deliveries}</td>
                          <td className="is-numero">{minutos(row.averageMinutes)}</td>
                          <td className="is-numero">{money(row.deliveryFees)}</td>
                          <td className="is-numero">{money(row.ordersTotal)}</td>
                          <td className="is-numero">
                            <strong>{money(row.payout)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="tela-nota">
                Tempo médio: de quando o pedido sai da loja até ser entregue. O valor a pagar usa o repasse gravado em
                cada pedido, então mudar o repasse no cadastro não altera entregas já feitas.
                {report.unassigned > 0 &&
                  ` ${report.unassigned} ${report.unassigned === 1 ? 'entrega ficou' : 'entregas ficaram'} sem entregador.`}
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
