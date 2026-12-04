import { useEffect, useRef, useState } from 'react';
import { scheduleLabel } from '../../utils/agendamento';
import { SPRING, useFlip } from '../../utils/transicoes';
import { Icon, type IconName } from '../Icon';
import { useChatNaoLidas } from '../chat/useChatNaoLidas';
import { ACCEPT_LIMIT_MIN, isFrequentCustomer, lateMinutes, sortBoardOrders, type BoardSort } from '../pdv/operacao';
import {
  countdownText,
  ifoodAttention,
  orderFulfillment,
  preparationMinutes,
  STAGES,
  stageActionLabel
} from '../pdv/orders';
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

/**
 * Selo da etapa no rodapé do cartão (como na referência): agendado, aguardando o entregador ou o cliente, quem está
 * levando, cancelado. O prazo do preparo aparece no tempo do topo e na barra; o atraso, no selo "Atrasado".
 */
function StageSelo({ order, now }: { order: PdvOrder; now: number }) {
  if (order.cancelled) return <em className="selo-etapa is-vermelho">Cancelado</em>;
  if (order.stage === 'waiting') {
    if (order.scheduledFor)
      return <em className="selo-etapa is-amarelo">Agendado · {scheduleLabel(order.scheduledFor)}</em>;
    return null;
  }
  const minutes = since(stageSince(order), now);
  const ha = minutes !== null ? ` · ${minutes} min` : '';
  const primeiro = order.courierName?.split(' ')[0];
  if (order.stage === 'ready') {
    const fulfillment = orderFulfillment(order);
    if (fulfillment === 'pickup') return <em className="selo-etapa is-amarelo">Aguardando o cliente{ha}</em>;
    if (fulfillment === 'table') return <em className="selo-etapa is-amarelo">Levar à mesa{ha}</em>;
    if (primeiro)
      return (
        <em className="selo-etapa is-escuro">
          <Icon name="scooter" />
          {primeiro} vem buscar
        </em>
      );
    return (
      <em className="selo-etapa is-amarelo">
        <Icon name="scooter" />
        Sem entregador{ha}
      </em>
    );
  }
  if (order.stage === 'delivery')
    return (
      <em className="selo-etapa is-verde">
        <Icon name="scooter" />
        {primeiro ? `Com ${primeiro}` : 'Em rota'}
        {ha}
      </em>
    );
  if (order.stage === 'finished') return <em className="selo-etapa is-verde">Concluído</em>;
  return null;
}

/** Texto do prazo do preparo para a barra ("faltam 12:30" ou "atrasado 03:10"). */
function prazoDoPreparo(order: PdvOrder, prepTimes: PrepTimes, now: number) {
  if (order.stage !== 'preparing') return undefined;
  const deadline = order.prepDeadlineAt ?? now + preparationMinutes(order, prepTimes) * 60_000;
  return deadline <= now ? `Atrasado ${countdownText(deadline, now)}` : `Faltam ${countdownText(deadline, now)}`;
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
                            <Icon name="utensils" />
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
                            title={prazoDoPreparo(order, prepTimes, now)}
                            aria-hidden="true"
                          >
                            <i style={{ width: `${Math.round(progress * 100)}%` }} />
                          </span>
                        )}
                        <div className="gestor-card-rodape">
                          <span className="gestor-card-total">{order.total}</span>
                          <span className="gestor-card-selos">
                            {late ? <em className="selo-atrasado">Atrasado</em> : <StageSelo order={order} now={now} />}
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
