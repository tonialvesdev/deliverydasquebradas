import { useEffect, useRef, useState } from 'react';
import { scheduleLabel } from '../../utils/agendamento';
import { SPRING, useFlip } from '../../utils/transicoes';
import { Icon, type IconName } from '../Icon';
import { useChatNaoLidas } from '../chat/useChatNaoLidas';
import { ACCEPT_LIMIT_MIN, isFrequentCustomer, lateMinutes, sortBoardOrders, type BoardSort } from '../pdv/operacao';
import { ifoodAttention, orderFulfillment, preparationMinutes, STAGES, stageActionLabel } from '../pdv/orders';
import { PreparationTimer } from '../pdv/PreparationTimer';
import { OnlinePaymentBadge } from '../pdv/OnlinePayment';
import type { OrderStage, PdvOrder, PrepTimes } from '../pdv/types';

const SERVICE = { delivery: 'Entrega', pickup: 'Retirada', table: 'Mesa' } as const;

/** Ícone de cada coluna do quadro. */
const STAGE_ICON: Record<OrderStage, IconName> = {
  waiting: 'bell',
  preparing: 'flame',
  ready: 'check',
  delivery: 'scooter',
  finished: 'receipt'
};

/**
 * Prazo da etapa, só quando ele existe de verdade: aceite (limite de aceite) e preparo (prazo do preparo). Devolve a
 * fração já usada (0 a 1) para a barra do cartão; nas outras etapas não há prazo, então não há barra.
 */
function stageProgress(order: PdvOrder, prepTimes: PrepTimes, now: number) {
  if (order.cancelled || order.offline) return null;
  if (order.stage === 'waiting') {
    if (order.scheduledFor && Date.parse(order.scheduledFor) > now) return null;
    const created = Date.parse(order.createdAt ?? '');
    if (!Number.isFinite(created)) return null;
    return Math.min(1, (now - created) / (ACCEPT_LIMIT_MIN * 60_000));
  }
  if (order.stage === 'preparing') {
    const total = preparationMinutes(order, prepTimes) * 60_000;
    const deadline = order.prepDeadlineAt ?? (order.preparingStartedAt ?? now) + total;
    const start = order.preparingStartedAt ?? deadline - total;
    if (deadline <= start) return null;
    return Math.min(1, Math.max(0, (now - start) / (deadline - start)));
  }
  return null;
}

/** Itens do pedido numa linha só (sem as observações). */
const itemsLine = (order: PdvOrder) => order.items.filter((item) => !/^Obs\.:/i.test(item)).join(' · ');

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
                <span className="gestor-coluna-icone" aria-hidden="true">
                  <Icon name={STAGE_ICON[stage.id]} />
                </span>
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
                    const late = lateMinutes(order, now) > 0;
                    const progress = stageProgress(order, prepTimes, now);
                    const elapsed = since(order.createdAt, now);
                    const items = itemsLine(order);
                    return (
                      <article
                        key={order.id}
                        className={`gestor-card${selectedId === order.id ? ' is-aberto' : ''}${order.cancelled ? ' is-cancelado' : ''}${late ? ' is-atrasado' : ''}`}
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
                          <time
                            className={`gestor-card-tempo${late ? ' is-atrasado' : progress !== null && progress >= 0.7 ? ' is-atencao' : ''}`}
                            title={`Feito às ${order.time}`}
                          >
                            <Icon name="clock" />
                            {stage.id === 'finished' || elapsed === null ? order.time : `${elapsed} min`}
                          </time>
                        </header>
                        <p className="gestor-card-cliente">
                          <Icon name="user" />
                          <span>{order.customer}</span>
                          {isFrequentCustomer(order) && (
                            <em
                              className="selo-frequente is-icone"
                              title={`Cliente frequente · ${order.customerOrders} pedidos na loja`}
                              aria-label={`Cliente frequente, ${order.customerOrders} pedidos na loja`}
                            >
                              <Icon name="star" />
                            </em>
                          )}
                        </p>
                        {items && (
                          <p className="gestor-card-itens" title={items}>
                            <Icon name="list" />
                            <span>{items}</span>
                          </p>
                        )}
                        <p className="gestor-card-servico">
                          <Icon name={fulfillment === 'delivery' ? 'pin' : fulfillment === 'table' ? 'table' : 'bag'} />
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
                        </p>
                        {progress !== null && (
                          <span
                            className={`gestor-card-barra${late ? ' is-atrasado' : progress >= 0.7 ? ' is-atencao' : ''}`}
                            aria-hidden="true"
                          >
                            <i style={{ width: `${Math.round(progress * 100)}%` }} />
                          </span>
                        )}
                        <div className="gestor-card-rodape">
                          <span className="gestor-card-total">{order.total}</span>
                          <span className="gestor-card-selos">
                            {late ? <em className="selo-atrasado">Atrasado</em> : null}
                            {order.ifood && <em className="selo-ifood">iFood</em>}
                            {unread ? (
                              <em className="selo-chat">
                                <Icon name="chat" />
                                {unread}
                              </em>
                            ) : null}
                            {order.onlinePayment ? (
                              <OnlinePaymentBadge payment={order.onlinePayment} />
                            ) : order.pixStatus && order.pixStatus !== 'paid' ? (
                              <em className="selo-pix">
                                {order.pixStatus === 'claimed' ? 'Pix a confirmar' : 'Pix pendente'}
                              </em>
                            ) : null}
                          </span>
                        </div>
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
