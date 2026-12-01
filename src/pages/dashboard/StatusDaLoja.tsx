import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api/client';
import './gestor.css';

type Status = Awaited<ReturnType<typeof api.statusDaLoja>>;

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

const TEXTO: Record<Status['situacao'], { titulo: string; classe: string }> = {
  aberta: { titulo: 'Loja aberta', classe: 'is-aberta' },
  pausada: { titulo: 'Loja pausada', classe: 'is-pausada' },
  fechada: { titulo: 'Loja fechada', classe: 'is-fechada' },
  'fora-do-horario': { titulo: 'Fora do horário', classe: 'is-fechada' },
  'sem-cardapio': { titulo: 'Cardápio não publicado', classe: 'is-fechada' }
};

/**
 * Status da loja no menu lateral: aberta, pausada ou fechada, com pausa rápida (15, 30, 60 ou 120 min) e
 * "Voltar a receber". A pausa vale no cardápio digital e na vitrine do app.
 */
export function StatusDaLoja({ podeMudar }: { podeMudar: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [aberto, setAberto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const caixa = useRef<HTMLDivElement | null>(null);

  const atualizar = useCallback(() => {
    api
      .statusDaLoja()
      .then(setStatus)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    atualizar();
    const timer = window.setInterval(atualizar, 30_000);
    return () => window.clearInterval(timer);
  }, [atualizar]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (event: MouseEvent) => {
      if (!caixa.current?.contains(event.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  if (!status) return null;
  const texto = TEXTO[status.situacao];
  const detalhe =
    status.situacao === 'pausada' && status.ate
      ? `Volta às ${hora(status.ate)}`
      : status.situacao === 'aberta'
        ? 'Recebendo pedidos'
        : status.horario || 'Sem receber pedidos';

  const agir = async (acao: () => Promise<unknown>) => {
    setOcupado(true);
    setErro('');
    try {
      await acao();
      setAberto(false);
      atualizar();
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível mudar.');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className={`status-loja ${texto.classe}`} ref={caixa}>
      <button
        type="button"
        className="status-loja-botao"
        aria-expanded={aberto}
        disabled={!podeMudar}
        onClick={() => setAberto((valor) => !valor)}
      >
        <i aria-hidden="true" />
        <span>
          <strong>{texto.titulo}</strong>
          <small>{detalhe}</small>
        </span>
        {podeMudar && <b aria-hidden="true">▾</b>}
      </button>
      {aberto && (
        <div className="status-loja-menu" role="menu">
          {status.situacao === 'pausada' ? (
            <button type="button" role="menuitem" disabled={ocupado} onClick={() => void agir(api.retomarLoja)}>
              Voltar a receber agora
            </button>
          ) : (
            [15, 30, 60, 120].map((minutos) => (
              <button
                key={minutos}
                type="button"
                role="menuitem"
                disabled={ocupado || status.situacao === 'sem-cardapio'}
                onClick={() => void agir(() => api.pausarLoja(minutos))}
              >
                Pausar por {minutos < 60 ? `${minutos} min` : `${minutos / 60} h`}
              </button>
            ))
          )}
          {erro && <p role="alert">{erro}</p>}
        </div>
      )}
    </div>
  );
}
