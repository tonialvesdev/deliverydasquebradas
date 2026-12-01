import { useNavigate } from 'react-router-dom';
import { useChatNaoLidas } from '../chat/useChatNaoLidas';
import { useEffect, useMemo, useRef, useState } from 'react';
import { scheduleLabel } from '../../utils/agendamento';
import { ifoodAttention, matchesOrderSearch, orderFulfillment, STAGES } from './orders';
import { CapaceteEntregador } from './CapaceteEntregador';
import { useCouriers } from './useCouriers';
import { PreparationTimer } from './PreparationTimer';
import {
  ACCEPT_LIMIT_MIN,
  activeFilterCount,
  isBoardSort,
  isFrequentCustomer,
  lateMinutes,
  matchesBoardFilters,
  NO_FILTERS,
  pdvStatus,
  sortBoardOrders,
  type BoardFilters,
  type BoardSort
} from './operacao';
import { BoardFiltersMenu } from './BoardFiltersMenu';
import { OperationPulseChip } from './OperationPulseChip';
import { suggestPrepTimes } from '../../utils/linhaDoTempo';
import type { OrderStage, PdvDraft, PdvOrder, PrepTimes } from './types';
import { Icon } from '../Icon';
import { api } from '../../services/api/client';
import { SPRING, useFlip } from '../../utils/transicoes';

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
import { OnlinePaymentBadge } from './OnlinePayment';
import { StoreStatusBar } from './StoreStatusBar';
import { phoneDisplay } from '../../utils/avisos';

/** Ordem das colunas escolhida neste computador. */
const SORT_KEY = 'pdv-board-sort';

type Props = {
  /** Nome da loja, para o cartão do cardápio digital. */
  businessName?: string;
  orders: PdvOrder[];
  /** A primeira lista do servidor já chegou. */
  feedLoaded: boolean;
  activeStage: OrderStage;
  onActiveStageChange: (stage: OrderStage) => void;
  syncNotice: string;
  autoAccept: boolean;
  onAutoAcceptChange: (autoAccept: boolean) => void;
  prepTimes: PrepTimes;
  onPrepTimesChange: (prepTimes: PrepTimes) => void;
  isAnimating: boolean;
  onAdvance: (id: number, stage: OrderStage) => void;
  onOpenOrder: (id: number) => void;
  onNewOrder: () => void;
  /** Rascunho de pedido não finalizado, oferecido ao tocar em "Novo pedido". */
  draftPrompt: PdvDraft | null;
  onContinueDraft: () => void;
  onStartFresh: () => void;
};

