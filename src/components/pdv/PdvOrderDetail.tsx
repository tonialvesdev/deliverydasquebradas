import { useState } from 'react';
import { money, orderFulfillment, STAGES } from './orders';
import { printOrderReceipt } from './printReceipt';
import type { OrderStage, PdvOrder, PrepTimes } from './types';
import { Icon } from '../Icon';
import { CourierPicker } from './CourierPicker';
import { CancelOrderDialog } from './CancelOrderDialog';
import type { StorefrontOrder } from '../../types';
import { cancelReasonLabel } from '../../utils/cancelamento';
import { scheduleLabel } from '../../utils/agendamento';
import { whatsappLink } from '../../utils/crm';
import { canChargeOnPoint, onlinePaymentText, PointChargeButton, RefundPaymentButton, usePaymentGatewayStatus } from './OnlinePayment';

type Props = {
  order: PdvOrder;
  prepTimes: PrepTimes;
  businessId: string;
  businessName: string;
  onBack: () => void;
  onEdit: (order: PdvOrder) => void;
  onAdvance: (id: number, stage: OrderStage) => void;
  onCancelled: (order: StorefrontOrder, notice: string) => void;
  onReopen: (order: PdvOrder) => void;
  onPaymentChange: (order: PdvOrder, paid: boolean) => void;
  /** Aviso no topo do PDV (maquininha, estorno). */
  onNotice?: (notice: string) => void;
};

