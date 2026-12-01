import { useEffect, useState } from 'react';
import { api } from '../../services/api/client';
import '../../pages/dashboard/gestor.css';

const brl = (valor: number) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dia = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });

type Financeiro = Awaited<ReturnType<typeof api.financeiroDoApp>>;

/**
 * Financeiro da loja: os pedidos que vieram pela vitrine do app no período, a comissão do Delivery das Quebradas
 * e o valor que fica com a loja. Pedidos pelo link próprio ou QR Code não entram (não pagam comissão).
 */
export function FinanceiroPanel({ onBack }: { onBack: () => void }) {
  const [dias, setDias] = useState(30);
  const [dados, setDados] = useState<Financeiro | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let ativo = true;
    setDados(null);
    api
      .financeiroDoApp(dias)
      .then((resposta) => ativo && setDados(resposta))
      .catch((reason) => ativo && setErro(reason instanceof Error ? reason.message : 'Não foi possível carregar.'));
    return () => {
      ativo = false;
    };
  }, [dias]);

  return (
    <section className="operations-module store-tool financeiro">
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Desempenho e vendas</p>
        <h1>Financeiro</h1>
        <span>
          Vendas pela vitrine do app Delivery das Quebradas, a comissão de cada pedido e o que fica com a loja. Pedidos
          pelo seu link próprio ou QR Code não pagam comissão e não aparecem aqui.
        </span>
      </header>
      {erro && (
        <p className="store-tool-error" role="alert">
          {erro}
        </p>
      )}
      <div className="po">
        <div className="po-topo">
          <div>
            <h2>Resumo do período</h2>
            {dados && <p>Comissão do app: {dados.comissaoPercentual.toLocaleString('pt-BR')}% sobre os produtos.</p>}
          </div>
          <div className="po-acoes">
            <select value={dias} onChange={(event) => setDias(Number(event.target.value))} aria-label="Período">
              <option value={7}>Últimos 7 dias</option>
              <option value={15}>Últimos 15 dias</option>
              <option value={30}>Últimos 30 dias</option>
              <option value={90}>Últimos 90 dias</option>
            </select>
          </div>
        </div>
        <div className="po-grade" aria-busy={!dados}>
          {[
            ['Pedidos pelo app', dados ? String(dados.pedidos) : ''],
            ['Vendas pelo app', dados ? brl(dados.vendas) : ''],
            ['Comissão do app', dados ? brl(dados.comissao) : ''],
            ['Fica com a loja', dados ? brl(dados.liquido) : '']
          ].map(([rotulo, valor]) => (
            <article key={rotulo} className={dados ? undefined : 'is-carregando'}>
              <span>{rotulo}</span>
              <strong>{valor || ' '}</strong>
            </article>
          ))}
        </div>
      </div>
      {dados && dados.lista.length > 0 ? (
        <div className="financeiro-tabela">
          <table>
            <thead>
              <tr>
                <th>Pedido</th>
                <th>Cliente</th>
                <th>Data</th>
                <th>Total</th>
                <th>Comissão</th>
                <th>Fica com a loja</th>
              </tr>
            </thead>
            <tbody>
              {dados.lista.map((pedido) => (
                <tr key={pedido.id}>
                  <td>#{pedido.numero}</td>
                  <td>{pedido.cliente}</td>
                  <td>{dia(pedido.data)}</td>
                  <td>{brl(pedido.total)}</td>
                  <td>{brl(pedido.comissao)}</td>
                  <td>
                    <strong>{brl(pedido.liquido)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        dados && <p className="chat-aviso">Nenhum pedido pelo app neste período.</p>
      )}
    </section>
  );
}
