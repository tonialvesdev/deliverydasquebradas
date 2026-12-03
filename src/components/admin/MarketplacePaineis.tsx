import { useEffect, useMemo, useState } from 'react';
import { api, type CentralLoja, type CentralVisaoGeral, type NumerosDoApp } from '../../services/api/client';
import { enterSupportSession } from '../../services/session/store';
import { NovaContaCliente } from './NovaContaCliente';
import './central-marketplace.css';

/**
 * Central DDQ · o marketplace no modelo de comissão: a visão geral (pedidos do app, comissão, lojas e a fila da
 * rede) e a lista de lojas. Substitui as telas herdadas de quem vende assinatura (planos, cobrança, tráfego).
 */

const reais = (valor: number) => valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const mensagem = (erro: unknown) => (erro instanceof Error ? erro.message : 'Não foi possível carregar.');
const diaCurto = (dia: string) => {
  const [, mes, d] = dia.split('-');
  return `${d}/${mes}`;
};
const haQuanto = (iso?: string) => {
  if (!iso) return 'nunca';
  const dias = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (dias <= 0) return 'hoje';
  if (dias === 1) return 'ontem';
  return `há ${dias} dias`;
};

function Periodo({ titulo, numeros, destaque }: { titulo: string; numeros: NumerosDoApp; destaque?: boolean }) {
  return (
    <article className={`mkt-periodo${destaque ? ' is-destaque' : ''}`}>
      <h3>{titulo}</h3>
      <strong>{reais(numeros.comissao)}</strong>
      <span>de comissão</span>
      <dl>
        <div>
          <dt>Pedidos pelo app</dt>
          <dd>{numeros.pedidos}</dd>
        </div>
        <div>
          <dt>Vendas das lojas</dt>
          <dd>{reais(numeros.vendas)}</dd>
        </div>
      </dl>
    </article>
  );
}

