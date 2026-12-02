import { useEffect, useRef, useState } from 'react';
import { scheduleLabel } from '../../utils/agendamento';
import { SPRING, useFlip } from '../../utils/transicoes';
import { Icon } from '../Icon';
import { useChatNaoLidas } from '../chat/useChatNaoLidas';
import { ACCEPT_LIMIT_MIN, isFrequentCustomer, lateMinutes, sortBoardOrders, type BoardSort } from '../pdv/operacao';
import { ifoodAttention, orderFulfillment, STAGES, stageActionLabel } from '../pdv/orders';
import { PreparationTimer } from '../pdv/PreparationTimer';
import { OnlinePaymentBadge } from '../pdv/OnlinePayment';
import type { OrderStage, PdvOrder, PrepTimes } from '../pdv/types';

const SERVICE = { delivery: 'Entrega', pickup: 'Retirada', table: 'Mesa' } as const;

/** Minutos desde um momento (ISO), para "pronto há 4 min". */
const since = (iso: string | undefined, now: number) => {
  const time = Date.parse(iso ?? '');
  return Number.isFinite(time) ? Math.max(0, Math.floor((now - time) / 60_000)) : null;
};

/** Hora em que o pedido entrou na etapa atual (pela linha do tempo). */
const stageSince = (order: PdvOrder) =>
  [...(order.statusHistory ?? [])].reverse().find((step) => step.status === order.stage)?.at;

/** Pedido que acabou de chegar: entra de cima com mola e fica destacado por alguns segundos. */
function announceArrival(card: HTMLElement) {
  card.animate(
    [
      { opacity: 0, transform: 'translateY(-18px) scale(.96)' },
      { opacity: 1, transform: 'none' }
    ],
    { duration: 560, easing: SPRING }
  );
  card.dataset.arriving = '';
  window.setTimeout(() => {
    delete card.dataset.arriving;
  }, 2600);
}

/** Uma linha de informação do cartão conforme a etapa: prazo, espera, pronto há, em rota há. */
function StageLine({ order, prepTimes, now }: { order: PdvOrder; prepTimes: PrepTimes; now: number }) {
  if (order.cancelled) return <p className="gestor-card-linha is-cancelado">Cancelado</p>;
  if (order.stage === 'waiting') {
    if (order.scheduledFor)
      return <p className="gestor-card-linha is-agendado">Agendado · {scheduleLabel(order.scheduledFor)}</p>;
    const late = lateMinutes(order, now);
    const waited = since(order.createdAt, now) ?? 0;
    return (
      <p className={`gestor-card-linha${late > 0 ? ' is-atrasado' : ''}`}>
        {late > 0
          ? `Esperando aceite há ${late + ACCEPT_LIMIT_MIN} min`
          : waited
            ? `Chegou há ${waited} min`
            : 'Acabou de chegar'}
      </p>
    );
  }
  if (order.stage === 'preparing') return <PreparationTimer order={order} prepTimes={prepTimes} now={now} />;
  const minutes = since(stageSince(order), now);
  if (order.stage === 'ready')
    return (
      <p className="gestor-card-linha is-pronto">
        {orderFulfillment(order) === 'pickup'
          ? 'Aguardando o cliente'
          : orderFulfillment(order) === 'table'
            ? 'Levar à mesa'
            : 'Aguardando o entregador'}
        {minutes !== null ? ` · há ${minutes} min` : ''}
      </p>
    );
  if (order.stage === 'delivery')
    return (
      <p className="gestor-card-linha is-rota">
        {order.courierName ? `Com ${order.courierName.split(' ')[0]}` : 'Em rota'}
        {minutes !== null ? ` · há ${minutes} min` : ''}
      </p>
    );
  return null;
}

/**
 * Quadro do gestor de pedidos: uma coluna por etapa (novos, em preparo, prontos, em rota, finalizados). Tocar no
 * cartão abre o pedido ao lado; o botão do cartão leva à próxima etapa.
 */
