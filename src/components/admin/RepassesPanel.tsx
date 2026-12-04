import { useCallback, useEffect, useState } from 'react';
import { api, type LinhaDoRepasse } from '../../services/api/client';
import './central-contatos.css';

/**
 * Central · Repasses dos entregadores: o fechamento de cada quarta (entregas da semana anterior). O financeiro faz o
 * Pix na chave do CPF do entregador e marca como pago; abaixo de R$ 10 acumula para a quarta seguinte.
 */

const reais = (centavos: number) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataCurta = (dia: string) => dia.split('-').reverse().slice(0, 2).join('/');
const somarDias = (dia: string, dias: number) =>
  new Date(Date.parse(`${dia}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

export function RepassesPanel() {
  const [quarta, setQuarta] = useState<string | null>(null);
  const [dados, setDados] = useState<{ quarta: string; proxima: string; linhas: LinhaDoRepasse[] } | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState('');
  const carregar = useCallback(
    (alvo?: string | null) =>
      api
        .repasses(alvo ?? undefined)
        .then((resposta) => {
          setDados(resposta);
          setErro('');
        })
        .catch((falha) => setErro(falha instanceof Error ? falha.message : 'Não foi possível carregar.')),
    []
  );
  useEffect(() => {
    void carregar(quarta);
  }, [carregar, quarta]);

  const marcar = async (linha: LinhaDoRepasse) => {
    setOcupado(linha.entregadorId);
    try {
      await api.marcarRepasse(linha.entregadorId, linha.quarta);
      await carregar(quarta);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível marcar.');
    } finally {
      setOcupado('');
    }
  };
  const baixar = async () => {
    try {
      const arquivo = await api.planilhaDeRepasses(dados?.quarta);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(arquivo);
      link.download = `repasses-${dados?.quarta}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Não foi possível baixar.');
    }
  };

  if (erro && !dados) return <p className="mkt-erro">{erro}</p>;
  if (!dados) return <p className="mkt-vazio">Carregando…</p>;
  const aPagar = dados.linhas.filter((linha) => linha.situacao === 'aberto' && !linha.acumula);
  const total = aPagar.reduce((soma, linha) => soma + linha.liquidoCentavos, 0);
  const futura = dados.quarta > dados.proxima || dados.quarta === dados.proxima;
  return (
    <section className="ctt" aria-label="Repasses dos entregadores">
      <div className="rep-topo">
        <button type="button" onClick={() => setQuarta(somarDias(dados.quarta, -7))}>
          ‹
        </button>
        <strong>Quarta, {dataCurta(dados.quarta)}</strong>
        <button type="button" onClick={() => setQuarta(somarDias(dados.quarta, 7))} disabled={futura}>
          ›
        </button>
        <span className={`ctt-selo ${aPagar.length ? 'is-novo' : 'is-ok'}`}>
          {aPagar.length ? `${aPagar.length} a pagar · ${reais(total)}` : 'Nada a pagar'}
        </span>
        <button type="button" className="rep-planilha" onClick={() => void baixar()} disabled={!dados.linhas.length}>
          Baixar planilha
        </button>
      </div>
      <p className="ctt-resumo">
        Entregas de {dataCurta(somarDias(dados.quarta, -7))} a {dataCurta(somarDias(dados.quarta, -1))}. Faça o Pix na
        chave do CPF de cada entregador e marque como pago. Débitos são abatidos em até 30% do repasse.
      </p>
      {erro && <p className="mkt-erro">{erro}</p>}
      {dados.linhas.length === 0 ? (
        <p className="mkt-vazio">Nenhuma entrega nessa semana.</p>
      ) : (
        <ul className="ctt-lista">
          {dados.linhas.map((linha) => (
            <li key={linha.entregadorId} className={linha.situacao === 'aberto' && !linha.acumula ? 'is-novo' : ''}>
              <header>
                <strong>{linha.nome}</strong>
                <em className="ctt-selo is-neutro">Pix {linha.pix}</em>
                {linha.pausado && <em className="ctt-selo is-novo">Pausado por débito</em>}
              </header>
              <p className="ctt-dados">
                <span>
                  {linha.entregas} {linha.entregas === 1 ? 'entrega' : 'entregas'} · {reais(linha.brutoCentavos)}
                </span>
                {linha.gorjetasCentavos > 0 && <span>inclui gorjetas {reais(linha.gorjetasCentavos)}</span>}
                {linha.acumuladoCentavos > 0 && <span>+ acumulado {reais(linha.acumuladoCentavos)}</span>}
                {linha.abatidoCentavos > 0 && <span>− débito {reais(linha.abatidoCentavos)}</span>}
                {linha.debitoAbertoCentavos > 0 && <span>débito em aberto {reais(linha.debitoAbertoCentavos)}</span>}
              </p>
              <footer className="rep-rodape">
                <b>{reais(linha.liquidoCentavos)}</b>
                {linha.situacao === 'pago' ? (
                  <span className="ctt-selo is-ok">Pago</span>
                ) : linha.situacao === 'acumulado' ? (
                  <span className="ctt-selo is-neutro">Acumulado para a próxima quarta</span>
                ) : (
                  <button type="button" disabled={ocupado === linha.entregadorId} onClick={() => void marcar(linha)}>
                    {linha.acumula ? 'Acumular (abaixo de R$ 10)' : 'Marcar como pago'}
                  </button>
                )}
              </footer>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
