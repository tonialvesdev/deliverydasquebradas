import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '../../services/api/client';
import type { Business, StorefrontOrder } from '../../types';
import { cancelReasonLabel } from '../../utils/cancelamento';
import {
  HISTORICO_MAX_DIAS,
  type HistoricoFiltro,
  type HistoricoResultado,
  type HistoricoSituacao
} from '../../utils/historicoPedidos';
import { orderTimeline } from '../../utils/linhaDoTempo';
import { itemLabel } from '../../utils/productOptions';
import { Icon } from '../Icon';
import { money } from '../pdv/orders';

const SITUACOES: { id: HistoricoSituacao; label: string }[] = [
  { id: 'todos', label: 'Todas' },
  { id: 'concluidos', label: 'Concluídos' },
  { id: 'cancelados', label: 'Cancelados' },
  { id: 'andamento', label: 'Em andamento' }
];
const TIPOS: { id: NonNullable<HistoricoFiltro['tipo']>; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'delivery', label: 'Entrega' },
  { id: 'pickup', label: 'Retirada' },
  { id: 'table', label: 'Mesa' }
];
const TIPO_NOME = { delivery: 'Entrega', pickup: 'Retirada', table: 'Mesa' } as const;
const SITUACAO_NOME: Record<StorefrontOrder['status'], string> = {
  waiting: 'Novo',
  preparing: 'Em preparo',
  ready: 'Pronto',
  delivery: 'Em rota',
  finished: 'Concluído',
  cancelled: 'Cancelado'
};

/** Dia de hoje (ou de n dias atrás) no horário de Brasília, AAAA-MM-DD. */
const diaBrasilia = (diasAtras = 0) =>
  new Date(Date.now() - diasAtras * 86_400_000 - 3 * 3_600_000).toISOString().slice(0, 10);
const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });
const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

