import { ConfirmarBobina } from './ConfirmarBobina';
import { SugestoesWhatsApp } from './SugestoesWhatsApp';
import { useEffect, useState } from 'react';
import type { StorefrontOrder } from '../../types';
import { notifyOrderReceived } from '../pedidos/OrderNotificationMonitor';
import { moveOrderCard } from './moveAnimation';
import { draftFromOrder, emptyDraft, money, nextStageOf } from './orders';
import { PdvBoard } from './PdvBoard';
import { PdvOrderBuilder } from './PdvOrderBuilder';
import { PdvOrderDetail } from './PdvOrderDetail';
import { draftKey, removeStoredValue, storedValue } from './storage';
import type { OrderStage, PdvDraft, PdvOrder, PdvView, PrepTimes } from './types';
import { usePdvCatalog } from './usePdvCatalog';
import { usePdvOrders } from './usePdvOrders';
import { usePdvSettings } from './usePdvSettings';
import { api } from '../../services/api/client';

/** O que o formulário de pedido recebe ao abrir: de onde partir e, se for edição, qual pedido. */
type BuilderStart = { initial: PdvDraft; editingOrder?: PdvOrder };

/**
 * PDV: quadro de pedidos, detalhe do pedido e formulário de novo pedido.
 * Aqui só ficam a navegação entre as três telas e a ligação entre elas; os dados
 * vêm dos hooks em ./pdv e cada tela mora no próprio arquivo.
 */
