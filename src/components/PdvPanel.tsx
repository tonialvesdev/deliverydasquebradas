import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { api } from '../services/api/client';
import { loadMenuCatalog, menuCatalogStorageKey, menuProductSymbol, menuProductTone, saveMenuCatalog, type MenuCatalogProduct } from '../services/menuCatalog';
import type { StorefrontCustomerAddress, StorefrontOrder, WhatsAppMessage } from '../types';
import { notifyOrderReceived } from './OrderNotificationMonitor';

type OrderStage = 'waiting' | 'preparing' | 'delivery' | 'finished';
type PdvView = 'board' | 'new-order' | 'order-detail';

type PdvOrder = {
  id: number;
  customer: string;
  customerOrders: number;
  phone: string;
  address: string;
  items: string[];
  total: string;
  payment: string;
  time: string;
  stage: OrderStage;
  tableNumber?: number;
  source?: 'PDV' | 'WhatsApp' | 'Site';
  subtotal?: number;
  deliveryFee?: number;
  fulfillment?: 'delivery' | 'pickup' | 'table';
  preparingStartedAt?: number;
  prepDeadlineAt?: number;
  complement?: string;
  note?: string;
  storefrontOrderId?: string;
  deliveryAddress?: StorefrontCustomerAddress;
};

type PrepTimes = { counterMin: number; counterMax: number; deliveryMin: number; deliveryMax: number };

type DraftExtraItem = { id: string; name: string; price: number };
type PdvDraft = {
  cart: Record<string, number>;
  extraItems: DraftExtraItem[];
  customer: string;
  phone: string;
  address: string;
  addressNumber: string;
  cep: string;
  neighborhood: string;
  city: string;
  state: string;
  complement: string;
  fulfillment: 'delivery' | 'pickup' | 'table';
  selectedTable: number | null;
  payment: string;
  note: string;
  deliveryFee: number | null;
  deliveryFeedback: string;
  savedAt: string;
};

const STAGES: { id: OrderStage; label: string; shortLabel: string; action?: string }[] = [
  { id: 'waiting', label: 'Aceitar pedido', shortLabel: 'Novos', action: 'Aceitar pedido' },
  { id: 'preparing', label: 'Pedido em preparo', shortLabel: 'Em preparo', action: 'Saiu para entrega' },
  { id: 'delivery', label: 'Pedido em entrega', shortLabel: 'Em entrega', action: 'Finalizar pedido' },
  { id: 'finished', label: 'Pedido finalizado', shortLabel: 'Finalizados' }
];

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const storageKey = (businessId: string, name: string) => `maispedido_pdv_${businessId}_${name}`;
const draftKey = (businessId: string) => storageKey(businessId, 'current_draft');
const comparable = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
const numericMoney = (value: string) => Number(value.replace(/[^\d,]/g, '').replace(',', '.')) || 0;

function CategoryIcon({ category }: { category: string }) {
  const normalized = comparable(category);
  const icon = normalized === 'todos' ? 'all'
    : /pizza/.test(normalized) ? 'pizza'
      : /combo/.test(normalized) ? 'combo'
        : /bebida|refrigerante|suco|drink/.test(normalized) ? 'drink'
          : /sobremesa|doce|acai|sorvete/.test(normalized) ? 'dessert'
            : /hamburg|lanche|sanduiche/.test(normalized) ? 'burger'
              : /frango|prato|marmita|refeicao/.test(normalized) ? 'meal'
                : 'tag';

  return <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    {icon === 'all' && <><rect x="5" y="5" width="8" height="8" rx="2" /><rect x="19" y="5" width="8" height="8" rx="2" /><rect x="5" y="19" width="8" height="8" rx="2" /><rect x="19" y="19" width="8" height="8" rx="2" /></>}
    {icon === 'pizza' && <><path d="M16 4a12 12 0 0 1 11.3 8L7.1 25.5A12 12 0 0 1 16 4Z" /><path d="M9.8 21.6a21 21 0 0 0 14.8-9.9" /><circle cx="16.5" cy="11.5" r="1.5" /><circle cx="13.2" cy="17" r="1.5" /></>}
    {icon === 'combo' && <><path d="M5 11h14l-1.3 15H6.3L5 11Z" /><path d="M8 11V8.5A3.5 3.5 0 0 1 11.5 5h1A3.5 3.5 0 0 1 16 8.5V11" /><path d="M22 13h5l-1 13h-5l-1-13h2Zm0 0 2-6h4" /></>}
    {icon === 'drink' && <><path d="M8 10h15l-1.5 17h-12L8 10Z" /><path d="m17 10 2-6h6" /><path d="M10 15h12" /></>}
    {icon === 'dessert' && <><path d="M5 24h22" /><path d="M7 24 10 12h14l3 12H7Z" /><path d="M10 17h15" /><path d="M12 12c0-3 2-5 4-5 1.5 0 2.5.7 3 2" /><circle cx="20.5" cy="7" r="2" /></>}
    {icon === 'burger' && <><path d="M6 14c.8-5 4.2-8 10-8s9.2 3 10 8H6Z" /><path d="M5 17h22" /><path d="m7 20 3 3 4-3 4 3 4-3 3 3" /><path d="M6 26h20" /></>}
    {icon === 'meal' && <><path d="M5 22h22" /><path d="M8 22a8 8 0 0 1 16 0" /><path d="M16 10V7" /><path d="M13 7h6" /><path d="M4 26h24" /></>}
    {icon === 'tag' && <><path d="m5 17 12-12h9v9L14 26 5 17Z" /><circle cx="21.5" cy="9.5" r="1.5" /></>}
  </svg>;
}

function orderFulfillment(order: PdvOrder): 'delivery' | 'pickup' | 'table' {
  if (order.fulfillment) return order.fulfillment;
  if (order.tableNumber) return 'table';
  return /retirada|balc[aã]o/i.test(order.address) ? 'pickup' : 'delivery';
}

function preparationMinutes(order: PdvOrder, prepTimes: PrepTimes) {
  return orderFulfillment(order) === 'delivery' ? prepTimes.deliveryMax : prepTimes.counterMax;
}

