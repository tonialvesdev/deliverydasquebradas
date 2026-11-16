import { useEffect, useState } from 'react';
import { api } from '../services/api/client';
import { clearOfflineResponses } from '../services/api/offlineCache';
import { OFFLINE_BLOCKED_EVENT, storeOfflineLicense } from '../services/offlineLicense';
import { LICENSE_MESSAGES } from '../utils/licencaOffline';

/** De quanto em quanto tempo o painel aberto renova a licença do uso sem internet. */
const REFRESH_MS = 30 * 60_000;

/**
 * Mantém a licença do uso sem internet em dia enquanto o painel está aberto (ao abrir, a cada 30 minutos e quando a
 * conexão volta) e mostra a tela de bloqueio quando o uso sem internet é negado ou a conta foi suspensa.
 */
export function OfflineGuard() {
  const [blocked, setBlocked] = useState<{ message: string; suspended: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    const refresh = () =>
      api
        .offlineLicense()
        .then((value) => {
          const payload = storeOfflineLicense(value);
          if (!active) return;
          if (payload?.status === 'blocked') {
            // Conta suspensa: nada da loja fica disponível neste computador para uso sem internet.
            void clearOfflineResponses();
            setBlocked({ message: LICENSE_MESSAGES.blocked, suspended: true });
          } else setBlocked(null);
        })
        .catch(() => undefined);
    void refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    const onDenied = (event: Event) => {
      const detail = (event as CustomEvent<{ reason: string; message: string }>).detail;
      setBlocked({ message: detail.message, suspended: detail.reason === 'blocked' });
    };
    window.addEventListener('online', refresh);
    window.addEventListener(OFFLINE_BLOCKED_EVENT, onDenied);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
      window.removeEventListener(OFFLINE_BLOCKED_EVENT, onDenied);
    };
  }, []);

  if (!blocked) return null;
  return (
    <div className="offline-guard" role="alertdialog" aria-modal="true" aria-labelledby="offline-guard-title">
      <div className="offline-guard-card">
        <h2 id="offline-guard-title">{blocked.suspended ? 'Acesso suspenso' : 'Conecte-se à internet'}</h2>
        <p>{blocked.message}</p>
        <p className="offline-guard-note">
          Os pedidos feitos sem internet que ainda não subiram continuam guardados neste computador e são enviados
          quando a conta voltar a funcionar.
        </p>
        <div className="offline-guard-actions">
          {blocked.suspended && (
            <a className="offline-guard-primary" href="/planos">
              Ver a fatura e regularizar
            </a>
          )}
          <button type="button" onClick={() => window.location.reload()}>
            Tentar de novo
          </button>
        </div>
      </div>
    </div>
  );
}