export function GestorQuadro({
  orders,
  feedLoaded,
  selectedId,
  sort,
  prepTimes,
  now,
  isAnimating,
  searching,
  onSelect,
  onAdvance,
  onClearFinished
}: {
  orders: PdvOrder[];
  feedLoaded: boolean;
  selectedId: number | null;
  sort: BoardSort;
  prepTimes: PrepTimes;
  now: number;
  isAnimating: boolean;
  searching: boolean;
  onSelect: (id: number) => void;
  onAdvance: (id: number, stage: OrderStage) => void;
  onClearFinished: () => Promise<void>;
}) {
  const naoLidas = useChatNaoLidas();
  const [collapsed, setCollapsed] = useState<OrderStage[]>([]);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  // Cartões deslizam quando mudam de coluna; pedido que nunca esteve no quadro ganha a chegada.
  const boardRef = useRef<HTMLDivElement>(null);
  const known = useRef(new Set<string>());
  const [primed, setPrimed] = useState(false);
  useFlip(boardRef, (card) => {
    if (primed && !known.current.has(card.dataset.pdvOrder ?? '')) announceArrival(card);
  });
  useEffect(() => {
    orders.forEach((order) => known.current.add(String(order.id)));
  }, [orders]);
  useEffect(() => {
    if (!feedLoaded) return;
    const timer = window.setTimeout(() => setPrimed(true), 600);
    return () => window.clearTimeout(timer);
  }, [feedLoaded]);

  const toggle = (stage: OrderStage) =>
    setCollapsed((current) =>
      current.includes(stage) ? current.filter((item) => item !== stage) : [...current, stage]
    );

  return (
    <div className="gestor-quadro" ref={boardRef}>
      {STAGES.map((stage) => {
        const list = sortBoardOrders(
          orders.filter((order) => order.stage === stage.id),
          sort,
          now
        );
        const closed = collapsed.includes(stage.id);
        return (
          <section
            key={stage.id}
            className={`gestor-coluna is-${stage.id}${closed ? ' is-recolhida' : ''}`}
            aria-label={stage.label}
          >
            <header>
              <button type="button" onClick={() => toggle(stage.id)} aria-expanded={!closed}>
                <strong>{stage.label}</strong>
                <b>{list.length}</b>
                <Icon name="chevronDown" />
              </button>
              {stage.id === 'finished' && list.length > 0 && !searching && !closed && (
                <span className="gestor-limpar">
                  {confirmClear ? (
                    <>
                      <button
                        type="button"
                        className="is-confirm"
                        disabled={clearing}
                        onClick={() => {
                          setClearing(true);
                          void onClearFinished().finally(() => {
                            setClearing(false);
                            setConfirmClear(false);
                          });
                        }}
                      >
                        {clearing ? 'Limpando…' : 'Confirmar'}
                      </button>
                      <button type="button" onClick={() => setConfirmClear(false)}>
                        Não
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      title="Tira os finalizados do quadro. Eles continuam no histórico, no CRM e nos relatórios."
                    >
                      Limpar
                    </button>
                  )}
                </span>
              )}
            </header>
            {!closed && (
              <div className="gestor-lista" data-pdv-stage={stage.id}>
                {!list.length ? (
                  <p className="gestor-vazio">{searching ? 'Nenhum pedido encontrado.' : stage.empty}</p>
                ) : (
                  list.map((order) => {
                    const action = stageActionLabel(order);
                    const unread = order.storefrontOrderId ? naoLidas.get(order.storefrontOrderId) : 0;
                    const fulfillment = orderFulfillment(order);
                    return (
                      <article
                        key={order.id}
                        className={`gestor-card${selectedId === order.id ? ' is-aberto' : ''}${order.cancelled ? ' is-cancelado' : ''}${lateMinutes(order, now) > 0 ? ' is-atrasado' : ''}`}
                        data-pdv-order={order.id}
                        data-flip={`${stage.id}:${order.id}`}
                        role="button"
                        tabIndex={0}
                        aria-pressed={selectedId === order.id}
                        onClick={() => onSelect(order.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onSelect(order.id);
                          }
                        }}
                      >
                        <header>
                          <strong className={order.cancelled ? 'is-riscado' : ''}>
                            #{order.ticketNumber ?? order.id}
                          </strong>
                          <span className="gestor-card-selos">
                            {order.ifood && <em className="selo-ifood">iFood</em>}
                            {unread ? <em className="selo-chat">{unread} msg</em> : null}
                            {order.onlinePayment ? (
                              <OnlinePaymentBadge payment={order.onlinePayment} />
                            ) : order.pixStatus && order.pixStatus !== 'paid' ? (
                              <em className="selo-pix">
                                {order.pixStatus === 'claimed' ? 'Pix a confirmar' : 'Pix pendente'}
                              </em>
                            ) : null}
                          </span>
                          <time>{order.time}</time>
                        </header>
                        <p className="gestor-card-cliente">
                          <span>{order.customer}</span>
                          {isFrequentCustomer(order) && (
                            <em className="selo-frequente" title={`${order.customerOrders} pedidos na loja`}>
                              Frequente
                            </em>
                          )}
                        </p>
                        <p className="gestor-card-servico">
                          <small>
                            <b>
                              {fulfillment === 'table' && order.tableNumber
                                ? `Mesa ${order.tableNumber}`
                                : SERVICE[fulfillment]}
                            </b>
                            {fulfillment === 'delivery' && order.deliveryAddress?.neighborhood
                              ? ` · ${order.deliveryAddress.neighborhood}`
                              : ''}
                          </small>
                          <span>{order.total}</span>
                        </p>
                        {ifoodAttention(order) && (
                          <p className="gestor-card-linha is-atrasado" role="status">
                            {order.ifood?.dispute
                              ? 'Cliente pediu cancelamento no iFood'
                              : 'Não sincronizou com o iFood'}
                          </p>
                        )}
                        <StageLine order={order} prepTimes={prepTimes} now={now} />
                        {action && !order.offline && (
                          <button
                            type="button"
                            className="gestor-card-acao"
                            disabled={isAnimating}
                            onClick={(event) => {
                              event.stopPropagation();
                              onAdvance(order.id, stage.id);
                            }}
                          >
                            {action}
                            <span aria-hidden="true">›</span>
                          </button>
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
