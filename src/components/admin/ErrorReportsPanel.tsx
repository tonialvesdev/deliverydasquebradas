import { useEffect, useState } from 'react';
import { api, type AdminErrorReport } from '../../services/api/client';
import { LoadingRows } from '../ui';

const SOURCE_LABEL: Record<AdminErrorReport['source'], string> = {
  server: 'Servidor',
  client: 'Navegador',
  desktop: 'App desktop'
};
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Erros registrados pelo sistema (servidor, navegador e app desktop), do mais recente ao mais antigo. */
export function ErrorReportsPanel() {
  const [reports, setReports] = useState<AdminErrorReport[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = () =>
    api
      .adminErrors()
      .then(setReports)
      .catch((reason) => {
        setReports([]);
        setError(reason instanceof Error ? reason.message : 'Não foi possível carregar os erros.');
      });
  useEffect(() => {
    void load();
  }, []);

  const resolve = async (id?: string) => {
    setBusy(id ?? 'all');
    setError('');
    try {
      await api.adminDeleteError(id);
      setReports((current) => (id ? (current ?? []).filter((item) => item.id !== id) : []));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível remover.');
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="admin-toolbar">
        {reports && (
          <span>
            {reports.length
              ? `${reports.length} erro${reports.length > 1 ? 's' : ''} diferente${reports.length > 1 ? 's' : ''}`
              : 'Nenhum erro registrado'}
          </span>
        )}
        <button
          type="button"
          className="admin-secondary"
          onClick={() => {
            setReports(null);
            void load();
          }}
        >
          Atualizar
        </button>
        {reports && reports.length > 0 && (
          <button type="button" className="admin-secondary" disabled={busy === 'all'} onClick={() => void resolve()}>
            Limpar todos
          </button>
        )}
      </div>
      <p className="admin-hint">
        Erros iguais viram um registro só, com a contagem. Um erro novo avisa os e-mails de ADMIN_EMAILS (com o e-mail
        configurado). Depois de corrigir, marque como resolvido: se voltar a acontecer, ele aparece de novo.
      </p>
      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}
      {!reports && <LoadingRows label="Carregando erros…" />}
      {reports?.length === 0 && !error && <p className="admin-empty">Tudo certo por aqui: nenhum erro registrado.</p>}
      <div className="admin-list">
        {reports?.map((report) => (
          <article key={report.id} className="admin-user admin-error-report">
            <header>
              <div>
                <strong>{report.message}</strong>
                <small>
                  {SOURCE_LABEL[report.source]}
                  {report.origin ? ` · ${report.origin}` : ''}
                  {report.url ? ` · ${report.url}` : ''}
                  {report.release ? ` · v${report.release}` : ''}
                </small>
              </div>
              <em className="admin-badge">{report.count}×</em>
            </header>
            <p className="admin-error-when">
              Última vez {when(report.lastSeenAt)}
              {report.count > 1 ? ` · primeira ${when(report.firstSeenAt)}` : ''}
            </p>
            {report.stack && (
              <details>
                <summary>Detalhes técnicos</summary>
                <pre>{report.stack}</pre>
              </details>
            )}
            <footer>
              <button type="button" disabled={busy === report.id} onClick={() => void resolve(report.id)}>
                Marcar como resolvido
              </button>
            </footer>
          </article>
        ))}
      </div>
    </>
  );
}
