import type { PdvOrder } from './types';
import { scheduleLabel } from '../../utils/agendamento';
import { orderFulfillment } from './orders';
import { loadPrintSettings, printHtml } from '../../utils/thermalPrint';

const printSafe = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[character]!
  );

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** O documento da comanda. Tudo o que vem do pedido passa por `printSafe`: nome e observação são escritos pelo cliente. */
export function receiptHtml(
  order: PdvOrder,
  businessName: string,
  options: { characters?: number; reprint?: boolean } = {}
) {
  const width = options.characters === 32 ? '58mm' : '80mm';
  const legacyNote = order.items.find((item) => /^obs\.:/i.test(item))?.replace(/^obs\.:\s*/i, '');
  const note = order.note || legacyNote || '';
  const items = order.items.filter((item) => !/^obs\.:/i.test(item));
  const delivery = orderFulfillment(order) === 'delivery';
  const service = delivery ? 'ENTREGA' : order.tableNumber ? `MESA ${order.tableNumber}` : 'RETIRADA NO BALCÃO';
  const rule = '<div class="rule">-----------------------------------------------</div>';
  const when = order.createdAt
    ? new Date(order.createdAt).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'America/Sao_Paulo'
      })
    : order.time;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Pedido ${order.id}</title><style>@page{size:${width} auto;margin:3mm}*{box-sizing:border-box}body{margin:0;width:${width};background:#fff;color:#000;font:11px/1.25 "Courier New",monospace}.center{text-align:center}.rule{overflow:hidden;white-space:nowrap}.title{font-size:16px;font-weight:900}.section{margin:9px 0}.section h2{margin:0 0 5px;font-size:13px}.item{margin:4px 0}.note{padding:7px;border:1px dashed #000;font-weight:800;white-space:pre-wrap}.total{display:flex;justify-content:space-between;font-weight:900}</style></head><body>${options.reprint ? '<div class="note center">REIMPRESSÃO</div>' : ''}${rule}<div class="center">${printSafe(service)}</div><div class="center">${printSafe(businessName)}</div>${rule}<div class="title center">Pedido ${order.id}</div><div class="center">${printSafe(when)}${order.source ? ` · ${printSafe(order.source)}` : ''}</div>${order.ifood ? `<div class="center">IFOOD ${printSafe(order.ifood.displayId)}${order.ifood.pickupCode ? ` · RETIRADA ${printSafe(order.ifood.pickupCode)}` : ''}</div>` : ''}${order.scheduledFor ? `<div class="note center">AGENDADO: ${printSafe(scheduleLabel(order.scheduledFor).toUpperCase())}</div>` : ''}${rule}<section class="section"><h2>Itens</h2>${items.map((item) => `<div class="item">${printSafe(item)}</div>`).join('')}</section>${rule}<section class="section"><h2>Cliente</h2><div>Nome: ${printSafe(order.customer)}</div><div>Telefone: ${printSafe(order.phone)}</div>${delivery ? `<div>Endereço: ${printSafe(order.address)}</div>${order.complement ? `<div>Complemento: ${printSafe(order.complement)}</div>` : ''}` : ''}</section>${note ? `${rule}<section class="section"><h2>Observação do pedido</h2><div class="note">${printSafe(note)}</div></section>` : ''}${rule}<section class="section">${order.courierName ? `<div>Entregador: ${printSafe(order.courierName)}</div>` : ''}${order.subtotal !== undefined ? `<div>Subtotal: ${printSafe(brl(order.subtotal))}</div>` : ''}${delivery && order.deliveryFee !== undefined ? `<div>Taxa de entrega: ${printSafe(brl(order.deliveryFee))}</div>` : ''}${order.discount ? `<div>Desconto (cupom ${printSafe(order.couponCode ?? '')}): -${printSafe(brl(order.discount))}</div>` : ''}${order.cashbackUsed ? `<div>Cashback: -${printSafe(brl(order.cashbackUsed))}</div>` : ''}<div>Pagamento: ${printSafe(order.payment)}${order.paidAt ? ' (PAGO)' : ''}</div><div class="total"><span>Total:</span><span>${printSafe(order.total)}</span></div></section></body></html>`;
}

/**
 * Imprime a comanda térmica (direto na impressora no app desktop, se configurado). Devolve o erro, se houver.
 * `direct`: a comanda automática sai sem janela, mesmo com "imprimir direto" desligado para o botão.
 */
export function printOrderReceipt(
  order: PdvOrder,
  businessId: string,
  businessName: string,
  options: { direct?: boolean; reprint?: boolean } = {}
) {
  const printerSettings = loadPrintSettings(businessId);
  const html = receiptHtml(order, businessName, {
    characters: printerSettings.characters,
    reprint: options.reprint ?? Boolean(order.printedAt)
  });
  return printHtml(
    html,
    options.direct ? { ...printerSettings, directPrint: true } : printerSettings,
    `maispedido-order-${order.id}`
  );
}