/** Quadro de pedidos: uma coluna por etapa, busca, prazos de preparo e aceite automático. */
export function PdvBoard({
  businessName,
  orders,
  feedLoaded,
  activeStage,
  onActiveStageChange,
  syncNotice,
  autoAccept,
  onAutoAcceptChange,
  prepTimes,
  onPrepTimesChange,
  isAnimating,
  onAdvance,
  onOpenOrder,
  onNewOrder,
  draftPrompt,
  onContinueDraft,
  onStartFresh
}: Props) {
  const { couriers, reload: reloadCouriers } = useCouriers();
  const chatNaoLidas = useChatNaoLidas();
  const navigate = useNavigate();
  const [orderSearch, setOrderSearch] = useState('');
  const [isEditingPrepTime, setIsEditingPrepTime] = useState(false);
  const [prepTimeDraft, setPrepTimeDraft] = useState(prepTimes);
  const [prepTimeError, setPrepTimeError] = useState('');
  const [clockNow, setClockNow] = useState(Date.now());
  /** Filtros do quadro (canal, tipo e situação) e a ordem das colunas; a ordem fica lembrada neste computador. */
  const [filters, setFilters] = useState<BoardFilters>(NO_FILTERS);
  const [sort, setSortState] = useState<BoardSort>(() => {
    try {
      const saved = window.localStorage.getItem(SORT_KEY);
      return isBoardSort(saved) ? saved : 'recent';
    } catch {
      return 'recent';
    }
  });
  const setSort = (next: BoardSort) => {
    setSortState(next);
    try {
      window.localStorage.setItem(SORT_KEY, next);
    } catch {
      /* sem armazenamento: vale só nesta sessão */
    }
  };
  const setActiveStage = onActiveStageChange;

  // Cartões deslizam quando a coluna muda; pedido que nunca esteve no quadro ganha a chegada.
  // Mudança de etapa não conta como chegada: o cartão que "voa" (moveAnimation) já mostra isso.
  const boardRef = useRef<HTMLDivElement>(null);
  const knownOrders = useRef(new Set<string>());
  // A primeira carga do quadro não é "chegada": só conta depois que a lista do servidor foi aplicada.
  const [primed, setPrimed] = useState(false);
  useFlip(boardRef, (card) => {
    if (primed && !knownOrders.current.has(card.dataset.pdvOrder ?? '')) announceArrival(card);
  });
  useEffect(() => {
    orders.forEach((order) => knownOrders.current.add(String(order.id)));
  }, [orders]);
  useEffect(() => {
    if (!feedLoaded) return;
    const timer = window.setTimeout(() => setPrimed(true), 600);
    return () => window.clearTimeout(timer);
  }, [feedLoaded]);

  // O relógio só roda enquanto o quadro está na tela (os cronômetros dependem dele).
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // "Limpar" finalizados: somem do quadro na hora; o servidor marca e os outros computadores acompanham.
  const [clearedIds, setClearedIds] = useState<Set<number>>(() => new Set());
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const isCleared = (order: PdvOrder) =>
    order.stage === 'finished' && (Boolean(order.boardClearedAt) || clearedIds.has(order.id));
  const boardOrders = useMemo(
    () =>
      orders.filter(
        (order) =>
          // A busca ainda acha os pedidos limpos.
          (orderSearch.trim() || !isCleared(order)) &&
          matchesOrderSearch(order, orderSearch) &&
          matchesBoardFilters(order, filters, clockNow)
      ),
    // O relógio só entra quando o filtro depende dele (atrasados): senão a lista seria refeita a cada segundo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filters, orderSearch, orders, clearedIds, filters.situation === 'late' ? clockNow : 0]
  );
  const clearFinished = async () => {
    const ids = orders.filter((order) => order.stage === 'finished' && order.storefrontOrderId && !order.offline);
    setClearing(true);
    try {
      await api.clearFinishedOrders();
      setClearedIds((current) => new Set([...current, ...ids.map((order) => order.id)]));
    } catch {
      window.alert('Não foi possível limpar agora. Confira a conexão e tente de novo.');
    } finally {
      setClearing(false);
      setConfirmClear(false);
    }
  };
  const totals = useMemo(
    () =>
      Object.fromEntries(
        STAGES.map((stage) => [stage.id, boardOrders.filter((order) => order.stage === stage.id).length])
      ) as Record<OrderStage, number>,
    [boardOrders]
  );

  const updateOrderSearch = (value: string) => {
    setOrderSearch(value);
    if (!value.trim()) return;
    const firstMatch = orders.find((order) => matchesOrderSearch(order, value));
    if (firstMatch) setActiveStage(firstMatch.stage);
  };

  // Tempo de preparo pelo histórico: só calculado com o editor aberto.
  const prepSuggestion = useMemo(
    () =>
      isEditingPrepTime
        ? suggestPrepTimes(
            orders
              .filter((order) => order.createdAt && !order.offline)
              .map((order) => ({
                createdAt: order.createdAt!,
                status: pdvStatus(order),
                fulfillment: orderFulfillment(order),
                acceptedAt: order.acceptedAt,
                deliveredAt: order.deliveredAt,
                statusHistory: order.statusHistory
              })),
            prepTimes
          )
        : null,
    [isEditingPrepTime, orders, prepTimes]
  );

  const openPrepTimeEditor = () => {
    setPrepTimeDraft(prepTimes);
    setPrepTimeError('');
    setIsEditingPrepTime(true);
  };

  const savePrepTimes = () => {
    const values = Object.values(prepTimeDraft);
    if (values.some((value) => !Number.isFinite(value) || value < 5 || value > 180)) {
      setPrepTimeError('Use tempos entre 5 e 180 minutos.');
      return;
    }
    if (prepTimeDraft.counterMin > prepTimeDraft.counterMax || prepTimeDraft.deliveryMin > prepTimeDraft.deliveryMax) {
      setPrepTimeError('O tempo mínimo não pode ser maior que o máximo.');
      return;
    }
    onPrepTimesChange(prepTimeDraft);
    setPrepTimeError('');
    setIsEditingPrepTime(false);
  };

  return (
    <section className="pdv-panel">
      {/* Título, busca e "Novo pedido" na mesma linha: o quadro começa mais alto e cabem mais pedidos na tela. */}
      <header className="pdv-header">
        <div className="pdv-header-title">
          <h1>PDV</h1>
          <span>Acompanhe cada pedido da entrada até a entrega.</span>
        </div>
        <div className="pdv-board-toolbar">
          <div className="pdv-order-search">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4 4" />
            </svg>
            <input
              type="search"
              value={orderSearch}
              onChange={(event) => updateOrderSearch(event.target.value)}
              placeholder="Buscar por cliente, pedido ou telefone"
              aria-label="Buscar pedido por cliente, número do pedido ou telefone"
            />
            {orderSearch && (
              <button type="button" onClick={() => setOrderSearch('')} aria-label="Limpar busca">
                ×
              </button>
            )}
          </div>
          <BoardFiltersMenu filters={filters} onFiltersChange={setFilters} sort={sort} onSortChange={setSort} />
          {(orderSearch || activeFilterCount(filters) > 0) && (
            <span className="pdv-search-result" role="status">
              {boardOrders.length} {boardOrders.length === 1 ? 'pedido encontrado' : 'pedidos encontrados'}
            </span>
          )}
        </div>
        <div className="pdv-header-actions">
          <OperationPulseChip
            orders={orders}
            now={clockNow}
            autoAccept={autoAccept}
            onEnableAutoAccept={() => onAutoAcceptChange(true)}
            onRaisePrepTime={() =>
              onPrepTimesChange({
                ...prepTimes,
                counterMax: Math.min(180, prepTimes.counterMax + 10),
                deliveryMax: Math.min(180, prepTimes.deliveryMax + 10)
              })
            }
            onOpenStock={() => navigate({ pathname: '/dashboard', search: '?tela=cardapio' })}
            onShowLate={() => setFilters({ ...NO_FILTERS, situation: 'late' })}
          />
          <button type="button" className="pdv-new-order" onClick={onNewOrder}>
            <span>+</span> Novo pedido
          </button>
        </div>
      </header>
      <StoreStatusBar loja={businessName || 'Minha loja'} />
      {draftPrompt && (
        <div className="pdv-draft-backdrop">
          <section className="pdv-draft-dialog" role="dialog" aria-modal="true" aria-labelledby="pdv-draft-title">
            <span className="pdv-draft-mark" aria-hidden="true">
              <Icon name="receipt" />
            </span>
            <div>
              <small>Pedido não finalizado</small>
              <h2 id="pdv-draft-title">Quer continuar de onde parou?</h2>
              <p>O carrinho e os dados preenchidos foram salvos neste computador.</p>
            </div>
            <div className="pdv-draft-summary">
              <span>
                <b>
                  {Object.values(draftPrompt.cart ?? {}).reduce((sum, quantity) => sum + quantity, 0) +
                    (draftPrompt.extraItems?.length ?? 0)}
                </b>{' '}
                itens
              </span>
              <span>
                <b>{draftPrompt.customer || 'Cliente não informado'}</b> cliente
              </span>
            </div>
            <div className="pdv-draft-actions">
              <button type="button" onClick={onStartFresh}>
                Novo pedido
              </button>
              <button type="button" className="primary" onClick={onContinueDraft}>
                Continuar pedido
              </button>
            </div>
          </section>
        </div>
      )}
      <nav className="pdv-tabs" aria-label="Etapas dos pedidos">
        {STAGES.map((stage) => (
          <button
            key={stage.id}
            type="button"
            className={`${stage.id}${activeStage === stage.id ? ' active' : ''}`}
            onClick={() => setActiveStage(stage.id)}
          >
            <span>{stage.shortLabel}</span>
            <b>{totals[stage.id]}</b>
          </button>
        ))}
      </nav>
      <div className="pdv-board" ref={boardRef}>
        {STAGES.map((stage) => {
          const stageOrders = sortBoardOrders(
            boardOrders.filter((order) => order.stage === stage.id),
            sort,
            clockNow
          );
          return (
            <section
              key={stage.id}
              className={`pdv-column ${stage.id}${activeStage === stage.id ? ' is-active' : ''}`}
              aria-label={stage.label}
            >
              <header>
                <div>
                  <i />
                  <strong>{stage.label}</strong>
                </div>
                <b>{stageOrders.length}</b>
              </header>
              {stage.id === 'finished' && stageOrders.length > 0 && !orderSearch.trim() && (
                <div className="pdv-clear">
                  {confirmClear ? (
                    <>
                      <button
                        type="button"
                        className="is-confirm"
                        disabled={clearing}
                        onClick={() => void clearFinished()}
                      >
                        {clearing ? 'Limpando…' : 'Confirmar'}
                      </button>
                      <button type="button" disabled={clearing} onClick={() => setConfirmClear(false)}>
                        Voltar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      title="Tira os pedidos desta coluna. Eles continuam no histórico, no CRM e nos relatórios."
                    >
                      Limpar finalizados
                    </button>
                  )}
                </div>
              )}
              {stage.id === 'finished' && confirmClear && (
                <p className="pdv-clear-note">
                  Os pedidos saem desta coluna em todos os computadores, mas continuam no histórico, no CRM, no caixa e
                  nos relatórios.
                </p>
              )}
              {stage.id === 'waiting' && (
                <section className="pdv-waiting-controls" aria-label="Configurações de aceite dos pedidos">
                  <div className="pdv-orders-updated" role="status" aria-live="polite">
                    <i aria-hidden="true" />
                    <span>{syncNotice}</span>
                  </div>
                  <div className={`pdv-accept-settings${isEditingPrepTime ? ' is-editing' : ''}`}>
                    {!isEditingPrepTime ? (
                      <>
                        <div className="pdv-prep-summary">
                          <span>
                            <strong>Balcão:</strong> {prepTimes.counterMin} a {prepTimes.counterMax} min
                          </span>
                          <span>
                            <strong>Delivery:</strong> {prepTimes.deliveryMin} a {prepTimes.deliveryMax} min
                          </span>
                          <button type="button" onClick={openPrepTimeEditor}>
                            Editar
                          </button>
                        </div>
                        <div className="pdv-auto-accept">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={autoAccept}
                            aria-labelledby="pdv-auto-accept-label"
                            className={autoAccept ? 'is-on' : ''}
                            onClick={() => onAutoAcceptChange(!autoAccept)}
                          >
                            <i />
                          </button>
                          {/* O texto ao lado dá o nome do botão (leitor de tela) e também liga e desliga. */}
                          <span id="pdv-auto-accept-label" onClick={() => onAutoAcceptChange(!autoAccept)}>
                            Aceitar pedidos automaticamente
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <header>
                          <strong>Tempo de preparo</strong>
                          <span>Em minutos</span>
                        </header>
                        {prepSuggestion && (
                          <div className="pdv-prep-suggestion">
                            <p>
                              <strong>Sugestão pelo seu histórico:</strong> balcão {prepSuggestion.counterMin} a{' '}
                              {prepSuggestion.counterMax} min · delivery {prepSuggestion.deliveryMin} a{' '}
                              {prepSuggestion.deliveryMax} min
                              <small>
                                Calculado com os pedidos dos últimos 14 dias ({prepSuggestion.samples.counter} no
                                balcão, {prepSuggestion.samples.delivery} no delivery).
                              </small>
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                setPrepTimeDraft({
                                  counterMin: prepSuggestion.counterMin,
                                  counterMax: prepSuggestion.counterMax,
                                  deliveryMin: prepSuggestion.deliveryMin,
                                  deliveryMax: prepSuggestion.deliveryMax
                                })
                              }
                            >
                              Usar sugestão
                            </button>
                          </div>
                        )}
                        <div className="pdv-prep-fields">
                          <fieldset>
                            <legend>Balcão</legend>
                            <label>
                              <span>Mín.</span>
                              <input
                                type="number"
                                min="5"
                                max="180"
                                value={prepTimeDraft.counterMin}
                                onChange={(event) =>
                                  setPrepTimeDraft((current) => ({
                                    ...current,
                                    counterMin: Number(event.target.value)
                                  }))
                                }
                              />
                            </label>
                            <label>
                              <span>Máx.</span>
                              <input
                                type="number"
                                min="5"
                                max="180"
                                value={prepTimeDraft.counterMax}
                                onChange={(event) =>
                                  setPrepTimeDraft((current) => ({
                                    ...current,
                                    counterMax: Number(event.target.value)
                                  }))
                                }
                              />
                            </label>
                          </fieldset>
                          <fieldset>
                            <legend>Delivery</legend>
                            <label>
                              <span>Mín.</span>
                              <input
                                type="number"
                                min="5"
                                max="180"
                                value={prepTimeDraft.deliveryMin}
                                onChange={(event) =>
                                  setPrepTimeDraft((current) => ({
                                    ...current,
                                    deliveryMin: Number(event.target.value)
                                  }))
                                }
                              />
                            </label>
                            <label>
                              <span>Máx.</span>
                              <input
                                type="number"
                                min="5"
                                max="180"
                                value={prepTimeDraft.deliveryMax}
                                onChange={(event) =>
                                  setPrepTimeDraft((current) => ({
                                    ...current,
                                    deliveryMax: Number(event.target.value)
                                  }))
                                }
                              />
                            </label>
                          </fieldset>
                        </div>
                        {prepTimeError && <p role="alert">{prepTimeError}</p>}
                        <div className="pdv-prep-actions">
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingPrepTime(false);
                              setPrepTimeError('');
                            }}
                          >
                            Cancelar
                          </button>
                          <button type="button" onClick={savePrepTimes}>
                            Salvar tempos
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </section>
              )}
              <div
                className="pdv-order-list"
                data-pdv-stage={stage.id}
                tabIndex={0}
                aria-label={`Lista de ${stage.label.toLowerCase()}`}
              >
                {!stageOrders.length ? (
                  <div className="pdv-empty">
                    <span aria-hidden="true">
                      <Icon name={orderSearch ? 'search' : 'check'} />
                    </span>
                    <p>{orderSearch ? 'Nenhum pedido encontrado nesta etapa.' : 'Nenhum pedido nesta etapa.'}</p>
                  </div>
                ) : (
                  stageOrders.map((order) => (
                    <article
                      className="pdv-order"
                      key={order.id}
                      data-pdv-order={order.id}
                      data-flip={`${stage.id}:${order.id}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => onOpenOrder(order.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onOpenOrder(order.id);
                        }
                      }}
                    >
                      {stage.id === 'preparing' && (
                        <PreparationTimer order={order} prepTimes={prepTimes} now={clockNow} />
                      )}
                      {order.scheduledFor && !order.cancelled && (
                        <p className="pdv-order-scheduled">Agendado · {scheduleLabel(order.scheduledFor)}</p>
                      )}
                      {stage.id === 'waiting' && lateMinutes(order, clockNow) > 0 && (
                        <p className="pdv-order-late" role="status">
                          Esperando aceite há {lateMinutes(order, clockNow) + ACCEPT_LIMIT_MIN} min
                        </p>
                      )}
                      <header>
                        <strong>
                          Pedido #{order.ticketNumber ?? order.id}
                          {order.ticketNumber ? <small className="pdv-order-system"> · nº {order.id}</small> : null}
                        </strong>
                        {order.offline ? (
                          <em
                            className="pdv-order-offline"
                            title="Feito sem conexão: sobe para o servidor sozinho quando a conexão voltar"
                          >
                            Aguardando envio
                          </em>
                        ) : order.cancelled ? (
                          <em className="pdv-order-cancelled">Cancelado</em>
                        ) : order.onlinePayment ? (
                          <OnlinePaymentBadge payment={order.onlinePayment} />
                        ) : order.pixStatus ? (
                          <em className={`pdv-order-pix is-${order.pixStatus}`}>
                            {order.pixStatus === 'paid'
                              ? 'Pix pago'
                              : order.pixStatus === 'claimed'
                                ? 'Pix a confirmar'
                                : 'Pix pendente'}
                          </em>
                        ) : null}
                        {order.storefrontOrderId && chatNaoLidas.get(order.storefrontOrderId) ? (
                          <button
                            type="button"
                            className="pdv-order-chat"
                            title="O cliente mandou mensagem: abrir o chat deste pedido"
                            onClick={(event) => {
                              event.stopPropagation();
                              navigate({
                                pathname: '/dashboard',
                                search: `?tela=chat&pedido=${order.storefrontOrderId}`
                              });
                            }}
                          >
                            Chat · {chatNaoLidas.get(order.storefrontOrderId)}
                          </button>
                        ) : null}
                        <time>{order.time}</time>
                      </header>
                      {ifoodAttention(order) && (
                        <p className="pdv-order-ifood-alert" role="status">
                          {order.ifood?.dispute ? 'Cliente pediu cancelamento no iFood' : 'Não sincronizou com o iFood'}
                        </p>
                      )}
                      <div className="pdv-customer">
                        <span className="pdv-customer-count" title={`${order.customerOrders} pedidos realizados`}>
                          {order.customerOrders}
                        </span>
                        <h2>{order.customer}</h2>
                        {isFrequentCustomer(order) && (
                          <em
                            className="pdv-customer-frequent"
                            title={`Cliente frequente: ${order.customerOrders} pedidos na loja. Vale um cuidado a mais.`}
                          >
                            Frequente
                          </em>
                        )}
                        {/* Sem telefone não há o que discar: um texto curto no lugar de um link que não leva a nada. */}
                        {order.phone.replace(/\D/g, '') ? (
                          <a
                            href={`tel:${order.phone.replace(/\D/g, '')}`}
                            onClick={(event) => event.stopPropagation()}
                          >
                            {phoneDisplay(order.phone)}
                          </a>
                        ) : (
                          <span className="pdv-customer-no-phone">Sem telefone</span>
                        )}
                      </div>
                      <p className="pdv-address">
                        <span aria-hidden="true">
                          <Icon name="pin" />
                        </span>
                        <span className="pdv-address-content">
                          {order.address}
                          {order.complement && <small>Complemento: {order.complement}</small>}
                        </span>
                      </p>
                      {/* Capacete: escolhe o entregador, que recebe a entrega no WhatsApp. */}
                      {orderFulfillment(order) === 'delivery' &&
                        !order.cancelled &&
                        !order.offline &&
                        order.storefrontOrderId && (
                          <CapaceteEntregador order={order} couriers={couriers} onOpenList={reloadCouriers} />
                        )}
                      <ul>
                        {order.items.map((item, index) => (
                          <li key={`${item}-${index}`}>{item}</li>
                        ))}
                      </ul>
                      <div className="pdv-order-meta">
                        <span>
                          <i aria-hidden="true">
                            <Icon name="card" />
                          </i>
                          {order.payment}
                        </span>
                        <strong>{order.total}</strong>
                      </div>
                      {stage.action && (
                        <button
                          type="button"
                          disabled={isAnimating}
                          onClick={(event) => {
                            event.stopPropagation();
                            onAdvance(order.id, stage.id);
                          }}
                        >
                          {stage.action}
                          <span aria-hidden="true">›</span>
                        </button>
                      )}
                    </article>
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}
