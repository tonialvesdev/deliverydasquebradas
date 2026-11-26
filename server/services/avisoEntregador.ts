import type { Business, Courier, StorefrontOrder } from '../../src/types';
import { customerOrderNumber } from '../../src/utils/avisos';
import { whatsappNumber } from '../../src/utils/crm';
import { itemDetails } from '../../src/utils/productOptions';
import { saveOutgoing } from './orderNotices';
import { getConnectionForBusiness, sendWhatsAppText } from './whatsapp';

/**
 * Dados da entrega no WhatsApp do entregador: ao escolher o entregador de um pedido (ícone do capacete na comanda
 * ou no detalhe do pedido), ele recebe cliente, telefone, endereço com link do mapa, itens, observação e o que
 * cobrar. Sai pela conexão de WhatsApp da loja.
 */

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const PAYMENT: Record<StorefrontOrder['payment'], string> = { pix: 'Pix', card: 'Cartão', cash: 'Dinheiro' };

/** Telefone para o entregador ligar ou chamar: (21) 99999-0000. */
function phoneText(phone: string) {
  const digits = phone.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return phone;
}

/** Endereço em uma linha e o link do mapa (pelo ponto, quando o cardápio guardou; senão, pela busca do endereço). */
function addressLines(order: StorefrontOrder) {
  const address = order.address;
  const line = address
    ? `${address.street}, ${address.number} – ${address.neighborhood}, ${address.city}/${address.state}`
    : order.addressText || 'Endereço a confirmar com o cliente';
  const lines = [`📍 ${line}`];
  if (address?.complement) lines.push(`Complemento: ${address.complement}`);
  const map =
    address?.latitude !== undefined && address?.longitude !== undefined
      ? `https://www.google.com/maps/search/?api=1&query=${address.latitude},${address.longitude}`
      : address || order.addressText
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            address ? `${line}${address.cep ? `, ${address.cep}` : ''}` : order.addressText!
          )}`
        : '';
  if (map) lines.push(`🗺️ ${map}`);
  return lines;
}

/** O que o entregador faz com o dinheiro: nada (já pago), cobrar o total, e o troco. */
function paymentLines(order: StorefrontOrder) {
  if (order.paidAt) return [`✅ Já pago (${order.paymentLabel || PAYMENT[order.payment]}): não cobrar.`];
  if (order.totalPending) return ['💰 Valor a confirmar com a loja antes de sair.'];
  const lines = [`💰 Cobrar ${money(order.total)} – ${order.paymentLabel || PAYMENT[order.payment]}`];
  if (order.payment === 'cash' && order.changeFor && order.changeFor > order.total)
    lines.push(`Troco para ${money(order.changeFor)}: levar ${money(order.changeFor - order.total)}.`);
  if (order.payment === 'card') lines.push('Levar a maquininha.');
  return lines;
}

/** A mensagem que o entregador recebe. */
export function courierDeliveryMessage(order: StorefrontOrder, storeName: string, courierLink?: string) {
  const items = order.items.map((item) => {
    const details = itemDetails(item);
    return `• ${item.quantity}x ${item.name}${details ? ` (${details})` : ''}`;
  });
  return [
    `🛵 Entrega do pedido #${customerOrderNumber(order)} – ${storeName}`,
    '',
    `👤 ${order.customerName}`,
    ...(order.customerPhone.replace(/\D/g, '') ? [`📞 ${phoneText(order.customerPhone)}`] : []),
    ...addressLines(order),
    '',
    '🧾 Itens:',
    ...items,
    ...(order.note ? [`Obs.: ${order.note}`] : []),
    '',
    ...paymentLines(order),
    ...(courierLink ? ['', `Marque a entrega como feita por aqui: ${courierLink}`] : [])
  ].join('\n');
}

export type CourierNotice = { status: 'sent' } | { status: 'no-phone' | 'whatsapp-off' | 'failed'; message: string };

/** Envia os dados da entrega ao entregador. Nunca lança: devolve o que aconteceu para o PDV mostrar. */
export async function sendOrderToCourier(
  business: Business,
  order: StorefrontOrder,
  courier: Courier,
  origin: string
): Promise<CourierNotice> {
  const to = whatsappNumber(courier.phone);
  if (!to || to.length < 12 || to.length > 15)
    return {
      status: 'no-phone',
      message: `Cadastre o WhatsApp de ${courier.name} em Entregadores para ele receber a entrega.`
    };
  const connection = await getConnectionForBusiness(business.id).catch(() => null);
  if (!connection)
    return {
      status: 'whatsapp-off',
      message: 'Conecte o WhatsApp da loja (em WhatsApp, no menu) para mandar a entrega ao entregador.'
    };
  const link = courier.accessToken ? `${origin}/entregador/${courier.accessToken}` : undefined;
  const text = courierDeliveryMessage(order, business.name, link);
  try {
    await saveOutgoing(business.id, to, await sendWhatsAppText(business.id, to, text), text);
    return { status: 'sent' };
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    // Conexão oficial da Meta: texto livre só para quem falou com a loja nas últimas 24 horas.
    const outsideWindow = connection.provider !== 'web' && /131047|24|re-?engagement/i.test(reason);
    return {
      status: 'failed',
      message: outsideWindow
        ? `Não deu para mandar a entrega para ${courier.name}: pela conexão oficial do WhatsApp, ele precisa ter mandado uma mensagem para o número da loja nas últimas 24 horas. Peça um "oi" e escolha de novo.`
        : `Não deu para mandar a entrega para ${courier.name} pelo WhatsApp${reason ? ` (${reason.slice(0, 120)})` : ''}.`
    };
  }
}
