import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import { SUBIR_E_BOM, type NumerosDoPeriodo, type PainelOperacional } from '../../utils/painelOperacional';
import './gestor.css';

const PERIODOS = [
  { dias: 1, rotulo: 'Hoje' },
  { dias: 7, rotulo: 'Últimos 7 dias' },
  { dias: 15, rotulo: 'Últimos 15 dias' },
  { dias: 30, rotulo: 'Últimos 30 dias' }
];
const brl = (valor: number) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const CARTOES: { chave: keyof NumerosDoPeriodo; rotulo: string; valor: (n: NumerosDoPeriodo) => string }[] = [
  { chave: 'vendas', rotulo: 'Total das vendas', valor: (n) => brl(n.vendas) },
  { chave: 'pedidos', rotulo: 'Pedidos', valor: (n) => String(n.pedidos) },
  { chave: 'ticketMedio', rotulo: 'Ticket médio', valor: (n) => brl(n.ticketMedio) },
  { chave: 'valorCancelado', rotulo: 'Valor dos cancelamentos', valor: (n) => brl(n.valorCancelado) },
  { chave: 'taxaCancelamento', rotulo: 'Taxa de cancelamento', valor: (n) => `${n.taxaCancelamento.toLocaleString('pt-BR')}%` },
  {
    chave: 'nota',
    rotulo: 'Nota média',
    valor: (n) => (n.nota === null ? '—' : `★ ${n.nota.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}`)
  },
  { chave: 'pedidosPeloApp', rotulo: 'Pedidos pelo app', valor: (n) => String(n.pedidosPeloApp) }
];

function Variacao({ chave, valor }: { chave: keyof NumerosDoPeriodo; valor: number | null }) {
  if (valor === null || valor === 0) return <small className="po-var is-neutra">sem comparação</small>;
  const subiu = valor > 0;
  const bom = subiu === SUBIR_E_BOM[chave];
  return (
    <small className={`po-var ${bom ? 'is-boa' : 'is-ruim'}`}>
      {subiu ? '▲' : '▼'} {Math.abs(valor).toLocaleString('pt-BR')}%
    </small>
  );
}

/**
 * Painel operacional do Início: como estão as vendas, os cancelamentos e a nota no período, comparados com o
 * período anterior do mesmo tamanho.
 */
export function PainelOperacionalCard({ onAbrirVisaoGeral }: { onAbrirVisaoGeral: () => void }) {
  const [dias, setDias] = useState(7);
  const [painel, setPainel] = useState<PainelOperacional | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let ativo = true;
    setPainel(null);
    api
      .painelOperacional(dias)
      .then((resposta) => ativo && setPainel(resposta))
      .catch((reason) => ativo && setErro(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
    return () => {
      ativo = false;
    };
  }, [dias]);

  return (
    <section className="po" aria-labelledby="po-titulo">
      <div className="po-topo">
        <div>
          <h2 id="po-titulo">Painel operacional</h2>
          <p>Vendas, cancelamentos e nota, comparados com o período anterior.</p>
        </div>
        <div className="po-acoes">
          <select value={dias} onChange={(event) => setDias(Number(event.target.value))} aria-label="Período">
            {PERIODOS.map((item) => (
              <option key={item.dias} value={item.dias}>
                {item.rotulo}
              </option>
            ))}
          </select>
          <button type="button" className="po-link" onClick={onAbrirVisaoGeral}>
            Ir para Visão geral
          </button>
        </div>
      </div>
      {erro && <p className="po-erro">{erro}</p>}
      <div className="po-grade" aria-busy={!painel}>
        {CARTOES.map((cartao) => (
          <article key={cartao.chave} className={painel ? undefined : 'is-carregando'}>
            <span>{cartao.rotulo}</span>
            <strong>{painel ? cartao.valor(painel.atual) : ' '}</strong>
            {painel && <Variacao chave={cartao.chave} valor={painel.variacao[cartao.chave]} />}
          </article>
        ))}
      </div>
    </section>
  );
}
