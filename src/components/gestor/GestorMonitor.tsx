import { useEffect, useState } from 'react';
import { api, type EntregadorNoMonitor } from '../../services/api/client';
import { Icon } from '../Icon';
import type { PdvOrder } from '../pdv/types';

/**
 * Monitor de entregadores (hora do pico): quem está chegando para retirar, com o "chega em X min", e quem está na
 * rua levando pedidos desta loja. Rede pelo servidor (a cada 15 s); motoboys próprios pelos pedidos em entrega.
 */

const VEICULO: Record<string, string> = { moto: 'Moto', carro: 'Carro', bike: 'Bicicleta', pe: 'A pé' };

const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0]!.toUpperCase())
    .join('');

export function GestorMonitor({ orders, onOpenOrder }: { orders: PdvOrder[]; onOpenOrder: (id: number) => void }) {
  const [rede, setRede] = useState<EntregadorNoMonitor[] | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let ativo = true;
    const carregar = () =>
      api
        .monitorDeEntregadores()
        .then(({ entregadores }) => {
          if (!ativo) return;
          setRede(entregadores);
          setErro('');
        })
        .catch((falha) => ativo && setErro(falha instanceof Error ? falha.message : 'Não foi possível atualizar.'));
    void carregar();
    const id = window.setInterval(() => document.visibilityState === 'visible' && void carregar(), 15_000);
    return () => {
      ativo = false;
      window.clearInterval(id);
    };
  }, []);

  const pedidoDe = (pedidoId: string) => orders.find((order) => order.storefrontOrderId === pedidoId);
  const daRede = new Set((rede ?? []).map((item) => item.pedidoId));
  // Motoboys próprios: pedidos em entrega com entregador da loja (os da rede já vêm do servidor).
  const proprios = orders.filter(
    (order) =>
      order.stage === 'delivery' &&
      !order.cancelled &&
      order.courierName &&
      !(order.storefrontOrderId && daRede.has(order.storefrontOrderId))
  );
  const chegando = (rede ?? []).filter((item) => item.grupo === 'chegando');
  const naRua = (rede ?? []).filter((item) => item.grupo === 'na_rua');

  const cartaoDaRede = (item: EntregadorNoMonitor) => {
    const pedido = pedidoDe(item.pedidoId);
    const pronto = pedido && (pedido.stage === 'ready' || pedido.stage === 'delivery');
    return (
      <li key={item.pedidoId}>
        <button type="button" onClick={() => pedido && onOpenOrder(pedido.id)} disabled={!pedido}>
          <span className="gestor-monitor-avatar" aria-hidden="true">
            {iniciais(item.nome)}
          </span>
          <span className="gestor-monitor-quem">
            <strong>
              {item.nome}
              {item.numero ? ` · pedido #${item.numero}` : ''}
            </strong>
            <small>
              {[
                item.veiculo ? VEICULO[item.veiculo] : '',
                item.grupo === 'na_rua' && item.cliente ? `levando a ${item.cliente}` : item.etapa,
                item.km !== undefined ? `${item.km.toLocaleString('pt-BR')} km` : ''
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </span>
          <span className="gestor-monitor-fim">
            {item.semSinalMin !== undefined ? (
              <em className="selo-etapa is-vermelho">Sem sinal há {item.semSinalMin} min</em>
            ) : item.naLoja ? (
              <em className="selo-etapa is-escuro">Na loja</em>
            ) : item.minutos !== undefined ? (
              <b>
                {item.minutos} min
                <small>{item.grupo === 'chegando' ? 'para chegar' : 'para entregar'}</small>
              </b>
            ) : null}
            {item.grupo === 'chegando' && (
              <em className={`selo-etapa ${pronto ? 'is-verde' : 'is-amarelo'}`}>
                {pronto ? 'Pedido pronto ✓' : 'Ainda em preparo'}
              </em>
            )}
          </span>
        </button>
      </li>
    );
  };

  return (
    <section className="gestor-monitor" aria-label="Monitor de entregadores">
      <p className="gestor-monitor-topo">
        <span className="gestor-sinal is-verde">
          <i aria-hidden="true" /> Atualiza sozinho
        </span>
        {erro && <span className="gestor-sinal is-vermelho-claro">{erro}</span>}
      </p>
      <div className="gestor-monitor-colunas">
        <section>
          <header>
            <span className="gestor-coluna-icone is-amarelo" aria-hidden="true">
              <Icon name="store" />
            </span>
            <strong>Chegando para retirar</strong>
            <b>{chegando.length}</b>
          </header>
          {rede === null ? (
            <p className="gestor-vazio">Carregando…</p>
          ) : chegando.length ? (
            <ul>{chegando.map(cartaoDaRede)}</ul>
          ) : (
            <p className="gestor-vazio">Nenhum entregador vindo buscar agora.</p>
          )}
        </section>
        <section>
          <header>
            <span className="gestor-coluna-icone is-verde" aria-hidden="true">
              <Icon name="scooter" />
            </span>
            <strong>Na rua</strong>
            <b>{naRua.length + proprios.length}</b>
          </header>
          {naRua.length + proprios.length ? (
            <ul>
              {naRua.map(cartaoDaRede)}
              {proprios.map((order) => (
                <li key={order.id}>
                  <button type="button" onClick={() => onOpenOrder(order.id)}>
                    <span className="gestor-monitor-avatar is-proprio" aria-hidden="true">
                      {iniciais(order.courierName!)}
                    </span>
                    <span className="gestor-monitor-quem">
                      <strong>
                        {order.courierName} · pedido #{order.ticketNumber ?? order.id}
                      </strong>
                      <small>Entregador da loja · levando a {order.customer.split(' ')[0]}</small>
                    </span>
                    <span className="gestor-monitor-fim">
                      <em className="selo-etapa is-verde">Em rota</em>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="gestor-vazio">Ninguém na rua com pedidos da loja.</p>
          )}
        </section>
      </div>
    </section>
  );
}
