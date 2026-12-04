import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../services/api/client';
import { Icon, type IconName } from '../Icon';
import { ChatPanel } from '../chat/ChatPanel';
import { useChatNaoLidas } from '../chat/useChatNaoLidas';
import { BoardFiltersMenu } from '../pdv/BoardFiltersMenu';
import { ConfirmarBobina } from '../pdv/ConfirmarBobina';
import { moveOrderCard } from '../pdv/moveAnimation';
import { OperationPulseChip } from '../pdv/OperationPulseChip';
import {
  activeFilterCount,
  isBoardSort,
  lateMinutes,
  matchesBoardFilters,
  NO_FILTERS,
  type BoardFilters,
  type BoardSort
} from '../pdv/operacao';
import { matchesOrderSearch, nextStageOf, orderFulfillment } from '../pdv/orders';
import { PdvOrderDetail } from '../pdv/PdvOrderDetail';
import type { OrderStage, PrepTimes } from '../pdv/types';
import { usePdvCatalog } from '../pdv/usePdvCatalog';
import { usePdvOrders } from '../pdv/usePdvOrders';
import { usePdvSettings } from '../pdv/usePdvSettings';
import { menuCounts } from './gestor';
import { GestorAjustes } from './GestorAjustes';
import { GestorCardapio } from './GestorCardapio';
import { GestorEmRota } from './GestorEmRota';
import { GestorCheckin } from './GestorCheckin';
import { GestorHoje } from './GestorHoje';
import type { CheckinNoGestor } from '../../services/api/client';
import { GestorMonitor } from './GestorMonitor';
import { GestorQuadro } from './GestorQuadro';
import { mergePrepSuggestion, prepSuggestionDiffers, type PrepSuggestion } from '../../utils/linhaDoTempo';

type View = 'hoje' | 'pedidos' | 'rota' | 'monitor' | 'cardapio';

const SORT_KEY = 'gestor-ordem';
const iniciais = (nome: string) =>
  nome
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0]!.toUpperCase())
    .join('');

/**
 * Gestor de pedidos: a tela de operação da loja. Recebe os pedidos que os clientes fazem pela vitrine, pelo cardápio
 * digital e pelos canais integrados, e leva cada um por novos → em preparo → prontos → em rota → finalizados.
 * Tem ainda o mapa das entregas, o cardápio rápido, as conversas com os clientes e a situação da loja.
 */