/** Detalhe de um pedido: cliente, entrega, pagamento, itens e as ações da etapa. */
export function PdvOrderDetail({ order: selectedOrder, prepTimes, businessId, businessName, onBack, onEdit, onAdvance, onCancelled, onReopen, onPaymentChange, onNotice }: Props) {
    const [cancelOpen, setCancelOpen] = useState(false);
    const gateway = usePaymentGatewayStatus();
    const online = selectedOrder.onlinePayment;
    const onlineText = online ? onlinePaymentText(online) : null;
    const cancelled = Boolean(selectedOrder.cancelled);
    const stage = STAGES.find((item) => item.id === selectedOrder.stage)!;
    const isPickup = orderFulfillment(selectedOrder) === 'pickup';
    const serviceTitle = selectedOrder.tableNumber ? `Mesa ${selectedOrder.tableNumber}` : isPickup ? 'Retirada' : 'Entrega';
    const detailSubtotal = selectedOrder.subtotal ?? 0;
    const detailFee = selectedOrder.deliveryFee ?? 0;
    const stageMessage = cancelled ? `Pedido cancelado · ${cancelReasonLabel(selectedOrder.cancelReason)}` : selectedOrder.scheduledFor && selectedOrder.stage === 'waiting' ? `Agendado para ${scheduleLabel(selectedOrder.scheduledFor)}` : selectedOrder.stage === 'waiting' ? 'Aguardando aceite do pedido' : selectedOrder.stage === 'preparing' ? `Prepare em até ${selectedOrder.tableNumber || isPickup ? prepTimes.counterMax : prepTimes.deliveryMax} min` : selectedOrder.stage === 'delivery' ? 'Pedido saiu para entrega' : 'Pedido concluído';
    return <section className="pdv-panel pdv-order-detail">
      <header className="pdv-detail-topbar">
        <div className="pdv-detail-identity"><button type="button" className="pdv-back" onClick={() => onBack()} aria-label="Voltar ao painel">‹</button><div><span>Pedido</span><strong>#{selectedOrder.id}</strong></div><b className={cancelled ? 'stage-cancelled' : `stage-${selectedOrder.stage}`}>{cancelled ? 'Cancelado' : stage.shortLabel}</b></div>
        <div className="pdv-detail-actions"><time>{selectedOrder.time}</time><button type="button" onClick={() => void printOrderReceipt(selectedOrder, businessId, businessName).then((problem) => { if (problem) window.alert(problem); })} aria-label="Imprimir comanda térmica">Imprimir</button>{selectedOrder.offline ? <span className="pdv-offline-note">Aguardando conexão para enviar ao servidor. Depois disso dá para editar, cancelar e mudar a etapa.</span> : cancelled ? <button type="button" onClick={() => onReopen(selectedOrder)}>Reabrir pedido</button> : <><button type="button" className="danger" onClick={() => setCancelOpen(true)}>Cancelar</button><button type="button" onClick={() => onEdit(selectedOrder)}>Editar</button>{stage.action && <button type="button" className="primary" onClick={() => { onAdvance(selectedOrder.id, selectedOrder.stage); onBack(); }}>{stage.action} <span>›</span></button>}</>}</div>
      </header>
      <div className={`pdv-detail-deadline ${cancelled ? 'stage-cancelled' : `stage-${selectedOrder.stage}`}`}><i aria-hidden="true" />{stageMessage}</div>
      <div className="pdv-detail-workspace">
        <aside className="pdv-detail-sidebar">
          {cancelled && <article className="pdv-detail-cancel"><span className="pdv-detail-icon" aria-hidden="true"><Icon name="chat" /></span><div><h2>Cancelamento</h2><strong>{cancelReasonLabel(selectedOrder.cancelReason)}</strong>{selectedOrder.cancelMessage && <p>“{selectedOrder.cancelMessage}”</p>}{selectedOrder.cancelNotifiedAt ? <small>Cliente avisado no WhatsApp às {new Date(selectedOrder.cancelNotifiedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</small> : selectedOrder.cancelMessage && whatsappLink(selectedOrder.phone) ? <a href={whatsappLink(selectedOrder.phone, selectedOrder.cancelMessage)} target="_blank" rel="noreferrer">Enviar a mensagem no WhatsApp</a> : <small>O cliente não foi avisado automaticamente.</small>}{online?.status === 'paid' && <small className="pdv-refund-hint">Este pedido foi pago online: estorne para devolver o valor ao cliente.</small>}<RefundPaymentButton order={selectedOrder} onDone={(notice) => onNotice?.(notice)} /></div></article>}
          <article><span className="pdv-detail-icon" aria-hidden="true"><Icon name="user" /></span><div><h2>Cliente</h2><strong>{selectedOrder.customer}</strong><a href={`tel:${selectedOrder.phone.replace(/\D/g, '')}`}>{selectedOrder.phone}</a><small>Já pediu {selectedOrder.customerOrders} {selectedOrder.customerOrders === 1 ? 'vez' : 'vezes'} neste estabelecimento</small></div></article>
          <article><span className="pdv-detail-icon" aria-hidden="true"><Icon name="pin" /></span><div><h2>{serviceTitle}</h2><p>{selectedOrder.address}</p>{selectedOrder.complement && <small>Complemento: {selectedOrder.complement}</small>}{selectedOrder.tableNumber && <small>Pedido vinculado à mesa ocupada</small>}</div></article>
          {orderFulfillment(selectedOrder) === 'delivery' && selectedOrder.storefrontOrderId && <CourierPicker order={selectedOrder} />}
          <article><span className="pdv-detail-icon" aria-hidden="true"><Icon name="card" /></span><div><h2>Pagamento</h2><strong>{selectedOrder.payment}</strong><small>{onlineText ? <span className={`pdv-online-status is-${onlineText.tone}`}>{onlineText.long}{online?.message && onlineText.tone !== 'failed' ? ` · ${online.message}` : ''}</span> : selectedOrder.pixStatus === 'paid' ? 'Pix recebido e confirmado' : selectedOrder.pixStatus === 'claimed' ? 'O cliente avisou que pagou: confira no banco' : selectedOrder.pixStatus === 'pending' ? 'Aguardando o Pix do cliente' : selectedOrder.total === 'A confirmar' ? 'Valor a confirmar com o cliente' : 'Pagamento registrado no pedido'}</small>{gateway?.pointReady && canChargeOnPoint(selectedOrder) && <PointChargeButton order={selectedOrder} terminalName={gateway.terminalName} onDone={(notice) => onNotice?.(notice)} />}{selectedOrder.pixStatus && selectedOrder.storefrontOrderId && !cancelled && online?.status !== 'paid' && <button type="button" className={`pdv-pix-confirm${selectedOrder.pixStatus === 'paid' ? ' is-undo' : ''}`} onClick={() => onPaymentChange(selectedOrder, selectedOrder.pixStatus !== 'paid')}>{selectedOrder.pixStatus === 'paid' ? 'Desfazer confirmação' : 'Confirmar pagamento'}</button>}</div></article>
          <article><span className="pdv-detail-icon" aria-hidden="true"><Icon name="inbox" /></span><div><h2>Origem do pedido</h2><strong>{selectedOrder.source || 'Site'}</strong><small>ID #{selectedOrder.id}</small></div></article>
          <details><summary><span>Histórico</span><i><Icon name="chevronDown" /></i></summary><div><p><b>{selectedOrder.time}</b> Pedido recebido</p><p><b>Agora</b> {stage.label}</p></div></details>
        </aside>
        <main className="pdv-detail-content">
          <header><div><h2>Itens do pedido</h2><span>{selectedOrder.items.length} {selectedOrder.items.length === 1 ? 'item' : 'itens'}</span></div><strong>{selectedOrder.total}</strong></header>
          <div className="pdv-detail-items">{selectedOrder.items.filter((item) => !/^Obs\.:/i.test(item)).map((item, index) => <article key={`${item}-${index}`}><span>{index + 1}</span><div><strong>{item}</strong><small>Item confirmado</small></div></article>)}</div>
          {(selectedOrder.note || selectedOrder.items.some((item) => /^Obs\.:/i.test(item))) && <section className="pdv-detail-observation"><strong>Observação do pedido</strong><p>{selectedOrder.note || selectedOrder.items.find((item) => /^Obs\.:/i.test(item))?.replace(/^Obs\.:\s*/i, '')}</p></section>}
          <div className="pdv-detail-totals"><span>Subtotal <b>{money(detailSubtotal)}</b></span>{detailFee > 0 && <span>Taxa de entrega <b>{money(detailFee)}</b></span>}{selectedOrder.discount ? <span className="pdv-detail-discount">Desconto · cupom {selectedOrder.couponCode} <b>− {money(selectedOrder.discount)}</b></span> : null}{selectedOrder.cashbackUsed ? <span className="pdv-detail-discount">Cashback do cliente <b>− {money(selectedOrder.cashbackUsed)}</b></span> : null}<strong>Total <b>{selectedOrder.total}</b></strong></div>
        </main>
      </div>
      {cancelOpen && <CancelOrderDialog order={selectedOrder} businessName={businessName} onClose={() => setCancelOpen(false)} onCancelled={onCancelled} />}
    </section>;
}
