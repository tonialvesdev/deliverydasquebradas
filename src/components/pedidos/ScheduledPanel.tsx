import { useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api/client';
import { useLiveFeed } from '../../services/liveFeed';
import type { StorefrontOrder } from '../../types';
import { DEFAULT_SCHEDULE, scheduleConfig, type ScheduleConfig } from '../../utils/agendamento';
import { LoadingRows } from '../ui';
import { EmptyState } from '../EmptyState';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const STATUS: Record<StorefrontOrder['status'], string> = {
  waiting: 'Aguardando',
  preparing: 'Em preparo',
  ready: 'Pronto',
  delivery: 'Saiu para entrega',
  finished: 'Concluído',
  cancelled: 'Cancelado'
};
const dayKey = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString().slice(0, 10);
const dayTitle = (key: string) => {
  const today = dayKey(new Date().toISOString());
  const diff = Math.round((Date.parse(`${key}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  const date = new Date(`${key}T12:00:00Z`).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    timeZone: 'UTC'
  });
  return diff === 0 ? `Hoje · ${date}` : diff === 1 ? `Amanhã · ${date}` : date.charAt(0).toUpperCase() + date.slice(1);
};
const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

/** Pedidos agendados: configuração do agendamento no cardápio e os próximos pedidos por dia. */
export function ScheduledPanel({ onBack, canEdit }: { onBack: () => void; canEdit: boolean }) {
  const feed = useLiveFeed();
  const [config, setConfig] = useState<ScheduleConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .storefrontAdmin()
      .then(({ settings }) => setConfig(scheduleConfig(settings)))
      .catch(() => setConfig(DEFAULT_SCHEDULE));
  }, []);

  const upcoming = useMemo(() => {
    const since = Date.now() - 2 * 3_600_000;
    const list = (feed.orders ?? [])
      .filter(
        (order) =>
          order.scheduledFor &&
          order.status !== 'cancelled' &&
          order.status !== 'finished' &&
          Date.parse(order.scheduledFor) >= since
      )
      .sort((a, b) => a.scheduledFor!.localeCompare(b.scheduledFor!));
    const groups = new Map<string, StorefrontOrder[]>();
    for (const order of list)
      groups.set(dayKey(order.scheduledFor!), [...(groups.get(dayKey(order.scheduledFor!)) ?? []), order]);
    return [...groups];
  }, [feed.orders]);

  const save = async () => {
    if (!config) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const saved = await api.saveStorefrontSettings({ scheduling: config });
      setConfig(scheduleConfig(saved));
      setMessage(
        config.enabled
          ? 'Agendamento ativo: o cliente já pode escolher dia e horário no cardápio.'
          : 'Agendamento desligado.'
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className="operations-module store-tool scheduled-panel"
      style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Agenda de pedidos</p>
        <h1>Pedidos agendados</h1>
        <span>
          O cliente escolhe dia e horário no cardápio digital, dentro do seu horário de funcionamento. O pedido chega em
          "Novos" no PDV e vai para o preparo perto da hora (com o aceite automático ligado).
        </span>
      </header>
      {canEdit && config && (
        <div className="store-tool-form">
          <div className="store-tool-checks">
            <label>
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(event) => {
                  setConfig({ ...config, enabled: event.target.checked });
                  setMessage('');
                }}
              />{' '}
              Permitir pedidos agendados no cardápio digital
            </label>
          </div>
          <div className="store-tool-grid">
            <label>
              <span>Antecedência mínima</span>
              <select
                value={config.minLeadMinutes}
                onChange={(event) => setConfig({ ...config, minLeadMinutes: Number(event.target.value) })}
              >
                {[30, 60, 90, 120, 180, 240, 1440].map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes < 60
                      ? `${minutes} minutos`
                      : minutes === 1440
                        ? '1 dia'
                        : `${minutes / 60} hora${minutes > 60 ? 's' : ''}`}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Até quantos dias à frente</span>
              <select
                value={config.maxDays}
                onChange={(event) => setConfig({ ...config, maxDays: Number(event.target.value) })}
              >
                {[1, 2, 3, 7, 14, 30].map((days) => (
                  <option key={days} value={days}>
                    {days} {days === 1 ? 'dia' : 'dias'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="store-tool-hint">
            Com a loja fechada pelo horário, o cliente ainda pode agendar para quando ela abrir. Com a loja pausada,
            não. Sem horário de funcionamento cadastrado, os horários vão das 10:00 às 22:30.
          </p>
          {error && (
            <p className="store-tool-error" role="alert">
              {error}
            </p>
          )}
          <div className="store-tool-actions">
            <button type="button" className="store-tool-primary" disabled={saving} onClick={() => void save()}>
              {saving ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
          {message && (
            <p className="store-tool-message" role="status">
              {message}
            </p>
          )}
        </div>
      )}

      <h2 className="store-tool-subtitle">Próximos agendamentos</h2>
      {feed.orders === null && <LoadingRows />}
      {feed.orders && upcoming.length === 0 && (
        <EmptyState icon="calendar" title="Nenhum pedido agendado por enquanto.">
          Quando um cliente escolher receber em outro horário, o pedido aparece aqui.
        </EmptyState>
      )}
      {upcoming.map(([day, orders]) => (
        <section key={day} className="scheduled-day">
          <h3>
            {dayTitle(day)}{' '}
            <small>
              {orders.length} {orders.length === 1 ? 'pedido' : 'pedidos'}
            </small>
          </h3>
          {orders.map((order) => (
            <article key={order.id} className={`scheduled-order is-${order.status}`}>
              <time>{timeOf(order.scheduledFor!)}</time>
              <div>
                <strong>
                  #{order.orderNumber} · {order.customerName}
                </strong>
                <small>
                  {order.fulfillment === 'delivery' ? 'Entrega' : 'Retirada'} ·{' '}
                  {order.items.map((item) => `${item.quantity}x ${item.name}`).join(', ')}
                </small>
              </div>
              <b>{money(order.total)}</b>
              <em className="store-tool-badge">{STATUS[order.status]}</em>
            </article>
          ))}
        </section>
      ))}
    </section>
  );
}