export function VisaoGeralPanel({
  chamadosAbertos,
  onIr
}: {
  chamadosAbertos: number | null;
  onIr: (area: 'stores' | 'couriers' | 'support' | 'marketplace') => void;
}) {
  const [dados, setDados] = useState<CentralVisaoGeral | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    api
      .centralVisaoGeral()
      .then(setDados)
      .catch((falha) => setErro(mensagem(falha)));
  }, []);
  if (erro)
    return (
      <p className="mkt-erro" role="alert">
        {erro}
      </p>
    );
  if (!dados) return <p className="mkt-vazio">Carregando…</p>;
  const maior = Math.max(1, ...dados.serie.map((dia) => dia.comissao));
  const pendencias = [
    dados.rede.emAnalise > 0 && {
      texto: `${dados.rede.emAnalise} ${dados.rede.emAnalise === 1 ? 'cadastro de entregador espera' : 'cadastros de entregador esperam'} a verificação`,
      area: 'couriers' as const,
      acao: 'Verificar'
    },
    Boolean(chamadosAbertos) && {
      texto: `${chamadosAbertos} ${chamadosAbertos === 1 ? 'chamado de loja aberto' : 'chamados de loja abertos'}`,
      area: 'support' as const,
      acao: 'Responder'
    },
    dados.lojas.semPedidoNaSemana > 0 && {
      texto: `${dados.lojas.semPedidoNaSemana} ${dados.lojas.semPedidoNaSemana === 1 ? 'loja do app sem pedido' : 'lojas do app sem pedido'} nos últimos 7 dias`,
      area: 'stores' as const,
      acao: 'Ver lojas'
    }
  ].filter((item): item is { texto: string; area: 'couriers' | 'support' | 'stores'; acao: string } => Boolean(item));
  return (
    <div className="mkt">
      <section className="mkt-periodos" aria-label="Comissão do app">
        <Periodo titulo="Hoje" numeros={dados.hoje} destaque />
        <Periodo titulo="Últimos 7 dias" numeros={dados.semana} />
        <Periodo titulo="Últimos 30 dias" numeros={dados.mes} />
      </section>
      <p className="mkt-nota">
        Comissão de {String(dados.comissaoPercentual).replace('.', ',')}% sobre os produtos dos pedidos feitos pelo app
        (sem a taxa de entrega e sem os cancelados).{' '}
        <button type="button" onClick={() => onIr('marketplace')}>
          Mudar a comissão
        </button>
      </p>

      <section className="mkt-grafico" aria-label="Comissão por dia nos últimos 14 dias">
        <header>
          <h3>Comissão por dia</h3>
          <span>últimos 14 dias</span>
        </header>
        <ol>
          {dados.serie.map((dia, posicao) => (
            <li key={dia.dia} title={`${diaCurto(dia.dia)}: ${reais(dia.comissao)} em ${dia.pedidos} pedidos`}>
              <i
                className={posicao === dados.serie.length - 1 ? 'is-hoje' : ''}
                style={{ height: `${Math.max(dia.comissao > 0 ? 4 : 1, (dia.comissao / maior) * 100)}%` }}
              />
              <span>{posicao % 2 === 1 || posicao === dados.serie.length - 1 ? diaCurto(dia.dia) : ''}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className="mkt-colunas">
        <section className="mkt-bloco" aria-label="Lojas">
          <h3>Lojas</h3>
          <dl className="mkt-numeros">
            <div>
              <dt>No app</dt>
              <dd>{dados.lojas.noApp}</dd>
            </div>
            <div>
              <dt>Abertas agora</dt>
              <dd>{dados.lojas.abertasAgora}</dd>
            </div>
            <div>
              <dt>Cadastradas</dt>
              <dd>{dados.lojas.cadastradas}</dd>
            </div>
          </dl>
        </section>
        <section className="mkt-bloco" aria-label="Rede de entregadores">
          <h3>Rede de entregadores</h3>
          <dl className="mkt-numeros">
            <div>
              <dt>Aprovados</dt>
              <dd>{dados.rede.aprovados}</dd>
            </div>
            <div>
              <dt>Em análise</dt>
              <dd>{dados.rede.emAnalise}</dd>
            </div>
          </dl>
        </section>
      </div>

      <section className="mkt-bloco" aria-label="O que pede atenção">
        <h3>O que pede atenção</h3>
        {pendencias.length ? (
          <ul className="mkt-pendencias">
            {pendencias.map((item) => (
              <li key={item.area}>
                <span>{item.texto}</span>
                <button type="button" onClick={() => onIr(item.area)}>
                  {item.acao}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mkt-vazio is-curto">Nada pendente agora.</p>
        )}
      </section>
    </div>
  );
}

type Filtro = 'todas' | 'no-app' | 'paradas' | 'fora';

export function LojasPanel({ busca }: { busca: string }) {
  const [dados, setDados] = useState<{ comissaoPercentual: number; lojas: CentralLoja[] } | null>(null);
  const [erro, setErro] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [links, setLinks] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState('');
  const carregar = () =>
    api
      .centralLojas()
      .then(setDados)
      .catch((falha) => setErro(mensagem(falha)));
  useEffect(() => {
    void carregar();
  }, []);

  const lista = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase('pt-BR');
    return (dados?.lojas ?? []).filter((loja) => {
      const parada =
        loja.noApp && (!loja.ultimoPedidoEm || Date.now() - Date.parse(loja.ultimoPedidoEm) > 7 * 86_400_000);
      if (filtro === 'no-app' && !loja.noApp) return false;
      if (filtro === 'fora' && loja.noApp) return false;
      if (filtro === 'paradas' && !parada) return false;
      return !termo || `${loja.nome} ${loja.donoEmail ?? ''} ${loja.cidade}`.toLocaleLowerCase('pt-BR').includes(termo);
    });
  }, [dados, filtro, busca]);

  const entrar = async (loja: CentralLoja) => {
    if (!loja.donoId) return;
    const ok = window.confirm(
      `Entrar na conta de ${loja.nome} como suporte?\n\nO que você salvar vale na loja na hora. O acesso dura 2 horas e fica registrado nas Atividades da loja.`
    );
    if (!ok) return;
    setOcupado(`suporte:${loja.id}`);
    try {
      const resultado = await api.startSupportSession(loja.donoId);
      if (!enterSupportSession(resultado.user, resultado.token, resultado.expiresAt))
        throw new Error('Não foi possível abrir a conta neste navegador.');
      window.location.assign('/dashboard');
    } catch (falha) {
      setErro(mensagem(falha));
      setOcupado('');
    }
  };
  const gerarLink = async (loja: CentralLoja) => {
    if (!loja.donoId) return;
    setOcupado(`senha:${loja.id}`);
    try {
      const { link } = await api.adminPasswordLink(loja.donoId);
      setLinks((atual) => ({ ...atual, [loja.id]: link }));
    } catch (falha) {
      setErro(mensagem(falha));
    } finally {
      setOcupado('');
    }
  };

  return (
    <div className="mkt">
      <div className="mkt-barra">
        <div className="mkt-filtros" role="group" aria-label="Filtrar lojas">
          {(
            [
              ['todas', 'Todas'],
              ['no-app', 'No app'],
              ['paradas', 'Sem pedido há 7 dias'],
              ['fora', 'Fora do app']
            ] as const
          ).map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              aria-pressed={filtro === valor}
              className={filtro === valor ? 'is-ativo' : ''}
              onClick={() => setFiltro(valor)}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <NovaContaCliente onCriada={() => void carregar()} />
      </div>
      {erro && (
        <p className="mkt-erro" role="alert">
          {erro}
        </p>
      )}
      {!dados && !erro && <p className="mkt-vazio">Carregando…</p>}
      {dados && !lista.length && <p className="mkt-vazio">Nenhuma loja com esse filtro.</p>}
      {dados && lista.length > 0 && (
        <div className="mkt-tabela-rolagem">
          <table className="mkt-tabela">
            <thead>
              <tr>
                <th scope="col">Loja</th>
                <th scope="col">No app</th>
                <th scope="col" className="is-numero">
                  Pedidos (30 dias)
                </th>
                <th scope="col" className="is-numero">
                  Vendas pelo app
                </th>
                <th scope="col" className="is-numero">
                  Comissão
                </th>
                <th scope="col">Último pedido</th>
                <th scope="col">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lista.map((loja) => (
                <tr key={loja.id}>
                  <td>
                    <strong>{loja.nome}</strong>
                    <small>{[loja.cidade, loja.donoEmail].filter(Boolean).join(' · ') || 'Sem dono cadastrado'}</small>
                    {links[loja.id] && (
                      <span className="mkt-link">
                        <input
                          readOnly
                          value={links[loja.id]}
                          onFocus={(e) => e.target.select()}
                          aria-label="Link de senha"
                        />
                        <small>Vale 1 hora. Mande para o dono da loja.</small>
                      </span>
                    )}
                  </td>
                  <td>
                    <span className={`mkt-situacao is-${loja.noApp ? (loja.aberta ? 'aberta' : 'fechada') : 'fora'}`}>
                      {loja.noApp ? (loja.aberta ? 'Aberta' : 'Fechada') : 'Fora do app'}
                    </span>
                  </td>
                  <td className="is-numero">{loja.ultimos30.pedidos}</td>
                  <td className="is-numero">{reais(loja.ultimos30.vendas)}</td>
                  <td className="is-numero">
                    <strong>{reais(loja.ultimos30.comissao)}</strong>
                  </td>
                  <td>{haQuanto(loja.ultimoPedidoEm)}</td>
                  <td>
                    <span className="mkt-acoes">
                      {loja.slug && (
                        <a href={`/pedido/${loja.slug}`} target="_blank" rel="noreferrer">
                          Ver no app
                        </a>
                      )}
                      {loja.donoId && (
                        <>
                          <button type="button" disabled={Boolean(ocupado)} onClick={() => void gerarLink(loja)}>
                            Link de senha
                          </button>
                          <button type="button" disabled={Boolean(ocupado)} onClick={() => void entrar(loja)}>
                            Acesso de suporte
                          </button>
                        </>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dados && (
        <p className="mkt-nota">
          Comissão de {String(dados.comissaoPercentual).replace('.', ',')}% sobre os produtos dos pedidos feitos pelo
          app, nos últimos 30 dias.
        </p>
      )}
    </div>
  );
}
