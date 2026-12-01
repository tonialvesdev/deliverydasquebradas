import { useState } from 'react';
import { api } from '../../services/api/client';

const DIA = 86_400_000;
const keyOf = (userId: string) => `deliverydq:nps:${userId}`;

/** Quando a pesquisa pode aparecer de novo: 90 dias depois de responder, 14 depois de "Agora não". */
function liberadaEm(userId: string) {
  try {
    return Number(window.localStorage.getItem(keyOf(userId)) || 0);
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}
function adiar(userId: string, dias: number) {
  try {
    window.localStorage.setItem(keyOf(userId), String(Date.now() + dias * DIA));
  } catch {
    // Sem armazenamento: some agora e pode voltar na próxima abertura.
  }
}

/**
 * Pesquisa de satisfação no Início, para o dono da loja com 30 dias de conta ou mais: nota de 0 a 10 e um
 * comentário opcional. Responder ou tocar em "Agora não" esconde por um tempo.
 */
export function PesquisaSatisfacao({ userId, accountCreatedAt }: { userId: string; accountCreatedAt: string }) {
  const [visivel, setVisivel] = useState(
    () => Date.now() - Date.parse(accountCreatedAt) >= 30 * DIA && Date.now() >= liberadaEm(userId)
  );
  const [nota, setNota] = useState<number | null>(null);
  const [comentario, setComentario] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [obrigado, setObrigado] = useState(false);
  const [erro, setErro] = useState('');
  if (!visivel) return null;

  const enviar = async () => {
    if (nota === null) return;
    setEnviando(true);
    setErro('');
    try {
      await api.answerNps(nota, comentario.trim());
      adiar(userId, 90);
      setObrigado(true);
      window.setTimeout(() => setVisivel(false), 2500);
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível enviar.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section className="nps-card" aria-labelledby="nps-titulo">
      {obrigado ? (
        <p role="status">Obrigado! Sua resposta ajuda a melhorar o Delivery das Quebradas.</p>
      ) : (
        <>
          <h2 id="nps-titulo">De 0 a 10, quanto você indicaria o Delivery das Quebradas para outra loja?</h2>
          <div className="nps-notas" role="radiogroup" aria-label="Nota de 0 a 10">
            {Array.from({ length: 11 }, (_, valor) => (
              <button
                key={valor}
                type="button"
                role="radio"
                aria-checked={nota === valor}
                className={nota === valor ? 'is-escolhida' : undefined}
                onClick={() => setNota(valor)}
              >
                {valor}
              </button>
            ))}
          </div>
          <div className="nps-legenda" aria-hidden="true">
            <span>Não indicaria</span>
            <span>Indicaria com certeza</span>
          </div>
          {nota !== null && (
            <label className="nps-comentario">
              <span>{nota >= 9 ? 'O que você mais gosta?' : 'O que faria a sua nota ser maior?'} (opcional)</span>
              <textarea
                value={comentario}
                maxLength={600}
                rows={2}
                onChange={(event) => setComentario(event.target.value)}
              />
            </label>
          )}
          {erro && (
            <p className="nps-erro" role="alert">
              {erro}
            </p>
          )}
          <div className="nps-acoes">
            <button
              type="button"
              onClick={() => {
                adiar(userId, 14);
                setVisivel(false);
              }}
            >
              Agora não
            </button>
            <button
              type="button"
              className="primary"
              disabled={nota === null || enviando}
              onClick={() => void enviar()}
            >
              {enviando ? 'Enviando…' : 'Enviar'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
