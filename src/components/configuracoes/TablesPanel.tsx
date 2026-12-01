import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../../services/api/client';
import { LoadingRows } from '../ui';

type Config = { enabled: boolean; tables: number };

const publicBase = () => String(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '');

/** Mesas e QR Code: cada mesa tem o seu QR, que abre o cardápio no modo mesa. */
export function TablesPanel({ onBack, businessName }: { onBack: () => void; businessName: string }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [slug, setSlug] = useState('');
  const [codes, setCodes] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .storefrontAdmin()
      .then(({ settings }) => {
        setSlug(settings.slug);
        setConfig({ enabled: Boolean(settings.tableOrdering?.enabled), tables: settings.tableOrdering?.tables ?? 10 });
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
  }, []);

  const linkFor = (table: number) => `${publicBase()}/pedido/${slug}?mesa=${table}`;

  // Gera os QR das mesas (só quando o recurso está ligado).
  useEffect(() => {
    if (!config?.enabled || !slug) {
      setCodes({});
      return;
    }
    let active = true;
    const tables = Array.from({ length: Math.min(200, Math.max(1, config.tables)) }, (_, index) => index + 1);
    void Promise.all(
      tables.map(async (table) => [table, await QRCode.toDataURL(linkFor(table), { margin: 1, width: 360 })] as const)
    ).then((list) => {
      if (active) setCodes(Object.fromEntries(list));
    });
    return () => {
      active = false;
    };
  }, [config?.enabled, config?.tables, slug]);

  const save = async () => {
    if (!config) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const saved = await api.saveStorefrontSettings({ tableOrdering: config });
      setConfig({
        enabled: Boolean(saved.tableOrdering?.enabled),
        tables: saved.tableOrdering?.tables ?? config.tables
      });
      setMessage(
        config.enabled
          ? 'Pronto. Imprima os QR Codes e coloque um em cada mesa.'
          : 'Pedidos pela mesa desligados: os QR Codes já impressos deixam de aceitar pedidos.'
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const print = () => {
    document.body.classList.add('printing-tables');
    const done = () => {
      document.body.classList.remove('printing-tables');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    window.print();
    window.setTimeout(done, 60_000);
  };

  return (
    <section
      className="operations-module store-tool tables-panel"
      style={{ '--module-accent': '#fcbe14' } as React.CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Meu salão</p>
        <h1>Mesas e QR Code</h1>
        <span>
          Cada mesa ganha um QR Code. O cliente aponta a câmera, abre o cardápio já na mesa certa e faz o pedido só com
          o nome: ele cai no PDV e na cozinha como pedido da mesa.
        </span>
      </header>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!config && !error && <LoadingRows />}
      {config && (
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
              Aceitar pedidos pelo QR Code das mesas
            </label>
          </div>
          <div className="store-tool-grid">
            <label>
              <span>Quantidade de mesas</span>
              <input
                type="number"
                min={1}
                max={200}
                value={config.tables}
                onChange={(event) =>
                  setConfig({ ...config, tables: Math.min(200, Math.max(1, Number(event.target.value) || 1)) })
                }
              />
            </label>
          </div>
          <div className="store-tool-actions">
            {config.enabled && Object.keys(codes).length > 0 && (
              <button type="button" onClick={print}>
                Imprimir QR Codes
              </button>
            )}
            <button type="button" className="store-tool-primary" disabled={saving} onClick={() => void save()}>
              {saving ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
          {message && (
            <p className="store-tool-message" role="status">
              {message}
            </p>
          )}
          <p className="store-tool-hint">
            Salve antes de imprimir: o QR só aceita pedidos com o recurso ligado. O horário de funcionamento e a pausa
            da loja também valem para a mesa.
          </p>
        </div>
      )}
      {config?.enabled && (
        <div className="tables-sheet">
          {Object.entries(codes).map(([table, code]) => (
            <article key={table} className="table-card">
              <strong>Mesa {table}</strong>
              <img src={code} alt={`QR Code da mesa ${table}`} />
              <span>Aponte a câmera e faça seu pedido</span>
              <small>{businessName}</small>
              <a className="table-card-link" href={linkFor(Number(table))} target="_blank" rel="noreferrer">
                Testar
              </a>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
