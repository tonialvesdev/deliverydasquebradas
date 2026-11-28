import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../services/api/client';
import { parseBrl } from '../../utils/money';
import { SALES_CHANNEL_LABEL, type Marketplace, type PlatformSale } from '../../utils/canalDeVenda';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/**
 * Lançar as vendas do 99Food (ou do iFood sem a integração) do dia: quantos pedidos e quanto vendeu,
 * como aparece no relatório do app. Só soma no CRM: não vira comanda, não vai para a cozinha nem para o caixa.
 */
export function LancarVendasPlataforma({ onChanged }: { onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<Marketplace>('99food');
  const [day, setDay] = useState(today);
  const [orders, setOrders] = useState('');
  const [total, setTotal] = useState('');
  const [list, setList] = useState<PlatformSale[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!open || list) return;
    api
      .platformSales()
      .then(setList)
      .catch(() => setList([]));
  }, [open, list]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const count = Number.parseInt(orders, 10);
    const value = parseBrl(total);
    if (!(count >= 1)) return setError('Informe quantos pedidos.');
    if (!(value > 0)) return setError('Informe o valor vendido.');
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const sale = await api.createPlatformSale({ platform, day, orders: count, total: value });
      setList((current) => [sale, ...(current ?? [])]);
      setOrders('');
      setTotal('');
      setMessage(
        `Lançado: ${count} pedido${count === 1 ? '' : 's'} do ${SALES_CHANNEL_LABEL[platform]}, ${money(value)}.`
      );
      onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível lançar.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (sale: PlatformSale) => {
    setBusy(true);
    setError('');
    try {
      await api.deletePlatformSale(sale.id);
      setList((current) => (current ?? []).filter((item) => item.id !== sale.id));
      setMessage('Lançamento apagado.');
      onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível apagar.');
    } finally {
      setBusy(false);
    }
  };

  if (!open)
    return (
      <button type="button" className="crm-lancar-abrir" onClick={() => setOpen(true)}>
        Lançar vendas do 99Food ou iFood
      </button>
    );

  return (
    <section className="crm-lancar" aria-label="Lançar vendas do 99Food ou iFood">
      <form onSubmit={submit}>
        <label>
          <span>Plataforma</span>
          <select value={platform} onChange={(event) => setPlatform(event.target.value as Marketplace)}>
            <option value="99food">99Food</option>
            <option value="ifood">iFood</option>
          </select>
        </label>
        <label>
          <span>Dia</span>
          <input type="date" value={day} max={today()} onChange={(event) => setDay(event.target.value)} required />
        </label>
        <label>
          <span>Pedidos</span>
          <input
            inputMode="numeric"
            value={orders}
            onChange={(event) => setOrders(event.target.value.replace(/\D/g, ''))}
            placeholder="Ex.: 12"
          />
        </label>
        <label>
          <span>Valor vendido</span>
          <input
            inputMode="decimal"
            value={total}
            onChange={(event) => setTotal(event.target.value)}
            placeholder="Ex.: 480,50"
          />
        </label>
        <button type="submit" className="is-primary" disabled={busy}>
          Lançar
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          Fechar
        </button>
      </form>
      <p className="crm-lancar-hint">
        Use os números do relatório do app no fim do dia. Entra só no CRM: não vira comanda, nem vai para a cozinha ou o
        caixa.
      </p>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="crm-lancar-ok" role="status">
          {message}
        </p>
      )}
      {list && list.length > 0 && (
        <ul className="crm-lancar-lista">
          {list.map((sale) => (
            <li key={sale.id}>
              <span>
                {dayLabel(sale.soldAt)} · {SALES_CHANNEL_LABEL[sale.platform]}
              </span>
              <span>
                {sale.orders} pedido{sale.orders === 1 ? '' : 's'} · {money(sale.total)}
              </span>
              <button type="button" disabled={busy} onClick={() => void remove(sale)}>
                Apagar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
