import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import { DEFAULT_RUSH, liveEstimate, type RushSettings } from '../../utils/prazo';
import { LoadingRows } from '../ui';

type Status = Awaited<ReturnType<typeof api.rushStatus>>;

const hour = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/**
 * Prazo de verdade: o tempo mostrado no cardápio, no atendente de IA e nos avisos acompanha a fila da cozinha.
 * Com o freio ligado, a loja pausa sozinha (cardápio e iFood) quando o prazo passa do limite.
 */
export function PrazoPanel({ onBack }: { onBack: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [rush, setRush] = useState<RushSettings>(DEFAULT_RUSH);
  const [base, setBase] = useState({ delivery: 50, pickup: 25 });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = () =>
    api
      .rushStatus()
      .then((value) => {
        setStatus(value);
        setRush(value.rush);
        setBase(value.base);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));

  useEffect(() => {
    void load();
  }, []);

  const save = async () => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await api.saveStorefrontSettings({
        rush,
        estimatedDeliveryMinutes: base.delivery,
        estimatedPickupMinutes: base.pickup
      });
      await load();
      setMessage(
        rush.enabled
          ? 'Pronto. O cardápio, o atendente de IA e os avisos já usam o prazo pela fila da cozinha.'
          : 'Prazo pela fila desligado: vale sempre o prazo normal.'
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const resume = async () => {
    setError('');
    try {
      await api.resumeRush();
      await load();
      setMessage('A loja voltou a receber pedidos.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível reabrir.');
    }
  };

  const number = (value: string, min: number, max: number) => Math.min(max, Math.max(min, Number(value) || min));
  // Prévia com o que está na tela (antes de salvar): mesma conta do servidor.
  const preview = status
    ? liveEstimate(
        {
          estimatedDeliveryMinutes: base.delivery,
          estimatedPickupMinutes: base.pickup,
          rush: { ...rush, enabled: true }
        },
        status.estimate.activeOrders
      )
    : null;

  return (
    <section className="operations-module store-tool" style={{ '--module-accent': '#c5fc14' } as React.CSSProperties}>
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Operação</p>
        <h1>Prazo e cozinha cheia</h1>
        <span>
          O prazo que o cliente vê acompanha a fila da cozinha: com mais pedidos do que a cozinha dá conta, ele sobe
          sozinho. Se passar do limite, a loja pausa por alguns minutos no cardápio e no iFood, em vez de aceitar
          pedidos que vão atrasar.
        </span>
      </header>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!status && !error && <LoadingRows />}
      {status && preview && (
        <div className="store-tool-form">
          {status.pausedUntil && (
            <div className="store-tool-error prazo-paused" role="status">
              <strong>Loja pausada pela cozinha cheia até {hour(status.pausedUntil)}.</strong>
              <button type="button" className="store-tool-primary" onClick={() => void resume()}>
                Voltar a receber agora
              </button>
            </div>
          )}
          <p className="store-tool-hint">
            Agora: {status.estimate.activeOrders} pedido(s) na cozinha · prazo de entrega{' '}
            <strong>{preview.delivery} min</strong> · retirada <strong>{preview.pickup} min</strong>
            {preview.extraMinutes > 0 ? ` (+${preview.extraMinutes} min pela fila)` : ''}
          </p>
          <div className="store-tool-grid prazo-grid">
            <label>
              <span>Prazo normal de entrega (min)</span>
              <input
                type="number"
                min={5}
                max={240}
                value={base.delivery}
                onChange={(event) => setBase({ ...base, delivery: number(event.target.value, 5, 240) })}
              />
            </label>
            <label>
              <span>Prazo normal de retirada (min)</span>
              <input
                type="number"
                min={5}
                max={240}
                value={base.pickup}
                onChange={(event) => setBase({ ...base, pickup: number(event.target.value, 5, 240) })}
              />
            </label>
          </div>
          <div className="store-tool-checks">
            <label>
              <input
                type="checkbox"
                checked={rush.enabled}
                onChange={(event) => setRush({ ...rush, enabled: event.target.checked })}
              />{' '}
              Calcular o prazo pela fila da cozinha
            </label>
          </div>
          {rush.enabled && (
            <div className="store-tool-grid prazo-grid">
              <label>
                <span>Pedidos que a cozinha faz ao mesmo tempo sem atrasar</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={rush.kitchenCapacity}
                  onChange={(event) => setRush({ ...rush, kitchenCapacity: number(event.target.value, 1, 100) })}
                />
              </label>
              <label>
                <span>Minutos a mais por pedido além disso</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={rush.minutesPerExtraOrder}
                  onChange={(event) => setRush({ ...rush, minutesPerExtraOrder: number(event.target.value, 1, 60) })}
                />
              </label>
              <label>
                <span>Pausar a loja quando a entrega chegar a (min) — 0 não pausa</span>
                <input
                  type="number"
                  min={0}
                  max={600}
                  value={rush.pauseAboveMinutes}
                  onChange={(event) => setRush({ ...rush, pauseAboveMinutes: number(event.target.value, 0, 600) })}
                />
              </label>
              <label>
                <span>Duração da pausa (min)</span>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={rush.pauseMinutes}
                  onChange={(event) => setRush({ ...rush, pauseMinutes: number(event.target.value, 5, 240) })}
                />
              </label>
            </div>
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
    </section>
  );
}
