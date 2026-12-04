import { useRef, useState } from 'react';
import { money, orderFulfillment, STAGES, stageActionLabel } from './orders';
import { printOrderReceipt } from './printReceipt';
import { showPrintToast } from '../../utils/avisoImpressao';
import { canPrintDirectly } from '../../utils/thermalPrint';
import type { OrderStage, PdvOrder, PrepTimes } from './types';
import { Icon } from '../Icon';
import { CourierPicker } from './CourierPicker';
import { CancelOrderDialog } from './CancelOrderDialog';
import type { StorefrontOrder } from '../../types';
import { cancelReasonLabel } from '../../utils/cancelamento';
import { scheduleLabel } from '../../utils/agendamento';
import { whatsappLink } from '../../utils/crm';
import { onlinePaymentText } from './OnlinePayment';
import { api } from '../../services/api/client';
import { phoneDisplay } from '../../utils/avisos';
import { orderTimeline, preparationTook } from '../../utils/linhaDoTempo';
import { isFrequentCustomer, pdvStatus } from './operacao';

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

type Props = {
  order: PdvOrder;
  prepTimes: PrepTimes;
  businessId: string;
  businessName: string;
  onBack: () => void;
  /** Sem `onEdit`, o pedido não pode ser editado (gestor de pedidos: só pedidos feitos pelo cliente). */
  onEdit?: (order: PdvOrder) => void;
  /** "panel": aberto ao lado do quadro do gestor, numa coluna só. */
  layout?: 'page' | 'panel';
  onAdvance: (id: number, stage: OrderStage) => void;
  onCancelled: (order: StorefrontOrder, notice: string) => void;
  onReopen: (order: PdvOrder) => void;
  onPaymentChange: (order: PdvOrder, paid: boolean) => void;
  /** Aviso no topo do PDV (maquininha, estorno). */
  onNotice?: (notice: string) => void;
  /** Todos os pedidos do quadro: o seletor de entregador sugere os próximos para sair juntos. */
  orders?: PdvOrder[];
  /** Fotos dos produtos do cardápio (id do produto → imagem), mostradas ao lado de cada item. */
  fotos?: Record<string, string>;
};

/** "mar/2026": mês e ano do primeiro pedido do cliente na loja. */
const clienteDesde = (iso: string) =>
  new Date(iso)
    .toLocaleDateString('pt-BR', { month: 'short', year: 'numeric', timeZone: 'America/Sao_Paulo' })
    .replace('.', '')
    .replace(' de ', '/');

/** Detalhe de um pedido: cliente, entrega, pagamento, itens e as ações da etapa. */

