import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../services/api/client';
import { useAppSession } from '../context/session';
import type { Business } from '../types';

type ProcessingState = { businessId?: string; values?: Record<string, unknown> } | null;

export function Processing() {
  const { user } = useAppSession();
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  // O StrictMode dispara o efeito duas vezes em desenvolvimento; sem esta trava
  // o negócio seria gravado (e o diagnóstico recalculado) em duplicidade.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const state = location.state as ProcessingState;
    if (!state?.businessId || !state.values) {
      navigate('/onboarding', { replace: true });
      return;
    }

    api
      .updateBusiness(state.businessId, state.values as Partial<Business>)
      .then(() =>
        window.setTimeout(
          () =>
            navigate('/dashboard', {
              replace: true,
              state: { notice: 'Diagnóstico atualizado com os dados que você enviou.' }
            }),
          800
        )
      )
      .catch((err) => setError(err instanceof Error ? err.message : 'Não foi possível processar os dados.'));
  }, [location.state, navigate]);

  if (!user) return <main className="loader">Verificando sua sessão...</main>;

  return (
    <main className="processing">
      <div>
        <p className="eyebrow">DIAGNÓSTICO DO DELIVERY</p>
        <div className="processing-mark">+</div>
        <h1>{error || 'Analisando os dados do seu delivery...'}</h1>
        <p>
          {error
            ? 'Não conseguimos calcular seu diagnóstico agora. Volte ao onboarding para revisar os dados enviados.'
            : 'Estamos calculando seu score e encontrando as melhores oportunidades.'}
        </p>
      </div>
    </main>
  );
}