/** Gaveta com o pedido escolhido no histórico: cliente, entrega, itens, valores e a linha do tempo. */
function PedidoDoHistorico({ pedido, onFechar }: { pedido: StorefrontOrder; onFechar: () => void }) {
  useEffect(() => {
    const esc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onFechar();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onFechar]);
  const endereco = pedido.address
    ? `${pedido.address.street}, ${pedido.address.number}${pedido.address.complement ? ` · ${pedido.address.complement}` : ''} · ${pedido.address.neighborhood}`
    : pedido.addressText;
  return (
    <div className="historico-gaveta-fundo" onClick={onFechar}>
      <aside
        className="historico-gaveta"
        role="dialog"
        aria-label={`Pedido #${pedido.orderNumber}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <button type="button" onClick={onFechar} aria-label="Fechar o pedido">
            <Icon name="close" />
          </button>
          <h2>Pedido #{pedido.ticketNumber ?? pedido.orderNumber}</h2>
          <span className={`historico-situacao is-${pedido.status}`}>{SITUACAO_NOME[pedido.status]}</span>
        </header>
        <section>
          <h3>{pedido.customerName}</h3>
          <p>
            {TIPO_NOME[pedido.fulfillment]}
            {pedido.fulfillment === 'table' && pedido.tableNumber ? ` ${pedido.tableNumber}` : ''} · feito em{' '}
            {dataHora(pedido.createdAt)}
            {pedido.ifood ? ` · iFood ${pedido.ifood.displayId}` : ''}
          </p>
          {pedido.fulfillment === 'delivery' && endereco && <p>{endereco}</p>}
          {pedido.courierName && <p>Entregador: {pedido.courierName}</p>}
          {pedido.status === 'cancelled' && (
            <p className="historico-cancelado">
              Cancelado: {cancelReasonLabel(pedido.cancelReason)}
              {pedido.cancelledAt ? ` às ${hora(pedido.cancelledAt)}` : ''}
            </p>
          )}
        </section>
        <section>
          <h3>Itens</h3>
          <ul className="historico-itens">
            {pedido.items.map((item, index) => (
              <li key={`${item.name}-${index}`}>
                <span>
                  {item.quantity}x {itemLabel(item)}
                  {item.note && <small>Obs.: {item.note}</small>}
                </span>
                <b>{money(item.total)}</b>
              </li>
            ))}
          </ul>
          {pedido.note && <p className="historico-obs">Observação: {pedido.note}</p>}
        </section>
        <section className="historico-valores">
          <p>
            <span>Itens</span>
            <b>{money(pedido.subtotal)}</b>
          </p>
          {pedido.deliveryFee > 0 && (
            <p>
              <span>Taxa de entrega</span>
              <b>{money(pedido.deliveryFee)}</b>
            </p>
          )}
          {pedido.discount ? (
            <p>
              <span>Desconto</span>
              <b>−{money(pedido.discount)}</b>
            </p>
          ) : null}
          <p className="is-total">
            <span>Total</span>
            <b>{money(pedido.total)}</b>
          </p>
          <p>
            <span>Pagamento</span>
            <b>
              {pedido.paymentLabel ??
                (pedido.payment === 'pix' ? 'Pix' : pedido.payment === 'card' ? 'Cartão' : 'Dinheiro')}
            </b>
          </p>
        </section>
        <section>
          <h3>Linha do tempo</h3>
          <ol className="historico-tempo">
            {orderTimeline(pedido).map((passo) => (
              <li key={passo.id} className={passo.done ? 'is-feito' : ''}>
                <span>{passo.label}</span>
                <b>{passo.at ? hora(passo.at) : ''}</b>
              </li>
            ))}
          </ol>
        </section>
      </aside>
    </div>
  );
}

/**
 * Histórico de pedidos: escolha o período e, se quiser, a situação, o tipo e uma busca. Mostra o total vendido,
 * o ticket médio e a lista; um toque abre o pedido ao lado.
 */
export function HistoricoPedidos({ business }: { business: Business }) {
  const [filtro, setFiltro] = useState<HistoricoFiltro>(() => ({
    de: diaBrasilia(6),
    ate: diaBrasilia(),
    busca: '',
    situacao: 'todos',
    tipo: 'todos'
  }));
  const [resultado, setResultado] = useState<HistoricoResultado | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [aberto, setAberto] = useState<StorefrontOrder | null>(null);

  const buscar = useCallback(async (atual: HistoricoFiltro) => {
    setCarregando(true);
    setErro('');
    try {
      setResultado(await api.historicoDePedidos(atual));
    } catch (reason) {
      setErro(reason instanceof Error ? reason.message : 'Não foi possível carregar o histórico.');
    } finally {
      setCarregando(false);
    }
  }, []);

  // Abre já com os últimos 7 dias.
  useEffect(() => {
    void buscar(filtro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id]);

  const enviar = (event: FormEvent) => {
    event.preventDefault();
    void buscar(filtro);
  };
  const mudar = <K extends keyof HistoricoFiltro>(chave: K, valor: HistoricoFiltro[K]) =>
    setFiltro((atual) => ({ ...atual, [chave]: valor }));
  const atalho = (dias: number) => {
    const proximo = { ...filtro, de: diaBrasilia(dias), ate: diaBrasilia() };
    setFiltro(proximo);
    void buscar(proximo);
  };

  return (
    <section className="tela historico">
      <header className="tela-cabecalho">
        <div>
          <h1>Histórico</h1>
          <p>Pedidos de qualquer dia, até {HISTORICO_MAX_DIAS} dias por busca.</p>
        </div>
      </header>

      <form className="historico-filtros" onSubmit={enviar}>
        <label className="campo campo-busca">
          <span>Buscar</span>
          <input
            type="search"
            value={filtro.busca}
            onChange={(event) => mudar('busca', event.target.value)}
            placeholder="Número do pedido, cliente ou telefone"
          />
        </label>
        <label className="campo">
          <span>Situação</span>
          <select
            value={filtro.situacao}
            onChange={(event) => mudar('situacao', event.target.value as HistoricoSituacao)}
          >
            {SITUACOES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span>Tipo</span>
          <select
            value={filtro.tipo}
            onChange={(event) => mudar('tipo', event.target.value as NonNullable<HistoricoFiltro['tipo']>)}
          >
            {TIPOS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span>De</span>
          <input type="date" value={filtro.de} max={filtro.ate} onChange={(event) => mudar('de', event.target.value)} />
        </label>
        <label className="campo">
          <span>Até</span>
          <input
            type="date"
            value={filtro.ate}
            min={filtro.de}
            onChange={(event) => mudar('ate', event.target.value)}
          />
        </label>
        <button type="submit" className="botao-principal" disabled={carregando}>
          {carregando ? 'Buscando…' : 'Buscar'}
        </button>
        <div className="historico-atalhos" role="group" aria-label="Períodos prontos">
          <button type="button" onClick={() => atalho(0)}>
            Hoje
          </button>
          <button type="button" onClick={() => atalho(6)}>
            7 dias
          </button>
          <button type="button" onClick={() => atalho(29)}>
            30 dias
          </button>
        </div>
      </form>

      {erro && (
        <p className="tela-erro" role="alert">
          {erro}
        </p>
      )}

      {resultado && (
        <dl className="historico-totais">
          <div>
            <dt>Vendas</dt>
            <dd>{money(resultado.total.vendas)}</dd>
          </div>
          <div>
            <dt>Pedidos</dt>
            <dd>{resultado.total.pedidos}</dd>
          </div>
          <div>
            <dt>Ticket médio</dt>
            <dd>{money(resultado.total.ticketMedio)}</dd>
          </div>
          <div>
            <dt>Cancelados</dt>
            <dd>{resultado.total.cancelados}</dd>
          </div>
        </dl>
      )}

      {resultado && !resultado.pedidos.length ? (
        <p className="tela-vazio">Nenhum pedido nesse período. Mude as datas ou os filtros e busque de novo.</p>
      ) : resultado ? (
        <div className="tabela-rolagem">
          <table className="tabela historico-tabela">
            <thead>
              <tr>
                <th scope="col">Pedido</th>
                <th scope="col">Cliente</th>
                <th scope="col">Feito em</th>
                <th scope="col">Tipo</th>
                <th scope="col">Situação</th>
                <th scope="col" className="is-numero">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {resultado.pedidos.map((pedido) => (
                <tr
                  key={pedido.id}
                  tabIndex={0}
                  onClick={() => setAberto(pedido)}
                  onKeyDown={(event) => event.key === 'Enter' && setAberto(pedido)}
                >
                  <td>
                    <strong>#{pedido.ticketNumber ?? pedido.orderNumber}</strong>
                    {pedido.ifood && <em className="historico-canal">iFood</em>}
                  </td>
                  <td>{pedido.customerName}</td>
                  <td>{dataHora(pedido.createdAt)}</td>
                  <td>{TIPO_NOME[pedido.fulfillment]}</td>
                  <td>
                    <span className={`historico-situacao is-${pedido.status}`}>{SITUACAO_NOME[pedido.status]}</span>
                  </td>
                  <td className="is-numero">{money(pedido.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {resultado.cortado && (
            <p className="tela-nota">Mostrando os 500 mais recentes. Diminua o período para ver o resto.</p>
          )}
        </div>
      ) : (
        <p className="tela-vazio">{carregando ? 'Carregando…' : ''}</p>
      )}

      {aberto && <PedidoDoHistorico pedido={aberto} onFechar={() => setAberto(null)} />}
    </section>
  );
}
