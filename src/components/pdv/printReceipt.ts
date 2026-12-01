import type { PdvOrder } from './types';
import { scheduleLabel } from '../../utils/agendamento';
import { orderFulfillment } from './orders';
import {
  reportPrinterStatus,
  ensureDesktopPrinter,
  printHtml,
  receiptLogo,
  receiptWidthDots,
  type DirectPrintSettings
} from '../../utils/thermalPrint';

const printSafe = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[character]!
  );

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Só imagem embutida (data URL) entra na comanda: nada de endereço externo. */
const safeLogo = (logo?: string) =>
  logo && /^data:image\/(png|jpe?g|webp);base64,[a-z0-9+/=]+$/i.test(logo) ? logo : '';

export type ReceiptOptions = {
  /** Largura útil em pontos da impressora: 576 (bobina 80 mm) ou 384 (bobina 58 mm). */
  widthDots?: number;
  reprint?: boolean;
  /** Logo da loja (data URL), no topo da comanda. */
  logo?: string;
  /** Letra maior para quem lê de longe. */
  largeText?: boolean;
  /**
   * "image": a página tem exatamente a largura em pontos (o app desenha e manda como imagem para a porta).
   * "driver": a mesma página reduzida para caber na bobina pela impressora do Windows.
   */
  target?: 'image' | 'driver';
  /** Via de setor (Cozinha, Bar…): só os itens, sem valores e sem cobrança. */
  sector?: string;
};

type PaymentBlock =
  | { kind: 'paid'; title: string; detail: string }
  | { kind: 'charge'; method: string; rows: [string, string][]; highlight?: [string, string]; footer?: string };

/** O que a equipe faz na hora da entrega: cobrar (e quanto de troco levar) ou não cobrar nada. */
export function paymentBlock(order: PdvOrder, totalValue: number | null): PaymentBlock {
  const label = order.payment || '';
  const method =
    order.paymentMethod ?? (/pix/i.test(label) ? 'pix' : /cart|crédito|débito|maquin/i.test(label) ? 'card' : 'cash');
  const online = order.onlinePayment;
  const paid = Boolean(order.paidAt) || online?.status === 'paid';
  if (paid) {
    const how = order.ifood
      ? 'IFOOD'
      : method === 'pix'
        ? 'PIX'
        : method === 'card'
          ? online?.kind === 'point'
            ? 'CARTÃO (MAQUININHA)'
            : 'CARTÃO'
          : 'DINHEIRO';
    const when = order.paidAt || online?.paidAt;
    const time = when
      ? new Date(when).toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'America/Sao_Paulo'
        })
      : '';
    return {
      kind: 'paid',
      title: `PAGO${method === 'pix' || online || order.ifood ? ' ONLINE' : ''} · ${how}`,
      detail: time ? `Pagamento confirmado às ${time}` : 'Pagamento confirmado'
    };
  }
  const amount = totalValue === null ? order.total : brl(totalValue);
  // Lançado no PDV sem a forma de pagamento: a equipe combina com o cliente (não é "Pix").
  if (/a confirmar/i.test(label))
    return {
      kind: 'charge',
      method: 'A CONFIRMAR',
      rows: [['Valor a cobrar', amount]],
      footer: 'COMBINAR A FORMA DE PAGAMENTO'
    };
  if (method === 'card') {
    const delivery = orderFulfillment(order) === 'delivery';
    return {
      kind: 'charge',
      method: 'CARTÃO',
      rows: [['Valor a cobrar', amount]],
      footer: delivery ? 'LEVAR A MAQUININHA' : 'COBRAR NA MAQUININHA'
    };
  }
  if (method === 'pix')
    return {
      kind: 'charge',
      method: 'PIX',
      rows: [['Valor a cobrar', amount]],
      footer: 'CONFERIR O PIX ANTES DE ENTREGAR'
    };
  const changeFor = order.changeFor;
  if (changeFor && totalValue !== null && changeFor > totalValue)
    return {
      kind: 'charge',
      method: 'DINHEIRO',
      rows: [
        ['Valor a cobrar', amount],
        ['Cliente paga com', brl(changeFor)]
      ],
      highlight: ['LEVAR DE TROCO', brl(Math.round((changeFor - totalValue) * 100) / 100)]
    };
  return {
    kind: 'charge',
    method: 'DINHEIRO',
    rows: [['Valor a cobrar', amount]],
    footer: changeFor ? undefined : 'Sem troco'
  };
}