export function PdvPanel({ businessId, businessName }: { businessId: string; businessName: string }) {
  const catalog = usePdvCatalog(businessId);
  const settings = usePdvSettings(businessId);
  const pdv = usePdvOrders({
    businessId,
    autoAccept: settings.autoAccept,
    prepTimes: settings.prepTimes
  });

  // O aceite automático vale para a loja inteira: o servidor decide. Antes, cada computador mandava a própria
  // escolha ao abrir o PDV, e um aparelho novo (que começava ligado) religava o aceite da loja sem ninguém ver.
  const serverAutoAccept = catalog.storeSettings?.autoAccept;
  const { setAutoAccept } = settings;
  useEffect(() => {
    if (serverAutoAccept !== undefined) setAutoAccept(serverAutoAccept);
  }, [serverAutoAccept, setAutoAccept]);
  const changeAutoAccept = (value: boolean) => {
    settings.setAutoAccept(value);
    void api.saveStorefrontSettings({ autoAcceptOrders: value }).catch(() => {
      pdv.setSyncNotice('Não foi possível salvar o aceite automático. Confira a internet e tente de novo.');
    });
  };
  // Tempo de preparo: o da loja (servidor), para o mesmo pedido ter o mesmo cronômetro em todos os aparelhos.
  // Loja que ainda não salvou no servidor: o primeiro PDV que abrir sobe o tempo que já usava neste computador.
  const serverPrepTimes = catalog.storeSettings?.prepTimes;
  const storeSettingsLoaded = Boolean(catalog.storeSettings);
  const { setPrepTimes, prepTimes: localPrepTimes } = settings;
  const serverPrepKey = serverPrepTimes ? JSON.stringify(serverPrepTimes) : '';
  useEffect(() => {
    if (!storeSettingsLoaded) return;
    if (serverPrepKey) setPrepTimes(JSON.parse(serverPrepKey) as PrepTimes);
    else void api.saveStorefrontSettings({ prepTimes: localPrepTimes }).catch(() => undefined);
    // Só quando o servidor responde: depois, a mudança feita aqui é salva por changePrepTimes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeSettingsLoaded, serverPrepKey, setPrepTimes]);
  const changePrepTimes = (value: PrepTimes) => {
    settings.setPrepTimes(value);
    void api.saveStorefrontSettings({ prepTimes: value }).catch(() => {
      pdv.setSyncNotice('Não foi possível salvar o tempo de preparo. Confira a internet e tente de novo.');
    });
  };
  // Mesas: as cadastradas em Configurações → Mesas (com QR Code) aparecem no PDV também.
  const tableCount = Math.max(settings.tableCount, catalog.storeSettings?.tables ?? 0);

  const [view, setView] = useState<PdvView>('board');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [isAnimating, setIsAnimating] = useState(false);
  const [builderStart, setBuilderStart] = useState<BuilderStart | null>(null);
  const [draftPrompt, setDraftPrompt] = useState<PdvDraft | null>(() =>
    storedValue<PdvDraft | null>(draftKey(businessId), null)
  );

  const selectedOrder = selectedOrderId ? pdv.orders.find((order) => order.id === selectedOrderId) : undefined;

  const openBuilder = (start: BuilderStart) => {
    setBuilderStart(start);
    setView('new-order');
  };

  const openNewOrder = () => {
    catalog.refreshCatalog();
    const saved = storedValue<PdvDraft | null>(draftKey(businessId), null);
    if (saved) setDraftPrompt(saved);
    else openBuilder({ initial: emptyDraft() });
  };

  const continueDraft = () => {
    if (!draftPrompt) return;
    openBuilder({ initial: { ...emptyDraft(), ...draftPrompt } });
    setDraftPrompt(null);
  };

  const startFreshOrder = () => {
    removeStoredValue(draftKey(businessId));
    setDraftPrompt(null);
    openBuilder({ initial: emptyDraft() });
  };

  const openOrderEditor = (order: PdvOrder) => {
    if (order.tableNumber) settings.setTableCount(Math.max(settings.tableCount, order.tableNumber));
    openBuilder({ initial: draftFromOrder(order, catalog.products), editingOrder: order });
  };

  const closeBuilder = () => {
    setView(builderStart?.editingOrder ? 'order-detail' : 'board');
    setBuilderStart(null);
  };

  const handleSaved = (
    saved: StorefrontOrder,
    { editing, itemCount }: { editing: PdvOrder | undefined; itemCount: number }
  ) => {
    pdv.upsertRemoteOrders([saved]);
    setBuilderStart(null);
    setView('board');
    if (editing) {
      pdv.setSyncNotice(`Pedido #${saved.orderNumber} atualizado`);
      setSelectedOrderId(saved.orderNumber);
      pdv.setActiveStage(editing.stage);
      window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
      return;
    }
    notifyOrderReceived({
      id: saved.orderNumber,
      customer: saved.customerName,
      summary: `${itemCount} ${itemCount === 1 ? 'item' : 'itens'}`,
      total: money(saved.total),
      origin: 'pdv'
    });
    pdv.setSyncNotice(
      saved.status === 'preparing' ? `Pedido #${saved.orderNumber} aceito automaticamente` : 'Pedidos atualizados'
    );
    pdv.setActiveStage(saved.status === 'preparing' ? 'preparing' : 'waiting');
  };

  const advanceOrder = (id: number, stage: OrderStage) => {
    if (isAnimating) return;
    if (pdv.orders.find((order) => order.id === id)?.offline) {
      pdv.setSyncNotice(
        `O pedido #${id} ainda não chegou ao servidor: a etapa pode ser mudada assim que a conexão voltar.`
      );
      return;
    }
    const nextStage = nextStageOf(stage);
    if (!nextStage) return;
    pdv.requestStage(id, nextStage);
    moveOrderCard(id, stage, () => pdv.applyStage(id, nextStage), setIsAnimating);
  };

  if (view === 'order-detail' && selectedOrder) {
    return (
      <PdvOrderDetail
        order={selectedOrder}
        orders={pdv.orders}
        prepTimes={settings.prepTimes}
        businessId={businessId}
        businessName={businessName}
        onBack={() => setView('board')}
        onEdit={openOrderEditor}
        onAdvance={advanceOrder}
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
              pdv.setSyncNotice(error instanceof Error ? error.message : 'Não foi possível atualizar o pagamento.')
            );
        }}
        onReopen={(order) => {
          if (!order.storefrontOrderId) return;
          void api
            .updateStorefrontOrder(order.storefrontOrderId, 'waiting')
            .then((saved) => {
              pdv.upsertRemoteOrders([saved]);
              pdv.setSyncNotice(`Pedido #${saved.orderNumber} reaberto`);
              pdv.setActiveStage('waiting');
              setView('board');
            })
            .catch((error) =>
              pdv.setSyncNotice(error instanceof Error ? error.message : 'Não foi possível reabrir o pedido.')
            );
        }}
      />
    );
  }

  if (view === 'new-order' && builderStart) {
    return (
      <PdvOrderBuilder
        businessId={businessId}
        products={catalog.products}
        categories={catalog.categories}
        storefrontSlug={catalog.storefrontSlug}
        orders={pdv.orders}
        editingOrder={builderStart.editingOrder}
        initial={builderStart.initial}
        autoAccept={settings.autoAccept}
        tableCount={tableCount}
        onTableCountChange={settings.setTableCount}
        onClose={closeBuilder}
        onSaved={handleSaved}
      />
    );
  }

  return (
    <>
      <ConfirmarBobina businessId={businessId} />
      <SugestoesWhatsApp
        messages={pdv.whatsappSuggestions}
        registering={pdv.registeringSuggestions}
        onRegister={(message) => void pdv.registerSuggestion(message)}
        onDismiss={pdv.dismissSuggestion}
      />
      <PdvBoard
        businessName={businessName}
        orders={pdv.orders}
        feedLoaded={pdv.feedLoaded}
        activeStage={pdv.activeStage}
        onActiveStageChange={pdv.setActiveStage}
        syncNotice={pdv.syncNotice}
        autoAccept={settings.autoAccept}
        onAutoAcceptChange={changeAutoAccept}
        prepTimes={settings.prepTimes}
        onPrepTimesChange={changePrepTimes}
        isAnimating={isAnimating}
        onAdvance={advanceOrder}
        onOpenOrder={(id) => {
          setSelectedOrderId(id);
          setView('order-detail');
        }}
        onNewOrder={openNewOrder}
        draftPrompt={draftPrompt}
        onContinueDraft={continueDraft}
        onStartFresh={startFreshOrder}
      />
    </>
  );
}
