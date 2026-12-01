import { useState } from 'react';
import { api } from '../services/api/client';
import { EQUIPE_IA } from '../config/recursos';

type Kind = Parameters<typeof api.aiAnalysis>[0];

/**
 * Cartão "pedir análise a um agente": o sistema separa os dados e o agente da Equipe de IA explica e recomenda.
 * Cada clique conta no limite de uso do agente; sem dados, a resposta vem do sistema e não conta.
 */
function CartaoAnalise({
  kind,
  days,
  agentName,
  title,
  description,
  action
}: {
  kind: Kind;
  days: number;
  agentName: string;
  title: string;
  description: string;
  action: string;
}) {
  const [reply, setReply] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const run = async () => {
    setLoading(true);
    setError('');
    try {
      setReply((await api.aiAnalysis(kind, days)).reply);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível falar com a IA agora.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <article className="ai-analysis-card">
      <header>
        <h2>{title}</h2>
        <p>{description}</p>
      </header>
      <button type="button" className="store-tool-primary" disabled={loading} onClick={() => void run()}>
        {loading ? `${agentName} está analisando…` : action}
      </button>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {reply && (
        <div className="ai-analysis-reply" aria-live="polite">
          <strong>{agentName}:</strong>
          <p>{reply}</p>
        </div>
      )}
    </article>
  );
}

/** Com a Equipe de IA desligada (src/config/recursos.ts), o cartão não aparece. */
export function AiAnalysisCard(props: Parameters<typeof CartaoAnalise>[0]) {
  return EQUIPE_IA ? <CartaoAnalise {...props} /> : null;
}