function countdownText(deadline: number, now: number) {
  const totalSeconds = Math.max(0, Math.ceil(Math.abs(deadline - now) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

const printSafe = (value: string) => value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[character]!);

function printOrderReceipt(order: PdvOrder, businessId: string, businessName: string) {
  const printerSettings = storedValue<{ characters?: number }>(`maispedido_thermal_printer_${businessId}`, {});
  const width = printerSettings.characters === 32 ? '58mm' : '80mm';
  const legacyNote = order.items.find((item) => /^obs\.:/i.test(item))?.replace(/^obs\.:\s*/i, '');
  const note = order.note || legacyNote || '';
  const items = order.items.filter((item) => !/^obs\.:/i.test(item));
  const service = orderFulfillment(order) === 'delivery' ? 'ENTREGA' : order.tableNumber ? `MESA ${order.tableNumber}` : 'RETIRADA NO BALCÃO';
  const popup = window.open('', `maispedido-order-${order.id}`, 'width=480,height=720');
  if (!popup) return;
  popup.document.write(`<!doctype html><html><head><title>Pedido ${order.id}</title><style>@page{size:${width} auto;margin:3mm}*{box-sizing:border-box}body{margin:0;width:${width};background:#fff;color:#000;font:11px/1.25 "Courier New",monospace}.center{text-align:center}.rule{overflow:hidden;white-space:nowrap}.title{font-size:16px;font-weight:900}.section{margin:9px 0}.section h2{margin:0 0 5px;font-size:13px}.item{margin:4px 0}.note{padding:7px;border:1px dashed #000;font-weight:800;white-space:pre-wrap}.total{display:flex;justify-content:space-between;font-weight:900}</style></head><body><div class="rule">-----------------------------------------------</div><div class="center">${printSafe(service)}</div><div class="center">${printSafe(businessName)}</div><div class="rule">-----------------------------------------------</div><div class="title center">Pedido ${order.id}</div><div class="rule">-----------------------------------------------</div><section class="section"><h2>Itens</h2>${items.map((item) => `<div class="item">${printSafe(item)}</div>`).join('')}</section><div class="rule">-----------------------------------------------</div><section class="section"><h2>Cliente</h2><div>Nome: ${printSafe(order.customer)}</div><div>Telefone: ${printSafe(order.phone)}</div>${orderFulfillment(order) === 'delivery' ? `<div>Endereço: ${printSafe(order.address)}</div>${order.complement ? `<div>Complemento: ${printSafe(order.complement)}</div>` : ''}` : ''}</section>${note ? `<div class="rule">-----------------------------------------------</div><section class="section"><h2>Observação do pedido</h2><div class="note">${printSafe(note)}</div></section>` : ''}<div class="rule">-----------------------------------------------</div><section class="section"><div>Pagamento: ${printSafe(order.payment)}</div><div class="total"><span>Total:</span><span>${printSafe(order.total)}</span></div></section><script>onload=()=>{print();onafterprint=()=>close()}<\/script></body></html>`);
  popup.document.close();
}

function PreparationTimer({ order, prepTimes, now }: { order: PdvOrder; prepTimes: PrepTimes; now: number }) {
  const fulfillment = orderFulfillment(order);
  const isDelivery = fulfillment === 'delivery';
  const deadline = order.prepDeadlineAt ?? now + preparationMinutes(order, prepTimes) * 60_000;
  const overdue = deadline <= now;
  const serviceLabel = isDelivery ? 'Delivery' : fulfillment === 'table' ? 'Balcão · Mesa' : 'Balcão';
  return <div className={`pdv-preparation-timer ${isDelivery ? 'is-delivery' : 'is-counter'}${overdue ? ' is-overdue' : ''}`} role="timer" aria-live="off"><span><i aria-hidden="true" />{serviceLabel}</span><strong>{overdue ? 'Atrasado ' : ''}{countdownText(deadline, now)}</strong></div>;
}

function matchesOrderSearch(order: PdvOrder, query: string) {
  const raw = query.trim();
  if (!raw) return true;
  const normalized = comparable(raw);
  const orderNumber = normalized.replace(/^pedido\s*/, '').replace(/^#/, '').trim();
  const phoneDigits = raw.replace(/\D/g, '');
  return comparable(order.customer).includes(normalized)
    || (orderNumber.length > 0 && String(order.id).includes(orderNumber))
    || (phoneDigits.length > 0 && order.phone.replace(/\D/g, '').includes(phoneDigits));
}

function storedValue<T>(key: string, fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function looksLikeWhatsAppOrder(text: string) {
  const normalized = text.toLocaleLowerCase('pt-BR');
  const directOrder = /\b(pedido|pedir|fechar o pedido)\b/.test(normalized);
  const buyingIntent = /\b(quero|vou querer|gostaria de|manda|envia)\b/.test(normalized);
  const menuItem = /\b(pizza|combo|calabresa|marguerita|portuguesa|frango|refrigerante|suco|bebida)\b/.test(normalized);
  return directOrder || (buyingIntent && menuItem);
}

function whatsappOrder(message: WhatsAppMessage, id: number, stage: OrderStage, prepTimes: PrepTimes): PdvOrder {
  const lines = message.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const totalMatch = message.text.match(/R\$\s*(\d+(?:[.,]\d{1,2})?)/i);
  const total = totalMatch ? Number(totalMatch[1].replace('.', '').replace(',', '.')) : 0;
  const payment = /\bpix\b/i.test(message.text) ? 'Pix' : /\bdinheiro\b/i.test(message.text) ? 'Dinheiro' : /cart[aã]o/i.test(message.text) ? 'Cartão' : 'Pagamento a confirmar';
  const pickup = /retirada|retirar|balc[aã]o/i.test(message.text);
  const addressLine = lines.find((line) => /endere[cç]o|entrega|rua|avenida|\bav\./i.test(line));
  const itemLines = lines.filter((line) => !/^(pedido|total|pagamento|endere[cç]o|entrega|retirada)\s*:/i.test(line));
  const acceptedAt = stage === 'preparing' ? Date.now() : undefined;
  return {
    id,
    customer: message.contactName || `Cliente WhatsApp ${message.from.slice(-4)}`,
    customerOrders: 1,
    phone: message.from,
    address: pickup ? 'Retirada no balcão' : addressLine || 'Confirmar endereço pelo WhatsApp',
    items: itemLines.length ? itemLines.slice(0, 4) : [message.text],
    total: total ? money(total) : 'A confirmar',
    payment,
    time: new Date(message.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    stage,
    source: 'WhatsApp',
    subtotal: total,
    deliveryFee: 0,
    fulfillment: pickup ? 'pickup' : 'delivery',
    preparingStartedAt: acceptedAt,
    prepDeadlineAt: acceptedAt ? acceptedAt + (pickup ? prepTimes.counterMax : prepTimes.deliveryMax) * 60_000 : undefined
  };
}

function storefrontOrder(order: StorefrontOrder, prepTimes: PrepTimes): PdvOrder {
  const address = order.fulfillment === 'pickup' ? 'Retirada no balcão' : order.address
    ? `${order.address.street}, ${order.address.number} · ${order.address.neighborhood} · ${order.address.city}/${order.address.state}`
    : 'Endereço não informado';
  const payment = order.payment === 'pix' ? 'Pix' : order.payment === 'card' ? 'Cartão na entrega' : order.changeFor ? `Dinheiro · troco para ${money(order.changeFor)}` : 'Dinheiro';
  const acceptedAt = order.status === 'preparing' ? new Date(order.updatedAt || order.createdAt).getTime() : undefined;
  const prepDuration = order.fulfillment === 'delivery' ? prepTimes.deliveryMax : prepTimes.counterMax;
  return {
    id: order.orderNumber, storefrontOrderId: order.id, customer: order.customerName, customerOrders: 1, phone: order.customerPhone, address,
    complement: order.address?.complement || undefined, items: order.items.map((item) => `${item.quantity}x ${item.name}`), total: money(order.total), payment,
    time: new Date(order.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), stage: order.status === 'cancelled' ? 'finished' : order.status,
    source: 'Site', subtotal: order.subtotal, deliveryFee: order.deliveryFee, fulfillment: order.fulfillment, note: order.note, deliveryAddress: order.address,
    preparingStartedAt: acceptedAt, prepDeadlineAt: acceptedAt ? acceptedAt + prepDuration * 60_000 : undefined
  };
}

const INITIAL_ORDERS: PdvOrder[] = [
  { id: 1048, customer: 'Mariana Costa', customerOrders: 23, phone: '(11) 99652-7980', address: 'R. Guilherme Malaquias Júnior, 35 · Casa', items: ['1 Pizza Toscana grande', '1 Refrigerante 2 L'], total: 'R$ 86,90', payment: 'Pix', time: '19:42', stage: 'waiting' },
  { id: 1047, customer: 'Felipe Souza', customerOrders: 8, phone: '(11) 98741-2356', address: 'Av. das Palmeiras, 218 · Apto. 42', items: ['1 Pizza calabresa média'], total: 'R$ 49,90', payment: 'Cartão na entrega', time: '19:38', stage: 'waiting' },
  { id: 1046, customer: 'Ana Beatriz', customerOrders: 15, phone: '(11) 97438-6102', address: 'R. Padre Bento, 91 · Bloco B', items: ['1 Pizza portuguesa grande', '1 Pizza chocolate pequena'], total: 'R$ 112,00', payment: 'Cartão online', time: '19:29', stage: 'preparing' },
  { id: 1045, customer: 'Carlos Lima', customerOrders: 31, phone: '(11) 96520-4431', address: 'Al. dos Ipês, 440 · Casa 2', items: ['2 Pizzas marguerita médias'], total: 'R$ 94,80', payment: 'Dinheiro', time: '19:17', stage: 'preparing' },
  { id: 1044, customer: 'Juliana Alves', customerOrders: 12, phone: '(11) 99107-8264', address: 'R. Santa Cecília, 630 · Apto. 18', items: ['1 Combo família Toscana'], total: 'R$ 129,90', payment: 'Pix', time: '19:05', stage: 'delivery' },
  { id: 1043, customer: 'Rafael Nunes', customerOrders: 6, phone: '(11) 98246-5073', address: 'Av. Central, 1520 · Portaria 3', items: ['1 Pizza frango com catupiry'], total: 'R$ 64,90', payment: 'Cartão online', time: '18:48', stage: 'finished' }
];

export function PdvPanel({ businessId, businessName }: { businessId: string; businessName: string }) {
  const [orders, setOrders] = useState<PdvOrder[]>(() => storedValue(storageKey(businessId, 'orders'), INITIAL_ORDERS));
  const [catalogProducts, setCatalogProducts] = useState<MenuCatalogProduct[]>(() => loadMenuCatalog(businessId));
  const [view, setView] = useState<PdvView>('board');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [activeStage, setActiveStage] = useState<OrderStage>('waiting');
  const [orderSearch, setOrderSearch] = useState('');
  const [isAnimating, setIsAnimating] = useState(false);
  const [activeCategory, setActiveCategory] = useState('Todos');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [extraItems, setExtraItems] = useState<DraftExtraItem[]>([]);
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null);
  const [customer, setCustomer] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [addressNumber, setAddressNumber] = useState('');
  const [cep, setCep] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [complement, setComplement] = useState('');
  const [fulfillment, setFulfillment] = useState<'delivery' | 'pickup' | 'table'>('delivery');
  const [selectedTable, setSelectedTable] = useState<number | null>(null);
  const [tableCount, setTableCount] = useState(() => storedValue(storageKey(businessId, 'table_count'), 10));
  const [payment, setPayment] = useState('Pix');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [storefrontSlug, setStorefrontSlug] = useState('');
  const [deliveryFee, setDeliveryFee] = useState<number | null>(null);
  const [deliveryQuoteLoading, setDeliveryQuoteLoading] = useState(false);
  const [deliveryFeedback, setDeliveryFeedback] = useState('');
  const [cepLoading, setCepLoading] = useState(false);
  const [hasSavedDraft, setHasSavedDraft] = useState(() => Boolean(window.localStorage.getItem(draftKey(businessId))));
  const [draftPrompt, setDraftPrompt] = useState<PdvDraft | null>(() => storedValue<PdvDraft | null>(draftKey(businessId), null));
  const [autoAccept, setAutoAccept] = useState(() => storedValue(storageKey(businessId, 'auto_accept'), true));
  const [isEditingPrepTime, setIsEditingPrepTime] = useState(false);
  const [prepTimes, setPrepTimes] = useState<PrepTimes>(() => storedValue(storageKey(businessId, 'prep_times'), { counterMin: 20, counterMax: 40, deliveryMin: 30, deliveryMax: 90 }));
  const [prepTimeDraft, setPrepTimeDraft] = useState(prepTimes);
  const [prepTimeError, setPrepTimeError] = useState('');
  const [syncNotice, setSyncNotice] = useState('Pedidos atualizados');
  const [clockNow, setClockNow] = useState(Date.now());

  const refreshCatalog = useCallback(() => {
    setCatalogProducts(loadMenuCatalog(businessId));
    setActiveCategory('Todos');
  }, [businessId]);

  useEffect(() => {
    const syncCatalog = (event: StorageEvent) => {
      if (event.key === menuCatalogStorageKey(businessId)) refreshCatalog();
    };
    window.addEventListener('storage', syncCatalog);
    return () => window.removeEventListener('storage', syncCatalog);
  }, [businessId, refreshCatalog]);

  useEffect(() => {
    let active = true;
    const localProducts = loadMenuCatalog(businessId);
    api.storefrontAdmin().then(async ({ products, settings }) => {
      if (!active) return;
      setStorefrontSlug(settings.slug);
      if (products.length) {
        setCatalogProducts(products);
        saveMenuCatalog(businessId, products);
        return;
      }
      // O PDV podia exibir seu catálogo local enquanto o cardápio público
      // permanecia vazio. Na primeira abertura, publica os mesmos itens para
      // que computador e celular passem a usar uma única fonte de dados.
      const published = await api.saveStorefrontCatalog(localProducts);
      if (!active) return;
      setCatalogProducts(published);
      saveMenuCatalog(businessId, published);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [businessId]);

  useEffect(() => {
    window.localStorage.setItem(storageKey(businessId, 'orders'), JSON.stringify(orders));
  }, [businessId, orders]);

  useEffect(() => {
    window.localStorage.setItem(storageKey(businessId, 'auto_accept'), JSON.stringify(autoAccept));
  }, [autoAccept, businessId]);

  useEffect(() => {
    if (!storefrontSlug) return;
    void api.saveStorefrontSettings({ autoAcceptOrders: autoAccept }).catch(() => {
      setSyncNotice('Não foi possível sincronizar o aceite automático com o cardápio digital.');
    });
  }, [autoAccept, storefrontSlug]);

  useEffect(() => {
    window.localStorage.setItem(storageKey(businessId, 'table_count'), JSON.stringify(tableCount));
  }, [businessId, tableCount]);

  useEffect(() => {
    window.localStorage.setItem(storageKey(businessId, 'prep_times'), JSON.stringify(prepTimes));
  }, [businessId, prepTimes]);

  useEffect(() => {
    if (view !== 'new-order' || editingOrderId !== null) return;
    const meaningful = Object.keys(cart).length > 0 || extraItems.length > 0 || Boolean(customer.trim() || phone.trim() || address.trim() || cep.trim() || note.trim() || complement.trim() || selectedTable);
    if (!meaningful) {
      window.localStorage.removeItem(draftKey(businessId));
      setHasSavedDraft(false);
      return;
    }
    const draft: PdvDraft = {
      cart, extraItems, customer, phone, address, addressNumber, cep, neighborhood, city, state, complement,
      fulfillment, selectedTable, payment, note, deliveryFee, deliveryFeedback, savedAt: new Date().toISOString()
    };
    try {
      window.localStorage.setItem(draftKey(businessId), JSON.stringify(draft));
      setHasSavedDraft(true);
    } catch {
      setFormError('Não foi possível salvar este rascunho neste computador.');
    }
  }, [address, addressNumber, businessId, cart, cep, city, complement, customer, deliveryFee, deliveryFeedback, editingOrderId, extraItems, fulfillment, neighborhood, note, payment, phone, selectedTable, state, view]);

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const acceptedAt = Date.now();
    setOrders((current) => {
      let changed = false;
      const next = current.map((order) => {
        if (order.stage !== 'preparing' || order.prepDeadlineAt) return order;
        changed = true;
        const duration = preparationMinutes(order, prepTimes);
        return { ...order, fulfillment: orderFulfillment(order), preparingStartedAt: acceptedAt, prepDeadlineAt: acceptedAt + duration * 60_000 };
      });
      return changed ? next : current;
    });
  }, [businessId, prepTimes.counterMax, prepTimes.deliveryMax]);

  useEffect(() => {
    let active = true;
    let firstSync = true;
    const seenKey = storageKey(businessId, 'whatsapp_seen');

    const syncWhatsAppOrders = async () => {
      try {
        const messages = await api.whatsappMessages();
        if (!active) return;
        const seen = new Set(storedValue<string[]>(seenKey, []));
        const now = Date.now();
        const candidates = messages.filter((message) => message.direction === 'incoming' && !seen.has(message.id) && looksLikeWhatsAppOrder(message.text));
        const recentCandidates = firstSync && seen.size === 0
          ? candidates.filter((message) => now - new Date(message.createdAt).getTime() <= 15 * 60_000)
          : candidates;

        messages.forEach((message) => seen.add(message.id));
        window.localStorage.setItem(seenKey, JSON.stringify([...seen].slice(-500)));
        firstSync = false;
        if (!recentCandidates.length) return;

        setOrders((current) => {
          let nextId = Math.max(1000, ...current.map((order) => order.id)) + 1;
          const stage: OrderStage = autoAccept ? 'preparing' : 'waiting';
          const incoming = recentCandidates.map((message) => whatsappOrder(message, nextId++, stage, prepTimes));
          return [...incoming.reverse(), ...current];
        });
        const count = recentCandidates.length;
        setSyncNotice(autoAccept
          ? `${count} pedido${count > 1 ? 's' : ''} do WhatsApp aceito${count > 1 ? 's' : ''} automaticamente`
          : `${count} pedido${count > 1 ? 's' : ''} do WhatsApp aguardando aceite`);
        setActiveStage(autoAccept ? 'preparing' : 'waiting');
      } catch {
        // O WhatsApp pode não estar configurado; o PDV continua funcionando normalmente.
      }
    };

    void syncWhatsAppOrders();
    const timer = window.setInterval(syncWhatsAppOrders, 10_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [autoAccept, businessId, prepTimes]);

  useEffect(() => {
    let active = true;
    let initialized = false;
    const syncStorefrontOrders = async () => {
      try {
        const remote = await api.storefrontOrders();
        if (!active) return;
        const waitingToAccept = autoAccept ? remote.filter((order) => order.status === 'waiting') : [];
        const normalizedRemote = waitingToAccept.length
          ? remote.map((order) => order.status === 'waiting' ? { ...order, status: 'preparing' as const, updatedAt: new Date().toISOString() } : order)
          : remote;
        if (waitingToAccept.length) {
          await Promise.allSettled(waitingToAccept.map((order) => api.updateStorefrontOrder(order.id, 'preparing')));
          if (!active) return;
        }
        let added = 0;
        setOrders((current) => {
          const remoteById = new Map(normalizedRemote.map((order) => [order.id, order]));
          const existingIds = new Set(current.map((order) => order.storefrontOrderId).filter(Boolean));
          const updated = current.map((order) => order.storefrontOrderId && remoteById.has(order.storefrontOrderId) ? { ...order, ...storefrontOrder(remoteById.get(order.storefrontOrderId)!, prepTimes) } : order);
          const incoming = normalizedRemote.filter((order) => !existingIds.has(order.id)).map((order) => storefrontOrder(order, prepTimes));
          added = incoming.length;
          return [...incoming, ...updated];
        });
        if (waitingToAccept.length) {
          const count = waitingToAccept.length;
          setSyncNotice(`${count} pedido${count > 1 ? 's' : ''} do cardápio digital aceito${count > 1 ? 's' : ''} automaticamente`);
          setActiveStage('preparing');
        } else if (added && initialized) {
          setSyncNotice(`${added} novo${added > 1 ? 's' : ''} pedido${added > 1 ? 's' : ''} do cardápio digital`);
          setActiveStage('waiting');
        }
        initialized = true;
      } catch {
        // O PDV local continua disponível quando a sincronização pública falha.
      }
    };
    void syncStorefrontOrders();
    const timer = window.setInterval(syncStorefrontOrders, 8_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [autoAccept, businessId, prepTimes]);

  const boardOrders = useMemo(() => orders.filter((order) => matchesOrderSearch(order, orderSearch)), [orderSearch, orders]);
  const totals = useMemo(() => Object.fromEntries(STAGES.map((stage) => [stage.id, boardOrders.filter((order) => order.stage === stage.id).length])) as Record<OrderStage, number>, [boardOrders]);
  const availableProducts = useMemo(() => catalogProducts.filter((product) => product.available), [catalogProducts]);
  const categories = useMemo(() => ['Todos', ...Array.from(new Set(availableProducts.map((product) => product.category)))], [availableProducts]);
  const filteredProducts = useMemo(() => availableProducts.filter((product) => {
    const inCategory = activeCategory === 'Todos' || product.category === activeCategory;
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return inCategory && (!term || `${product.name} ${product.description}`.toLocaleLowerCase('pt-BR').includes(term));
  }), [activeCategory, availableProducts, search]);
  const cartItems = catalogProducts.filter((product) => cart[product.id]).map((product) => ({ ...product, quantity: cart[product.id] }));
  const subtotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0) + extraItems.reduce((sum, item) => sum + item.price, 0);
  const hasDraftItems = cartItems.length > 0 || extraItems.length > 0;
  const draftItemCount = cartItems.reduce((sum, item) => sum + item.quantity, 0) + extraItems.length;
  const appliedDeliveryFee = fulfillment === 'delivery' ? deliveryFee ?? 0 : 0;
  const orderTotal = subtotal + appliedDeliveryFee;
  const deliveryAddressComplete = cep.replace(/\D/g, '').length === 8
    && Boolean(address.trim() && addressNumber.trim() && city.trim() && state.trim().length === 2);
  const occupiedTables = useMemo(() => {
    const occupied = new Map<number, PdvOrder>();
    orders.filter((order) => order.tableNumber && order.stage !== 'finished').forEach((order) => {
      if (!occupied.has(order.tableNumber!)) occupied.set(order.tableNumber!, order);
    });
    return occupied;
  }, [orders]);
  const tables = Array.from({ length: tableCount }, (_, index) => index + 1);
  const selectedOrder = selectedOrderId ? orders.find((order) => order.id === selectedOrderId) : undefined;

  const updateOrderSearch = (value: string) => {
    setOrderSearch(value);
    if (!value.trim()) return;
    const firstMatch = orders.find((order) => matchesOrderSearch(order, value));
    if (firstMatch) setActiveStage(firstMatch.stage);
  };

  const changeQuantity = (id: string, delta: number) => {
    setDeliveryFee(null);
    setDeliveryFeedback('');
    setCart((current) => {
      const quantity = (current[id] ?? 0) + delta;
      const next = { ...current };
      if (quantity <= 0) delete next[id]; else next[id] = quantity;
      return next;
    });
  };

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
    setPrepTimes(prepTimeDraft);
    setPrepTimeError('');
    setIsEditingPrepTime(false);
  };

  const invalidateDeliveryQuote = () => {
    setDeliveryFee(null);
    setDeliveryFeedback('');
    setFormError('');
  };

  const searchDeliveryCep = async () => {
    const normalizedCep = cep.replace(/\D/g, '');
    if (normalizedCep.length !== 8) return setFormError('Informe um CEP com 8 números.');
    setCepLoading(true);
    setFormError('');
    invalidateDeliveryQuote();
    try {
      const response = await fetch(`https://brasilapi.com.br/api/cep/v2/${normalizedCep}`);
      if (!response.ok) throw new Error('CEP não encontrado.');
      const result = await response.json() as { cep: string; street?: string; neighborhood?: string; city?: string; state?: string };
      setCep(result.cep || normalizedCep);
      setAddress(result.street || '');
      setNeighborhood(result.neighborhood || '');
      setCity(result.city || '');
      setState(result.state || '');
      setDeliveryFeedback('CEP localizado. Informe o número e calcule a entrega.');
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Não foi possível consultar o CEP.');
    } finally {
      setCepLoading(false);
    }
  };

  const calculatePdvDelivery = async () => {
    if (!hasDraftItems) return setFormError('Adicione pelo menos um item antes de calcular a entrega.');
    if (!deliveryAddressComplete) return setFormError('Informe CEP, rua, número, cidade e UF.');
    if (!storefrontSlug) return setFormError('O cardápio digital ainda não foi carregado.');
    setDeliveryQuoteLoading(true);
    setFormError('');
    setDeliveryFeedback('');
    try {
      const deliveryAddress: StorefrontCustomerAddress = {
        cep: cep.replace(/\D/g, ''), street: address.trim(), number: addressNumber.trim(), complement: complement.trim(),
        neighborhood: neighborhood.trim(), city: city.trim(), state: state.trim().toUpperCase()
      };
      const quote = await api.storefrontQuote(storefrontSlug, { fulfillment: 'delivery', subtotal, address: deliveryAddress });
      setDeliveryFee(quote.fee);
      setDeliveryFeedback(`Sua taxa de entrega fica em ${money(quote.fee)}`);
    } catch (error) {
      setDeliveryFee(null);
      setFormError(error instanceof Error ? error.message : 'Não foi possível calcular a entrega.');
    } finally {
      setDeliveryQuoteLoading(false);
    }
  };

  const resetOrder = () => {
    setCart({}); setCustomer(''); setPhone(''); setAddress(''); setAddressNumber(''); setCep(''); setNeighborhood(''); setCity(''); setState(''); setComplement(''); setNote('');
    setDeliveryFee(null); setDeliveryFeedback(''); setDeliveryQuoteLoading(false); setCepLoading(false);
    setExtraItems([]); setFormError(''); setActiveCategory('Todos'); setSearch(''); setSelectedTable(null);
  };

  const clearSavedDraft = () => {
    window.localStorage.removeItem(draftKey(businessId));
    setHasSavedDraft(false);
    setDraftPrompt(null);
  };

  const openNewOrder = () => {
    refreshCatalog();
    setEditingOrderId(null);
    const saved = storedValue<PdvDraft | null>(draftKey(businessId), null);
    if (saved) {
      setDraftPrompt(saved);
      return;
    }
    resetOrder();
    setView('new-order');
  };

  const continueDraft = () => {
    if (!draftPrompt) return;
    setCart(draftPrompt.cart ?? {});
    setExtraItems(draftPrompt.extraItems ?? []);
    setCustomer(draftPrompt.customer ?? '');
    setPhone(draftPrompt.phone ?? '');
    setAddress(draftPrompt.address ?? '');
    setAddressNumber(draftPrompt.addressNumber ?? '');
    setCep(draftPrompt.cep ?? '');
    setNeighborhood(draftPrompt.neighborhood ?? '');
    setCity(draftPrompt.city ?? '');
    setState(draftPrompt.state ?? '');
    setComplement(draftPrompt.complement ?? '');
    setFulfillment(draftPrompt.fulfillment ?? 'delivery');
    setSelectedTable(draftPrompt.selectedTable ?? null);
    setPayment(draftPrompt.payment ?? 'Pix');
    setNote(draftPrompt.note ?? '');
    setDeliveryFee(draftPrompt.deliveryFee ?? null);
    setDeliveryFeedback(draftPrompt.deliveryFeedback ?? '');
    setFormError('');
    setDraftPrompt(null);
    setView('new-order');
  };

  const startFreshOrder = () => {
    clearSavedDraft();
    resetOrder();
    setEditingOrderId(null);
    setView('new-order');
  };

  const openOrderEditor = (order: PdvOrder) => {
    const nextCart: Record<string, number> = {};
    const unmatched: string[] = [];
    let recognizedValue = 0;
    let orderNote = '';

    order.items.forEach((item) => {
      if (/^obs\.:/i.test(item)) { orderNote = item.replace(/^obs\.:\s*/i, ''); return; }
      const normalizedItem = comparable(item);
      const product = catalogProducts.find((candidate) => normalizedItem.includes(comparable(candidate.name)));
      const quantity = Math.max(1, Number(item.match(/^\s*(\d+)/)?.[1] || 1));
      if (product) {
        nextCart[product.id] = (nextCart[product.id] || 0) + quantity;
        recognizedValue += product.price * quantity;
      } else {
        unmatched.push(item);
      }
    });

    const originalSubtotal = order.subtotal ?? Math.max(0, numericMoney(order.total) - (order.deliveryFee ?? 0));
    const unmatchedValue = Math.max(0, originalSubtotal - recognizedValue);
    setExtraItems(unmatched.map((name, index) => ({ id: `existing-${order.id}-${index}`, name, price: unmatched.length ? unmatchedValue / unmatched.length : 0 })));
    setCart(nextCart);
    setCustomer(order.customer);
    setPhone(order.phone === 'Telefone não informado' ? '' : order.phone);
    setPayment(order.payment);
    setNote(order.note ?? orderNote);
    setComplement(order.complement ?? '');
    setDeliveryFee(orderFulfillment(order) === 'delivery' ? order.deliveryFee ?? null : null);
    setDeliveryFeedback(orderFulfillment(order) === 'delivery' && order.deliveryFee !== undefined ? `Sua taxa de entrega fica em ${money(order.deliveryFee)}` : '');
    setEditingOrderId(order.id);
    setFormError('');
    setActiveCategory('Todos');
    setSearch('');
    if (order.tableNumber) {
      setFulfillment('table');
      setSelectedTable(order.tableNumber);
      setTableCount((current) => Math.max(current, order.tableNumber!));
      setAddress('');
      setAddressNumber(''); setCep(''); setNeighborhood(''); setCity(''); setState('');
    } else if (/retirada/i.test(order.address)) {
      setFulfillment('pickup');
      setSelectedTable(null);
      setAddress('');
      setAddressNumber(''); setCep(''); setNeighborhood(''); setCity(''); setState('');
    } else {
      setFulfillment('delivery');
      setSelectedTable(null);
      setAddress(order.deliveryAddress?.street ?? order.address);
      setAddressNumber(order.deliveryAddress?.number ?? '');
      setCep(order.deliveryAddress?.cep ?? '');
      setNeighborhood(order.deliveryAddress?.neighborhood ?? '');
      setCity(order.deliveryAddress?.city ?? '');
      setState(order.deliveryAddress?.state ?? '');
    }
    setView('new-order');
  };

  const closeOrderBuilder = () => {
    const wasEditing = editingOrderId !== null;
    if (wasEditing) resetOrder();
    setEditingOrderId(null);
    setView(wasEditing ? 'order-detail' : 'board');
  };

  const createOrder = () => {
    if (!hasDraftItems) return setFormError('Adicione pelo menos um item ao pedido.');
    if (!customer.trim()) return setFormError('Informe o nome do cliente.');
    if (fulfillment === 'delivery' && !deliveryAddressComplete) return setFormError('Informe CEP, rua, número, cidade e UF.');
    if (fulfillment === 'delivery' && deliveryFee === null) return setFormError('Calcule a taxa de entrega antes de gerar o pedido.');
    if (fulfillment === 'table' && !selectedTable) return setFormError('Escolha uma mesa disponível.');
    const tableOccupant = selectedTable ? occupiedTables.get(selectedTable) : undefined;
    if (fulfillment === 'table' && tableOccupant && tableOccupant.id !== editingOrderId) return setFormError('Esta mesa acabou de ser ocupada. Escolha outra.');
    const now = new Date();
    const nextId = Math.max(...orders.map((order) => order.id)) + 1;
    const currentOrder = editingOrderId ? orders.find((order) => order.id === editingOrderId) : undefined;
    const savedStage = currentOrder?.stage ?? (autoAccept ? 'preparing' : 'waiting');
    const acceptedAt = currentOrder?.preparingStartedAt ?? (savedStage === 'preparing' ? now.getTime() : undefined);
    const prepDuration = fulfillment === 'delivery' ? prepTimes.deliveryMax : prepTimes.counterMax;
    const savedOrder: PdvOrder = {
      ...(currentOrder || {} as PdvOrder),
      id: currentOrder?.id ?? nextId,
      customer: customer.trim(), customerOrders: currentOrder?.customerOrders ?? 1, phone: phone.trim() || 'Telefone não informado',
      address: fulfillment === 'delivery' ? `${address.trim()}, ${addressNumber.trim()}${neighborhood.trim() ? ` · ${neighborhood.trim()}` : ''} · ${city.trim()}/${state.trim().toUpperCase()}` : fulfillment === 'table' ? `Mesa ${selectedTable}` : 'Retirada no balcão',
      items: [...cartItems.map((item) => `${item.quantity} ${item.name}`), ...extraItems.map((item) => item.name)],
      total: money(orderTotal), payment,
      time: currentOrder?.time ?? now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      stage: savedStage,
      tableNumber: fulfillment === 'table' ? selectedTable! : undefined,
      source: currentOrder?.source ?? 'PDV',
      subtotal,
      deliveryFee: appliedDeliveryFee,
      fulfillment,
      preparingStartedAt: acceptedAt,
      prepDeadlineAt: acceptedAt ? acceptedAt + prepDuration * 60_000 : undefined
      ,complement: fulfillment === 'delivery' ? complement.trim() : undefined
      ,deliveryAddress: fulfillment === 'delivery' ? { cep: cep.replace(/\D/g, ''), street: address.trim(), number: addressNumber.trim(), complement: complement.trim(), neighborhood: neighborhood.trim(), city: city.trim(), state: state.trim().toUpperCase() } : undefined
      ,note: note.trim() || undefined
    };
    if (currentOrder) {
      setOrders((current) => current.map((order) => order.id === currentOrder.id ? savedOrder : order));
      setSyncNotice(`Pedido #${currentOrder.id} atualizado`);
      setSelectedOrderId(currentOrder.id);
      clearSavedDraft();
      resetOrder(); setEditingOrderId(null); setActiveStage(currentOrder.stage); setView('board');
      window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
      return;
    }
    notifyOrderReceived({
      id: savedOrder.id,
      customer: savedOrder.customer,
      summary: `${draftItemCount} ${draftItemCount === 1 ? 'item' : 'itens'}`,
      total: savedOrder.total,
      origin: 'pdv'
    });
    setOrders((current) => [savedOrder, ...current]);
    setSyncNotice(autoAccept ? `Pedido #${nextId} aceito automaticamente` : 'Pedidos atualizados');
    clearSavedDraft();
    resetOrder(); setEditingOrderId(null); setActiveStage(autoAccept ? 'preparing' : 'waiting'); setView('board');
  };

  const advanceOrder = (id: number, stage: OrderStage) => {
    if (isAnimating) return;
    const stageIndex = STAGES.findIndex((item) => item.id === stage);
    const nextStage = STAGES[stageIndex + 1]?.id;
    if (!nextStage) return;
    const storefrontId = orders.find((order) => order.id === id)?.storefrontOrderId;
    if (storefrontId) void api.updateStorefrontOrder(storefrontId, nextStage).catch((error) => setSyncNotice(error instanceof Error ? error.message : 'Não foi possível atualizar o pedido online.'));
    const moveOrderToTop = (current: PdvOrder[]) => {
      const movingOrder = current.find((order) => order.id === id);
      if (!movingOrder) return current;
      const acceptedAt = Date.now();
      const movedOrder: PdvOrder = nextStage === 'preparing'
        ? { ...movingOrder, stage: nextStage, fulfillment: orderFulfillment(movingOrder), preparingStartedAt: acceptedAt, prepDeadlineAt: acceptedAt + preparationMinutes(movingOrder, prepTimes) * 60_000 }
        : { ...movingOrder, stage: nextStage };
      return [movedOrder, ...current.filter((order) => order.id !== id)];
    };
    const source = document.querySelector<HTMLElement>(`[data-pdv-order="${id}"]`);
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!source || reduceMotion) { setOrders(moveOrderToTop); setActiveStage(nextStage); return; }
    document.querySelectorAll('.pdv-moving-order').forEach((card) => card.remove());
    const sourceRect = source.getBoundingClientRect();
    const movingCard = source.cloneNode(true) as HTMLElement;
    movingCard.classList.add('pdv-moving-order', `from-${stage}`); movingCard.setAttribute('aria-hidden', 'true');
    Object.assign(movingCard.style, { left: `${sourceRect.left}px`, top: `${sourceRect.top}px`, width: `${sourceRect.width}px`, height: `${sourceRect.height}px` });
    document.body.appendChild(movingCard);
    flushSync(() => { setIsAnimating(true); setOrders(moveOrderToTop); setActiveStage(nextStage); });
    window.requestAnimationFrame(() => {
      const destination = document.querySelector<HTMLElement>(`[data-pdv-order="${id}"]`);
      if (!destination) { movingCard.remove(); setIsAnimating(false); return; }
      destination.closest<HTMLElement>('.pdv-order-list')?.scrollTo({ top: 0 });
      const destinationRect = destination.getBoundingClientRect(); destination.style.visibility = 'hidden';
      const animation = movingCard.animate([
        { transform: 'translate3d(0,0,0) scale(1)', opacity: 1 },
        { transform: `translate3d(${destinationRect.left - sourceRect.left}px,${destinationRect.top - sourceRect.top}px,0) scale(${destinationRect.width / sourceRect.width},${destinationRect.height / sourceRect.height})`, opacity: .96 }
      ], { duration: 560, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
      animation.finished.finally(() => { movingCard.remove(); destination.style.visibility = ''; setIsAnimating(false); destination.animate([{ opacity: .55, transform: 'scale(.98)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 180 }); });
    });
  };

  if (view === 'order-detail' && selectedOrder) {
    const stage = STAGES.find((item) => item.id === selectedOrder.stage)!;
    const isPickup = /retirada/i.test(selectedOrder.address);
    const serviceTitle = selectedOrder.tableNumber ? `Mesa ${selectedOrder.tableNumber}` : isPickup ? 'Retirada' : 'Entrega';
    const detailSubtotal = selectedOrder.subtotal ?? (Number(selectedOrder.total.replace(/[^\d,]/g, '').replace(',', '.')) || 0);
    const detailFee = selectedOrder.deliveryFee ?? 0;
    const stageMessage = selectedOrder.stage === 'waiting' ? 'Aguardando aceite do pedido' : selectedOrder.stage === 'preparing' ? `Prepare em até ${selectedOrder.tableNumber || isPickup ? prepTimes.counterMax : prepTimes.deliveryMax} min` : selectedOrder.stage === 'delivery' ? 'Pedido saiu para entrega' : 'Pedido concluído';
    return <section className="pdv-panel pdv-order-detail">
      <header className="pdv-detail-topbar">
        <div className="pdv-detail-identity"><button type="button" className="pdv-back" onClick={() => setView('board')} aria-label="Voltar ao painel">‹</button><div><span>Pedido</span><strong>#{selectedOrder.id}</strong></div><b className={`stage-${selectedOrder.stage}`}>{stage.shortLabel}</b></div>
        <div className="pdv-detail-actions"><time>{selectedOrder.time}</time><button type="button" onClick={() => printOrderReceipt(selectedOrder, businessId, businessName)} aria-label="Imprimir comanda térmica">Imprimir</button><button type="button" onClick={() => openOrderEditor(selectedOrder)}>Editar</button>{stage.action && <button type="button" className="primary" onClick={() => { advanceOrder(selectedOrder.id, selectedOrder.stage); setView('board'); }}>{stage.action} <span>›</span></button>}</div>
      </header>
      <div className={`pdv-detail-deadline stage-${selectedOrder.stage}`}><i aria-hidden="true" />{stageMessage}</div>
      <div className="pdv-detail-workspace">
        <aside className="pdv-detail-sidebar">
          <article><span className="pdv-detail-icon" aria-hidden="true">●</span><div><h2>Cliente</h2><strong>{selectedOrder.customer}</strong><a href={`tel:${selectedOrder.phone.replace(/\D/g, '')}`}>{selectedOrder.phone}</a><small>Já pediu {selectedOrder.customerOrders} {selectedOrder.customerOrders === 1 ? 'vez' : 'vezes'} neste estabelecimento</small></div></article>
          <article><span className="pdv-detail-icon" aria-hidden="true">⌖</span><div><h2>{serviceTitle}</h2><p>{selectedOrder.address}</p>{selectedOrder.complement && <small>Complemento: {selectedOrder.complement}</small>}{selectedOrder.tableNumber && <small>Pedido vinculado à mesa ocupada</small>}</div></article>
          <article><span className="pdv-detail-icon" aria-hidden="true">$</span><div><h2>Pagamento</h2><strong>{selectedOrder.payment}</strong><small>{selectedOrder.total === 'A confirmar' ? 'Valor a confirmar com o cliente' : 'Pagamento registrado no pedido'}</small></div></article>
          <article><span className="pdv-detail-icon" aria-hidden="true">↗</span><div><h2>Origem do pedido</h2><strong>{selectedOrder.source || 'Site'}</strong><small>ID #{selectedOrder.id}</small></div></article>
          <details><summary><span>Histórico</span><i>⌄</i></summary><div><p><b>{selectedOrder.time}</b> Pedido recebido</p><p><b>Agora</b> {stage.label}</p></div></details>
        </aside>
        <main className="pdv-detail-content">
          <header><div><h2>Itens do pedido</h2><span>{selectedOrder.items.length} {selectedOrder.items.length === 1 ? 'item' : 'itens'}</span></div><strong>{selectedOrder.total}</strong></header>
          <div className="pdv-detail-items">{selectedOrder.items.filter((item) => !/^Obs\.:/i.test(item)).map((item, index) => <article key={`${item}-${index}`}><span>{index + 1}</span><div><strong>{item}</strong><small>Item confirmado</small></div></article>)}</div>
          {(selectedOrder.note || selectedOrder.items.some((item) => /^Obs\.:/i.test(item))) && <section className="pdv-detail-observation"><strong>Observação do pedido</strong><p>{selectedOrder.note || selectedOrder.items.find((item) => /^Obs\.:/i.test(item))?.replace(/^Obs\.:\s*/i, '')}</p></section>}
          <div className="pdv-detail-totals"><span>Subtotal <b>{money(detailSubtotal)}</b></span>{detailFee > 0 && <span>Taxa de entrega <b>{money(detailFee)}</b></span>}<strong>Total <b>{selectedOrder.total}</b></strong></div>
        </main>
      </div>
    </section>;
  }

  if (view === 'new-order') return (
    <section className="pdv-panel pdv-order-builder">
      <header className="pdv-builder-header">
        <div><button type="button" className="pdv-back" onClick={closeOrderBuilder} aria-label={editingOrderId ? 'Voltar aos detalhes' : 'Voltar ao painel'}>‹</button><div><p className="eyebrow">PDV</p><h1>{editingOrderId ? `Editar pedido #${editingOrderId}` : 'Novo pedido'}</h1></div></div>
        <div className="pdv-builder-status"><span>{draftItemCount} itens</span><strong>{money(orderTotal)}</strong></div>
      </header>
      <div className="pdv-builder">
        <main className="pdv-catalog">
          <div className="pdv-catalog-tools">
            <label className="pdv-product-search"><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar item no cardápio" aria-label="Buscar item no cardápio" /></label>
            <button type="button" className="pdv-drafts">Rascunhos <b>{hasSavedDraft ? 1 : 0}</b></button>
          </div>
          <div className="pdv-category-strip" role="tablist" aria-label="Categorias do cardápio">
            {categories.map((category) => {
              const productCount = category === 'Todos' ? availableProducts.length : availableProducts.filter((product) => product.category === category).length;
              return <button type="button" role="tab" aria-selected={activeCategory === category} className={activeCategory === category ? 'active' : ''} onClick={() => setActiveCategory(category)} key={category}>
                <span className="pdv-category-icon"><CategoryIcon category={category} /></span>
                <span className="pdv-category-copy"><strong>{category}</strong><small>{productCount} {productCount === 1 ? 'item' : 'itens'}</small></span>
              </button>;
            })}
          </div>
          <div className="pdv-products-heading"><div><h2>{activeCategory === 'Todos' ? 'Cardápio' : activeCategory}</h2><span>{filteredProducts.length} {/pizza/i.test(activeCategory) ? (filteredProducts.length === 1 ? 'sabor' : 'sabores') : (filteredProducts.length === 1 ? 'opção' : 'opções')}</span></div><small>Selecione um item para adicionar ao pedido</small></div>
          <div className="pdv-product-grid">
            {filteredProducts.map((product) => (
              <button type="button" className="pdv-product-card" key={product.id} onClick={() => changeQuantity(product.id, 1)}>
                <span className={`pdv-product-symbol tone-${menuProductTone(product.id)} ${product.image ? 'has-image' : ''}`}>{product.image ? <img src={product.image} alt="" /> : menuProductSymbol(product.name)}</span>
                <span className="pdv-product-copy"><strong>{product.name}</strong><small>{product.description}</small></span>
                <span className="pdv-product-price">{money(product.price)} <i aria-hidden="true">+</i></span>
              </button>
            ))}
            {!filteredProducts.length && <div className="pdv-product-empty"><strong>Nenhum item encontrado</strong><span>Tente outro nome ou escolha uma categoria.</span></div>}
          </div>
        </main>
        <aside className="pdv-cart" aria-label="Resumo do novo pedido">
          <header><div><span className="pdv-cart-icon" aria-hidden="true">▤</span><div><h2>Itens do pedido</h2><small>{hasDraftItems ? `${draftItemCount} ${draftItemCount > 1 ? 'itens' : 'item'}` : 'Pedido ainda vazio'}</small></div></div>{hasDraftItems && <button type="button" onClick={() => { setCart({}); setExtraItems([]); invalidateDeliveryQuote(); }}>Limpar</button>}</header>
          <div className="pdv-cart-items">
            {!hasDraftItems ? <div className="pdv-cart-empty"><span aria-hidden="true">＋</span><strong>Comece pelo cardápio</strong><p>Os itens selecionados aparecem aqui para você revisar.</p></div> : <>{cartItems.map((item) => (
              <article key={item.id}><div><strong>{item.name}</strong><small>{money(item.price)} cada</small></div><div className="pdv-quantity"><button type="button" onClick={() => changeQuantity(item.id, -1)} aria-label={`Diminuir ${item.name}`}>−</button><b>{item.quantity}</b><button type="button" onClick={() => changeQuantity(item.id, 1)} aria-label={`Aumentar ${item.name}`}>+</button></div><strong>{money(item.price * item.quantity)}</strong></article>
            ))}{extraItems.map((item) => <article key={item.id} className="pdv-extra-item"><div><strong>{item.name}</strong><small>Item preservado do pedido</small></div><button type="button" onClick={() => { setExtraItems((current) => current.filter((candidate) => candidate.id !== item.id)); invalidateDeliveryQuote(); }}>Remover</button><strong>{money(item.price)}</strong></article>)}</>}
          </div>
          <div className="pdv-checkout">
            <div className="pdv-fulfillment"><button type="button" className={fulfillment === 'delivery' ? 'active' : ''} onClick={() => { setFulfillment('delivery'); invalidateDeliveryQuote(); }}>Entrega</button><button type="button" className={fulfillment === 'pickup' ? 'active' : ''} onClick={() => { setFulfillment('pickup'); invalidateDeliveryQuote(); }}>Retirada</button><button type="button" className={fulfillment === 'table' ? 'active' : ''} onClick={() => { setFulfillment('table'); invalidateDeliveryQuote(); }}>Mesa</button></div>
            {fulfillment === 'table' && <section className="pdv-table-picker" aria-label="Escolha uma mesa">
              <header><div><strong>Escolha uma mesa</strong><span>{tableCount} cadastradas</span></div><div className="pdv-table-legend"><span><i className="free" /> Vaga</span><span><i className="busy" /> Ocupada</span></div></header>
              <div className="pdv-table-grid">
                {tables.map((table) => {
                  const occupied = occupiedTables.get(table);
                  const occupiedByAnother = Boolean(occupied && occupied.id !== editingOrderId);
                  return <button type="button" key={table} disabled={occupiedByAnother} className={`${occupiedByAnother ? 'is-occupied' : 'is-free'}${selectedTable === table ? ' is-selected' : ''}`} onClick={() => setSelectedTable(table)} aria-pressed={selectedTable === table}>
                    <span>Mesa {table}</span>
                    {occupiedByAnother && occupied ? <><strong>{occupied.customer}</strong><b>{occupied.total}</b></> : <strong>{occupied?.id === editingOrderId ? 'Mesa atual' : 'Disponível'}</strong>}
                  </button>;
                })}
              </div>
              <button type="button" className="pdv-add-table" onClick={() => setTableCount((current) => Math.min(current + 1, 50))} disabled={tableCount >= 50}><span>+</span> Adicionar mesa</button>
            </section>}
            <div className="pdv-customer-fields"><label><span>Nome do cliente</span><input value={customer} onChange={(event) => setCustomer(event.target.value)} placeholder="Ex.: Maria Silva" /></label><label><span>Telefone</span><input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="(11) 99999-9999" /></label>{fulfillment === 'delivery' && <><label className="wide pdv-cep"><span>CEP obrigatório</span><span><input value={cep} maxLength={9} inputMode="numeric" autoComplete="postal-code" onChange={(event) => { setCep(event.target.value); invalidateDeliveryQuote(); }} placeholder="00000-000" /><button type="button" onClick={searchDeliveryCep} disabled={cepLoading}>{cepLoading ? 'Buscando…' : 'Buscar'}</button></span></label><label className="wide"><span>Rua</span><input value={address} onChange={(event) => { setAddress(event.target.value); invalidateDeliveryQuote(); }} placeholder="Ex.: Rua Reverência" /></label><label><span>Número</span><input value={addressNumber} onChange={(event) => { setAddressNumber(event.target.value); invalidateDeliveryQuote(); }} placeholder="400" /></label><label><span>Bairro</span><input value={neighborhood} onChange={(event) => { setNeighborhood(event.target.value); invalidateDeliveryQuote(); }} placeholder="Curicica" /></label><label><span>Cidade</span><input value={city} onChange={(event) => { setCity(event.target.value); invalidateDeliveryQuote(); }} placeholder="Rio de Janeiro" /></label><label><span>UF</span><input value={state} maxLength={2} onChange={(event) => { setState(event.target.value.toUpperCase()); invalidateDeliveryQuote(); }} placeholder="RJ" /></label><label className="wide"><span>Complemento</span><input value={complement} onChange={(event) => { setComplement(event.target.value); invalidateDeliveryQuote(); }} placeholder="Ex.: Apto. 42, bloco B ou fundos" /></label><button type="button" className="pdv-calculate-delivery" onClick={calculatePdvDelivery} disabled={deliveryQuoteLoading || !deliveryAddressComplete || !hasDraftItems}>{deliveryQuoteLoading ? 'Calculando…' : 'Calcular taxa de entrega'}</button>{deliveryFeedback && <p className="pdv-delivery-feedback" role="status">{deliveryFeedback}</p>}</>}<label className="wide"><span>Observação do pedido</span><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ex.: sem cebola" /></label></div>
            <label className="pdv-payment"><span>Forma de pagamento</span><select value={payment} onChange={(event) => setPayment(event.target.value)}><option>Pix</option><option>Cartão na entrega</option><option>Cartão online</option><option>Cartão</option><option>Dinheiro</option><option>Pagamento a confirmar</option></select></label>
            <div className="pdv-totals"><span>Subtotal <b>{money(subtotal)}</b></span><span>{fulfillment === 'delivery' ? 'Entrega' : fulfillment === 'table' ? 'Mesa' : 'Retirada'} <b>{fulfillment === 'delivery' ? (deliveryFee === null ? 'A calcular' : money(deliveryFee)) : fulfillment === 'table' ? (selectedTable ? `Nº ${selectedTable}` : 'Não selecionada') : 'Balcão'}</b></span><strong>Total <b>{money(orderTotal)}</b></strong></div>
            {formError && <p className="pdv-form-error" role="alert">{formError}</p>}
            <button type="button" className="pdv-create-order" onClick={createOrder} disabled={fulfillment === 'delivery' && deliveryFee === null}>{editingOrderId ? 'Atualizar pedido' : 'Gerar pedido'} <span>›</span></button>
          </div>
        </aside>
      </div>
    </section>
  );

  return (
    <section className="pdv-panel">
      <header className="pdv-header"><div><p className="eyebrow">CENTRAL DE PEDIDOS</p><h1>PDV</h1><span>Acompanhe cada pedido da entrada até a entrega.</span></div><div className="pdv-header-actions"><div className="pdv-live"><i /> Operação aberta</div><button type="button" className="pdv-new-order" onClick={openNewOrder}><span>+</span> Novo pedido</button></div></header>
      {draftPrompt && <div className="pdv-draft-backdrop"><section className="pdv-draft-dialog" role="dialog" aria-modal="true" aria-labelledby="pdv-draft-title"><span className="pdv-draft-mark" aria-hidden="true">▤</span><div><small>Pedido não finalizado</small><h2 id="pdv-draft-title">Quer continuar de onde parou?</h2><p>O carrinho e os dados preenchidos foram salvos neste computador.</p></div><div className="pdv-draft-summary"><span><b>{Object.values(draftPrompt.cart ?? {}).reduce((sum, quantity) => sum + quantity, 0) + (draftPrompt.extraItems?.length ?? 0)}</b> itens</span><span><b>{draftPrompt.customer || 'Cliente não informado'}</b> cliente</span></div><div className="pdv-draft-actions"><button type="button" onClick={startFreshOrder}>Novo pedido</button><button type="button" className="primary" onClick={continueDraft}>Continuar pedido</button></div></section></div>}
      <div className="pdv-board-toolbar">
        <div className="pdv-order-search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
          <input type="search" value={orderSearch} onChange={(event) => updateOrderSearch(event.target.value)} placeholder="Buscar por cliente, pedido ou telefone" aria-label="Buscar pedido por cliente, número do pedido ou telefone" />
          {orderSearch && <button type="button" onClick={() => setOrderSearch('')} aria-label="Limpar busca">×</button>}
        </div>
        {orderSearch && <span className="pdv-search-result" role="status">{boardOrders.length} {boardOrders.length === 1 ? 'pedido encontrado' : 'pedidos encontrados'}</span>}
      </div>
      <nav className="pdv-tabs" aria-label="Etapas dos pedidos">{STAGES.map((stage) => <button key={stage.id} type="button" className={`${stage.id}${activeStage === stage.id ? ' active' : ''}`} onClick={() => setActiveStage(stage.id)}><span>{stage.shortLabel}</span><b>{totals[stage.id]}</b></button>)}</nav>
      <div className="pdv-board">{STAGES.map((stage) => {
        const stageOrders = boardOrders.filter((order) => order.stage === stage.id);
        return <section key={stage.id} className={`pdv-column ${stage.id}${activeStage === stage.id ? ' is-active' : ''}`} aria-label={stage.label}><header><div><i /><strong>{stage.label}</strong></div><b>{stageOrders.length}</b></header>
          {stage.id === 'waiting' && <section className="pdv-waiting-controls" aria-label="Configurações de aceite dos pedidos">
            <div className="pdv-orders-updated" role="status" aria-live="polite"><i aria-hidden="true" /><span>{syncNotice}</span></div>
            <div className={`pdv-accept-settings${isEditingPrepTime ? ' is-editing' : ''}`}>
              {!isEditingPrepTime ? <>
                <div className="pdv-prep-summary"><span><strong>Balcão:</strong> {prepTimes.counterMin} a {prepTimes.counterMax} min</span><span><strong>Delivery:</strong> {prepTimes.deliveryMin} a {prepTimes.deliveryMax} min</span><button type="button" onClick={openPrepTimeEditor}>Editar</button></div>
                <div className="pdv-auto-accept"><button type="button" role="switch" aria-checked={autoAccept} className={autoAccept ? 'is-on' : ''} onClick={() => setAutoAccept((current) => !current)}><i /></button><span>Aceitar pedidos automaticamente</span></div>
              </> : <>
                <header><strong>Tempo de preparo</strong><span>Em minutos</span></header>
                <div className="pdv-prep-fields">
                  <fieldset><legend>Balcão</legend><label><span>Mín.</span><input type="number" min="5" max="180" value={prepTimeDraft.counterMin} onChange={(event) => setPrepTimeDraft((current) => ({ ...current, counterMin: Number(event.target.value) }))} /></label><label><span>Máx.</span><input type="number" min="5" max="180" value={prepTimeDraft.counterMax} onChange={(event) => setPrepTimeDraft((current) => ({ ...current, counterMax: Number(event.target.value) }))} /></label></fieldset>
                  <fieldset><legend>Delivery</legend><label><span>Mín.</span><input type="number" min="5" max="180" value={prepTimeDraft.deliveryMin} onChange={(event) => setPrepTimeDraft((current) => ({ ...current, deliveryMin: Number(event.target.value) }))} /></label><label><span>Máx.</span><input type="number" min="5" max="180" value={prepTimeDraft.deliveryMax} onChange={(event) => setPrepTimeDraft((current) => ({ ...current, deliveryMax: Number(event.target.value) }))} /></label></fieldset>
                </div>
                {prepTimeError && <p role="alert">{prepTimeError}</p>}
                <div className="pdv-prep-actions"><button type="button" onClick={() => { setIsEditingPrepTime(false); setPrepTimeError(''); }}>Cancelar</button><button type="button" onClick={savePrepTimes}>Salvar tempos</button></div>
              </>}
            </div>
          </section>}
          <div className="pdv-order-list" data-pdv-stage={stage.id} tabIndex={0} aria-label={`Lista de ${stage.label.toLowerCase()}`}>
          {!stageOrders.length ? <div className="pdv-empty"><span>{orderSearch ? '⌕' : '✓'}</span><p>{orderSearch ? 'Nenhum pedido encontrado nesta etapa.' : 'Nenhum pedido nesta etapa.'}</p></div> : stageOrders.map((order) => <article className="pdv-order" key={order.id} data-pdv-order={order.id} role="button" tabIndex={0} onClick={() => { setSelectedOrderId(order.id); setView('order-detail'); }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedOrderId(order.id); setView('order-detail'); } }}>
            {stage.id === 'preparing' && <PreparationTimer order={order} prepTimes={prepTimes} now={clockNow} />}
            <header><strong>Pedido #{order.id}</strong><time>{order.time}</time></header>
            <div className="pdv-customer"><span className="pdv-customer-count" title={`${order.customerOrders} pedidos realizados`}>{order.customerOrders}</span><h2>{order.customer}</h2><a href={`tel:${order.phone.replace(/\D/g, '')}`} onClick={(event) => event.stopPropagation()}>{order.phone}</a></div>
            <p className="pdv-address"><span aria-hidden="true">⌖</span><span className="pdv-address-content">{order.address}{order.complement && <small>Complemento: {order.complement}</small>}</span></p>
            <ul>{order.items.map((item) => <li key={item}>{item}</li>)}</ul>
            <div className="pdv-order-meta"><span><i aria-hidden="true">▣</i>{order.payment}</span><strong>{order.total}</strong></div>
            {stage.action && <button type="button" disabled={isAnimating} onClick={(event) => { event.stopPropagation(); advanceOrder(order.id, stage.id); }}>{stage.action}<span aria-hidden="true">›</span></button>}
          </article>)}
        </div></section>;
      })}</div>
    </section>
  );
}