export function GestorPedidos({ businessId, businessName }: { businessId: string; businessName: string }) {
  const navigate = useNavigate();
  const catalog = usePdvCatalog(businessId);
  const settings = usePdvSettings(businessId);
  const pdv = usePdvOrders({ businessId, autoAccept: settings.autoAccept, prepTimes: settings.prepTimes });
  const naoLidas = useChatNaoLidas();

  // Aceite automático e tempo de preparo valem para a loja inteira: quem decide é o servidor.
  const serverAutoAccept = catalog.storeSettings?.autoAccept;
  const { setAutoAccept, setPrepTimes } = settings;
  useEffect(() => {
    if (serverAutoAccept !== undefined) setAutoAccept(serverAutoAccept);
  }, [serverAutoAccept, setAutoAccept]);
  const serverPrepKey = catalog.storeSettings?.prepTimes ? JSON.stringify(catalog.storeSettings.prepTimes) : '';
  useEffect(() => {
    if (serverPrepKey) setPrepTimes(JSON.parse(serverPrepKey) as PrepTimes);
  }, [serverPrepKey, setPrepTimes]);
  const changeAutoAccept = (value: boolean) => {
    settings.setAutoAccept(value);
    void api.saveStorefrontSettings({ autoAcceptOrders: value }).catch(() => {
      pdv.setSyncNotice('Não foi possível salvar o aceite automático. Confira a internet e tente de novo.');
    });
  };
  const changePrepTimes = (value: PrepTimes) => {
    settings.setPrepTimes(value);
    void api.saveStorefrontSettings({ prepTimes: value }).catch(() => {
      pdv.setSyncNotice('Não foi possível salvar o tempo de preparo. Confira a internet e tente de novo.');
    });
  };

  const [view, setView] = useState<View>('pedidos');
  const [chatOpen, setChatOpen] = useState(() => new URLSearchParams(window.location.search).has('pedido'));
  // O botão de conversas do topo do painel chega aqui com ?conversas=1: abre a lateral e limpa o endereço.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (!params.has('conversas')) return;
    setChatOpen(true);
    const proximo = new URLSearchParams(params);
    proximo.delete('conversas');
    setParams(proximo, { replace: true });
  }, [params, setParams]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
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
  const [isAnimating, setIsAnimating] = useState(false);
  const [clearedIds, setClearedIds] = useState<Set<number>>(() => new Set());
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Endereço da loja: centro do mapa "Em rota".
  const [storeCenter, setStoreCenter] = useState<[number, number] | undefined>();
  useEffect(() => {
    api
      .storeAddress()
      .then(({ address }) => setStoreCenter(address?.center))
      .catch(() => undefined);
  }, []);

  // Tempo de preparo inteligente: o servidor calcula pelos pedidos dos últimos 14 dias (a cada 30 minutos).
  const [sugestaoBruta, setSugestaoBruta] = useState<{ suggestion: PrepSuggestion; minSamples: number } | null>(
    null
  );
  useEffect(() => {
    const carregar = () =>
      api
        .sugestaoDePreparo()
        .then(({ suggestion, minSamples }) => setSugestaoBruta(suggestion ? { suggestion, minSamples } : null))
        .catch(() => undefined);
    void carregar();
    const id = window.setInterval(carregar, 30 * 60_000);
    return () => window.clearInterval(id);
  }, []);
  const sugestaoPreparo = sugestaoBruta
    ? mergePrepSuggestion(sugestaoBruta.suggestion, settings.prepTimes, sugestaoBruta.minSamples)
    : null;
  const preparoDesalinhado = Boolean(sugestaoPreparo && prepSuggestionDiffers(sugestaoPreparo, settings.prepTimes));

  // Check-in por QR: situação para o aviso do topo e o bloco dos Ajustes (confere a cada hora).
  const [checkin, setCheckin] = useState<CheckinNoGestor | null>(null);
  useEffect(() => {
    const carregar = () =>
      api
        .checkinDaLoja()
        .then(setCheckin)
        .catch(() => undefined);
    void carregar();
    const id = window.setInterval(carregar, 60 * 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Itens esgotados ou pausados: contador da aba Cardápio.
  const [menuOff, setMenuOff] = useState(0);
  // Fotos dos produtos para o pedido aberto ao lado (só os que têm foto no cardápio).
  const [fotos, setFotos] = useState<Record<string, string>>({});
  useEffect(() => {
    if (view === 'cardapio') return;
    api
      .storefrontAdmin()
      .then(({ products }) => {
        const counts = menuCounts(products);
        setMenuOff(counts.paused + counts.soldOut);
        setFotos(
          Object.fromEntries(products.filter((product) => product.image).map((product) => [product.id, product.image!]))
        );
      })
      .catch(() => undefined);
  }, [view]);

  const isCleared = (id: number, stage: OrderStage, cleared?: string) =>
    stage === 'finished' && (Boolean(cleared) || clearedIds.has(id));
  const boardOrders = useMemo(
    () =>
      pdv.orders.filter(
        (order) =>
          (search.trim() || !isCleared(order.id, order.stage, order.boardClearedAt)) &&
          matchesOrderSearch(order, search) &&
          matchesBoardFilters(order, filters, now)
      ),
    // O relógio só entra quando o filtro depende dele (atrasados).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pdv.orders, search, filters, clearedIds, filters.situation === 'late' ? now : 0]
  );
  const selected = selectedId ? pdv.orders.find((order) => order.id === selectedId) : undefined;
  const active = pdv.orders.filter((order) => !order.cancelled && order.stage !== 'finished').length;
  const inRoute = pdv.orders.filter(
    (order) =>
      !order.cancelled && order.fulfillment === 'delivery' && (order.stage === 'delivery' || order.stage === 'ready')
  ).length;
  const unread = [...naoLidas.values()].reduce((sum, count) => sum + count, 0);

  const advance = (id: number, stage: OrderStage) => {
    if (isAnimating) return;
    const order = pdv.orders.find((item) => item.id === id);
    if (!order) return;
    if (order.offline) {
      pdv.setSyncNotice(`O pedido #${id} ainda não chegou ao servidor: a etapa muda assim que a conexão voltar.`);
      return;
    }
    const next = nextStageOf(stage, orderFulfillment(order));
    if (!next) return;
    pdv.requestStage(id, next);
    moveOrderCard(id, stage, () => pdv.applyStage(id, next), setIsAnimating);
  };

  const clearFinished = async () => {
    const ids = pdv.orders.filter((order) => order.stage === 'finished' && order.storefrontOrderId && !order.offline);
    try {
      await api.clearFinishedOrders();
      setClearedIds((current) => new Set([...current, ...ids.map((order) => order.id)]));
    } catch {
      pdv.setSyncNotice('Não foi possível limpar agora. Confira a conexão e tente de novo.');
    }
  };

  const openOrder = (id: number) => {
    setView('pedidos');
    setSelectedId(id);
  };

  const tabs: { id: View; label: string; icon: IconName; count?: number }[] = [
    { id: 'hoje', label: 'Hoje', icon: 'trend' },
    { id: 'pedidos', label: 'Quadro', icon: 'panel', count: active },
    { id: 'rota', label: 'Em rota', icon: 'scooter', count: inRoute },
    { id: 'monitor', label: 'Monitor', icon: 'gauge' },
    { id: 'cardapio', label: 'Cardápio', icon: 'utensils', count: menuOff }
  ];

  // Farol: contas sobre os pedidos já carregados (nada novo no servidor).
  const atrasados = pdv.orders.filter((order) => lateMinutes(order, now) > 0).length;
  const semEntregador = pdv.orders.filter(
    (order) => !order.cancelled && order.stage === 'ready' && orderFulfillment(order) === 'delivery' && !order.courierId
  ).length;
  const cancelados2h = pdv.orders.filter(
    (order) => order.cancelled && order.cancelledAt && now - Date.parse(order.cancelledAt) <= 2 * 3_600_000
  ).length;

  // Entregador da rede chamado sozinho: a mesma chave do pedido, aqui sempre à vista.
  const [redeAutomatica, setRedeAutomatica] = useState<boolean | null>(null);
  useEffect(() => {
    api
      .redeAutomatica()
      .then((resposta) => setRedeAutomatica(resposta.automatico))
      .catch(() => undefined);
  }, []);
  const mudarRede = (ligado: boolean) => {
    setRedeAutomatica(ligado);
    void api.mudarRedeAutomatica(ligado).catch(() => {
      setRedeAutomatica(!ligado);
      pdv.setSyncNotice('Não foi possível mudar a chamada da rede. Confira a internet e tente de novo.');
    });
  };

  return (
    <section className={`gestor${selected && view === 'pedidos' ? ' tem-detalhe' : ''}`}>
      <h1 className="sr-only">Gestor de pedidos</h1>
      <ConfirmarBobina businessId={businessId} />
      {/* Farol: o que pede atenção agora, sempre visível (contas sobre os pedidos que o quadro já recebe). */}
      <div className="gestor-farol">
        <div className="gestor-farol-loja">
          <span className="gestor-farol-avatar" aria-hidden="true">
            {iniciais(businessName)}
          </span>
          <div>
            <b>{businessName}</b>
            <small>
              <i aria-hidden="true" />
              {active === 1 ? '1 pedido em andamento' : `${active} pedidos em andamento`}
            </small>
          </div>
        </div>
        <div className="gestor-farol-sinais" role="status" aria-live="polite">
          <button
            type="button"
            className={`gestor-sinal ${atrasados ? 'is-vermelho' : 'is-ok'}`}
            onClick={() => {
              setView('pedidos');
              setFilters({ ...NO_FILTERS, situation: atrasados ? 'late' : 'all' });
            }}
          >
            <Icon name="clock" />
            {atrasados === 0 ? 'Nenhum atrasado' : atrasados === 1 ? '1 atrasado' : `${atrasados} atrasados`}
          </button>
          {semEntregador > 0 && (
            <span className="gestor-sinal is-amarelo">
              <Icon name="scooter" />
              {semEntregador === 1 ? '1 pronto sem entregador' : `${semEntregador} prontos sem entregador`}
            </span>
          )}
          <span className={`gestor-sinal ${cancelados2h ? 'is-vermelho-claro' : 'is-verde'}`}>
            <Icon name={cancelados2h ? 'alert' : 'check'} />
            {cancelados2h === 1 ? '1 cancelado nas últimas 2h' : `${cancelados2h} cancelados nas últimas 2h`}
          </span>
          {(checkin?.situacao === 'vencido' || checkin?.situacao === 'vencendo') && (
            <span
              className={`gestor-sinal ${checkin.situacao === 'vencido' ? 'is-vermelho' : 'is-amarelo'}`}
              title="Imprima outro em Ajustes → Check-in por QR"
            >
              <Icon name="printer" />
              {checkin.situacao === 'vencido' ? 'QR do check-in venceu · imprima outro' : 'QR do check-in vence logo'}
            </span>
          )}
          {preparoDesalinhado && sugestaoPreparo ? (
            <button
              type="button"
              className="gestor-sinal is-amarelo"
              title={`Pelos pedidos dos últimos 14 dias: balcão ${sugestaoPreparo.counterMin}–${sugestaoPreparo.counterMax} min, entrega ${sugestaoPreparo.deliveryMin}–${sugestaoPreparo.deliveryMax} min. Toque para usar.`}
              onClick={() => {
                const { samples: _amostras, ...tempos } = sugestaoPreparo;
                changePrepTimes(tempos);
                pdv.setSyncNotice(
                  `Tempo de preparo ajustado pelo seu histórico: entrega ${tempos.deliveryMin}–${tempos.deliveryMax} min. Dá para mudar em Ajustes.`
                );
              }}
            >
              <Icon name="clock" />
              Pedidos levam {sugestaoPreparo.deliveryMin}–{sugestaoPreparo.deliveryMax} min · ajustar
            </button>
          ) : (
            <span className="gestor-sinal is-neutro" title="Tempo de preparo: mude em Ajustes">
              <Icon name="clock" />
              Preparo: {settings.prepTimes.deliveryMin}–{settings.prepTimes.deliveryMax} min
            </span>
          )}
        </div>
        <div className="gestor-farol-acoes">
          <OperationPulseChip
            orders={pdv.orders}
            now={now}
            autoAccept={settings.autoAccept}
            onEnableAutoAccept={() => changeAutoAccept(true)}
            onRaisePrepTime={() =>
              changePrepTimes({
                ...settings.prepTimes,
                counterMax: Math.min(180, settings.prepTimes.counterMax + 10),
                deliveryMax: Math.min(180, settings.prepTimes.deliveryMax + 10)
              })
            }
            onOpenStock={() => setView('cardapio')}
            onShowLate={() => {
              setView('pedidos');
              setFilters({ ...NO_FILTERS, situation: 'late' });
            }}
          />
          <button
            type="button"
            className={`gestor-circulo${chatOpen ? ' is-on' : ''}`}
            aria-pressed={chatOpen}
            aria-label="Conversas"
            title="Conversas"
            onClick={() => setChatOpen((current) => !current)}
          >
            <Icon name="chat" />
            {unread ? <b>{unread}</b> : null}
          </button>
          <a className="gestor-circulo" href="/dashboard?tela=suporte" aria-label="Suporte" title="Suporte">
            <Icon name="headset" />
          </a>
          <GestorAjustes
            orders={pdv.orders}
            autoAccept={settings.autoAccept}
            onAutoAcceptChange={changeAutoAccept}
            prepTimes={settings.prepTimes}
            onPrepTimesChange={changePrepTimes}
            sugestao={sugestaoPreparo}
            checkin={
              <GestorCheckin
                estado={checkin}
                onChange={setCheckin}
                businessId={businessId}
                businessName={businessName}
              />
            }
          />
        </div>
      </div>

      <div className="gestor-ferramentas">
        <nav className="gestor-abas" aria-label="Telas do gestor de pedidos">
          {tabs.map((tab) => (
            <button key={tab.id} type="button" aria-pressed={view === tab.id} onClick={() => setView(tab.id)}>
              <Icon name={tab.icon} />
              {tab.label}
              {tab.count ? <b>{tab.count}</b> : null}
            </button>
          ))}
        </nav>
        {view === 'pedidos' && (
          <>
            <label className="gestor-chave">
              <span>
                Aceite automático: <b>{settings.autoAccept ? 'ligado' : 'desligado'}</b>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={settings.autoAccept}
                onChange={(event) => changeAutoAccept(event.target.checked)}
              />
              <i aria-hidden="true" />
            </label>
            {redeAutomatica !== null && (
              <label className="gestor-chave">
                <span>
                  Rede: <b>{redeAutomatica ? 'chama sozinho' : 'manual'}</b>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={redeAutomatica}
                  onChange={(event) => mudarRede(event.target.checked)}
                />
                <i aria-hidden="true" />
              </label>
            )}
            <div className="gestor-busca">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" />
                <path d="m16 16 4 4" />
              </svg>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar pedido, cliente ou telefone…"
                aria-label="Buscar pedido"
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} aria-label="Limpar busca">
                  ×
                </button>
              )}
            </div>
            <BoardFiltersMenu filters={filters} onFiltersChange={setFilters} sort={sort} onSortChange={setSort} />
          </>
        )}
      </div>

      {view === 'pedidos' && (
        <>
          {(search.trim() || activeFilterCount(filters) > 0 || pdv.syncNotice) && (
            <div className="gestor-barra">
              {(search.trim() || activeFilterCount(filters) > 0) && (
                <span className="gestor-contagem" role="status">
                  {boardOrders.length} {boardOrders.length === 1 ? 'pedido' : 'pedidos'}
                </span>
              )}
              <span className="gestor-sincronia" role="status" aria-live="polite">
                <i aria-hidden="true" />
                {pdv.syncNotice}
              </span>
            </div>
          )}
          <div className="gestor-corpo">
            <GestorQuadro
              orders={boardOrders}
              feedLoaded={pdv.feedLoaded}
              selectedId={selectedId}
              sort={sort}
              prepTimes={settings.prepTimes}
              now={now}
              isAnimating={isAnimating}
              searching={Boolean(search.trim())}
              onSelect={(id) => setSelectedId((current) => (current === id ? null : id))}
              onAdvance={advance}
              onClearFinished={clearFinished}
            />
            {selected && (
              <aside className="gestor-detalhe" aria-label={`Pedido #${selected.ticketNumber ?? selected.id}`}>
                <PdvOrderDetail
                  key={selected.id}
                  layout="panel"
                  fotos={fotos}
                  order={selected}
                  orders={pdv.orders}
                  prepTimes={settings.prepTimes}
                  businessId={businessId}
                  businessName={businessName}
                  onBack={() => setSelectedId(null)}
                  onAdvance={advance}
                  onCancelled={(order, notice) => {
                    pdv.upsertRemoteOrders([order]);
                    pdv.setSyncNotice(notice);
                  }}
                  onNotice={pdv.setSyncNotice}
                  onPaymentChange={(order, paid) => {
                    if (!order.storefrontOrderId) return;
                    void api
                      .setOrderPaid(order.storefrontOrderId, paid)
                      .then((saved) => {
                        pdv.upsertRemoteOrders([saved]);
                        pdv.setSyncNotice(
                          paid
                            ? `Pagamento do pedido #${saved.orderNumber} confirmado`
                            : `Confirmação do pagamento do pedido #${saved.orderNumber} desfeita`
                        );
                      })
                      .catch((error) =>
                        pdv.setSyncNotice(
                          error instanceof Error ? error.message : 'Não foi possível atualizar o pagamento.'
                        )
                      );
                  }}
                  onReopen={(order) => {
                    if (!order.storefrontOrderId) return;
                    void api
                      .updateStorefrontOrder(order.storefrontOrderId, 'waiting')
                      .then((saved) => {
                        pdv.upsertRemoteOrders([saved]);
                        pdv.setSyncNotice(`Pedido #${saved.orderNumber} reaberto`);
                      })
                      .catch((error) =>
                        pdv.setSyncNotice(error instanceof Error ? error.message : 'Não foi possível reabrir o pedido.')
                      );
                  }}
                />
              </aside>
            )}
          </div>
        </>
      )}
      {view === 'rota' && <GestorEmRota orders={pdv.orders} storeCenter={storeCenter} onOpenOrder={openOrder} />}
      {view === 'hoje' && <GestorHoje itensFora={menuOff} onOpenMenu={() => setView('cardapio')} />}
      {view === 'monitor' && <GestorMonitor orders={pdv.orders} onOpenOrder={openOrder} />}
      {view === 'cardapio' && (
        <GestorCardapio onOpenMenu={() => navigate({ pathname: '/dashboard', search: '?tela=cardapio' })} />
      )}

      {chatOpen && (
        <aside className="gestor-conversas" aria-label="Conversas com os clientes">
          <ChatPanel onBack={() => setChatOpen(false)} backLabel="× Fechar" />
        </aside>
      )}
    </section>
  );
}
