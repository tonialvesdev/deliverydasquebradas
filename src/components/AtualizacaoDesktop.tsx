import { useEffect, useRef, useState, type CSSProperties } from 'react';

/** Andamento da atualização do app desktop, enviado pelo desktop/main.cjs. */
export type EstadoAtualizacao = {
  phase: 'downloading' | 'installing' | 'done' | 'error';
  /** Versão nova. */
  version: string;
  /** Versão de antes da atualização. */
  current?: string;
  percent?: number;
  /** Bytes baixados e o total. */
  transferred?: number;
  total?: number;
  /** Tamanho do instalador completo (quando a atualização baixa só o que mudou, `total` é menor). */
  fullSize?: number;
  message?: string;
};

const mb = (bytes = 0) => (bytes / 1024 / 1024).toFixed(1).replace('.', ',');
/** A atualização está baixando só os blocos novos (bem menos que o instalador completo). */
const soOQueMudou = (estado: { total?: number; fullSize?: number }) =>
  Boolean(estado.total && estado.fullSize && estado.total < estado.fullSize * 0.9);

type Etapa = {
  nome: string;
  estado: 'aguardando' | 'ativa' | 'feita' | 'parou';
  progresso: number;
  valor: string;
  /** Sem porcentagem real (instalar): o marca-texto corre sozinho. */
  corre?: boolean;
};

function etapas(estado: EstadoAtualizacao): Etapa[] {
  const baixado = Math.max(0, Math.min(100, Math.round(estado.percent ?? 0)));
  const fase = estado.phase;
  const baixou = fase === 'installing' || fase === 'done';
  return [
    {
      nome: 'Baixar a versão nova',
      estado: baixou ? 'feita' : fase === 'downloading' ? 'ativa' : fase === 'error' ? 'parou' : 'aguardando',
      progresso: baixou ? 1 : baixado / 100,
      valor: `${baixado}%`
    },
    {
      nome: 'Instalar',
      estado: fase === 'done' ? 'feita' : fase === 'installing' ? 'ativa' : 'aguardando',
      progresso: fase === 'done' ? 1 : 0,
      valor: '…',
      corre: true
    },
    {
      nome: 'Abrir de novo',
      estado: fase === 'done' ? 'feita' : 'aguardando',
      progresso: fase === 'done' ? 1 : 0,
      valor: '…'
    }
  ];
}

function statusDe(estado: EstadoAtualizacao) {
  if (estado.phase === 'downloading') return 'Baixando a versão nova…';
  if (estado.phase === 'installing') return 'Instalando. O app fecha e abre sozinho.';
  if (estado.phase === 'done') return 'Pronto! Bom trabalho. 💚';
  return estado.message || 'Não foi possível baixar a atualização. Confira a internet.';
}

/**
 * Atualização do app desktop em forma de comanda: a comanda sai da "impressora" e cada etapa (baixar,
 * instalar, abrir de novo) é marcada com o marca-texto. Fora do app desktop não aparece nunca.
 */
export function AtualizacaoDesktop() {
  const [estado, setEstado] = useState<EstadoAtualizacao | null>(null);
  const [saindo, setSaindo] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const ponte = window.deliverydqDesktop?.atualizacao;
    if (!ponte) return;
    let ativo = true;
    ponte
      .estado()
      .then((atual) => {
        if (ativo && atual) setEstado(atual);
      })
      .catch(() => undefined);
    const parar = ponte.aoMudar((novo) => {
      setSaindo(false);
      setEstado(novo);
    });
    return () => {
      ativo = false;
      parar();
    };
  }, []);

  // Depois de abrir já na versão nova, a comanda fica um instante na tela com tudo marcado e sai sozinha.
  // O tempo só começa a contar depois que a abertura do sistema (index.html) sai da frente.
  useEffect(() => {
    if (estado?.phase !== 'done') return;
    let sair = 0;
    let fechar = 0;
    const iniciar = () => {
      sair = window.setTimeout(() => setSaindo(true), 2600);
      fechar = window.setTimeout(() => setEstado(null), 3000);
    };
    const espera = window.setInterval(() => {
      if (document.getElementById('abertura')) return;
      window.clearInterval(espera);
      iniciar();
    }, 200);
    return () => {
      window.clearInterval(espera);
      window.clearTimeout(sair);
      window.clearTimeout(fechar);
    };
  }, [estado?.phase]);

  useEffect(() => {
    if (estado?.phase === 'error') botao.current?.focus();
  }, [estado?.phase]);

  if (!estado) return null;
  const lista = etapas(estado);
  const erro = estado.phase === 'error';
  return (
    <div className={`update-comanda${saindo ? ' is-leaving' : ''}`}>
      <div
        className="update-comanda-printer"
        role={erro ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="update-comanda-title"
        aria-describedby="update-comanda-status"
      >
        <div className="update-comanda-slot" aria-hidden="true" />
        <div className="update-comanda-feed">
          <article className="update-comanda-ticket">
            <div className="update-comanda-head">
              <strong>Delivery das Quebradas</strong>
              <span>Atualização</span>
            </div>
            <p className="update-comanda-version" id="update-comanda-title">
              Versão {estado.version}
            </p>
            {estado.current && estado.phase !== 'done' && (
              <p className="update-comanda-sub">Você está na {estado.current}</p>
            )}
            <hr />
            <ol className="update-comanda-steps">
              {lista.map((etapa) => (
                <li
                  key={etapa.nome}
                  className={`is-${etapa.estado}${etapa.corre ? ' is-running' : ''}`}
                  style={{ '--update-p': etapa.progresso } as CSSProperties}
                >
                  <span className="update-comanda-qty">1x</span>
                  <span className="update-comanda-name">
                    {etapa.nome}
                    {/* A parte marcada do texto, escura sobre o marca-texto (no modo noite o resto fica claro). */}
                    <span className="update-comanda-ink" aria-hidden="true">
                      {etapa.nome}
                    </span>
                  </span>
                  <span className="update-comanda-value">
                    {etapa.estado === 'feita' ? (
                      <span className="update-comanda-tick" aria-label="feito">
                        ✓
                      </span>
                    ) : etapa.estado === 'ativa' ? (
                      etapa.valor
                    ) : etapa.estado === 'parou' ? (
                      'parou'
                    ) : (
                      'aguardando'
                    )}
                  </span>
                </li>
              ))}
            </ol>
            <hr />
            {estado.total ? (
              <div className="update-comanda-total">
                <span>{soOQueMudou(estado) ? 'Só o que mudou' : 'Baixado'}</span>
                <b>
                  {mb(estado.phase === 'downloading' ? estado.transferred : estado.total)} de {mb(estado.total)} MB
                </b>
              </div>
            ) : null}
            {soOQueMudou(estado) ? (
              <p className="update-comanda-nota">
                O sistema completo tem {mb(estado.fullSize)} MB; esta atualização baixa só as partes novas.
              </p>
            ) : null}
            <p className={`update-comanda-status${erro ? ' is-error' : ''}`} id="update-comanda-status" role="status">
              {statusDe(estado)}
            </p>
            {erro ? (
              <button ref={botao} type="button" className="update-comanda-close" onClick={() => setEstado(null)}>
                Continuar usando
              </button>
            ) : (
              estado.phase !== 'done' && (
                <p className="update-comanda-foot">
                  Pedidos e configurações continuam como estão. Não desligue o computador.
                </p>
              )
            )}
          </article>
        </div>
      </div>
    </div>
  );
}
