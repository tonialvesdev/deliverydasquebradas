import type { PdvOrder } from './types';
import { scheduleLabel } from '../../utils/agendamento';
import { orderFulfillment } from './orders';
import { loadPrintSettings, printHtml } from '../../utils/thermalPrint';

const printSafe = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[character]!
  );

/** Imprime a comanda térmica (direto na impressora no app desktop, se configurado). Devolve o erro, se houver. */
export function printOrderReceipt(order: PdvOrder, businessId: string, businessName: string) {
  const printerSettings = loadPrintSettings(businessId);
  const width = printerSettings.characters === 32 ? '58mm' : '80mm';
  const legacyNote = order.items.find((item) => /^obs\.:/i.test(item))?.replace(/^obs\.:\s*/i, '');
  const note = order.note || legacyNote || '';
  const items = order.items.filter((item) => !/^obs\.:/i.test(item));
  const service =
    orderFulfillment(order) === 'delivery'
      ? 'ENTREGA'
      : order.tableNumber
        ? `MESA ${order.tableNumber}`
        : 'RETIRADA NO BALCÃO';
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Pedido ${order.id}</title><style>@page{size:${width} auto;margin:3mm}*{box-sizing:border-box}body{margin:0;width:${width};background:#fff;color:#000;font:11px/1.25 "Courier New",monospace}.center{text-align:center}.rule{overflow:hidden;white-space:nowrap}.title{font-size:16px;font-weight:900}.section{margin:9px 0}.section h2{margin:0 0 5px;font-size:13px}.item{margin:4px 0}.note{padding:7px;border:1px dashed #000;font-weight:800;white-space:pre-wrap}.total{display:flex;justify-content:space-between;font-weight:900}</style></head><body><div class="rule">-----------------------------------------------</div><div class="center">${printSafe(service)}</div><div class="center">${printSafe(businessName)}</div><div class="rule">-----------------------------------------------</div><div class="title center">Pedido ${order.id}</div>${order.ifood ? `<div class="center">IFOOD ${printSafe(order.ifood.displayId)}${order.ifood.pickupCode ? ` · RETIRADA ${printSafe(order.ifood.pickupCode)}` : ''}</div>` : ''}${order.scheduledFor ? `<div class="note center">AGENDADO: ${printSafe(scheduleLabel(order.scheduledFor).toUpperCase())}</div>` : ''}<div class="rule">-----------------------------------------------</div><section class="section"><h2>Itens</h2>${items.map((item) => `<div class="item">${printSafe(item)}</div>`).join('')}</section><div class="rule">-----------------------------------------------</div><section class="section"><h2>Cliente</h2><div>Nome: ${printSafe(order.customer)}</div><div>Telefone: ${printSafe(order.phone)}</div>${orderFulfillment(order) === 'delivery' ? `<div>Endereço: ${printSafe(order.address)}</div>${order.complement ? `<div>Complemento: ${printSafe(order.complement)}</div>` : ''}` : ''}</section>${note ? `<div class="rule">-----------------------------------------------</div><section class="section"><h2>Observação do pedido</h2><div class="note">${printSafe(note)}</div></section>` : ''}<div class="rule">-----------------------------------------------</div><section class="section">${order.courierName ? `<div>Entregador: ${printSafe(order.courierName)}</div>` : ''}${order.discount ? `<div>Desconto (cupom ${printSafe(order.couponCode ?? '')}): -${printSafe(order.discount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))}</div>` : ''}${order.cashbackUsed ? `<div>Cashback: -${printSafe(order.cashbackUsed.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))}</div>` : ''}<div>Pagamento: ${printSafe(order.payment)}</div><div class="total"><span>Total:</span><span>${printSafe(order.total)}</span></div></section></body></html>`;
  return printHtml(html, printerSettings, `maispedido-order-${order.id}`);
}
