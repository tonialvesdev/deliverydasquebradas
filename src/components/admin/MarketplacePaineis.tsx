import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  type CentralFechamento,
  type CentralLoja,
  type CentralVisaoGeral,
  type NumerosDoApp,
  type RedeAoVivo
} from '../../services/api/client';
import {
  fechamentoEmCsv,
  mesDoPedido,
  mesPorExtenso,
  mesVizinho,
  NOME_SITUACAO_FECHAMENTO,
  type LinhaDoFechamento,
  type SituacaoDoFechamento
} from '../../utils/comissao';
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
  onIr,
  podeMudarComissao,
  areas
}: {
  chamadosAbertos: number | null;
  /** Áreas de quem está vendo: o aviso só aparece para quem pode agir nele. */
  areas: string[];
  onIr: (area: 'live' | 'stores' | 'couriers' | 'support' | 'marketplace') => void;
  /** Administrador: o percentual padrão fica em "App e comissão". */
  podeMudarComissao: boolean;
}) {
  const [dados, setDados] = useState<CentralVisaoGeral | null>(null);
  const [erro, setErro] = useState('');
  const [aoVivo, setAoVivo] = useState<RedeAoVivo['resumo'] | null>(null);
  const veRede = areas.includes('couriers');
  useEffect(() => {
    api
      .centralVisaoGeral()
      .then(setDados)
      .catch((falha) => setErro(mensagem(falha)));
    if (veRede)
      api
        .redeAoVivo()
        .then((resposta) => setAoVivo(resposta.resumo))
        .catch(() => undefined);
  }, [veRede]);
  if (erro)
    return (
      <p className="mkt-erro" role="alert">
        {erro}
      </p>
    );
  if (!dados) return <p className="mkt-vazio">Carregando…</p>;
  const maior = Math.max(1, ...dados.serie.map((dia) => dia.comissao));
  const comDinheiro =
    dados.hoje && dados.semana && dados.mes ? { hoje: dados.hoje, semana: dados.semana, mes: dados.mes } : null;
  const pendencias = [
    Boolean(aoVivo?.semEntregador) && {
      texto: `${aoVivo!.semEntregador} ${aoVivo!.semEntregador === 1 ? 'pedido ficou' : 'pedidos ficaram'} sem entregador da rede`,
      area: 'live' as const,
      acao: 'Ver ao vivo'
    },
    Boolean(aoVivo?.paradas) && {
      texto: `${aoVivo!.paradas} ${aoVivo!.paradas === 1 ? 'entrega parada' : 'entregas paradas'} há mais de 20 minutos`,
      area: 'live' as const,
      acao: 'Ver ao vivo'
    },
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
  ]
    .filter((item): item is { texto: string; area: 'live' | 'couriers' | 'support' | 'stores'; acao: string } =>
      Boolean(item)
    )
    .filter((item) => areas.includes(item.area === 'live' ? 'couriers' : item.area));
  return (
    <div className="mkt">
      {comDinheiro && (
        <>
          <section className="mkt-periodos" aria-label="Comissão do app">
            <Periodo titulo="Hoje" numeros={comDinheiro.hoje} destaque />
            <Periodo titulo="Últimos 7 dias" numeros={comDinheiro.semana} />
            <Periodo titulo="Últimos 30 dias" numeros={comDinheiro.mes} />
          </section>
          <p className="mkt-nota">
            Comissão padrão de {String(dados.comissaoPercentual).replace('.', ',')}% sobre os produtos dos pedidos
            feitos pelo app (sem a taxa de entrega e sem os cancelados); cada loja pode ter a sua.{' '}
            {podeMudarComissao && (
              <button type="button" onClick={() => onIr('marketplace')}>
                Mudar o padrão
              </button>
            )}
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
        </>
      )}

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

export function LojasPanel({
  busca,
  ehAdmin = false,
  meuId
}: {
  busca: string;
  /** Acesso de suporte e link de senha de qualquer loja: só o administrador. */
  ehAdmin?: boolean;
  meuId?: string;
}) {
  const [dados, setDados] = useState<{ veDinheiro: boolean; comissaoPercentual?: number; lojas: CentralLoja[] } | null>(
    null
  );
  const [editando, setEditando] = useState<{ id: string; percentual: string; isentoAte: string } | null>(null);
  const salvarComissao = async () => {
    if (!editando) return;
    setOcupado(`comissao:${editando.id}`);
    setErro('');
    try {
      const percentual = editando.percentual.trim() === '' ? null : Number(editando.percentual.replace(',', '.'));
      if (percentual !== null && !Number.isFinite(percentual)) throw new Error('Percentual inválido.');
      await api.centralComissaoLoja(editando.id, { percentual, isentoAte: editando.isentoAte || null });
      setEditando(null);
      await carregar();
    } catch (falha) {
      setErro(mensagem(falha));
    } finally {
      setOcupado('');
    }
  };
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
                {dados.veDinheiro && (
                  <>
                    <th scope="col" className="is-numero">
                      Vendas pelo app
                    </th>
                    <th scope="col" className="is-numero">
                      Comissão
                    </th>
                    <th scope="col">Percentual</th>
                  </>
                )}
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
                  {dados.veDinheiro && (
                    <>
                      <td className="is-numero">{reais(loja.ultimos30.vendas ?? 0)}</td>
                      <td className="is-numero">
                        <strong>{reais(loja.ultimos30.comissao ?? 0)}</strong>
                      </td>
                      <td>
                        {editando?.id === loja.id ? (
                          <span className="mkt-comissao-edicao">
                            <label>
                              <span>%</span>
                              <input
                                inputMode="decimal"
                                value={editando.percentual}
                                placeholder={String(dados.comissaoPercentual ?? '')}
                                onChange={(e) => setEditando({ ...editando, percentual: e.target.value })}
                                aria-label={`Percentual de ${loja.nome} (vazio = padrão)`}
                              />
                            </label>
                            <label>
                              <span>Sem comissão até</span>
                              <input
                                type="date"
                                value={editando.isentoAte}
                                onChange={(e) => setEditando({ ...editando, isentoAte: e.target.value })}
                              />
                            </label>
                            <span>
                              <button type="button" onClick={() => setEditando(null)}>
                                Cancelar
                              </button>
                              <button
                                type="button"
                                className="is-principal"
                                disabled={Boolean(ocupado)}
                                onClick={() => void salvarComissao()}
                              >
                                Salvar
                              </button>
                            </span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="mkt-percentual"
                            onClick={() =>
                              setEditando({
                                id: loja.id,
                                percentual:
                                  loja.percentualProprio !== undefined
                                    ? String(loja.percentualProprio).replace('.', ',')
                                    : '',
                                isentoAte: loja.isentoAte ?? ''
                              })
                            }
                            aria-label={`Ajustar a comissão de ${loja.nome}`}
                          >
                            <b>{String(loja.percentualHoje ?? 0).replace('.', ',')}%</b>
                            <small>
                              {loja.isentoAte && (loja.percentualHoje ?? 0) === 0
                                ? `isenta até ${loja.isentoAte.split('-').reverse().join('/')}`
                                : loja.percentualProprio !== undefined
                                  ? 'próprio'
                                  : 'padrão'}
                            </small>
                          </button>
                        )}
                      </td>
                    </>
                  )}
                  <td>{haQuanto(loja.ultimoPedidoEm)}</td>
                  <td>
                    <span className="mkt-acoes">
                      {loja.slug && (
                        <a href={`/pedido/${loja.slug}`} target="_blank" rel="noreferrer">
                          Ver no app
                        </a>
                      )}
                      {/* Só o que a pessoa pode fazer: o servidor recusaria o resto. */}
                      {loja.donoId && (ehAdmin || loja.donoCriadoPor === meuId) && (
                        <button type="button" disabled={Boolean(ocupado)} onClick={() => void gerarLink(loja)}>
                          Link de senha
                        </button>
                      )}
                      {loja.donoId && ehAdmin && (
                        <button type="button" disabled={Boolean(ocupado)} onClick={() => void entrar(loja)}>
                          Acesso de suporte
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dados?.veDinheiro && (
        <p className="mkt-nota">
          Comissão sobre os produtos dos pedidos feitos pelo app, nos últimos 30 dias. Clique no percentual para dar um
          percentual próprio à loja ou deixá-la sem comissão até uma data (loja nova ou parceira). Mudar o percentual
          vale para os pedidos novos; os já feitos guardam o percentual da hora.
        </p>
      )}
    </div>
  );
}

/** Comissão do mês: o que cada loja deve, a cobrança e o pagamento (administrador e financeiro). */
export function FechamentoPanel() {
  const [mes, setMes] = useState(() => mesVizinho(mesDoPedido(new Date().toISOString()), -1));
  const [dados, setDados] = useState<CentralFechamento | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState('');
  const atual = mesDoPedido(new Date().toISOString());
  const carregar = useCallback(() => {
    setErro('');
    api
      .centralFechamento(mes)
      .then(setDados)
      .catch((falha) => setErro(mensagem(falha)));
  }, [mes]);
  useEffect(() => {
    setDados(null);
    carregar();
  }, [carregar]);

  const marcar = async (linha: LinhaDoFechamento, situacao: SituacaoDoFechamento) => {
    setOcupado(linha.businessId);
    setErro('');
    try {
      await api.centralMarcarFechamento(linha.businessId, mes, situacao);
      carregar();
    } catch (falha) {
      setErro(mensagem(falha));
    } finally {
      setOcupado('');
    }
  };
  const baixar = () => {
    if (!dados) return;
    const arquivo = new Blob([fechamentoEmCsv(mes, dados.linhas)], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(arquivo);
    link.download = `comissao-${mes}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="mkt">
      <div className="mkt-barra">
        <div className="mkt-mes" role="group" aria-label="Mês">
          <button type="button" onClick={() => setMes(mesVizinho(mes, -1))} aria-label="Mês anterior">
            ‹
          </button>
          <strong>{mesPorExtenso(mes)}</strong>
          <button
            type="button"
            onClick={() => setMes(mesVizinho(mes, 1))}
            disabled={mes >= atual}
            aria-label="Próximo mês"
          >
            ›
          </button>
        </div>
        <button type="button" className="mkt-botao" onClick={baixar} disabled={!dados?.linhas.length}>
          Baixar planilha
        </button>
      </div>
      {erro && (
        <p className="mkt-erro" role="alert">
          {erro}
        </p>
      )}
      {!dados && !erro && <p className="mkt-vazio">Carregando…</p>}
      {dados && (
        <>
          {!dados.fechado && (
            <p className="mkt-aviso">
              {mesPorExtenso(mes)} ainda não terminou: os números são parciais e a cobrança abre no dia 1º do mês
              seguinte.
            </p>
          )}
          <section className="mkt-periodos is-fechamento" aria-label="Totais do mês">
            <article className="mkt-periodo is-destaque">
              <h3>Comissão do mês</h3>
              <strong>{reais(dados.total.comissao)}</strong>
              <span>
                {dados.total.pedidos} pedidos pelo app, {reais(dados.total.vendas)} em vendas
              </span>
            </article>
            <article className="mkt-periodo">
              <h3>Recebido</h3>
              <strong>{reais(dados.total.recebido)}</strong>
              <span>lojas que já pagaram</span>
            </article>
            <article className="mkt-periodo">
              <h3>A receber</h3>
              <strong>{reais(dados.total.aReceber)}</strong>
              <span>em aberto ou cobrado</span>
            </article>
          </section>
          {!dados.linhas.length ? (
            <p className="mkt-vazio">Nenhum pedido pelo app em {mesPorExtenso(mes)}.</p>
          ) : (
            <div className="mkt-tabela-rolagem">
              <table className="mkt-tabela">
                <thead>
                  <tr>
                    <th scope="col">Loja</th>
                    <th scope="col" className="is-numero">
                      Pedidos
                    </th>
                    <th scope="col" className="is-numero">
                      Vendas pelo app
                    </th>
                    <th scope="col" className="is-numero">
                      Comissão
                    </th>
                    <th scope="col">Situação</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dados.linhas.map((linha) => (
                    <tr key={linha.businessId}>
                      <td>
                        <strong>{linha.nome}</strong>
                      </td>
                      <td className="is-numero">{linha.pedidos}</td>
                      <td className="is-numero">{reais(linha.vendas)}</td>
                      <td className="is-numero">
                        <strong>{reais(linha.comissao)}</strong>
                      </td>
                      <td>
                        <span className={`mkt-cobranca is-${linha.situacao}`}>
                          {NOME_SITUACAO_FECHAMENTO[linha.situacao]}
                          {linha.situacao === 'pago' && linha.pagoEm
                            ? ` em ${new Date(linha.pagoEm).toLocaleDateString('pt-BR')}`
                            : ''}
                        </span>
                      </td>
                      <td>
                        {dados.fechado && linha.comissao > 0 && (
                          <span className="mkt-acoes">
                            {linha.situacao === 'aberto' && (
                              <button
                                type="button"
                                disabled={Boolean(ocupado)}
                                onClick={() => void marcar(linha, 'a_cobrar')}
                              >
                                Marcar como cobrado
                              </button>
                            )}
                            {linha.situacao !== 'pago' && (
                              <button
                                type="button"
                                disabled={Boolean(ocupado)}
                                onClick={() => void marcar(linha, 'pago')}
                              >
                                Marcar como pago
                              </button>
                            )}
                            {linha.situacao !== 'aberto' && (
                              <button
                                type="button"
                                disabled={Boolean(ocupado)}
                                onClick={() => void marcar(linha, 'aberto')}
                              >
                                Reabrir
                              </button>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mkt-nota">
            A cobrança é feita fora do sistema (Pix ou boleto para a loja). Aqui fica o registro de quem já foi cobrado
            e quem já pagou. Lojas isentas aparecem com comissão zero.
          </p>
        </>
      )}
    </div>
  );
}
