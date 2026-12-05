import { WHATSAPP } from '../config/recursos';
import { AVISO_DO_PREDIO } from '../config/entregaNaPorta';
import { Icon } from '../components/Icon';
import { instagramUrl } from '../utils/instagram';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties
} from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, type PublicOrder, type PublicPixCharge } from '../services/api/client';
import type { MenuProduct, PublicCoupon, PublicStorefront, StorefrontOrder } from '../types';
import { couponDiscount, normalizeCouponCode } from '../utils/coupons';
import { completeAddress, useAutoCep, useDeliveryQuote, type DeliveryQuoteState } from '../hooks/useDeliveryQuote';
import './storefront.css';
import { ConversaDoPedido } from '../components/storefront/ConversaDoPedido';
import '@fontsource-variable/dm-sans';
import './cardapio-landing.css';
import { ProductArt } from '../components/ProductArt';
import { ThemeToggle } from '../components/ThemeToggle';
import { removeStoredValue, saveStoredValue, storedValue } from '../components/pdv/storage';
import { cashbackConfig, cashbackEarning, cashbackToUse, type CashbackBalance } from '../utils/cashback';
import { phoneKey } from '../utils/crm';
import { cancelReasonLabel } from '../utils/cancelamento';
import { itemDetails, lineKey, resolveSelection, startingPrice, type OptionSelection } from '../utils/productOptions';
import { ProductOptionsDialog, type OptionsChoice } from '../components/ProductOptionsDialog';
import { weekSummary } from '../utils/horario';
import { customerOrderNumber } from '../utils/avisos';
import { AvisoNoCelular } from '../components/storefront/AvisoNoCelular';
import { scheduleLabel, scheduleSlots } from '../utils/agendamento';
import { flyTo, withViewTransition } from '../utils/transicoes';
import { SuccessCheck } from '../components/SuccessCheck';
import {
  initMetaPixel,
  metaContext,
  trackMetaEvent,
  trackMetaPaymentInfo,
  trackMetaPurchase
} from '../utils/metaPixel';
import { rememberSocialOrigin, socialOriginFor } from '../utils/origemCliente';

// O mapa (Leaflet) só baixa quando há entregador em rota com a posição ligada.
const CourierMap = lazy(() =>
  import('../components/storefront/CourierMap').then((module) => ({ default: module.CourierMap }))
);
import {
  lastOrderKey,
  lastOrderOf,
  mergeCartLines,
  readLastOrder,
  rebuildCart,
  unavailableText,
  type LastOrder,
  type RepeatItem
} from '../utils/pedirDeNovo';
import { accepts, PAYMENT_ORDER } from '../utils/formasPagamento';
import { rememberOrder } from '../utils/marketplace';
import { ChatPedido } from '../components/chat/ChatPedido';
import { EntradaCliente } from '../components/marketplace/EntradaCliente';
import { vibrar } from '../apps/appNativo';
import { mascaraCelular, useClienteConta } from '../services/contaCliente';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cartKey = (slug: string) => `deliverydq:public-cart:${slug}`;
const checkoutIdKey = (slug: string) => `deliverydq:checkout:${slug}`;
const newCheckoutId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** Linha do carrinho: o mesmo produto com complementos ou observação diferentes é outra linha. */
type CartLine = { key: string; productId: string; quantity: number; options: OptionSelection[]; note: string };

function storedCart(slug: string): CartLine[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(cartKey(slug)) || '[]') as unknown;
    if (Array.isArray(saved))
      return saved
        .filter((line): line is CartLine =>
          Boolean(line && typeof line.key === 'string' && typeof line.productId === 'string' && line.quantity > 0)
        )
        .map((line) => ({
          ...line,
          options: Array.isArray(line.options) ? line.options : [],
          note: typeof line.note === 'string' ? line.note : ''
        }));
    // Carrinho de versões anteriores: { idDoProduto: quantidade }.
    if (saved && typeof saved === 'object')
      return Object.entries(saved as Record<string, number>)
        .filter(([, quantity]) => Number(quantity) > 0)
        .map(([productId, quantity]) => ({
          key: lineKey(productId),
          productId,
          quantity: Number(quantity),
          options: [],
          note: ''
        }));
  } catch {
    /* carrinho ilegível: começa vazio */
  }
  return [];
}

type AddressDraft = {
  cep: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  latitude?: number;
  longitude?: number;
};
const emptyAddress: AddressDraft = {
  cep: '',
  street: '',
  number: '',
  complement: '',
  neighborhood: '',
  city: '',
  state: ''
};

/**
 * Contagem para o Relatório do cardápio: produto aberto ("view") ou adicionado ("add"). Vai em lote a cada
 * 4 segundos e ao sair da página (keepalive). Nada pessoal: só o produto e o tipo.
 */