export function PdvOrderDetail({
  order: selectedOrder,
  prepTimes,
  businessId,
  businessName,
  onBack,
  onEdit,
  onAdvance,
  onCancelled,
  onReopen,
  onPaymentChange,
  onNotice,
  orders = [],
  layout = 'page',
  fotos
}: Props) {
  const [cancelOpen, setCancelOpen] = useState(false);
  const cancelledNow = useRef(false);
  const online = selectedOrder.onlinePayment;
  const onlineText = online ? onlinePaymentText(online) : null;
  const [ifoodBusy, setIfoodBusy] = useState(false);
  const [ifoodError, setIfoodError] = useState('');
  const ifood = selectedOrder.ifood;
  // Ações do iFood (tentar de novo, responder ao cliente): o pedido atualizado volta para o quadro com o aviso.
  const ifoodAction = async (run: () => Promise<StorefrontOrder>, notice: string) => {
    setIfoodBusy(true);
    setIfoodError('');
    try {
      onCancelled(await run(), notice);
    } catch (error) {
      setIfoodError(error instanceof Error ? error.message : 'Não foi possível falar com o iFood.');
    } finally {
      setIfoodBusy(false);
    }
  };
  const cancelled = Boolean(selectedOrder.cancelled);
  const stage = STAGES.find((item) => item.id === selectedOrder.stage)!;
  const action = stageActionLabel(selectedOrder);
  const timelineOrder = {
    createdAt: selectedOrder.createdAt,
    status: pdvStatus(selectedOrder),
    fulfillment: orderFulfillment(selectedOrder),
    acceptedAt: selectedOrder.acceptedAt,
    deliveredAt: selectedOrder.deliveredAt,
    cancelledAt: selectedOrder.cancelledAt,
    statusHistory: selectedOrder.statusHistory
  };
  const timeline = orderTimeline(timelineOrder);
  const took = selectedOrder.stage === 'finished' && !cancelled ? preparationTook(timelineOrder) : null;
  const isPickup = orderFulfillment(selectedOrder) === 'pickup';
  const serviceTitle = selectedOrder.tableNumber
    ? `Mesa ${selectedOrder.tableNumber}`
    : isPickup
      ? 'Retirada'
      : 'Entrega';
  const detailSubtotal = selectedOrder.subtotal ?? 0;
  const detailFee = selectedOrder.deliveryFee ?? 0;
  const stageMessage = cancelled
    ? `Pedido cancelado · ${cancelReasonLabel(selectedOrder.cancelReason)}`
    : selectedOrder.scheduledFor && selectedOrder.stage === 'waiting'
      ? `Agendado para ${scheduleLabel(selectedOrder.scheduledFor)}`
      : selectedOrder.stage === 'waiting'
        ? 'Aguardando aceite do pedido'
        : selectedOrder.stage === 'preparing'
          ? `Prepare em até ${selectedOrder.tableNumber || isPickup ? prepTimes.counterMax : prepTimes.deliveryMax} min`
          : selectedOrder.stage === 'ready'
            ? isPickup
              ? 'Pronto: aguardando o cliente retirar'
              : selectedOrder.tableNumber
                ? 'Pronto para servir na mesa'
                : 'Pronto: aguardando o entregador'
            : selectedOrder.stage === 'delivery'
              ? 'Pedido saiu para entrega'
              : 'Pedido concluído';
  return (
    <section className={`pdv-panel pdv-order-detail${layout === 'panel' ? ' is-panel' : ''}`}>
      {layout === 'panel' && (
        // Gestor: cabeçalho do pedido aberto ao lado do quadro (número, cliente, fidelidade e quando foi feito).
        <header className="pdv-heroi">
          <span className={`pdv-heroi-numero${cancelled ? ' is-cancelado' : ''}`}>
            #{selectedOrder.ticketNumber ?? selectedOrder.id}
          </span>
          <div className="pdv-heroi-cliente">
            <strong>{selectedOrder.customer}</strong>
            <small>
              {selectedOrder.customerOrders > 1
                ? `Já pediu ${selectedOrder.customerOrders} vezes na loja`
                : 'Primeiro pedido na loja'}
              {selectedOrder.customerSince && selectedOrder.customerOrders > 1
                ? ` · cliente desde ${clienteDesde(selectedOrder.customerSince)}`
                : ''}
            </small>
          </div>
          {isFrequentCustomer(selectedOrder) && (
            <em className="pdv-heroi-fiel">
              <Icon name="star" />
              Cliente fiel · {selectedOrder.customerOrders} pedidos
            </em>
          )}
          <button type="button" className="pdv-heroi-fechar" onClick={() => onBack()} aria-label="Fechar o pedido">
            <Icon name="close" />
          </button>
          <p className="pdv-heroi-meta">
            <span>
              <Icon name="clock" />
              Feito às {selectedOrder.time} · pelo {selectedOrder.source || 'Site'}
            </span>
            <b className={cancelled ? 'stage-cancelled' : `stage-${selectedOrder.stage}`}>
              {cancelled ? 'Cancelado' : stage.shortLabel}
            </b>
            {ifood && <em className="pdv-order-ifood">iFood · {ifood.displayId}</em>}
          </p>
        </header>
      )}
      <header className="pdv-detail-topbar">
        <div className="pdv-detail-identity">
          <button
            type="button"
            className="pdv-back"
            onClick={() => onBack()}
            aria-label={layout === 'panel' ? 'Fechar o pedido' : 'Voltar ao painel'}
          >
            {layout === 'panel' ? '×' : '‹'}
          </button>
          <div>
            <span>Pedido</span>
            <strong>#{selectedOrder.ticketNumber ?? selectedOrder.id}</strong>
          </div>
          <b className={cancelled ? 'stage-cancelled' : `stage-${selectedOrder.stage}`}>
            {cancelled ? 'Cancelado' : stage.shortLabel}
          </b>
          {ifood && <em className="pdv-order-ifood">iFood · {ifood.displayId}</em>}
        </div>
        <div className="pdv-detail-actions">
          <time>{selectedOrder.time}</time>
          <button
            type="button"
            onClick={() =>
              void printOrderReceipt(selectedOrder, businessId, businessName).then((problem) => {
                if (problem) {
                  showPrintToast('A comanda não saiu', 'error');
                  window.alert(problem);
                  return;
                }
                // No app a comanda sai direto: confirma no canto da tela.
                if (canPrintDirectly())
                  showPrintToast(
                    `Comanda #${selectedOrder.ticketNumber ?? selectedOrder.id} enviada para a impressora`
                  );
                // Marca no servidor: a próxima sai como reimpressão, e a automática não repete esta.
                if (selectedOrder.storefrontOrderId && !selectedOrder.offline)
                  void api.markOrderPrinted(selectedOrder.storefrontOrderId).catch(() => undefined);
              })
            }
            aria-label="Imprimir comanda térmica"
          >
            Imprimir
          </button>
          {selectedOrder.offline ? (
            <span className="pdv-offline-note">
              Aguardando conexão para enviar ao servidor. Depois disso dá para editar, cancelar e mudar a etapa.
            </span>
          ) : cancelled ? (
            ifood ? null : (
              <button type="button" onClick={() => onReopen(selectedOrder)}>
                Reabrir pedido
              </button>
            )
          ) : (
            <>
              <button type="button" className="danger" onClick={() => setCancelOpen(true)}>
                Cancelar
              </button>
              {!ifood && onEdit && (
                <button type="button" onClick={() => onEdit(selectedOrder)}>
                  Editar
                </button>
              )}
              {action && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    onAdvance(selectedOrder.id, selectedOrder.stage);
                    onBack();
                  }}
                >
                  {action} <span>›</span>
                </button>
              )}
            </>
          )}
        </div>
      </header>
      <div className={`pdv-detail-deadline ${cancelled ? 'stage-cancelled' : `stage-${selectedOrder.stage}`}`}>
        <i aria-hidden="true" />
        {stageMessage}
      </div>
      <div className="pdv-detail-workspace">
        <aside className="pdv-detail-sidebar">
          {cancelled && (
            <article className="pdv-detail-cancel">
              <span className="pdv-detail-icon" aria-hidden="true">
                <Icon name="chat" />
              </span>
              <div>
                <h2>Cancelamento</h2>
                <strong>{cancelReasonLabel(selectedOrder.cancelReason)}</strong>
                {selectedOrder.cancelMessage && <p>“{selectedOrder.cancelMessage}”</p>}
                {selectedOrder.cancelNotifiedAt ? (
                  <small>
                    Cliente avisado no WhatsApp às{' '}
                    {new Date(selectedOrder.cancelNotifiedAt).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </small>
                ) : selectedOrder.cancelMessage && whatsappLink(selectedOrder.phone) ? (
                  <a
                    href={whatsappLink(selectedOrder.phone, selectedOrder.cancelMessage)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Enviar a mensagem no WhatsApp
                  </a>
                ) : (
                  <small>O cliente não foi avisado automaticamente.</small>
                )}
              </div>
            </article>
          )}
          {ifood && (
            <article className={`pdv-detail-ifood${ifood.syncError || ifood.dispute ? ' needs-attention' : ''}`}>
              <span className="pdv-detail-icon pdv-ifood-mark" aria-hidden="true">
                iF
              </span>
              <div>
                <h2>Pedido do iFood</h2>
                <strong>Código {ifood.displayId}</strong>
                <small>
                  {ifood.orderType === 'DELIVERY'
                    ? ifood.deliveredBy === 'MERCHANT'
                      ? 'Entrega feita pela loja'
                      : 'Entregador do iFood'
                    : ifood.orderType === 'TAKEOUT'
                      ? 'Cliente retira na loja'
                      : 'Consumo no local'}
                  {ifood.pickupCode ? ` · código de retirada ${ifood.pickupCode}` : ''}
                </small>
                <small>{ifood.prepaid ? 'Pago online no iFood: nada a cobrar' : 'Cobrar na entrega ou retirada'}</small>
                {ifood.dispute && (
                  <div className="pdv-ifood-dispute" role="alert">
                    <b>
                      O cliente pediu{' '}
                      {ifood.dispute.action && /refund|reembolso/i.test(ifood.dispute.action)
                        ? 'reembolso'
                        : 'o cancelamento'}{' '}
                      pelo iFood
                    </b>
                    {ifood.dispute.message && <p>“{ifood.dispute.message}”</p>}
                    {ifood.dispute.expiresAt && (
                      <small>
                        Responda até{' '}
                        {new Date(ifood.dispute.expiresAt).toLocaleTimeString('pt-BR', {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                        {ifood.dispute.timeoutAction
                          ? ` (sem resposta, o iFood ${/accept/i.test(ifood.dispute.timeoutAction) ? 'aceita' : 'recusa'} sozinho)`
                          : ''}
                      </small>
                    )}
                    <span>
                      <button
                        type="button"
                        className="danger"
                        disabled={ifoodBusy}
                        onClick={() =>
                          void ifoodAction(
                            () => api.answerIfoodDispute(selectedOrder.storefrontOrderId!, true),
                            `Pedido #${selectedOrder.id}: solicitação do cliente aceita no iFood.`
                          )
                        }
                      >
                        Aceitar cancelamento
                      </button>
                      <button
                        type="button"
                        disabled={ifoodBusy}
                        onClick={() =>
                          void ifoodAction(
                            () => api.answerIfoodDispute(selectedOrder.storefrontOrderId!, false),
                            `Pedido #${selectedOrder.id}: solicitação do cliente recusada no iFood.`
                          )
                        }
                      >
                        Recusar
                      </button>
                    </span>
                  </div>
                )}
                {ifood.syncError && (
                  <div className="pdv-ifood-sync" role="alert">
                    <p>{ifood.syncError}</p>
                    <button
                      type="button"
                      disabled={ifoodBusy}
                      onClick={() =>
                        void ifoodAction(
                          () => api.retryIfoodSync(selectedOrder.storefrontOrderId!),
                          `Pedido #${selectedOrder.id}: sincronização com o iFood refeita.`
                        )
                      }
                    >
                      {ifoodBusy ? 'Enviando…' : 'Tentar de novo'}
                    </button>
                  </div>
                )}
                {ifood.notice && !ifood.syncError && !ifood.dispute && (
                  <small className="pdv-ifood-notice">{ifood.notice}</small>
                )}
                {ifoodError && (
                  <small className="pdv-ifood-error" role="alert">
                    {ifoodError}
                  </small>
                )}
              </div>
            </article>
          )}
          <article>
            <span className="pdv-detail-icon" aria-hidden="true">
              <Icon name="user" />
            </span>
            <div>
              <h2>Cliente</h2>
              <strong>{selectedOrder.customer}</strong>
              <a href={`tel:${selectedOrder.phone.replace(/\D/g, '')}`}>{phoneDisplay(selectedOrder.phone)}</a>
              <small>
                Já pediu {selectedOrder.customerOrders} {selectedOrder.customerOrders === 1 ? 'vez' : 'vezes'} neste
                estabelecimento
              </small>
            </div>
          </article>
          <article>
            <span className="pdv-detail-icon" aria-hidden="true">
              <Icon name="pin" />
            </span>
            <div>
              <h2>{serviceTitle}</h2>
              <p>{selectedOrder.address}</p>
              {selectedOrder.complement && <small>Complemento: {selectedOrder.complement}</small>}
              {selectedOrder.tableNumber && <small>Pedido vinculado à mesa ocupada</small>}
            </div>
          </article>
          {orderFulfillment(selectedOrder) === 'delivery' && selectedOrder.storefrontOrderId && (
            <CourierPicker order={selectedOrder} orders={orders} />
          )}
          <article>
            <span className="pdv-detail-icon" aria-hidden="true">
              <Icon name="card" />
            </span>
            <div>
              <h2>Pagamento</h2>
              <strong>{selectedOrder.payment}</strong>
              <small>
                {onlineText ? (
                  <span className={`pdv-online-status is-${onlineText.tone}`}>
                    {onlineText.long}
                    {online?.message && onlineText.tone !== 'failed' ? ` · ${online.message}` : ''}
                  </span>
                ) : selectedOrder.pixStatus === 'paid' ? (
                  'Pix recebido e confirmado'
                ) : selectedOrder.pixStatus === 'claimed' ? (
                  'O cliente avisou que pagou: confira no banco'
                ) : selectedOrder.pixStatus === 'pending' ? (
                  'Aguardando o Pix do cliente'
                ) : selectedOrder.total === 'A confirmar' ? (
                  'Valor a confirmar com o cliente'
                ) : (
                  'Pagamento registrado no pedido'
                )}
              </small>
              {selectedOrder.pixStatus &&
                selectedOrder.storefrontOrderId &&
                !cancelled &&
                online?.status !== 'paid' && (
                  <button
                    type="button"
                    className={`pdv-pix-confirm${selectedOrder.pixStatus === 'paid' ? ' is-undo' : ''}`}
                    onClick={() => onPaymentChange(selectedOrder, selectedOrder.pixStatus !== 'paid')}
                  >
                    {selectedOrder.pixStatus === 'paid' ? 'Desfazer confirmação' : 'Confirmar pagamento'}
                  </button>
                )}
            </div>
          </article>
          <article>
            <span className="pdv-detail-icon" aria-hidden="true">
              <Icon name="inbox" />
            </span>
            <div>
              <h2>Origem do pedido</h2>
              <strong>{selectedOrder.source || 'Site'}</strong>
              <small>
                {selectedOrder.ticketNumber ? `Comanda #${selectedOrder.ticketNumber} · ` : ''}Nº no sistema #
                {selectedOrder.id}
              </small>
            </div>
          </article>
          <details open>
            <summary>
              <span>Linha do tempo</span>
              <i>
                <Icon name="chevronDown" />
              </i>
            </summary>
            <ol className="pdv-timeline" aria-label="Linha do tempo do pedido">
              {timeline.map((step) => (
                <li
                  key={step.id}
                  className={`${step.done ? 'is-done' : ''}${step.current ? ' is-current' : ''}${step.id === 'cancelled' ? ' is-cancelled' : ''}`}
                >
                  <i aria-hidden="true" />
                  <span>{step.label}</span>
                  <b>{step.at ? clock(step.at) : step.done ? '—' : ''}</b>
                </li>
              ))}
            </ol>
            {took !== null && (
              <small className="pdv-timeline-took">
                {orderFulfillment(selectedOrder) === 'delivery' ? 'Do aceite à entrega' : 'Do aceite ao pronto'}: {took}{' '}
                min
              </small>
            )}
          </details>
        </aside>
        <main className="pdv-detail-content">
          <header>
            <div>
              <h2>Itens do pedido</h2>
              <span>
                {selectedOrder.items.length} {selectedOrder.items.length === 1 ? 'item' : 'itens'}
              </span>
            </div>
            <strong>{selectedOrder.total}</strong>
          </header>
          <div className="pdv-detail-items">
            {selectedOrder.items
              .map((item, posicao) => ({ item, foto: fotos?.[selectedOrder.lineItems?.[posicao]?.productId ?? ''] }))
              .filter(({ item }) => !/^Obs\.:/i.test(item))
              .map(({ item, foto }, index) => (
                <article key={`${item}-${index}`}>
                  {foto ? <img className="pdv-item-foto" src={foto} alt="" loading="lazy" /> : <span>{index + 1}</span>}
                  <div>
                    <strong>{item}</strong>
                    <small>Item confirmado</small>
                  </div>
                </article>
              ))}
          </div>
          {(selectedOrder.note || selectedOrder.items.some((item) => /^Obs\.:/i.test(item))) && (
            <section className="pdv-detail-observation">
              <strong>Observação do pedido</strong>
              <p>
                {selectedOrder.note ||
                  selectedOrder.items.find((item) => /^Obs\.:/i.test(item))?.replace(/^Obs\.:\s*/i, '')}
              </p>
            </section>
          )}
          <div className="pdv-detail-totals">
            <span>
              Subtotal <b>{money(detailSubtotal)}</b>
            </span>
            {detailFee > 0 && (
              <span>
                Taxa de entrega <b>{money(detailFee)}</b>
              </span>
            )}
            {ifood?.additionalFees ? (
              <span>
                Taxas do iFood <b>{money(ifood.additionalFees)}</b>
              </span>
            ) : null}
            {selectedOrder.discount ? (
              <span className="pdv-detail-discount">
                {ifood ? 'Desconto (cupom ou promoção do iFood)' : `Desconto · cupom ${selectedOrder.couponCode}`}{' '}
                <b>− {money(selectedOrder.discount)}</b>
              </span>
            ) : null}
            {selectedOrder.cashbackUsed ? (
              <span className="pdv-detail-discount">
                Cashback do cliente <b>− {money(selectedOrder.cashbackUsed)}</b>
              </span>
            ) : null}
            <strong>
              Total <b>{selectedOrder.total}</b>
            </strong>
          </div>
        </main>
      </div>
      {layout === 'panel' && (
        <p className="pdv-heroi-suporte">
          <span>Problemas com este pedido?</span>
          <a href="/dashboard?tela=suporte">
            <Icon name="alert" />
            Falar com o suporte
          </a>
        </p>
      )}
      {cancelOpen && (
        <CancelOrderDialog
          order={selectedOrder}
          businessName={businessName}
          onClose={() => {
            setCancelOpen(false);
            // Pedido cancelado: volta para o quadro do PDV (o detalhe de um pedido cancelado não tem mais o que fazer).
            if (cancelledNow.current) onBack();
          }}
          onCancelled={(order, notice) => {
            cancelledNow.current = true;
            onCancelled(order, notice);
          }}
        />
      )}
    </section>
  );
}