const parseMoney = (text: string) => {
  const digits = text.replace(/[^\d,]/g, '').replace(',', '.');
  return digits ? Number(digits) : NaN;
};

const STYLE = (widthDots: number, scale: number, driver: boolean) => {
  const px = (value: number) => `${Math.round(value * scale)}px`;
  // Pontos da impressora (203 dpi) para a página do Windows (96 dpi): a mesma comanda em milímetros.
  const zoom = driver
    ? `html{zoom:${(96 / 203).toFixed(4)}}@page{size:${widthDots === 384 ? 58 : 80}mm auto;margin:0}`
    : '';
  return `${zoom}*{box-sizing:border-box;margin:0;padding:0}html,body{background:#fff;color:#000}body{width:${widthDots}px;padding:2px 6px 8px;font:${px(22)}/1.25 Arial,Helvetica,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.c{text-align:center}.b{font-weight:700}.logo{display:block;margin:0 auto 4px;max-width:60%;max-height:${px(100)};object-fit:contain;filter:grayscale(1) contrast(1.25)}
.store{font-size:${px(26)};font-weight:700}.band{margin:6px 0 4px;padding:3px 8px;background:#000;color:#fff;text-align:center;font-weight:700;font-size:${px(34)};line-height:1.2}
.number{font-size:${px(46)};font-weight:700;line-height:1.15}.meta{font-size:${px(20)}}.rule{height:3px;background:#000;margin:7px 0}
.item{margin:0 0 5px}.row{display:flex;justify-content:space-between;gap:10px}.row>span:last-child{white-space:nowrap;text-align:right}
.item .row{font-weight:700;font-size:${px(24)}}.sub{padding-left:${px(22)};font-size:${px(21)}}.sub.b{font-weight:700}
.label{font-weight:700;font-size:${px(22)}}.name{font-size:${px(24)}}.addr{font-weight:700;font-size:${px(24)}}.small{font-size:${px(21)}}
.total{font-size:${px(31)};font-weight:700;margin-top:2px}.box{border:5px solid #000;padding:10px 14px;margin:6px 0}
.box .method{text-align:center;font-weight:700;font-size:${px(24)}}.box .hl{font-size:${px(30)};font-weight:700}.box .foot{text-align:center;font-weight:700;font-size:${px(28)};margin-top:2px}
.paid .t1{text-align:center;font-weight:700;font-size:${px(34)};line-height:1.2}.paid .t2{text-align:center;font-weight:700;font-size:${px(30)};line-height:1.2}.paid .t3{text-align:center;font-size:${px(20)}}
.note{border:3px dashed #000;padding:8px 10px;font-weight:700;font-size:${px(23)};white-space:pre-wrap}.outline{border:3px solid #000;padding:4px;text-align:center;font-weight:700;font-size:${px(24)};margin:6px 0}`;
};

/**
 * O documento da comanda. Tudo o que vem do pedido passa por `printSafe`: nome e observação são escritos pelo cliente.
 * O mesmo modelo serve para a prévia, para a impressora do Windows e para a impressão direta na porta (como imagem).
 */
