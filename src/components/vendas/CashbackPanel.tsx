import { useEffect, useState, type FormEvent } from 'react';
import { api, type CashbackOverview } from '../../services/api/client';
import { parseBrl } from '../../utils/money';
import { whatsappLink } from '../../utils/crm';
import { LoadingRows } from '../ui';
import { EmptyState } from '../EmptyState';

type Draft = { enabled: boolean; percent: string; minimumOrder: string; validityDays: string };

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const decimal = (value: number) => (value ? String(value).replace('.', ',') : '');
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/** Programa de fidelidade: parte dos produtos volta como crédito para o próximo pedido. */
export function CashbackPanel({ onBack, canEdit = true }: { onBack: () => void; canEdit?: boolean }) {
  const [overview, setOverview] = useState<CashbackOverview | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .cashbackOverview()
      .then((value) => {
        setOverview(value);
        setDraft({
          enabled: value.config.enabled,
          percent: decimal(value.config.percent),
          minimumOrder: decimal(value.config.minimumOrder),
          validityDays: String(value.config.validityDays)
        });
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o cashback.'));
  }, []);

  const update = (changes: Partial<Draft>) => {
    setDraft((current) => current && { ...current, ...changes });
    setMessage('');
    setError('');
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const percent = parseBrl(draft.percent);
    const validityDays = Number(draft.validityDays);
    if (!(percent >= 0.5 && percent <= 50)) return setError('O cashback precisa ficar entre 0,5% e 50%.');
    if (!(validityDays >= 7 && validityDays <= 365)) return setError('A validade precisa ficar entre 7 e 365 dias.');
    setSaving(true);
    setError('');
    try {
      const saved = await api.saveStorefrontSettings({
        cashbackEnabled: draft.enabled,
        cashbackPercent: percent,
        cashbackMinimumOrder: draft.minimumOrder ? parseBrl(draft.minimumOrder) : 0,
        cashbackValidityDays: validityDays
      });
      setOverview(
        (current) =>
          current && {
            ...current,
            config: {
              enabled: Boolean(saved.cashbackEnabled),
              percent: saved.cashbackPercent ?? percent,
              minimumOrder: saved.cashbackMinimumOrder ?? 0,
              validityDays: saved.cashbackValidityDays ?? validityDays
            }
          }
      );
      setDraft({
        enabled: Boolean(saved.cashbackEnabled),
        percent: decimal(saved.cashbackPercent ?? percent),
        minimumOrder: decimal(saved.cashbackMinimumOrder ?? 0),
        validityDays: String(saved.cashbackValidityDays ?? validityDays)
      });
      setMessage(
        saved.cashbackEnabled
          ? 'Cashback ativo. O cardápio digital já mostra o benefício para os clientes.'
          : 'Cashback desligado. Os saldos já ganhos continuam valendo até vencer.'
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const totals = overview?.totals;
  const example = draft ? Math.round(100 * parseBrl(draft.percent || '0')) / 100 : 0;

  return (
    <section className="operations-module store-tool" style={{ '--module-accent': '#0f9f6e' } as React.CSSProperties}>
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Venda mais</p>
        <h1>Cashback</h1>
        <span>
          Quando o pedido do cardápio digital é concluído, parte do valor dos produtos volta para o cliente como crédito
          no próximo pedido. O saldo é pelo WhatsApp do cliente.
        </span>
      </header>

      <div className="store-tool-metrics">
        <article>
          <span>Saldo em aberto</span>
          <strong>{totals ? money(totals.openBalance) : '—'}</strong>
          <small>Crédito que os clientes ainda podem usar</small>
        </article>
        <article>
          <span>Clientes com saldo</span>
          <strong>{totals?.customersWithBalance ?? '—'}</strong>
        </article>
        <article>
          <span>Gerado em 30 dias</span>
          <strong>{totals ? money(totals.earned30d) : '—'}</strong>
        </article>
        <article>
          <span>Usado em 30 dias</span>
          <strong>{totals ? money(totals.used30d) : '—'}</strong>
          <small>Abatido em pedidos novos</small>
        </article>
      </div>

      {error && !draft && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {draft && (
        <form className="store-tool-form" onSubmit={save}>
          <fieldset className="cashback-rules" disabled={!canEdit}>
            <h2>Regras</h2>
            <div className="store-tool-checks">
              <label>
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(event) => update({ enabled: event.target.checked })}
                />{' '}
                Ativar cashback no cardápio digital
              </label>
            </div>
            <div className="store-tool-grid">
              <label>
                <span>Cashback (%)</span>
                <input
                  value={draft.percent}
                  onChange={(event) => update({ percent: event.target.value })}
                  inputMode="decimal"
                  placeholder="5"
                  required
                />
              </label>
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
                <span>Validade do crédito (dias)</span>
                <input
                  value={draft.validityDays}
                  onChange={(event) => update({ validityDays: event.target.value.replace(/\D/g, '') })}
                  inputMode="numeric"
                  placeholder="60"
                  required
                />
              </label>
            </div>
            <p className="store-tool-hint">
              Exemplo: num pedido de {money(100)} em produtos, o cliente ganha {money(example)}. A taxa de entrega não
              gera cashback, e o valor pago com cupom ou com cashback também não. O cliente pode usar o saldo inteiro no
              próximo pedido, até o valor dos produtos.
            </p>
            {error && (
              <p className="store-tool-error" role="alert">
                {error}
              </p>
            )}
            {message && (
              <p className="store-tool-message" role="status">
                {message}
              </p>
            )}
          </fieldset>
          {!canEdit && <p className="store-tool-hint">Só o dono ou o gerente mudam as regras do cashback.</p>}
          {canEdit && (
            <div className="store-tool-actions">
              <button type="submit" className="store-tool-primary" disabled={saving}>
                {saving ? 'Salvando…' : 'Salvar regras'}
              </button>
            </div>
          )}
        </form>
      )}

      <h2 className="store-tool-subtitle">Clientes com saldo</h2>
      {overview === null && !error && <LoadingRows />}
      {overview && overview.customers.length === 0 && (
        <EmptyState icon="coins" title="Nenhum cliente com saldo ainda.">
          O crédito aparece quando um pedido do cardápio é concluído com o cashback ativo.
        </EmptyState>
      )}
      {overview && overview.customers.length > 0 && (
        <div className="store-tool-table-wrap">
          <table className="store-tool-table">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Saldo</th>
                <th>Próximo vencimento</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {overview.customers.map((customer) => {
                const link = whatsappLink(
                  customer.phone,
                  `Oi, ${customer.name.split(' ')[0]}! Você tem ${money(customer.balance)} de cashback para usar no seu próximo pedido com a gente.${customer.nextExpiry ? ` ${money(customer.nextExpiry.amount)} vence em ${day(customer.nextExpiry.expiresAt)}.` : ''}`
                );
                return (
                  <tr key={customer.phone}>
                    <td>
                      <strong>{customer.name}</strong>
                      <br />
                      <small>{customer.phone}</small>
                    </td>
                    <td>
                      <b>{money(customer.balance)}</b>
                    </td>
                    <td>
                      {customer.nextExpiry
                        ? `${money(customer.nextExpiry.amount)} em ${day(customer.nextExpiry.expiresAt)}`
                        : '—'}
                    </td>
                    <td>
                      {link && (
                        <a className="recovery-whatsapp" href={link} target="_blank" rel="noreferrer">
                          Avisar no WhatsApp
                        </a>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
