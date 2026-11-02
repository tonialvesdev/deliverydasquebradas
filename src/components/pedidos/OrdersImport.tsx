import { useRef, useState } from 'react';
import type { OrderImportResult } from '../../types';

export function OrdersImport({ onImport }: { onImport: (csv: string) => Promise<OrderImportResult> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [details, setDetails] = useState<string[]>([]);

  const importFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) return setMessage('Escolha um arquivo no formato CSV.');
    setLoading(true);
    setMessage('');
    setDetails([]);
    try {
      const result = await onImport(await file.text());
      setMessage(
        `${result.imported} pedido${result.imported === 1 ? '' : 's'} importado${result.imported === 1 ? '' : 's'}.`
      );
      setDetails(result.issues.map((issue) => `Linha ${issue.line}: ${issue.message}`));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível importar o arquivo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="orders-import" aria-label="Importar pedidos por CSV">
      <div>
        <p className="eyebrow">DADOS REAIS</p>
        <h2>Importe seus pedidos</h2>
        <p>
          CSV com <b>Data</b> e <b>Total</b>. Também aceitamos Canal, Cliente, Status e Itens.
        </p>
      </div>
      <div className="orders-import-action">
        <input ref={inputRef} type="file" accept=".csv,text/csv" onChange={importFile} hidden />
        <button type="button" className="button" onClick={() => inputRef.current?.click()} disabled={loading}>
          {loading ? 'Importando...' : 'Selecionar CSV'}
        </button>
        {message && (
          <p className={details.length ? 'orders-import-message warning' : 'orders-import-message'} role="status">
            {message}
          </p>
        )}
        {details.length > 0 && (
          <ul>
            {details.map((detail) => (
              <li key={detail}>{detail}</li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