export function receiptHtml(order: PdvOrder, businessName: string, options: ReceiptOptions = {}) {
  const widthDots = options.widthDots === 384 ? 384 : 576;
  const scale = (widthDots === 384 ? 0.86 : 1) * (options.largeText ? 1.16 : 1);
  const legacyNote = order.items.find((item) => /^obs\.:/i.test(item))?.replace(/^obs\.:\s*/i, '');
  const note = order.note || legacyNote || '';
  const delivery = orderFulfillment(order) === 'delivery';
  const service = delivery ? 'ENTREGA' : order.tableNumber ? `MESA ${order.tableNumber}` : 'RETIRADA NO BALCÃO';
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
  const row = (left: string, right: string, className = '') =>
    `<div class="row ${className}"><span>${printSafe(left)}</span><span>${printSafe(right)}</span></div>`;

  const items = order.lineItems?.length
    ? order.lineItems
        .map((item) => {
          const extras = (item.options ?? []).map((option) => {
            const count = option.quantity && option.quantity > 1 ? `${option.quantity}x ` : '';
            const price = option.price ? ` (+${brl(option.price * (option.quantity ?? 1))})` : '';
            return `<div class="sub">+ ${printSafe(`${count}${option.name}${price}`)}</div>`;
          });
          return `<div class="item">${row(`${item.quantity}x ${item.name}`, brl(item.total))}${extras.join('')}${item.note ? `<div class="sub b">OBS: ${printSafe(item.note)}</div>` : ''}</div>`;
        })
        .join('')
    : order.items
        .filter((item) => !/^obs\.:/i.test(item))
        .map((item) => `<div class="item"><div class="row"><span>${printSafe(item)}</span></div></div>`)
        .join('');

  const address = order.deliveryAddress;
  const customer = [
    `<div class="label">${order.tableNumber && !delivery ? 'MESA / CLIENTE' : 'CLIENTE'}</div>`,
    `<div class="name">${printSafe(order.customer)}</div>`,
    order.phone ? `<div class="small">Tel.: ${printSafe(order.phone)}</div>` : '',
    order.customerOrders > 0
      ? `<div class="small"><b>${order.customerOrders === 1 ? '1º pedido na loja (cliente novo)' : `${order.customerOrders}º pedido na loja`}</b></div>`
      : '',
    delivery
      ? address
        ? `<div class="addr">${printSafe(`${address.street}, ${address.number} – ${address.neighborhood}`)}</div>${address.complement ? `<div class="small">Compl.: ${printSafe(address.complement)}</div>` : ''}<div class="small">${printSafe(`${address.city}/${address.state}${address.cep ? ` · CEP ${address.cep}` : ''}`)}</div>`
        : `<div class="addr">${printSafe(order.address)}</div>${order.complement ? `<div class="small">Compl.: ${printSafe(order.complement)}</div>` : ''}`
      : ''
  ].join('');

  const totalValue = order.totalPending
    ? null
    : Number.isFinite(parseMoney(order.total))
      ? parseMoney(order.total)
      : null;
  const totals = [
    order.subtotal !== undefined ? row('Subtotal', brl(order.subtotal)) : '',
    delivery && order.deliveryFee ? row('Taxa de entrega', brl(order.deliveryFee)) : '',
    order.discount
      ? row(`Desconto${order.couponCode ? ` (cupom ${order.couponCode})` : ''}`, `- ${brl(order.discount)}`)
      : '',
    order.cashbackUsed ? row('Cashback', `- ${brl(order.cashbackUsed)}`) : '',
    row('TOTAL', order.totalPending ? 'A confirmar' : order.total, 'total'),
    order.courierName ? `<div class="small">Entregador: ${printSafe(order.courierName)}</div>` : ''
  ].join('');

  const payment = paymentBlock(order, totalValue);
  const paymentHtml =
    payment.kind === 'paid'
      ? `<div class="box paid"><div class="t1">${printSafe(payment.title)}</div><div class="t2">NÃO COBRAR DO CLIENTE</div><div class="t3">${printSafe(payment.detail)}</div></div>`
      : `<div class="band">COBRAR DO CLIENTE</div><div class="box"><div class="method">Pagamento: ${printSafe(payment.method)}</div>${payment.rows.map(([left, right]) => row(left, right)).join('')}${payment.highlight ? row(payment.highlight[0], payment.highlight[1], 'hl') : ''}${payment.footer ? `<div class="foot">${printSafe(payment.footer)}</div>` : ''}</div>`;

  const logo = safeLogo(options.logo);
  if (options.sector) {
    const sectorBody = [
      options.reprint ? '<div class="outline">REIMPRESSÃO</div>' : '',
      `<div class="band">${printSafe(options.sector.toUpperCase())}</div>`,
      `<div class="c number">PEDIDO #${order.ticketNumber ?? order.id}</div>`,
      `<div class="c meta">${printSafe(service)} · ${printSafe(when)}</div>`,
      order.scheduledFor
        ? `<div class="outline">AGENDADO: ${printSafe(scheduleLabel(order.scheduledFor).toUpperCase())}</div>`
        : '',
      '<div class="rule"></div>',
      items,
      '<div class="rule"></div>',
      `<div class="name">${printSafe(order.customer)}</div>`,
      note
        ? `<div class="label" style="margin-top:8px">OBSERVAÇÃO DO PEDIDO</div><div class="note">${printSafe(note)}</div>`
        : ''
    ].join('');
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>Pedido ${order.id}</title><style>${STYLE(widthDots, scale, options.target === 'driver')}</style></head><body>${sectorBody}</body></html>`;
  }

  const body = [
    logo ? `<img class="logo" src="${logo}" alt="">` : '',
    `<div class="c store">${printSafe(businessName)}</div>`,
    options.reprint ? '<div class="outline">REIMPRESSÃO</div>' : '',
    `<div class="band">${printSafe(service)}</div>`,
    `<div class="c number">PEDIDO #${order.ticketNumber ?? order.id}</div>`,
    // Numeração do dia: o número do sistema fica pequeno, para achar o pedido.
    order.ticketNumber ? `<div class="c meta">Nº no sistema: ${order.id}</div>` : '',
    `<div class="c meta">${printSafe(when)}${order.source ? ` · ${printSafe(order.source === 'Site' ? 'Cardápio digital' : order.source)}` : ''}</div>`,
    order.ifood
      ? `<div class="c meta b">IFOOD ${printSafe(order.ifood.displayId)}${order.ifood.pickupCode ? ` · RETIRADA ${printSafe(order.ifood.pickupCode)}` : ''}</div>`
      : '',
    order.scheduledFor
      ? `<div class="outline">AGENDADO: ${printSafe(scheduleLabel(order.scheduledFor).toUpperCase())}</div>`
      : '',
    '<div class="rule"></div>',
    items,
    '<div class="rule"></div>',
    customer,
    note
      ? `<div class="label" style="margin-top:8px">OBSERVAÇÃO DO PEDIDO</div><div class="note">${printSafe(note)}</div>`
      : '',
    '<div class="rule"></div>',
    totals,
    paymentHtml
  ].join('');

  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>Pedido ${order.id}</title><style>${STYLE(widthDots, scale, options.target === 'driver')}</style></head><body>${body}</body></html>`;
}

/** A comanda pronta para a forma de impressão deste computador (impressora do Windows ou direto na porta). */
export function receiptFor(
  order: PdvOrder,
  businessName: string,
  settings: DirectPrintSettings,
  extra: { reprint?: boolean; logo?: string; sector?: string }
) {
  return receiptHtml(order, businessName, {
    widthDots: receiptWidthDots(settings),
    largeText: settings.largeText,
    reprint: extra.reprint,
    logo: extra.logo,
    sector: extra.sector,
    target: settings.connection === 'port' && settings.port ? 'image' : 'driver'
  });
}

/**
 * Imprime a comanda térmica (direto na impressora no app desktop, se configurado). Devolve o erro, se houver.
 * `direct`: a comanda automática sai sem janela, mesmo com "imprimir direto" desligado para o botão.
 */
export async function printOrderReceipt(
  order: PdvOrder,
  businessId: string,
  businessName: string,
  options: { direct?: boolean; reprint?: boolean; sector?: string } = {}
) {
  // No app: sem impressora escolhida, procura a térmica ligada antes de imprimir.
  const printerSettings = await ensureDesktopPrinter(businessId);
  void reportPrinterStatus(businessId, printerSettings);
  const html = receiptFor(order, businessName, printerSettings, {
    reprint: options.reprint ?? Boolean(order.printedAt),
    logo: await receiptLogo(businessId),
    sector: options.sector
  });
  return printHtml(
    html,
    options.direct ? { ...printerSettings, directPrint: true } : printerSettings,
    `deliverydq-order-${order.id}`,
    businessId
  );
}