const menuEvents: { slug: string; productId: string; type: 'view' | 'add' }[] = [];
let menuEventsTimer: number | undefined;
function flushMenuEvents() {
  window.clearTimeout(menuEventsTimer);
  menuEventsTimer = undefined;
  const bySlug = new Map<string, { productId: string; type: 'view' | 'add' }[]>();
  for (const { slug, ...event } of menuEvents.splice(0)) bySlug.set(slug, [...(bySlug.get(slug) ?? []), event]);
  for (const [slug, events] of bySlug)
    void fetch(`/api/storefront/public/${encodeURIComponent(slug)}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events }),
      keepalive: true
    }).catch(() => undefined);
}
function trackMenu(slug: string, productId: string, type: 'view' | 'add') {
  menuEvents.push({ slug, productId, type });
  if (menuEvents.length >= 40) return flushMenuEvents();
  menuEventsTimer ??= window.setTimeout(flushMenuEvents, 4000);
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', flushMenuEvents);

/** Dados de um produto nos eventos do Pixel. */
const metaProductData = (product: MenuProduct, value: number, quantity = 1) => ({
  value: Math.round(value * 100) / 100,
  currency: 'BRL' as const,
  content_type: 'product' as const,
  content_ids: [product.id],
  content_name: product.name,
  num_items: quantity
});

/** Texto para comparar na busca: sem acento, sem maiúscula. */
const normalizeSearch = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** Iniciais da loja no lugar do logo ("Texas Burger" → "TB"). */
const storeInitials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || 'MP';

/** Foto do produto: enquanto carrega, o fundo brilha; ao chegar, aparece desfocando. */
function ProductVisual({ product }: { product: MenuProduct }) {
  const [loaded, setLoaded] = useState(false);
  if (product.image) {
    return (
      <img
        src={product.image}
        alt=""
        loading="lazy"
        decoding="async"
        className={loaded ? 'is-loaded' : undefined}
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(true)}
        // Foto que já estava em cache não dispara onLoad depois de montar: confere na hora.
        ref={(image) => {
          if (!loaded && image?.complete && image.naturalWidth) setLoaded(true);
        }}
      />
    );
  }
  return <ProductArt category={product.category} name={product.name} />;
}

const visualOf = (element: Element | null) =>
  element?.closest('article, .storefront-highlight')?.querySelector<HTMLElement>('.storefront-product-visual') ?? null;
const CART_TARGET = '.storefront-cart-bar > b';
/** Mesma lista vazia enquanto o cardápio não chega: as categorias não são recalculadas a cada renderização. */
const NO_PRODUCTS: PublicStorefront['products'] = [];

/** Destaque das categorias: uma pílula que desliza até a categoria escolhida. */
function useCategoryIndicator(category: string, categories: string[], visible: boolean) {
  const navRef = useRef<HTMLElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ opacity: 0 });
  const placed = useRef(false);
  // A lista é recriada a cada render enquanto a loja carrega: a dependência é o texto, não o array.
  const categoryKey = categories.join('\u0000');
  useLayoutEffect(() => {
    // O menu some no checkout e volta como outro elemento: sempre lê o atual.
    const place = () => {
      const nav = navRef.current;
      const active = nav?.querySelector<HTMLElement>('button.active');
      if (!nav || !active) {
        placed.current = false;
        return setStyle((current) => (current.opacity === 0 ? current : { opacity: 0 }));
      }
      setStyle({
        opacity: 1,
        width: active.offsetWidth,
        height: active.offsetHeight,
        transform: `translate(${active.offsetLeft}px, ${active.offsetTop}px)`,
        transition: placed.current ? undefined : 'none'
      });
      if (placed.current) active.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
      placed.current = true;
    };
    if (!visible) placed.current = false;
    place();
    // Tamanho mudou (janela ou fonte carregada depois): reposiciona sem animar.
    let alive = true;
    const remeasure = () => {
      if (!alive) return;
      placed.current = false;
      place();
    };
    window.addEventListener('resize', remeasure);
    void document.fonts?.ready.then(remeasure);
    return () => {
      alive = false;
      window.removeEventListener('resize', remeasure);
    };
  }, [category, categoryKey, visible]);
  return { navRef, style };
}

export function Storefront() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  /**
   * A loja só existe dentro da vitrine do app (sem cardápio digital próprio com link e QR Code): sempre mostra
   * "Voltar às lojas" e todo pedido sai marcado como do app.
   */
  const viaApp = true;
  const [store, setStore] = useState<PublicStorefront | null>(null);
  const [cart, setCart] = useState<CartLine[]>(() => storedCart(slug));
  /** Produto com complementos aberto para escolher (ou item do carrinho sendo editado). */
  const [choosing, setChoosing] = useState<{ product: MenuProduct; editKey?: string } | null>(null);
  const [category, setCategory] = useState('Todos');
  const [search, setSearch] = useState('');
  const [cartOpen, setCartOpen] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  // Falha ao carregar o cardápio (separado dos avisos da finalização: a atualização a cada 10 s não apaga esses).
  const [loadError, setLoadError] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [fulfillment, setFulfillment] = useState<'delivery' | 'pickup'>('delivery');
  const [address, setAddress] = useState<AddressDraft>(emptyAddress);
  const [payment, setPayment] = useState<'pix' | 'cash' | 'card'>('pix');
  const [gorjeta, setGorjeta] = useState(0);
  // Recusas ou ausências recentes deste telefone: aviso, ou entrega só com Pix antes (o servidor também confere).
  const [regraDaPorta, setRegraDaPorta] = useState<{ soPix: boolean; mensagem?: string } | null>(null);
  const digitosDoTelefone = customerPhone.replace(/\D/g, '');
  useEffect(() => {
    if (digitosDoTelefone.length < 10) {
      setRegraDaPorta(null);
      return;
    }
    let ativo = true;
    const id = window.setTimeout(() => {
      fetch('/api/storefront/public/regra-da-porta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telefone: digitosDoTelefone })
      })
        .then((resposta) => (resposta.ok ? resposta.json() : null))
        .then((dados: { soPix: boolean; mensagem?: string } | null) => ativo && setRegraDaPorta(dados))
        .catch(() => undefined);
    }, 600);
    return () => {
      ativo = false;
      window.clearTimeout(id);
    };
  }, [digitosDoTelefone]);
  // A loja pode não aceitar Pix (ou outra forma): começa pela primeira que ela aceita.
  useEffect(() => {
    if (store && !accepts(store.settings, payment))
      setPayment(PAYMENT_ORDER.find((method) => accepts(store.settings, method)) ?? 'pix');
  }, [store?.settings.paymentMethods]);
  const [changeFor, setChangeFor] = useState('');
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [note, setNote] = useState('');
  const [cepError, setCepError] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [coupon, setCoupon] = useState<PublicCoupon | null>(null);
  const [couponFeedback, setCouponFeedback] = useState('');
  const [couponLoading, setCouponLoading] = useState(false);
  /** Quando receber: o quanto antes ou agendado (dia e horário). */
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [scheduleDay, setScheduleDay] = useState('');
  const [scheduleSlot, setScheduleSlot] = useState('');
  /** "Pedir de novo": o último pedido feito neste navegador e o aviso do que voltou (ou não) ao carrinho. */
  const [lastOrder, setLastOrder] = useState<LastOrder | null>(() =>
    readLastOrder(storedValue<unknown>(lastOrderKey(slug), null))
  );
  const [repeatNotice, setRepeatNotice] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const repeatToken = searchParams.get('repetir');
  const repeatHandled = useRef('');

  useEffect(() => {
    let active = true;
    let firstLoad = true;
    const syncStorefront = () => {
      if (firstLoad) setLoading(true);
      api
        .publicStorefront(slug)
        .then((value) => {
          if (!active) return;
          // Link antigo (a loja mudou de nome): passa para o endereço atual, mantendo a mesa e o resto do link.
          if (value.settings.slug && value.settings.slug !== slug) {
            navigate(`/pedido/${value.settings.slug}${window.location.search}`, { replace: true });
            return;
          }
          setStore(value);
          setLoadError('');
          // Pixel da Meta da loja (só liga uma vez por página, mesmo com as atualizações do cardápio).
          initMetaPixel(slug, value.metaPixelId);
          // Chegou pelo Instagram ou Facebook: fica guardado para o pedido (o CRM separa por rede).
          if (firstLoad) rememberSocialOrigin(slug);
        })
        .catch((reason) => {
          if (active && firstLoad) setLoadError(reason instanceof Error ? reason.message : 'Cardápio indisponível.');
        })
        .finally(() => {
          if (!active) return;
          setLoading(false);
          firstLoad = false;
        });
    };
    const syncWhenVisible = () => {
      if (document.visibilityState === 'visible') syncStorefront();
    };
    syncStorefront();
    // Com a aba escondida não consulta; ao voltar (visibilitychange/focus), atualiza na hora.
    const timer = window.setInterval(syncWhenVisible, 10_000);
    window.addEventListener('focus', syncStorefront);
    document.addEventListener('visibilitychange', syncWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', syncStorefront);
      document.removeEventListener('visibilitychange', syncWhenVisible);
    };
  }, [slug]);

  useEffect(() => {
    saveStoredValue(cartKey(slug), cart);
  }, [cart, slug]);

  // Começa numa forma de receber que a loja oferece (loja só de retirada não abre pedindo endereço).
  useEffect(() => {
    if (!store) return;
    const { deliveryEnabled, pickupEnabled } = store.settings;
    if (fulfillment === 'delivery' && !deliveryEnabled && pickupEnabled) setFulfillment('pickup');
    else if (fulfillment === 'pickup' && !pickupEnabled && deliveryEnabled) setFulfillment('delivery');
  }, [store, fulfillment]);

  // Item que esgotou, saiu do cardápio ou mudou de complementos com ele no carrinho: sai do carrinho de vez
  // (não volta sozinho quando a loja liberar) e o cliente fica sabendo o que aconteceu.
  useEffect(() => {
    if (!store) return;
    const gone = cart.filter((line) => {
      const product = store.products.find((item) => item.id === line.productId);
      return !product || product.soldOut || 'error' in resolveSelection(product, line.options);
    });
    if (!gone.length) return;
    setCart((current) => current.filter((line) => !gone.some((item) => item.key === line.key)));
    const names = [
      ...new Set(gone.map((line) => store.products.find((item) => item.id === line.productId)?.name ?? 'Um item'))
    ];
    const text = `${names.join(', ')} ${names.length === 1 ? 'não está mais disponível e saiu' : 'não estão mais disponíveis e saíram'} do seu carrinho.`;
    if (checkout) setError(text);
    else setRepeatNotice({ tone: 'warn', text });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  const products = store?.products ?? NO_PRODUCTS;
  // Cardápio aberto pelo QR Code da mesa (?mesa=4): pede só o nome e não tem entrega.
  const tableParam = Math.floor(Number(searchParams.get('mesa')));
  const tableNumber =
    store?.settings.tableOrdering?.enabled && tableParam >= 1 && tableParam <= store.settings.tableOrdering.tables
      ? tableParam
      : undefined;
  const tableMode = tableNumber !== undefined;
  // Para pedir pelo app é preciso ter conta (na mesa do salão, não). Sem conta, "Continuar" abre a entrada.
  const cliente = useClienteConta();
  const [pedirConta, setPedirConta] = useState(false);
  const precisaConta = !tableMode && !cliente;
  useEffect(() => {
    if (!cliente) return;
    // Nome e celular da conta já vêm preenchidos (o cliente ainda pode trocar só neste pedido).
    setCustomerName((atual) => atual || cliente.nome);
    setCustomerPhone((atual) => atual || mascaraCelular(cliente.celular));
  }, [cliente]);
  // Entrou pela janela ao continuar o pedido: segue direto para a finalização.
  useEffect(() => {
    if (!cliente || !pedirConta) return;
    setPedirConta(false);
    setCheckout(true);
    window.scrollTo({ top: 0 });
  }, [cliente, pedirConta]);
  const categories = useMemo(
    () => ['Todos', ...Array.from(new Set(products.map((product) => product.category)))],
    [products]
  );
  // Busca sem acento e sem maiúscula ("acai" acha "Açaí"); com busca, a categoria escolhida não filtra.
  const searchTerm = normalizeSearch(search);
  const visibleProducts = searchTerm
    ? products.filter((product) =>
        normalizeSearch(`${product.name} ${product.description} ${product.category}`).includes(searchTerm)
      )
    : category === 'Todos'
      ? products
      : products.filter((product) => product.category === category);
  const byId = (id: string) => products.find((product) => product.id === id);
  const highlightProducts = (store?.highlights?.productIds ?? [])
    .map(byId)
    .filter((product): product is MenuProduct => Boolean(product && !product.soldOut));
  // Em "Todos" (sem busca), os produtos vêm separados por categoria, com o título de cada uma.
  const productSections =
    category === 'Todos' && !searchTerm
      ? categories
          .slice(1)
          .map((name) => ({ name, items: visibleProducts.filter((product) => product.category === name) }))
          .filter((section) => section.items.length)
      : [{ name: '', items: visibleProducts }];
  const categoryIndicator = useCategoryIndicator(category, categories, !checkout);
  // Itens do carrinho com o preço dos complementos. Se o cardápio mudou (item esgotou, sumiu ou a escolha não vale mais), o item sai.
  const cartItems = cart.flatMap((line) => {
    const product = products.find((item) => item.id === line.productId);
    if (!product || product.soldOut) return [];
    const chosen = resolveSelection(product, line.options);
    if ('error' in chosen) return [];
    return [
      {
        key: line.key,
        id: product.id,
        name: product.name,
        product,
        quantity: line.quantity,
        price: chosen.unitPrice,
        options: chosen.options,
        selection: line.options,
        note: line.note
      }
    ];
  });
  const quantityOf = (productId: string) =>
    cart.filter((line) => line.productId === productId).reduce((sum, line) => sum + line.quantity, 0);
  const itemCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const deliveryAddress = completeAddress(address);
  const deliveryAddressComplete = Boolean(deliveryAddress);
  // A taxa é calculada sozinha assim que o endereço fica completo (e recalculada se ele ou os itens mudarem).
  const quote = useDeliveryQuote({
    slug,
    address: deliveryAddress,
    subtotal,
    enabled: checkout && !tableMode && fulfillment === 'delivery' && cartItems.length > 0
  });
  const cepLoading = useAutoCep(
    address.cep,
    (found) => {
      setCepError('');
      setAddress((current) => ({
        ...current,
        cep: found.cep,
        street: found.street || current.street,
        neighborhood: found.neighborhood || current.neighborhood,
        city: found.city || current.city,
        state: found.state || current.state
      }));
    },
    setCepError
  );
  const deliveryReady = tableMode || fulfillment === 'pickup' || quote.status === 'ready';
  // Agendamento: dias e horários oferecidos agora. Fechado pelo horário (sem pausa), só dá para agendar.
  const scheduleDays = useMemo(() => (store ? scheduleSlots(store.settings) : []), [store, checkout]);
  const canSchedule = !tableMode && Boolean(store?.orderable) && scheduleDays.length > 0;
  const mustSchedule = Boolean(store) && !store!.settings.acceptingOrders && canSchedule;
  const scheduling = (when === 'later' || mustSchedule) && canSchedule;
  const selectedDay = scheduleDays.find((day) => day.day === scheduleDay) ?? scheduleDays[0];
  const selectedSlot = scheduling ? (selectedDay?.slots.find((slot) => slot.value === scheduleSlot)?.value ?? '') : '';
  const storeTakesOrder = Boolean(store) && (scheduling ? Boolean(selectedSlot) : store!.settings.acceptingOrders);
  const fee = !tableMode && fulfillment === 'delivery' ? (quote.fee ?? 0) : 0;
  // Prévia do desconto; o servidor confere tudo de novo ao criar o pedido.
  const couponIssue = !coupon
    ? ''
    : subtotal < coupon.minimumOrder
      ? `O cupom ${coupon.code} vale a partir de ${money(coupon.minimumOrder)} em produtos.`
      : coupon.kind === 'free_delivery' && fulfillment !== 'delivery'
        ? `O cupom ${coupon.code} é de entrega grátis e não vale para retirada.`
        : '';
  const discount = coupon && !couponIssue ? couponDiscount(coupon, subtotal, fee) : 0;
  const phoneReady = phoneKey(customerPhone).length >= 10;

  // Cashback: com o WhatsApp preenchido, mostra o saldo do cliente e deixa usar no pedido.
  const cashbackOn = Boolean(store?.settings.cashbackEnabled);
  const [cashback, setCashback] = useState<CashbackBalance | null>(null);
  const [useCashback, setUseCashback] = useState(true);
  const phoneLookup = checkout && cashbackOn && phoneReady ? phoneKey(customerPhone) : '';
  // Confirmação do WhatsApp por código: só o dono do número vê e usa o saldo. O passe fica neste navegador por 2 h.
  const passKey = `deliverydq:cashback-passe:${slug}:${phoneLookup}`;
  const [cashbackPass, setCashbackPass] = useState('');
  const [cashbackVerify, setCashbackVerify] = useState<{
    can: boolean;
    sent: boolean;
    code: string;
    busy: boolean;
    message: string;
  } | null>(null);
  useEffect(() => {
    if (!phoneLookup) {
      setCashback(null);
      setCashbackVerify(null);
      setCashbackPass('');
      return;
    }
    let saved = '';
    try {
      saved = window.sessionStorage.getItem(passKey) || '';
    } catch {
      // sem armazenamento: pede o código de novo
    }
    setCashbackPass(saved);
    let active = true;
    const timer = window.setTimeout(() => {
      api
        .storefrontCashback(slug, phoneLookup, saved || undefined)
        .then((value) => {
          if (!active) return;
          if (value.enabled && value.verified === false) {
            setCashback(null);
            setCashbackVerify({ can: Boolean(value.canVerify), sent: false, code: '', busy: false, message: '' });
            return;
          }
          setCashbackVerify(null);
          setCashback(value.enabled ? value : null);
        })
        .catch(() => {
          if (active) setCashback(null);
        });
    }, 700);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [phoneLookup, slug, passKey]);

  const sendCashbackCode = async () => {
    setCashbackVerify((current) => current && { ...current, busy: true, message: '' });
    try {
      await api.storefrontCashbackCode(slug, phoneLookup);
      setCashbackVerify((current) => current && { ...current, busy: false, sent: true, message: '' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Não foi possível mandar o código.';
      setCashbackVerify((current) => current && { ...current, busy: false, message });
    }
  };
  const confirmCashbackCode = async () => {
    if (!cashbackVerify) return;
    setCashbackVerify({ ...cashbackVerify, busy: true, message: '' });
    try {
      const result = await api.storefrontCashbackConfirm(slug, phoneLookup, cashbackVerify.code);
      try {
        window.sessionStorage.setItem(passKey, result.pass);
      } catch {
        // sem armazenamento: vale só nesta tela
      }
      setCashbackPass(result.pass);
      setCashbackVerify(null);
      setCashback(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Código errado.';
      setCashbackVerify((current) => current && { ...current, busy: false, message });
    }
  };
  const cashbackUsable = cashback
    ? cashbackToUse(cashback.balance, { subtotal, discount, discountKind: coupon?.kind })
    : 0;
  const cashbackApplied = useCashback ? cashbackUsable : 0;
  const cashbackPreview = store
    ? cashbackEarning(
        { subtotal, discount, discountKind: coupon?.kind, cashbackUsed: cashbackApplied },
        cashbackConfig(store.settings)
      )
    : null;
  // Gorjeta para o entregador (só entrega, quando a Central liga): vai 100% para quem entrega.
  const gorjetaValida = !tableMode && fulfillment === 'delivery' && store?.gorjeta ? gorjeta : 0;
  const orderTotal = Math.max(0, Math.round((subtotal + fee - discount - cashbackApplied + gorjetaValida) * 100) / 100);
  // "100", "100,00", "R$ 1.000,00": só com vírgula o ponto é de milhar.
  const changeRaw = changeFor.trim().replace(/^R\$\s*/, '');
  const changeValue = Number(changeRaw.includes(',') ? changeRaw.replace(/\./g, '').replace(',', '.') : changeRaw);

  // Recuperador de vendas: com nome, WhatsApp e itens, o checkout em andamento fica salvo para a
  // loja poder ajudar se o cliente não finalizar. Um id por checkout, guardado neste navegador.
  const [checkoutId, setCheckoutId] = useState(() => storedValue<string>(checkoutIdKey(slug), '') || newCheckoutId());
  useEffect(() => {
    saveStoredValue(checkoutIdKey(slug), checkoutId);
  }, [checkoutId, slug]);
  const checkoutDraft =
    checkout && phoneReady && customerName.trim().length >= 2 && cartItems.length
      ? JSON.stringify({
          checkoutId,
          customerName: customerName.trim(),
          customerPhone,
          fulfillment,
          items: cartItems.map((item) => ({ productId: item.id, quantity: item.quantity, options: item.selection }))
        })
      : '';
  useEffect(() => {
    if (!checkoutDraft) return;
    const timer = window.setTimeout(() => {
      void api.saveStorefrontCheckout(slug, JSON.parse(checkoutDraft)).catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [checkoutDraft, slug]);

  const applyCoupon = async () => {
    const code = normalizeCouponCode(couponInput);
    if (!code) return setCouponFeedback('Digite o código do cupom.');
    setCouponLoading(true);
    setCouponFeedback('');
    try {
      const result = await api.checkStorefrontCoupon(slug, { code, subtotal, fulfillment, customerPhone });
      setCoupon(result);
      setCouponInput(result.code);
      setCouponFeedback('');
    } catch (reason) {
      setCoupon(null);
      setCouponFeedback(reason instanceof Error ? reason.message : 'Não foi possível conferir o cupom.');
    } finally {
      setCouponLoading(false);
    }
  };

  const removeCoupon = () => {
    setCoupon(null);
    setCouponInput('');
    setCouponFeedback('');
  };

  /** Muda a quantidade de uma linha do carrinho (some com zero). */
  const changeQuantity = (key: string, delta: number) => {
    setCart((current) =>
      current.flatMap((line) =>
        line.key !== key
          ? [line]
          : line.quantity + delta <= 0
            ? []
            : [{ ...line, quantity: Math.min(50, line.quantity + delta) }]
      )
    );
  };

  /**
   * Produto sem complementos entra direto (e a foto voa até o carrinho); com
   * complementos, a foto do card se expande até a janela de escolha.
   */
  const addProduct = (product: MenuProduct, from?: Element | null) => {
    if (slug) trackMenu(slug, product.id, 'view');
    const photo = visualOf(from ?? null);
    if (product.optionGroups?.length) trackMetaEvent('ViewContent', metaProductData(product, product.price));
    if (product.optionGroups?.length) {
      if (!photo) return setChoosing({ product });
      photo.style.viewTransitionName = 'product-photo';
      let target: HTMLElement | null = null;
      const transition = withViewTransition(
        () => {
          photo.style.viewTransitionName = '';
          setChoosing({ product });
        },
        'product-transition',
        () => {
          target = document.querySelector<HTMLElement>('.options-dialog .options-photo');
          if (target) target.style.viewTransitionName = 'product-photo';
        }
      );
      if (!transition) photo.style.viewTransitionName = '';
      else
        void transition.finished.finally(() => {
          if (target) target.style.viewTransitionName = '';
        });
      return;
    }
    const key = lineKey(product.id);
    if (slug) trackMenu(slug, product.id, 'add');
    trackMetaEvent('AddToCart', metaProductData(product, product.price));
    vibrar();
    flyTo(photo, CART_TARGET);
    setCart((current) =>
      current.some((line) => line.key === key)
        ? current.map((line) => (line.key === key ? { ...line, quantity: Math.min(50, line.quantity + 1) } : line))
        : [...current, { key, productId: product.id, quantity: 1, options: [], note: '' }]
    );
  };

  /** Uma ou mais linhas (pizzas iguais com bordas diferentes viram linhas separadas). */
  const confirmChoice = (product: MenuProduct, choices: OptionsChoice[], editKey?: string) => {
    if (!editKey && slug) trackMenu(slug, product.id, 'add');
    // Pizzas pedidas uma a uma viram várias escolhas: o AddToCart leva o total delas.
    if (!editKey)
      trackMetaEvent(
        'AddToCart',
        metaProductData(
          product,
          choices.reduce((sum, choice) => sum + choice.unitPrice * choice.quantity, 0),
          choices.reduce((sum, choice) => sum + choice.quantity, 0)
        )
      );
    if (!editKey) flyTo(document.querySelector('.options-dialog .options-photo'), CART_TARGET);
    setCart((current) => {
      let next = editKey ? current.filter((line) => line.key !== editKey) : current;
      for (const choice of choices) {
        const key = lineKey(product.id, choice.selection, choice.note);
        next = next.some((line) => line.key === key)
          ? next.map((line) =>
              line.key === key ? { ...line, quantity: Math.min(50, line.quantity + choice.quantity) } : line
            )
          : [
              ...next,
              { key, productId: product.id, quantity: choice.quantity, options: choice.selection, note: choice.note }
            ];
      }
      return next;
    });
    setChoosing(null);
  };

  const updateAddress = (changes: Partial<AddressDraft>) => {
    setAddress((current) => ({ ...current, ...changes }));
  };

  /** Refaz o carrinho com os itens de um pedido anterior e avisa o que não voltou (fora do cardápio) ou mudou de preço. */
  const repeatOrder = (items: RepeatItem[], orderNumber: number) => {
    const result = rebuildCart(items, products);
    if (result.lines.length) setCart((current) => mergeCartLines(current, result.lines));
    const missing = result.unavailable.length ? ` Não deu para incluir: ${unavailableText(result.unavailable)}.` : '';
    const repriced = result.repriced.length ? ` O preço mudou desde então em: ${result.repriced.join(', ')}.` : '';
    setRepeatNotice(
      result.lines.length
        ? {
            tone: result.unavailable.length || result.repriced.length ? 'warn' : 'ok',
            text: `Colocamos no carrinho os itens do pedido #${orderNumber}.${missing}${repriced}`
          }
        : { tone: 'warn', text: `Nenhum item do pedido #${orderNumber} está disponível agora.${missing}` }
    );
  };

  // Vindo da sacola do app (?sacola=1): abre o carrinho guardado assim que a loja carrega.
  const abrirSacola = searchParams.get('sacola') === '1';
  useEffect(() => {
    if (!abrirSacola || !store) return;
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('sacola');
        return next;
      },
      { replace: true }
    );
    if (cart.length) setCartOpen(true);
  }, [abrirSacola, store, cart.length, setSearchParams]);

  // Link da mensagem de carrinho abandonado (?carrinho=…): se este navegador já tem o carrinho, nada muda;
  // se não (abriu em outro aparelho), busca os itens guardados e monta o carrinho de novo.
  const resumeId = searchParams.get('carrinho');
  const resumeHandled = useRef('');
  useEffect(() => {
    if (!resumeId || !store || resumeHandled.current === resumeId) return;
    resumeHandled.current = resumeId;
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('carrinho');
        return next;
      },
      { replace: true }
    );
    if (cart.length) return setRepeatNotice({ tone: 'ok', text: 'Seu pedido continua guardado no carrinho.' });
    api
      .publicCheckout(slug, resumeId)
      .then(({ items }) => {
        const result = rebuildCart(
          items.map((item) => {
            const product = products.find((candidate) => candidate.id === item.productId);
            return { ...item, name: product?.name ?? 'Item', unitPrice: product?.price ?? 0, options: [], note: '' };
          }),
          products
        );
        if (result.lines.length) setCart((current) => mergeCartLines(current, result.lines));
        setRepeatNotice(
          result.lines.length
            ? { tone: 'ok', text: 'Seu pedido estava guardado: os itens já estão no carrinho.' }
            : { tone: 'warn', text: 'Os itens daquele pedido não estão disponíveis agora.' }
        );
      })
      .catch(() => setRepeatNotice({ tone: 'warn', text: 'Aquele carrinho não está mais guardado.' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeId, store]);

  // Link "Pedir de novo" da página de acompanhamento (?repetir=código): busca o pedido, enche o carrinho e tira o parâmetro do endereço.
  useEffect(() => {
    if (!repeatToken || !store || repeatHandled.current === repeatToken) return;
    repeatHandled.current = repeatToken;
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('repetir');
        return next;
      },
      { replace: true }
    );
    api
      .publicStorefrontOrder(repeatToken)
      .then((order) => repeatOrder(order.items, order.orderNumber))
      .catch(() => setRepeatNotice({ tone: 'warn', text: 'Não encontramos aquele pedido para repetir.' }));
    // repeatOrder usa o cardápio carregado neste momento; o resto não muda o resultado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repeatToken, store]);

  const finishOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!cartItems.length) return setError('Seu carrinho está vazio.');
    if (precisaConta) return setPedirConta(true);
    // As mesmas regras do servidor, conferidas antes de enviar (na mesa o WhatsApp é opcional).
    const phoneDigits = customerPhone.replace(/\D/g, '');
    const phoneOk = phoneDigits.length >= 10 && phoneDigits.length <= 15;
    if (customerName.trim().length < 2) return setError('Informe seu nome.');
    if (tableMode ? phoneDigits.length > 0 && !phoneOk : !phoneOk)
      return setError('Informe um WhatsApp válido, com DDD. Ex.: (11) 99999-9999.');
    if (payment === 'cash' && changeFor.trim()) {
      if (!Number.isFinite(changeValue) || changeValue < orderTotal)
        return setError(
          `O troco precisa ser para um valor igual ou maior que o total (${money(orderTotal)}). Deixe em branco se não precisar de troco.`
        );
    }
    if (!tableMode && fulfillment === 'delivery' && !deliveryAddressComplete)
      return setError('Informe o CEP e o endereço completo para continuar.');
    if (!tableMode && fulfillment === 'delivery' && quote.status !== 'ready')
      return setError(quote.status === 'error' ? quote.message : 'Aguarde o cálculo da entrega.');
    if (scheduling && !selectedSlot) return setError('Escolha o dia e o horário do agendamento.');
    setSubmitting(true);
    setError('');
    try {
      const order = await api.createStorefrontOrder(slug, {
        via: viaApp ? 'marketplace' : undefined,
        customerName,
        customerPhone,
        fulfillment: tableMode ? 'table' : fulfillment,
        tableNumber,
        address: tableMode ? undefined : address,
        payment,
        changeFor: payment === 'cash' && changeFor.trim() ? changeValue : undefined,
        gorjeta: gorjetaValida || undefined,
        note,
        couponCode: coupon && !couponIssue ? coupon.code : undefined,
        useCashback: cashbackApplied > 0,
        cashbackPass: cashbackApplied > 0 ? cashbackPass : undefined,
        checkoutId,
        scheduledFor: selectedSlot || undefined,
        marketingOptIn: marketingOptIn || undefined,
        // Cookies do Pixel: o servidor manda a compra à Meta junto com eles (Conversions API).
        meta: metaContext(),
        origin: socialOriginFor(slug),
        items: cartItems.map((item) => ({
          productId: item.id,
          quantity: item.quantity,
          options: item.selection,
          note: item.note || undefined
        }))
      });
      trackMetaPaymentInfo(order);
      // "Meus pedidos" do app: o pedido fica guardado neste aparelho.
      if (!tableMode)
        rememberOrder({
          token: order.publicToken,
          slug,
          storeName: store?.business.name ?? slug,
          orderNumber: order.orderNumber,
          total: order.total,
          createdAt: order.createdAt
        });
      if (!tableMode) {
        saveStoredValue(lastOrderKey(slug), lastOrderOf(order));
        setLastOrder(lastOrderOf(order));
      }
      setCart([]);
      removeStoredValue(cartKey(slug));
      setCheckoutId(newCheckoutId());
      navigate(`/pedido/status/${order.publicToken}`, { replace: true });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível finalizar o pedido.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading)
    return (
      <main className="storefront-state">
        <div className="storefront-loader" />
        <strong>Preparando o cardápio…</strong>
      </main>
    );
  if (!store)
    return (
      <main className="storefront-state">
        <strong>Cardápio indisponível</strong>
        <p>{loadError}</p>
        <Link to="/">Voltar ao Delivery das Quebradas</Link>
      </main>
    );

  const appearance = store.settings.appearance;
  // "Peça também": as sugestões da loja que ainda não estão no carrinho (até 4).
  const upsellProducts = (store.upsellIds ?? [])
    .filter((id) => !cart.some((line) => line.productId === id))
    .map(byId)
    .filter((product): product is MenuProduct => Boolean(product && !product.soldOut))
    .slice(0, 4);

  return (
    <main className="storefront-shell">
      <header className="sf-topo">
        <div className="sf-barra">
          {viaApp ? (
            <Link className="sf-circulo" to="/pedir" aria-label="Voltar para as lojas">
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path
                  d="M15 5 8 12l7 7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </Link>
          ) : (
            <span className="sf-circulo is-vazio" aria-hidden="true" />
          )}
          <h1 className="sf-pilula">
            {store.business.logo ? (
              <img src={store.business.logo} alt="" />
            ) : (
              <span className="sf-pilula-sigla" aria-hidden="true">
                {storeInitials(store.business.name)}
              </span>
            )}
            <span>{store.business.name}</span>
          </h1>
          {appearance?.instagram ? (
            <a
              className="sf-circulo"
              href={instagramUrl(appearance.instagram)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Instagram de ${store.business.name} (@${appearance.instagram})`}
            >
              <Icon name="instagram" />
            </a>
          ) : (
            <span className="sf-circulo is-vazio" aria-hidden="true" />
          )}
        </div>
        {appearance?.cover && (
          <div className="sf-capa">
            <img src={appearance.cover} alt="" aria-hidden="true" />
          </div>
        )}
        <div className="sf-cartao-loja">
          <p className="sf-desc">
            {[
              appearance?.tagline || store.business.description,
              [store.business.city, store.business.state].filter(Boolean).join('/')
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <dl className="sf-info">
            <div className={`sf-info-status${store.settings.acceptingOrders ? ' is-open' : ''}`}>
              <dt>Agora</dt>
              <dd>
                <i aria-hidden="true" />
                {store.settings.acceptingOrders
                  ? store.opening?.text || 'Aberta'
                  : store.busyUntil
                    ? `Volta às ${new Date(store.busyUntil).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
                    : 'Fechada'}
              </dd>
            </div>
            {store.settings.deliveryEnabled && (
              <div>
                <dt>Entrega</dt>
                <dd>até {store.settings.estimatedDeliveryMinutes} min</dd>
              </div>
            )}
            {store.settings.pickupEnabled && (
              <div>
                <dt>Retirada</dt>
                <dd>{store.settings.estimatedPickupMinutes} min</dd>
              </div>
            )}
          </dl>
          {((store.opening && !store.opening.open) || cashbackOn) && (
            <div className="sf-selos">
              {store.opening && !store.opening.open && (
                <span className="storefront-closed-badge">
                  {store.opening.text}
                  {store.orderable && store.settings.scheduling?.enabled ? ' · agende seu pedido' : ''}
                </span>
              )}
              {cashbackOn && (
                <span className="storefront-cashback-badge">
                  Ganhe {String(cashbackConfig(store.settings).percent).replace('.', ',')}% de volta em cashback
                </span>
              )}
            </div>
          )}
          {tableMode && (
            <p className="storefront-table-banner">
              <b>Mesa {tableNumber}</b> Faça seu pedido por aqui: levamos até a sua mesa.
            </p>
          )}
          {store.settings.openingHours?.enabled && (
            <details className="storefront-hours">
              <summary>Horário de funcionamento</summary>
              <ul>
                {weekSummary(store.settings.openingHours).map((line) => (
                  <li key={line.days}>
                    <span>{line.days}</span>
                    <b>{line.hours}</b>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </header>

      {!checkout ? (
        <>
          {repeatNotice && (
            <div className={`storefront-repeat-notice is-${repeatNotice.tone}`} role="status">
              <p>{repeatNotice.text}</p>
              {itemCount > 0 && (
                <button type="button" className="storefront-repeat-cart" onClick={() => setCartOpen(true)}>
                  Ver carrinho
                </button>
              )}
              <button
                type="button"
                className="storefront-repeat-close"
                onClick={() => setRepeatNotice(null)}
                aria-label="Fechar aviso"
              >
                ×
              </button>
            </div>
          )}
          {lastOrder && !tableMode && cart.length === 0 && (
            <section className="storefront-last-order" aria-label="Seu último pedido">
              <div>
                <small>
                  Seu último pedido · #{lastOrder.orderNumber}
                  {lastOrder.createdAt ? ` · ${new Date(lastOrder.createdAt).toLocaleDateString('pt-BR')}` : ''}
                </small>
                <p>
                  {lastOrder.items
                    .slice(0, 3)
                    .map((item) => `${item.quantity}× ${item.name}`)
                    .join(', ')}
                  {lastOrder.items.length > 3 ? ` e mais ${lastOrder.items.length - 3}` : ''}
                </p>
              </div>
              <div>
                <button type="button" onClick={() => repeatOrder(lastOrder.items, lastOrder.orderNumber)}>
                  Pedir de novo
                </button>
                <Link to={`/pedido/status/${lastOrder.token}`}>Acompanhar</Link>
              </div>
            </section>
          )}
          {products.length > 6 && (
            <div className="storefront-search">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar no cardápio"
                aria-label="Buscar no cardápio"
                enterKeyHint="search"
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} aria-label="Limpar a busca">
                  ×
                </button>
              )}
            </div>
          )}
          <nav className="storefront-categories" aria-label="Categorias" ref={categoryIndicator.navRef}>
            <span className="storefront-category-indicator" aria-hidden="true" style={categoryIndicator.style} />
            {categories.map((item) => (
              <button
                key={item}
                type="button"
                className={category === item && !searchTerm ? 'active' : ''}
                onClick={() => {
                  setCategory(item);
                  setSearch('');
                }}
              >
                {item}
              </button>
            ))}
          </nav>
          <div key={`${category}|${searchTerm}`} className="storefront-sections">
            {searchTerm && (
              <p className="storefront-search-result" role="status">
                {visibleProducts.length
                  ? `${visibleProducts.length} ${visibleProducts.length === 1 ? 'resultado' : 'resultados'} para "${search.trim()}"`
                  : `Nada encontrado para "${search.trim()}".`}
              </p>
            )}
            {!searchTerm && category === 'Todos' && highlightProducts.length > 0 && (
              <section className="storefront-highlights" aria-label={store.highlights!.title}>
                <h2 className="storefront-section-title">{store.highlights!.title}</h2>
                <div className="storefront-highlights-row">
                  {highlightProducts.map((product, index) => (
                    <button
                      key={product.id}
                      type="button"
                      className="storefront-highlight"
                      onClick={(event) => addProduct(product, event.currentTarget)}
                    >
                      <span className="storefront-product-visual">
                        <ProductVisual product={product} />
                        {store.highlights!.title === 'Mais pedidos' && <b>{index + 1}º</b>}
                      </span>
                      <strong>{product.name}</strong>
                      <small>
                        {product.optionGroups?.length
                          ? `A partir de ${money(startingPrice(product))}`
                          : money(startingPrice(product))}
                      </small>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {productSections.map((section) => (
              <section
                key={section.name || 'lista'}
                className="storefront-products"
                aria-label={section.name || 'Produtos'}
              >
                {section.name && <h2 className="storefront-section-title">{section.name}</h2>}
                {section.items.map((product, index) => (
                  <article
                    key={product.id}
                    className={product.soldOut ? 'is-sold-out' : undefined}
                    style={{ '--i': Math.min(index, 10) } as CSSProperties}
                  >
                    <div className="storefront-product-visual">
                      <ProductVisual product={product} />
                      {product.soldOut && <span className="storefront-sold-out">Esgotado</span>}
                    </div>
                    <div className="storefront-product-copy">
                      {!section.name && <small>{product.category}</small>}
                      <h2>{product.name}</h2>
                      <p>{product.description}</p>
                      {product.promotion && (
                        <em className="storefront-promo-tag">
                          {product.promotion.name} · até {product.promotion.until}
                        </em>
                      )}
                      <strong>
                        {product.optionGroups?.length
                          ? `A partir de ${money(startingPrice(product))}`
                          : money(startingPrice(product))}
                        {product.promotion && (
                          <s className="storefront-promo-original">{money(product.promotion.originalPrice)}</s>
                        )}
                      </strong>
                    </div>
                    {product.soldOut ? (
                      <button className="storefront-add" type="button" disabled>
                        Esgotado
                      </button>
                    ) : product.optionGroups?.length ? (
                      <button
                        className="storefront-add"
                        type="button"
                        onClick={(event) => addProduct(product, event.currentTarget)}
                      >
                        {quantityOf(product.id) ? `Escolher · ${quantityOf(product.id)} no carrinho` : 'Escolher'}
                      </button>
                    ) : quantityOf(product.id) ? (
                      <div className="storefront-stepper">
                        <button
                          type="button"
                          onClick={() => changeQuantity(lineKey(product.id), -1)}
                          aria-label={`Remover ${product.name}`}
                        >
                          −
                        </button>
                        <b key={quantityOf(product.id)}>{quantityOf(product.id)}</b>
                        <button
                          type="button"
                          onClick={(event) => addProduct(product, event.currentTarget)}
                          aria-label={`Adicionar ${product.name}`}
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      <button
                        className="storefront-add"
                        type="button"
                        onClick={(event) => addProduct(product, event.currentTarget)}
                      >
                        Adicionar
                      </button>
                    )}
                  </article>
                ))}
              </section>
            ))}
          </div>
          {!visibleProducts.length && !searchTerm && (
            <div className="storefront-empty">
              {products.length
                ? 'Nenhum produto disponível nesta categoria.'
                : 'O cardápio está sendo montado. Volte em breve!'}
            </div>
          )}
          <footer className="storefront-footer">
            <ThemeToggle />
          </footer>
        </>
      ) : (
        <form
          className="storefront-checkout"
          onSubmit={finishOrder}
          // O aviso de erro some assim que o cliente corrige algum campo.
          onChange={() => {
            if (error) setError('');
          }}
        >
          <header>
            <button type="button" onClick={() => setCheckout(false)}>
              ‹ Voltar ao cardápio
            </button>
            <div>
              <small>Finalização</small>
              <h2>{tableMode ? `Pedido da mesa ${tableNumber}` : 'Onde entregamos seu pedido?'}</h2>
            </div>
          </header>
          <section className="storefront-checkout-card">
            <h3>Seus dados</h3>
            <div className="storefront-form-grid">
              <label>
                <span>Nome</span>
                <input
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  autoComplete="name"
                  required
                />
              </label>
              <label>
                <span>
                  {WHATSAPP
                    ? tableMode
                      ? 'WhatsApp (opcional)'
                      : 'WhatsApp'
                    : tableMode
                      ? 'Celular (opcional)'
                      : 'Celular'}
                </span>
                <input
                  value={customerPhone}
                  onChange={(event) => setCustomerPhone(event.target.value)}
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="(11) 99999-9999"
                  required={!tableMode}
                />
              </label>
            </div>
            {!tableMode && (
              <p className="storefront-field-hint">
                {WHATSAPP
                  ? `Se o pedido não for concluído, ${store.business.name} pode te chamar no WhatsApp para ajudar.`
                  : `${store.business.name} usa este número só para falar com você sobre o pedido.`}
              </p>
            )}
          </section>
          {cashbackVerify?.can && (
            <section className="storefront-checkout-card storefront-cashback storefront-cashback-verify">
              <strong>Tem cashback nesta loja?</strong>
              <small>
                {cashbackVerify.sent
                  ? 'Digite o código de 6 números que chegou no seu WhatsApp.'
                  : 'Para ver e usar o seu saldo, confirme o seu WhatsApp com um código.'}
              </small>
              {cashbackVerify.sent ? (
                <div className="storefront-cashback-code">
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={cashbackVerify.code}
                    onChange={(event) =>
                      setCashbackVerify({ ...cashbackVerify, code: event.target.value.replace(/\D/g, '') })
                    }
                    aria-label="Código do WhatsApp"
                    placeholder="000000"
                  />
                  <button
                    type="button"
                    disabled={cashbackVerify.busy || cashbackVerify.code.length !== 6}
                    onClick={() => void confirmCashbackCode()}
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    className="is-link"
                    disabled={cashbackVerify.busy}
                    onClick={() => void sendCashbackCode()}
                  >
                    Mandar de novo
                  </button>
                </div>
              ) : (
                <div className="storefront-cashback-code">
                  <button type="button" disabled={cashbackVerify.busy} onClick={() => void sendCashbackCode()}>
                    {cashbackVerify.busy ? 'Enviando…' : 'Receber código no WhatsApp'}
                  </button>
                </div>
              )}
              {cashbackVerify.message && <small role="alert">{cashbackVerify.message}</small>}
            </section>
          )}
          {cashback && cashback.balance > 0 && (
            <section className="storefront-checkout-card storefront-cashback">
              <label>
                <input
                  type="checkbox"
                  checked={useCashback}
                  onChange={(event) => setUseCashback(event.target.checked)}
                />
                <span>
                  <strong>Você tem {money(cashback.balance)} de cashback</strong>
                  <small>
                    {cashbackUsable > 0
                      ? `Usar ${money(cashbackUsable)} neste pedido`
                      : 'Nada a descontar neste pedido'}
                    {cashback.nextExpiry
                      ? ` · ${money(cashback.nextExpiry.amount)} vence em ${new Date(cashback.nextExpiry.expiresAt).toLocaleDateString('pt-BR')}`
                      : ''}
                  </small>
                </span>
              </label>
            </section>
          )}
          {!tableMode && (
            <section className="storefront-checkout-card">
              <h3>Como você quer receber?</h3>
              <div className="storefront-choice-grid">
                <button
                  type="button"
                  className={fulfillment === 'delivery' ? 'active' : ''}
                  disabled={!store.settings.deliveryEnabled}
                  onClick={() => setFulfillment('delivery')}
                >
                  Entrega <small>Receba no seu endereço</small>
                </button>
                <button
                  type="button"
                  className={fulfillment === 'pickup' ? 'active' : ''}
                  disabled={!store.settings.pickupEnabled}
                  onClick={() => setFulfillment('pickup')}
                >
                  Retirada <small>Busque no balcão</small>
                </button>
              </div>
              {!store.settings.deliveryEnabled && (
                <p className="storefront-field-hint">
                  {store.business.name} ainda não faz entregas pelo cardápio digital. Por enquanto, só retirada no
                  local.
                </p>
              )}
              {fulfillment === 'delivery' && store.campanhaFrete && (
                <p className="storefront-campanha">
                  {store.campanhaFrete.tipo === 'gratis'
                    ? `Frete grátis hoje · ${store.campanhaFrete.nome}`
                    : `Desconto no frete · ${store.campanhaFrete.nome}`}
                </p>
              )}
              {fulfillment === 'delivery' && store.gorjeta && (
                <div className="storefront-gorjeta" role="radiogroup" aria-label="Gorjeta para o entregador">
                  <span>Gorjeta para o entregador (opcional, vai 100% para ele)</span>
                  <div>
                    {[0, ...store.gorjeta.opcoesCentavos].map((centavos) => (
                      <button
                        key={centavos}
                        type="button"
                        role="radio"
                        aria-checked={Math.round(gorjeta * 100) === centavos}
                        className={Math.round(gorjeta * 100) === centavos ? 'active' : ''}
                        onClick={() => setGorjeta(centavos / 100)}
                      >
                        {centavos ? money(centavos / 100) : 'Sem gorjeta'}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {fulfillment === 'delivery' && <p className="storefront-aviso-predio">{AVISO_DO_PREDIO}</p>}
              {fulfillment === 'delivery' && (
                <div className="storefront-address">
                  <label className="storefront-cep">
                    <span>CEP obrigatório</span>
                    <span>
                      <input
                        value={address.cep}
                        onChange={(event) => {
                          updateAddress({ cep: event.target.value });
                          setCepError('');
                        }}
                        inputMode="numeric"
                        autoComplete="postal-code"
                        maxLength={9}
                        placeholder="00000-000"
                        required
                      />
                      {cepLoading && (
                        <em className="storefront-cep-status" role="status">
                          Buscando endereço…
                        </em>
                      )}
                    </span>
                  </label>
                  {cepError && (
                    <p className="storefront-delivery-feedback is-error" role="alert">
                      {cepError}
                    </p>
                  )}
                  <label>
                    <span>Rua</span>
                    <input
                      value={address.street}
                      onChange={(event) => updateAddress({ street: event.target.value })}
                      autoComplete="address-line1"
                      required
                    />
                  </label>
                  <div>
                    <label>
                      <span>Número</span>
                      <input
                        value={address.number}
                        onChange={(event) => updateAddress({ number: event.target.value })}
                        required
                      />
                    </label>
                    <label>
                      <span>Complemento</span>
                      <input
                        value={address.complement}
                        onChange={(event) => updateAddress({ complement: event.target.value })}
                        autoComplete="address-line2"
                      />
                    </label>
                  </div>
                  <label>
                    <span>Bairro</span>
                    <input
                      value={address.neighborhood}
                      onChange={(event) => updateAddress({ neighborhood: event.target.value })}
                    />
                  </label>
                  <div>
                    <label>
                      <span>Cidade</span>
                      <input
                        value={address.city}
                        onChange={(event) => updateAddress({ city: event.target.value })}
                        autoComplete="address-level2"
                        required
                      />
                    </label>
                    <label className="storefront-state-field">
                      <span>UF</span>
                      <input
                        value={address.state}
                        maxLength={2}
                        onChange={(event) => updateAddress({ state: event.target.value.toUpperCase() })}
                        autoComplete="address-level1"
                        required
                      />
                    </label>
                  </div>
                  {!deliveryAddressComplete && (
                    <p className="storefront-address-requirement">
                      Digite o CEP: rua, bairro e cidade são preenchidos sozinhos. A taxa de entrega aparece assim que
                      você informar o número.
                    </p>
                  )}
                  {deliveryAddressComplete && <DeliveryQuoteFeedback quote={quote} />}
                </div>
              )}
            </section>
          )}
          {canSchedule && (
            <section className="storefront-checkout-card storefront-schedule">
              <h3>Quando?</h3>
              <div className="storefront-choice-grid">
                <button
                  type="button"
                  className={!scheduling ? 'active' : ''}
                  disabled={mustSchedule}
                  onClick={() => setWhen('now')}
                >
                  O quanto antes{' '}
                  <small>
                    {mustSchedule
                      ? 'Loja fechada agora'
                      : `${fulfillment === 'delivery' ? 'Entrega' : 'Retirada'} em até ${fulfillment === 'delivery' ? store.settings.estimatedDeliveryMinutes : store.settings.estimatedPickupMinutes} min`}
                  </small>
                </button>
                <button type="button" className={scheduling ? 'active' : ''} onClick={() => setWhen('later')}>
                  Agendar <small>Escolha dia e horário</small>
                </button>
              </div>
              {scheduling && (
                <div className="storefront-schedule-pickers">
                  <div className="storefront-schedule-days" role="tablist" aria-label="Dia">
                    {scheduleDays.map((day) => (
                      <button
                        key={day.day}
                        type="button"
                        role="tab"
                        aria-selected={selectedDay?.day === day.day}
                        className={selectedDay?.day === day.day ? 'active' : ''}
                        onClick={() => {
                          setScheduleDay(day.day);
                          setScheduleSlot('');
                        }}
                      >
                        {day.label}
                      </button>
                    ))}
                  </div>
                  <div className="storefront-schedule-slots">
                    {selectedDay?.slots.map((slot) => (
                      <button
                        key={slot.value}
                        type="button"
                        className={selectedSlot === slot.value ? 'active' : ''}
                        onClick={() => setScheduleSlot(slot.value)}
                      >
                        {slot.time}
                      </button>
                    ))}
                  </div>
                  {selectedSlot && (
                    <p className="storefront-schedule-chosen">Agendado para {scheduleLabel(selectedSlot)}.</p>
                  )}
                </div>
              )}
            </section>
          )}
          <section className="storefront-checkout-card">
            <h3>Pagamento</h3>
            {fulfillment === 'delivery' && !tableMode && regraDaPorta?.mensagem && (
              <p className={`storefront-aviso-predio${regraDaPorta.soPix ? ' is-forte' : ''}`} role="status">
                {regraDaPorta.mensagem}
              </p>
            )}
            <div className="storefront-payment">
              {(
                [
                  [
                    'pix',
                    store.pixAutomatic
                      ? 'Pix (QR Code logo depois do pedido, confirmação na hora)'
                      : store.settings.pix?.enabled
                        ? 'Pix (QR Code logo depois do pedido)'
                        : // Sem Pix online: o cliente paga o Pix na hora de receber (entregador, balcão ou mesa).
                          tableMode
                          ? 'Pix na mesa'
                          : fulfillment === 'pickup'
                            ? 'Pix na retirada'
                            : 'Pix na entrega'
                  ],
                  [
                    'card',
                    tableMode ? 'Cartão na mesa' : fulfillment === 'pickup' ? 'Cartão na retirada' : 'Cartão na entrega'
                  ],
                  ['cash', 'Dinheiro']
                ] as const
              )
                .filter(([value]) => accepts(store.settings, value))
                .map(([value, label]) => (
                  <label key={value}>
                    <input
                      type="radio"
                      name="payment"
                      value={value}
                      checked={payment === value}
                      onChange={() => setPayment(value)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
            </div>
            {payment === 'cash' && (
              <label className="storefront-change">
                <span>Troco para quanto?</span>
                <input
                  value={changeFor}
                  onChange={(event) => setChangeFor(event.target.value)}
                  inputMode="decimal"
                  placeholder="100,00"
                />
              </label>
            )}
            <label className="storefront-note">
              <span>Observações</span>
              <textarea
                value={note}
                maxLength={500}
                rows={3}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Ex.: sem cebola, tocar o interfone…"
              />
            </label>
          </section>
          {store.couponsAvailable && (
            <section className="storefront-checkout-card storefront-coupon">
              <h3>Cupom de desconto</h3>
              {coupon ? (
                <div className="storefront-coupon-applied">
                  <div>
                    <strong>{coupon.code}</strong>
                    <small>{coupon.description}</small>
                  </div>
                  <button type="button" onClick={removeCoupon}>
                    Remover
                  </button>
                </div>
              ) : (
                <div className="storefront-coupon-field">
                  <input
                    value={couponInput}
                    onChange={(event) => {
                      setCouponInput(event.target.value.toUpperCase());
                      setCouponFeedback('');
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void applyCoupon();
                      }
                    }}
                    placeholder="Digite o código"
                    maxLength={24}
                    autoCapitalize="characters"
                    aria-label="Código do cupom"
                  />
                  <button type="button" onClick={() => void applyCoupon()} disabled={couponLoading}>
                    {couponLoading ? 'Conferindo…' : 'Aplicar'}
                  </button>
                </div>
              )}
              {!coupon && store.welcomeCoupon && (
                <button
                  type="button"
                  className="storefront-welcome-coupon"
                  onClick={() => {
                    setCouponInput(store.welcomeCoupon!.code);
                    setCouponFeedback('');
                  }}
                >
                  Primeira compra aqui? Use o cupom <strong>{store.welcomeCoupon.code}</strong>:{' '}
                  {store.welcomeCoupon.description.toLowerCase()}.
                </button>
              )}
              {(couponIssue || (!coupon && couponFeedback)) && (
                <p className="storefront-coupon-feedback is-error" role="status">
                  {couponIssue || couponFeedback}
                </p>
              )}
            </section>
          )}
          <section className="storefront-order-summary">
            <h3>Resumo</h3>
            {cartItems.map((item) => (
              <div key={item.key}>
                <span>
                  {item.quantity}× {item.name}
                  {itemDetails(item) && <small className="storefront-item-details">{itemDetails(item)}</small>}
                </span>
                <b>{money(item.price * item.quantity)}</b>
              </div>
            ))}
            <div>
              <span>Subtotal</span>
              <b>{money(subtotal)}</b>
            </div>
            <div>
              <span>{tableMode ? 'Mesa' : 'Entrega'}</span>
              <b>
                {tableMode
                  ? `Nº ${tableNumber}`
                  : fulfillment === 'pickup'
                    ? money(0)
                    : quote.status === 'ready'
                      ? money(quote.fee)
                      : quote.status === 'loading'
                        ? 'Calculando…'
                        : 'A calcular'}
              </b>
            </div>
            {gorjetaValida > 0 && (
              <div>
                <span>Gorjeta do entregador</span>
                <b>{money(gorjetaValida)}</b>
              </div>
            )}
            {discount > 0 && (
              <div className="storefront-discount">
                <span>Desconto ({coupon!.code})</span>
                <b>− {money(discount)}</b>
              </div>
            )}
            {cashbackApplied > 0 && (
              <div className="storefront-discount">
                <span>Cashback</span>
                <b>− {money(cashbackApplied)}</b>
              </div>
            )}
            <strong>
              <span>Total</span>
              <b>{money(orderTotal)}</b>
            </strong>
            {cashbackPreview && (
              <p className="storefront-cashback-earn">
                Você ganha {money(cashbackPreview.amount)} de cashback quando o pedido for concluído.
              </p>
            )}
          </section>
          {error && (
            <p className="storefront-error" role="alert">
              {error}
            </p>
          )}
          {/* Consentimento para ofertas (LGPD): começa desmarcado; sem ele, só as mensagens do próprio pedido. */}
          {WHATSAPP && (
            <label className="storefront-optin">
              <input
                type="checkbox"
                checked={marketingOptIn}
                onChange={(event) => setMarketingOptIn(event.target.checked)}
              />
              <span>
                Quero receber ofertas e cupons da {store.business.name} no WhatsApp. Para sair, é só responder “SAIR”.
              </span>
            </label>
          )}
          <p className="storefront-privacy">
            Seu nome, WhatsApp e endereço são usados por {store.business.name} para preparar, entregar e acompanhar este
            pedido.{' '}
            <Link to="/privacidade" target="_blank">
              Política de privacidade
            </Link>
          </p>
          <button className="storefront-finish" disabled={submitting || !storeTakesOrder || !deliveryReady}>
            {submitting
              ? 'Enviando pedido…'
              : scheduling && !selectedSlot
                ? 'Escolha o horário do agendamento'
                : deliveryReady
                  ? `${scheduling ? 'Agendar pedido' : 'Fazer pedido'} · ${money(orderTotal)}`
                  : quote.status === 'loading'
                    ? 'Calculando a entrega…'
                    : quote.status === 'error'
                      ? 'Entrega indisponível para este endereço'
                      : 'Informe o endereço para continuar'}
          </button>
        </form>
      )}

      {!checkout && itemCount > 0 && (
        <button className="storefront-cart-bar" type="button" onClick={() => setCartOpen(true)}>
          <b>{itemCount}</b>
          <span>Ver carrinho</span>
          <strong>{money(subtotal)}</strong>
        </button>
      )}
      {choosing &&
        (() => {
          const editing = choosing.editKey ? cart.find((line) => line.key === choosing.editKey) : undefined;
          return (
            <ProductOptionsDialog
              product={choosing.product}
              initial={
                editing ? { selection: editing.options, quantity: editing.quantity, note: editing.note } : undefined
              }
              confirmLabel={editing ? 'Salvar' : 'Adicionar'}
              onClose={() => setChoosing(null)}
              onConfirm={(choices) => confirmChoice(choosing.product, choices, choosing.editKey)}
            />
          );
        })()}
      {pedirConta && precisaConta && <EntradaCliente emJanela onFechar={() => setPedirConta(false)} />}
      {cartOpen && (
        <div className="storefront-cart-backdrop" role="presentation" onMouseDown={() => setCartOpen(false)}>
          <aside
            className="storefront-cart"
            role="dialog"
            aria-modal="true"
            aria-label="Carrinho"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <small>{store.business.name}</small>
                <h2>Sua sacola</h2>
              </div>
              <button type="button" onClick={() => setCartOpen(false)} aria-label="Fechar">
                ×
              </button>
            </header>
            <div className="storefront-cart-items">
              {cartItems.map((item) => (
                <article key={item.key}>
                  <span className="sf-sacola-foto" aria-hidden="true">
                    <ProductVisual product={item.product} />
                  </span>
                  <div>
                    <strong>{item.name}</strong>
                    {itemDetails(item) && <small className="storefront-item-details">{itemDetails(item)}</small>}
                    {item.product.optionGroups?.length ? (
                      <button
                        type="button"
                        className="storefront-item-edit"
                        onClick={() => setChoosing({ product: item.product, editKey: item.key })}
                      >
                        Alterar
                      </button>
                    ) : null}
                    <span>{money(item.price * item.quantity)}</span>
                  </div>
                  <div className="storefront-stepper">
                    <button
                      type="button"
                      onClick={() => changeQuantity(item.key, -1)}
                      aria-label={`Diminuir ${item.name}`}
                    >
                      −
                    </button>
                    <b>{item.quantity}</b>
                    <button
                      type="button"
                      onClick={() => changeQuantity(item.key, 1)}
                      aria-label={`Aumentar ${item.name}`}
                    >
                      ＋
                    </button>
                  </div>
                </article>
              ))}
            </div>
            {upsellProducts.length > 0 && (
              <div className="storefront-upsell">
                <small>Peça também</small>
                <div>
                  {upsellProducts.map((product) => (
                    <button
                      key={product.id}
                      type="button"
                      onClick={(event) => addProduct(product, event.currentTarget)}
                      aria-label={`Adicionar ${product.name}`}
                    >
                      <span className="storefront-product-visual">
                        <ProductVisual product={product} />
                      </span>
                      <span>
                        <strong>{product.name}</strong>
                        <small>{money(startingPrice(product))}</small>
                      </span>
                      <b aria-hidden="true">+</b>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <footer>
              <div>
                <span>Subtotal</span>
                <strong>{money(subtotal)}</strong>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCartOpen(false);
                  if (precisaConta) return setPedirConta(true);
                  setCheckout(true);
                  trackMetaEvent('InitiateCheckout', {
                    value: Math.round(subtotal * 100) / 100,
                    currency: 'BRL',
                    content_type: 'product',
                    content_ids: [...new Set(cartItems.map((item) => item.id))],
                    num_items: itemCount
                  });
                  window.scrollTo({ top: 0 });
                }}
              >
                Continuar
              </button>
            </footer>
          </aside>
        </div>
      )}
    </main>
  );
}

/** Situação do cálculo automático da taxa de entrega. */
function DeliveryQuoteFeedback({ quote }: { quote: DeliveryQuoteState }) {
  if (quote.status === 'loading')
    return (
      <p className="storefront-delivery-feedback is-loading" role="status">
        Calculando a taxa de entrega…
      </p>
    );
  if (quote.status === 'ready')
    return (
      <p className="storefront-delivery-feedback is-success" role="status">
        {quote.fee > 0 ? `Taxa de entrega: ${money(quote.fee)}` : 'Entrega grátis para este endereço'}
      </p>
    );
  if (quote.status === 'error')
    return (
      <p className="storefront-delivery-feedback is-error" role="alert">
        {quote.message}
      </p>
    );
  return null;
}

/** Moto da etapa "Saiu para entrega", andando pela estradinha. */
function MotoIcon() {
  return (
    <svg viewBox="0 0 34 22">
      <circle cx="7" cy="16" r="4" />
      <circle cx="27" cy="16" r="4" />
      <path d="M7 16h10l4-7h4.5l1.5 7M13 9.5h6M23.5 9 21 4h-3" />
    </svg>
  );
}

/** Etapas que o cliente acompanha. Na retirada e na mesa não há "saiu para entrega": de pronto vai a concluído. */
export function trackingStepsFor(fulfillment: StorefrontOrder['fulfillment']) {
  const steps: Array<{ status: StorefrontOrder['status']; label: string }> = [
    { status: 'waiting', label: 'Pedido recebido' },
    { status: 'preparing', label: 'Em preparo' },
    { status: 'ready', label: fulfillment === 'pickup' ? 'Pronto para retirada' : 'Pronto' }
  ];
  if (fulfillment === 'delivery') steps.push({ status: 'delivery', label: 'Saiu para entrega' });
  steps.push({ status: 'finished', label: 'Concluído' });
  return steps;
}

export function StorefrontOrderTracking() {
  const { token = '' } = useParams();
  const carregarChat = useCallback(async () => (await api.chatDoPedido(token)).mensagens, [token]);
  const enviarChat = useCallback((texto: string) => api.enviarChatDoPedido(token, texto), [token]);
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [error, setError] = useState('');
  // Pedido concluído ou cancelado não muda mais: o acompanhamento para de consultar o servidor.
  const settled = order?.status === 'finished' || order?.status === 'cancelled';
  useEffect(() => {
    let active = true;
    const load = () =>
      api
        .publicStorefrontOrder(token)
        .then((value) => {
          if (active) setOrder(value);
        })
        .catch((reason) => {
          if (active) setError(reason instanceof Error ? reason.message : 'Pedido não encontrado.');
        });
    void load();
    if (settled) return () => void (active = false);
    // Com a aba escondida não consulta; ao voltar para ela, atualiza na hora.
    const loadWhenVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = window.setInterval(loadWhenVisible, 10_000);
    document.addEventListener('visibilitychange', loadWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', loadWhenVisible);
    };
  }, [token, settled]);
  // Pixel da Meta: a compra conta quando o pedido é pago ou concluído (o servidor também a envia).
  useEffect(() => {
    if (!order?.metaPixelId || !order.storeSlug) return;
    initMetaPixel(order.storeSlug, order.metaPixelId);
    trackMetaPurchase(order);
  }, [order]);
  // Guarda este pedido como o "último pedido" da loja neste navegador (cartão do cardápio e "Pedir de novo").
  useEffect(() => {
    if (order?.storeSlug && order.fulfillment !== 'table')
      saveStoredValue(lastOrderKey(order.storeSlug), lastOrderOf(order));
  }, [order]);
  if (!order)
    return (
      <main className="storefront-state">
        <div className="storefront-loader" />
        <strong>{error || 'Buscando seu pedido…'}</strong>
      </main>
    );
  const trackingSteps = trackingStepsFor(order.fulfillment);
  // Pedido de antes da etapa "pronto" (retirada em "delivery") conta como pronto.
  const currentIndex = Math.max(
    trackingSteps.findIndex((step) => step.status === order.status),
    order.status === 'delivery' ? trackingSteps.findIndex((step) => step.status === 'ready') : -1
  );
  const canReview = order.status === 'delivery' || order.status === 'finished';
  const stepClass = (index: number) =>
    [index <= currentIndex ? 'active' : '', index === currentIndex && order.status !== 'finished' ? 'is-current' : '']
      .filter(Boolean)
      .join(' ');
  return (
    <main className="storefront-tracking">
      <section>
        <div className="storefront-success-mark">
          <SuccessCheck />
        </div>
        <small>Pedido confirmado</small>
        <h1>Pedido #{customerOrderNumber(order)}</h1>
        <p>Guarde este link para acompanhar o andamento.</p>
        {order.scheduledFor && (
          <p className="storefront-scheduled-for">Agendado para {scheduleLabel(order.scheduledFor)}</p>
        )}
        <div className="storefront-tracking-total">
          <span>Total</span>
          <strong>{money(order.total)}</strong>
        </div>
        {/* O cliente manda a mensagem pronta para a loja: a partir dela, recebe cada etapa do pedido no WhatsApp. */}
        {WHATSAPP && order.storeWhatsapp && order.status !== 'cancelled' && order.status !== 'finished' && (
          <div className="storefront-whatsapp-follow">
            <a
              href={`https://wa.me/${order.storeWhatsapp}?text=${encodeURIComponent(
                `Quero acompanhar meu pedido #${customerOrderNumber(order)}`
              )}`}
              target="_blank"
              rel="noreferrer"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3Zm0 1.6a7.4 7.4 0 1 1-3.8 13.8l-.3-.2-2.7.7.7-2.6-.2-.3A7.4 7.4 0 0 1 12 4.6Zm-3 3.6c-.2 0-.5 0-.7.3-.3.3-.9.9-.9 2.1s.9 2.4 1 2.6c.1.2 1.8 2.8 4.4 3.8 2.2.9 2.6.7 3.1.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.5-.3-1.7-.8c-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1-.3-.1-1.1-.4-2-1.3-.8-.7-1.3-1.5-1.4-1.8-.2-.3 0-.4.1-.5l.4-.5.3-.4v-.5l-.8-1.9c-.2-.5-.4-.4-.6-.4H9Z" />
              </svg>
              Acompanhar pelo WhatsApp
            </a>
            <small>
              Abre o WhatsApp da loja com a mensagem pronta: é só tocar em enviar para receber cada etapa do pedido.
            </small>
          </div>
        )}
        {order.status !== 'cancelled' && order.status !== 'finished' && <AvisoNoCelular token={token} />}
        <ol>
          {trackingSteps.map((step, index) => (
            <li key={step.status} className={stepClass(index)} style={{ '--i': index } as CSSProperties}>
              <i>{index < currentIndex || order.status === 'finished' ? '✓' : index + 1}</i>
              <span>{step.label}</span>
              {step.status === 'delivery' && order.status === 'delivery' && order.fulfillment === 'delivery' && (
                <span className="storefront-moto-road" aria-hidden="true">
                  <MotoIcon />
                </span>
              )}
            </li>
          ))}
        </ol>
        {order.esperaNaPorta && order.status === 'delivery' && (
          // Entregador da rede no endereço e o cliente não atendeu: começou a espera de 10 minutos.
          <p className="storefront-portaria" role="alert">
            <b>O entregador está no seu endereço.</b> Você tem até{' '}
            {new Date(order.esperaNaPorta.ate).toLocaleTimeString('pt-BR', {
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'America/Sao_Paulo'
            })}{' '}
            para descer e receber o pedido.
          </p>
        )}
        {order.fulfillment === 'delivery' && ['preparing', 'ready', 'delivery'].includes(order.status) && (
          <p className="storefront-aviso-predio">{AVISO_DO_PREDIO}</p>
        )}
        {order.deliveryCode && ['preparing', 'ready', 'delivery'].includes(order.status) && (
          // Entrega pela rede, paga pelo app: o cliente diz este código ao entregador na porta.
          <p className="storefront-codigo-entrega">
            Código de entrega: <b>{order.deliveryCode}</b>
            <small>Diga ao entregador quando ele chegar.</small>
          </p>
        )}
        {(order.deliveryMode === 'network' || order.clienteAusente) && (
          <ConversaDoPedido token={order.publicToken} ausencia={order.clienteAusente} />
        )}
        {order.status === 'delivery' && order.courierLocation && (
          <Suspense fallback={null}>
            <CourierMap location={order.courierLocation} destination={order.address} />
          </Suspense>
        )}
        {order.status === 'cancelled' && (
          <p className="storefront-error">
            Este pedido foi cancelado
            {order.cancelReason && order.cancelReason !== 'other' ? ` · ${cancelReasonLabel(order.cancelReason)}` : ''}.
            Em caso de dúvida, fale com a loja.
          </p>
        )}
        {order.pixCharge && order.pixCharge.status !== 'failed' && (
          <AutomaticPixCard
            charge={order.pixCharge}
            orderNumber={customerOrderNumber(order)}
            token={token}
            onRenewed={(charge) => setOrder((current) => current && { ...current, pixCharge: charge })}
          />
        )}
        {!order.pixCharge?.code && order.pixAutomatic && (!order.pixCharge || order.pixCharge.status === 'failed') && (
          <PixRetry
            token={token}
            hasStaticPix={Boolean(order.pix)}
            onRenewed={(charge) => setOrder((current) => current && { ...current, pixCharge: charge, pix: undefined })}
          />
        )}
        {order.pix && (
          <PixPaymentCard
            pix={order.pix}
            orderNumber={customerOrderNumber(order)}
            claimed={Boolean(order.pixClaimedAt)}
            token={token}
            onClaimed={() => setOrder((current) => current && { ...current, pixClaimedAt: new Date().toISOString() })}
          />
        )}
        {order.paidAt && order.onlinePayment?.status === 'paid' ? (
          <p className="storefront-pix-paid">Pagamento confirmado ✓</p>
        ) : (
          order.payment === 'pix' &&
          order.paidAt && <p className="storefront-pix-paid">Pagamento Pix confirmado pela loja ✓</p>
        )}
        {canReview && (
          <OrderReviewForm
            order={order}
            token={token}
            onReviewed={(reviewed) =>
              setOrder((current) => ({
                ...reviewed,
                pix: current?.pix,
                pixCharge: current?.pixCharge,
                pixAutomatic: current?.pixAutomatic
              }))
            }
          />
        )}
        <div className="storefront-tracking-items">
          {order.items.map((item, index) => (
            <div key={`${item.productId}-${index}`}>
              <span>
                {item.quantity}× {item.name}
                {itemDetails(item) && <small className="storefront-item-details">{itemDetails(item)}</small>}
              </span>
              <b>{money(item.total)}</b>
            </div>
          ))}
          {order.deliveryFee > 0 && (
            <div>
              <span>Entrega</span>
              <b>{money(order.deliveryFee)}</b>
            </div>
          )}
          {order.discount ? (
            <div className="storefront-discount">
              <span>Desconto ({order.couponCode})</span>
              <b>− {money(order.discount)}</b>
            </div>
          ) : null}
          {order.cashbackUsed ? (
            <div className="storefront-discount">
              <span>Cashback usado</span>
              <b>− {money(order.cashbackUsed)}</b>
            </div>
          ) : null}
        </div>
        {order.cashbackEarned && order.status === 'finished' ? (
          <p className="storefront-cashback-earn">
            Você ganhou {money(order.cashbackEarned)} de cashback para o próximo pedido
            {order.cashbackExpiresAt
              ? `, válido até ${new Date(order.cashbackExpiresAt).toLocaleDateString('pt-BR')}`
              : ''}
            .
          </p>
        ) : null}
        {order.storeSlug && order.fulfillment !== 'table' && (
          <Link
            className="storefront-repeat-button"
            to={`/pedido/${order.storeSlug}?repetir=${encodeURIComponent(token)}`}
          >
            Pedir de novo
          </Link>
        )}
        <ChatPedido
          lado="cliente"
          titulo="Fale com a loja"
          vazio="Alguma dúvida sobre o pedido? Mande uma mensagem para a loja."
          fechado={order.status === 'cancelled'}
          carregar={carregarChat}
          enviar={enviarChat}
        />
        <Link to="/pedir">Ver outras lojas do Delivery das Quebradas</Link>
      </section>
    </main>
  );
}

/** Pix do pedido: QR Code, copia e cola e o aviso "Já paguei" para a loja conferir. */
function PixPaymentCard({
  pix,
  orderNumber,
  claimed,
  token,
  onClaimed
}: {
  pix: NonNullable<PublicOrder['pix']>;
  orderNumber: number;
  claimed: boolean;
  token: string;
  onClaimed: () => void;
}) {
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(pix.code, { margin: 1, width: 260 }))
      .then(setQr)
      .catch(() => setQr(''));
  }, [pix.code]);
  const copy = () => {
    void navigator.clipboard
      ?.writeText(pix.code)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      })
      .catch(() => undefined);
  };
  const claim = async () => {
    setSending(true);
    setError('');
    try {
      await api.confirmPixPayment(token);
      onClaimed();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível avisar a loja.');
    } finally {
      setSending(false);
    }
  };
  return (
    <section className="storefront-pix">
      <h2>Pague com Pix</h2>
      <p>
        {money(pix.amount)} para <b>{pix.receiver}</b> · pedido #{orderNumber}
      </p>
      {qr && <img src={qr} alt="QR Code do Pix" />}
      <label>
        <span>Pix copia e cola</span>
        <textarea readOnly value={pix.code} rows={3} onFocus={(event) => event.target.select()} />
      </label>
      <button type="button" className="storefront-pix-copy" onClick={copy}>
        {copied ? 'Copiado!' : 'Copiar código Pix'}
      </button>
      {claimed ? (
        <p className="storefront-pix-claimed">
          Avisamos a loja que você pagou. Assim que conferirem, o pedido segue normalmente.
        </p>
      ) : (
        <button type="button" className="storefront-pix-done" disabled={sending} onClick={() => void claim()}>
          {sending ? 'Avisando…' : 'Já paguei'}
        </button>
      )}
      {error && <p className="storefront-error">{error}</p>}
    </section>
  );
}

/** Contagem regressiva "mm:ss" até a expiração do Pix. */
function useCountdown(until?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  if (!until) return null;
  const left = Math.max(0, Math.ceil((Date.parse(until) - now) / 1000));
  return { left, text: `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}` };
}

/**
 * Pix automático (gateway da loja): QR dinâmico com o valor do pedido, contagem até expirar
 * e confirmação sozinha (a página recarrega a cada 10 s). Expirado, o cliente gera outro.
 */
function AutomaticPixCard({
  charge,
  orderNumber,
  token,
  onRenewed
}: {
  charge: PublicPixCharge;
  orderNumber: number;
  token: string;
  onRenewed: (charge: PublicPixCharge) => void;
}) {
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const countdown = useCountdown(charge.status === 'pending' ? charge.expiresAt : undefined);
  const expired = charge.status === 'expired' || (countdown !== null && countdown.left === 0);
  useEffect(() => {
    if (!charge.code) {
      setQr('');
      return;
    }
    void import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(charge.code!, { margin: 1, width: 260 }))
      .then(setQr)
      .catch(() => setQr(''));
  }, [charge.code]);
  const copy = () => {
    if (charge.code)
      void navigator.clipboard
        ?.writeText(charge.code)
        .then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2500);
        })
        .catch(() => undefined);
  };
  if (charge.status === 'paid' || charge.status === 'refunded' || charge.status === 'refund_pending') return null;
  if (expired)
    return (
      <section className="storefront-pix is-expired">
        <h2>O Pix expirou</h2>
        <p>O código vale por 5 minutos. Se você ainda não pagou, gere um novo Pix com o mesmo valor.</p>
        <PixRetry token={token} hasStaticPix={false} label="Gerar novo Pix" onRenewed={onRenewed} />
      </section>
    );
  if (charge.status === 'creating' || !charge.code)
    return (
      <section className="storefront-pix">
        <h2>Gerando o seu Pix…</h2>
        <p>Só um instante.</p>
      </section>
    );
  return (
    <section className="storefront-pix">
      <h2>Pague com Pix</h2>
      <p>
        {money(charge.amount)} · pedido #{orderNumber}
      </p>
      {qr && <img src={qr} alt="QR Code do Pix" />}
      <label>
        <span>Pix copia e cola</span>
        <textarea readOnly value={charge.code} rows={3} onFocus={(event) => event.target.select()} />
      </label>
      <button type="button" className="storefront-pix-copy" onClick={copy}>
        {copied ? 'Copiado!' : 'Copiar código Pix'}
      </button>
      <p className="storefront-pix-wait" role="status">
        <i aria-hidden="true" />
        Aguardando o pagamento · confirmamos sozinhos
        {countdown ? (
          <>
            {' '}
            · expira em <b>{countdown.text}</b>
          </>
        ) : null}
      </p>
    </section>
  );
}

/** Gera o Pix automático de novo (expirou ou o provedor falhou). */
function PixRetry({
  token,
  hasStaticPix,
  label,
  onRenewed
}: {
  token: string;
  hasStaticPix: boolean;
  label?: string;
  onRenewed: (charge: PublicPixCharge) => void;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const retry = async () => {
    setSending(true);
    setError('');
    try {
      onRenewed(await api.renewPixCharge(token));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível gerar o Pix.');
    } finally {
      setSending(false);
    }
  };
  const button = (
    <button type="button" className="storefront-pix-done" disabled={sending} onClick={() => void retry()}>
      {sending ? 'Gerando…' : (label ?? 'Tentar gerar o Pix de novo')}
    </button>
  );
  if (label)
    return (
      <>
        {button}
        {error && <p className="storefront-error">{error}</p>}
      </>
    );
  return (
    <section className={`storefront-pix-retry${hasStaticPix ? ' is-quiet' : ''}`}>
      <p>
        {hasStaticPix
          ? 'Não conseguimos gerar o Pix com confirmação automática. Você pode pagar pelo Pix abaixo e avisar a loja.'
          : 'Não foi possível gerar o Pix agora. Tente de novo em instantes ou fale com a loja.'}
      </p>
      {button}
      {error && <p className="storefront-error">{error}</p>}
    </section>
  );
}

const RATING_LABELS = ['Muito ruim', 'Ruim', 'Regular', 'Bom', 'Excelente'];

/** Avaliação do pedido: estrelas de 1 a 5 e um comentário opcional, uma vez por pedido. */
function OrderReviewForm({
  order,
  token,
  onReviewed
}: {
  order: StorefrontOrder;
  token: string;
  onReviewed: (order: StorefrontOrder) => void;
}) {
  const [rating, setRating] = useState(0);
  const [notaDoEntregador, setNotaDoEntregador] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  if (order.review) {
    return (
      <div className="storefront-review is-done">
        <strong>Obrigado pela avaliação!</strong>
        <span className="storefront-stars" aria-label={`${order.review.rating} de 5 estrelas`}>
          {'★'.repeat(order.review.rating)}
          <i>{'★'.repeat(5 - order.review.rating)}</i>
        </span>
        {order.review.comment && <p>“{order.review.comment}”</p>}
      </div>
    );
  }

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!rating) return setError('Escolha de 1 a 5 estrelas.');
    setSending(true);
    setError('');
    try {
      onReviewed(await api.reviewStorefrontOrder(token, rating, comment, notaDoEntregador || undefined));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível enviar a avaliação.');
    } finally {
      setSending(false);
    }
  };

  return (
    <form className="storefront-review" onSubmit={send}>
      <strong>Como foi o seu pedido?</strong>
      <div className="storefront-star-picker" role="radiogroup" aria-label="Nota do pedido">
        {RATING_LABELS.map((label, index) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={rating === index + 1}
            aria-label={`${index + 1} — ${label}`}
            className={index < rating ? 'active' : ''}
            onClick={() => {
              setRating(index + 1);
              setError('');
            }}
          >
            ★
          </button>
        ))}
      </div>
      {rating > 0 && <small>{RATING_LABELS[rating - 1]}</small>}
      {order.deliveryMode === 'network' && (
        <>
          <strong className="storefront-review-entregador">E o entregador?</strong>
          <div className="storefront-star-picker" role="radiogroup" aria-label="Nota do entregador">
            {RATING_LABELS.map((label, index) => (
              <button
                key={label}
                type="button"
                role="radio"
                aria-checked={notaDoEntregador === index + 1}
                aria-label={`Entregador: ${index + 1} — ${label}`}
                className={index < notaDoEntregador ? 'active' : ''}
                onClick={() => setNotaDoEntregador(index + 1)}
              >
                ★
              </button>
            ))}
          </div>
        </>
      )}
      <textarea
        value={comment}
        maxLength={500}
        rows={3}
        onChange={(event) => setComment(event.target.value)}
        placeholder="Conte o que achou (opcional)"
        aria-label="Comentário"
      />
      {error && (
        <p className="storefront-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={sending}>
        {sending ? 'Enviando…' : 'Enviar avaliação'}
      </button>
    </form>
  );
}
