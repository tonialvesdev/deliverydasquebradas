import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../services/api/client';
import type { MenuProduct, PublicStorefront, StorefrontOrder } from '../types';
import './storefront.css';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cartKey = (slug: string) => `maispedido:public-cart:${slug}`;

function storedCart(slug: string): Record<string, number> {
  try { return JSON.parse(window.localStorage.getItem(cartKey(slug)) || '{}') as Record<string, number>; } catch { return {}; }
}

type AddressDraft = { cep: string; street: string; number: string; complement: string; neighborhood: string; city: string; state: string; latitude?: number; longitude?: number };
const emptyAddress: AddressDraft = { cep: '', street: '', number: '', complement: '', neighborhood: '', city: '', state: '' };

function ProductVisual({ product }: { product: MenuProduct }) {
  if (product.image) return <img src={product.image} alt="" />;
  return <span aria-hidden="true">{product.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span>;
}

export function Storefront() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const [store, setStore] = useState<PublicStorefront | null>(null);
  const [cart, setCart] = useState<Record<string, number>>(() => storedCart(slug));
  const [category, setCategory] = useState('Todos');
  const [cartOpen, setCartOpen] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [fulfillment, setFulfillment] = useState<'delivery' | 'pickup'>('delivery');
  const [address, setAddress] = useState<AddressDraft>(emptyAddress);
  const [payment, setPayment] = useState<'pix' | 'cash' | 'card'>('pix');
  const [changeFor, setChangeFor] = useState('');
  const [note, setNote] = useState('');
  const [cepLoading, setCepLoading] = useState(false);
  const [quote, setQuote] = useState<{ fee: number; minimumOrder: number; total: number } | null>(null);
  const [deliveryFeedback, setDeliveryFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    let firstLoad = true;
    const syncStorefront = () => {
      if (firstLoad) setLoading(true);
      api.publicStorefront(slug).then((value) => {
        if (!active) return;
        setStore(value);
        setError('');
      }).catch((reason) => {
        if (active && firstLoad) setError(reason instanceof Error ? reason.message : 'Cardápio indisponível.');
      }).finally(() => {
        if (!active) return;
        setLoading(false);
        firstLoad = false;
      });
    };
    const syncWhenVisible = () => { if (document.visibilityState === 'visible') syncStorefront(); };
    syncStorefront();
    const timer = window.setInterval(syncStorefront, 10_000);
    window.addEventListener('focus', syncStorefront);
    document.addEventListener('visibilitychange', syncWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', syncStorefront);
      document.removeEventListener('visibilitychange', syncWhenVisible);
    };
  }, [slug]);

  useEffect(() => { window.localStorage.setItem(cartKey(slug), JSON.stringify(cart)); }, [cart, slug]);

  const products = store?.products ?? [];
  const categories = useMemo(() => ['Todos', ...Array.from(new Set(products.map((product) => product.category)))], [products]);
  const visibleProducts = category === 'Todos' ? products : products.filter((product) => product.category === category);
  const cartItems = products.filter((product) => cart[product.id]).map((product) => ({ ...product, quantity: cart[product.id] }));
  const itemCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const deliveryAddressComplete = address.cep.replace(/\D/g, '').length === 8
    && Boolean(address.street.trim() && address.number.trim() && address.city.trim() && address.state.trim().length === 2);

  const changeQuantity = (id: string, delta: number) => {
    setQuote(null);
    setDeliveryFeedback(null);
    setCart((current) => {
      const next = { ...current };
      const quantity = (next[id] ?? 0) + delta;
      if (quantity <= 0) delete next[id]; else next[id] = Math.min(50, quantity);
      return next;
    });
  };

  const updateAddress = (changes: Partial<AddressDraft>) => {
    setAddress((current) => ({ ...current, ...changes }));
    setQuote(null);
    setDeliveryFeedback(null);
  };

  const searchCep = async () => {
    const cep = address.cep.replace(/\D/g, '');
    if (cep.length !== 8) return setError('Informe um CEP com 8 números.');
    setCepLoading(true); setError(''); setQuote(null); setDeliveryFeedback(null);
    try {
      const response = await fetch(`https://brasilapi.com.br/api/cep/v2/${cep}`);
      if (!response.ok) throw new Error('CEP não encontrado.');
      const result = await response.json() as { cep: string; street: string; neighborhood: string; city: string; state: string; location?: { coordinates?: { latitude?: string; longitude?: string } } };
      const latitudeText = result.location?.coordinates?.latitude?.trim();
      const longitudeText = result.location?.coordinates?.longitude?.trim();
      const latitude = latitudeText ? Number(latitudeText) : Number.NaN;
      const longitude = longitudeText ? Number(longitudeText) : Number.NaN;
      setAddress((current) => ({ ...current, cep: result.cep, street: result.street || current.street, neighborhood: result.neighborhood || current.neighborhood, city: result.city || current.city, state: result.state || current.state, latitude: Number.isFinite(latitude) ? latitude : undefined, longitude: Number.isFinite(longitude) ? longitude : undefined }));
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível consultar o CEP.'); }
    finally { setCepLoading(false); }
  };

  const calculateQuote = async () => {
    setError('');
    setDeliveryFeedback(null);
    if (fulfillment === 'delivery' && !deliveryAddressComplete) {
      setQuote(null);
      setDeliveryFeedback({ kind: 'error', text: 'Informe o CEP e o endereço completo para calcular a entrega.' });
      return null;
    }
    try {
      const result = await api.storefrontQuote(slug, { fulfillment, subtotal, address: fulfillment === 'delivery' ? address : undefined });
      setQuote(result);
      if (fulfillment === 'delivery') setDeliveryFeedback({ kind: 'success', text: `Sua taxa de entrega fica em ${money(result.fee)}` });
      return result;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Sinto muito, não entregamos na sua região';
      setQuote(null);
      if (fulfillment === 'delivery') setDeliveryFeedback({ kind: 'error', text: message });
      else setError(message);
      return null;
    }
  };

  const finishOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!cartItems.length) return setError('Seu carrinho está vazio.');
    if (fulfillment === 'delivery' && !deliveryAddressComplete) return setError('Informe o CEP e o endereço completo para continuar.');
    setSubmitting(true); setError('');
    try {
      const currentQuote = quote ?? await calculateQuote();
      if (!currentQuote) return;
      const order = await api.createStorefrontOrder(slug, {
        customerName, customerPhone, fulfillment, address, payment, changeFor: payment === 'cash' && changeFor ? Number(changeFor.replace(',', '.')) : undefined, note,
        items: cartItems.map((item) => ({ productId: item.id, quantity: item.quantity }))
      });
      setCart({});
      window.localStorage.removeItem(cartKey(slug));
      navigate(`/pedido/status/${order.publicToken}`, { replace: true });
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Não foi possível finalizar o pedido.'); }
    finally { setSubmitting(false); }
  };

  if (loading) return <main className="storefront-state"><div className="storefront-loader" /><strong>Preparando o cardápio…</strong></main>;
  if (!store) return <main className="storefront-state"><strong>Cardápio indisponível</strong><p>{error}</p><Link to="/">Voltar ao MaisPedido</Link></main>;

  return <main className="storefront-shell">
    <header className="storefront-hero">
      <div className="storefront-brand"><span>MP</span><div><small>Pedido direto</small><strong>{store.business.name}</strong></div></div>
      <div className={`storefront-status${store.settings.acceptingOrders ? ' is-open' : ''}`}><i />{store.settings.acceptingOrders ? 'Aceitando pedidos' : 'Fechado agora'}</div>
      <h1>Seu pedido, do seu jeito.</h1>
      <p>{store.business.description || `Cardápio de ${store.business.name}`} · {store.business.city}/{store.business.state}</p>
      <div className="storefront-estimates"><span>Entrega em até {store.settings.estimatedDeliveryMinutes} min</span><span>Retirada em {store.settings.estimatedPickupMinutes} min</span></div>
    </header>

    {!checkout ? <>
      <nav className="storefront-categories" aria-label="Categorias">{categories.map((item) => <button key={item} type="button" className={category === item ? 'active' : ''} onClick={() => setCategory(item)}>{item}</button>)}</nav>
      <section className="storefront-products" aria-label="Produtos">{visibleProducts.map((product) => <article key={product.id}>
        <div className="storefront-product-visual"><ProductVisual product={product} /></div>
        <div className="storefront-product-copy"><small>{product.category}</small><h2>{product.name}</h2><p>{product.description}</p><strong>{money(product.price)}</strong></div>
        {cart[product.id] ? <div className="storefront-stepper"><button type="button" onClick={() => changeQuantity(product.id, -1)} aria-label={`Remover ${product.name}`}>−</button><b>{cart[product.id]}</b><button type="button" onClick={() => changeQuantity(product.id, 1)} aria-label={`Adicionar ${product.name}`}>＋</button></div> : <button className="storefront-add" type="button" onClick={() => changeQuantity(product.id, 1)}>Adicionar</button>}
      </article>)}</section>
      {!visibleProducts.length && <div className="storefront-empty">Nenhum produto disponível nesta categoria.</div>}
    </> : <form className="storefront-checkout" onSubmit={finishOrder}>
      <header><button type="button" onClick={() => setCheckout(false)}>‹ Voltar ao cardápio</button><div><small>Finalização</small><h2>Onde entregamos seu pedido?</h2></div></header>
      <section className="storefront-checkout-card"><h3>Seus dados</h3><div className="storefront-form-grid"><label><span>Nome</span><input value={customerName} onChange={(event) => setCustomerName(event.target.value)} autoComplete="name" required /></label><label><span>WhatsApp</span><input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} inputMode="tel" autoComplete="tel" placeholder="(11) 99999-9999" required /></label></div></section>
      <section className="storefront-checkout-card"><h3>Como você quer receber?</h3><div className="storefront-choice-grid"><button type="button" className={fulfillment === 'delivery' ? 'active' : ''} disabled={!store.settings.deliveryEnabled} onClick={() => { setFulfillment('delivery'); setQuote(null); setDeliveryFeedback(null); }}>Entrega <small>Receba no seu endereço</small></button><button type="button" className={fulfillment === 'pickup' ? 'active' : ''} disabled={!store.settings.pickupEnabled} onClick={() => { setFulfillment('pickup'); setQuote(null); setDeliveryFeedback(null); }}>Retirada <small>Busque no balcão</small></button></div>
        {fulfillment === 'delivery' && <div className="storefront-address"><label className="storefront-cep"><span>CEP obrigatório</span><span><input value={address.cep} onChange={(event) => updateAddress({ cep: event.target.value, latitude: undefined, longitude: undefined })} inputMode="numeric" autoComplete="postal-code" maxLength={9} placeholder="00000-000" required /><button type="button" onClick={searchCep} disabled={cepLoading}>{cepLoading ? 'Buscando…' : 'Buscar'}</button></span></label><label><span>Rua</span><input value={address.street} onChange={(event) => updateAddress({ street: event.target.value })} autoComplete="address-line1" required /></label><div><label><span>Número</span><input value={address.number} onChange={(event) => updateAddress({ number: event.target.value })} required /></label><label><span>Complemento</span><input value={address.complement} onChange={(event) => updateAddress({ complement: event.target.value })} autoComplete="address-line2" /></label></div><label><span>Bairro</span><input value={address.neighborhood} onChange={(event) => updateAddress({ neighborhood: event.target.value })} /></label><div><label><span>Cidade</span><input value={address.city} onChange={(event) => updateAddress({ city: event.target.value, latitude: undefined, longitude: undefined })} autoComplete="address-level2" required /></label><label className="storefront-state-field"><span>UF</span><input value={address.state} maxLength={2} onChange={(event) => updateAddress({ state: event.target.value.toUpperCase(), latitude: undefined, longitude: undefined })} autoComplete="address-level1" required /></label></div>{!deliveryAddressComplete && <p className="storefront-address-requirement">Preencha CEP, rua, número, cidade e UF para consultar a taxa.</p>}<button className="storefront-quote-button" type="button" onClick={calculateQuote} disabled={cepLoading || !deliveryAddressComplete}>{deliveryAddressComplete ? 'Calcular entrega' : 'Preencha o endereço para calcular'}</button>{deliveryFeedback && <p className={`storefront-delivery-feedback is-${deliveryFeedback.kind}`} role={deliveryFeedback.kind === 'error' ? 'alert' : 'status'}>{deliveryFeedback.text}</p>}</div>}
      </section>
      <section className="storefront-checkout-card"><h3>Pagamento</h3><div className="storefront-payment">{([['pix', 'Pix'], ['card', 'Cartão na entrega'], ['cash', 'Dinheiro']] as const).map(([value, label]) => <label key={value}><input type="radio" name="payment" value={value} checked={payment === value} onChange={() => setPayment(value)} /><span>{label}</span></label>)}</div>{payment === 'cash' && <label className="storefront-change"><span>Troco para quanto?</span><input value={changeFor} onChange={(event) => setChangeFor(event.target.value)} inputMode="decimal" placeholder="100,00" /></label>}<label className="storefront-note"><span>Observações</span><textarea value={note} maxLength={500} rows={3} onChange={(event) => setNote(event.target.value)} placeholder="Ex.: sem cebola, tocar o interfone…" /></label></section>
      <section className="storefront-order-summary"><h3>Resumo</h3>{cartItems.map((item) => <div key={item.id}><span>{item.quantity}× {item.name}</span><b>{money(item.price * item.quantity)}</b></div>)}<div><span>Subtotal</span><b>{money(subtotal)}</b></div><div><span>Entrega</span><b>{quote ? money(quote.fee) : fulfillment === 'pickup' ? money(0) : 'A calcular'}</b></div><strong><span>Total</span><b>{money(quote?.total ?? subtotal)}</b></strong></section>
      {error && <p className="storefront-error" role="alert">{error}</p>}
      <button className="storefront-finish" disabled={submitting || !store.settings.acceptingOrders || (fulfillment === 'delivery' && !quote)}>{submitting ? 'Enviando pedido…' : fulfillment === 'delivery' && !quote ? 'Calcule a entrega para continuar' : `Fazer pedido · ${money(quote?.total ?? subtotal)}`}</button>
    </form>}

    {!checkout && itemCount > 0 && <button className="storefront-cart-bar" type="button" onClick={() => setCartOpen(true)}><b>{itemCount}</b><span>Ver carrinho</span><strong>{money(subtotal)}</strong></button>}
    {cartOpen && <div className="storefront-cart-backdrop" role="presentation" onMouseDown={() => setCartOpen(false)}><aside className="storefront-cart" role="dialog" aria-modal="true" aria-label="Carrinho" onMouseDown={(event) => event.stopPropagation()}><header><div><small>Seu pedido</small><h2>Carrinho</h2></div><button type="button" onClick={() => setCartOpen(false)} aria-label="Fechar">×</button></header><div className="storefront-cart-items">{cartItems.map((item) => <article key={item.id}><div><strong>{item.name}</strong><span>{money(item.price * item.quantity)}</span></div><div className="storefront-stepper"><button type="button" onClick={() => changeQuantity(item.id, -1)}>−</button><b>{item.quantity}</b><button type="button" onClick={() => changeQuantity(item.id, 1)}>＋</button></div></article>)}</div><footer><div><span>Subtotal</span><strong>{money(subtotal)}</strong></div><button type="button" onClick={() => { setCartOpen(false); setCheckout(true); window.scrollTo({ top: 0 }); }}>Continuar</button></footer></aside></div>}
  </main>;
}

const trackingSteps: Array<{ status: StorefrontOrder['status']; label: string }> = [
  { status: 'waiting', label: 'Pedido recebido' }, { status: 'preparing', label: 'Em preparo' }, { status: 'delivery', label: 'Saiu para entrega' }, { status: 'finished', label: 'Concluído' }
];

export function StorefrontOrderTracking() {
  const { token = '' } = useParams();
  const [order, setOrder] = useState<StorefrontOrder | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => api.publicStorefrontOrder(token).then((value) => { if (active) setOrder(value); }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Pedido não encontrado.'); });
    void load(); const timer = window.setInterval(load, 10_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [token]);
  if (!order) return <main className="storefront-state"><div className="storefront-loader" /><strong>{error || 'Buscando seu pedido…'}</strong></main>;
  const currentIndex = trackingSteps.findIndex((step) => step.status === order.status);
  return <main className="storefront-tracking"><section><div className="storefront-success-mark">✓</div><small>Pedido confirmado</small><h1>Pedido #{order.orderNumber}</h1><p>Guarde este link para acompanhar o andamento.</p><div className="storefront-tracking-total"><span>Total</span><strong>{money(order.total)}</strong></div><ol>{trackingSteps.map((step, index) => <li key={step.status} className={index <= currentIndex ? 'active' : ''}><i>{index < currentIndex ? '✓' : index + 1}</i><span>{step.label}</span></li>)}</ol>{order.status === 'cancelled' && <p className="storefront-error">Este pedido foi cancelado. Entre em contato com a loja.</p>}<div className="storefront-tracking-items">{order.items.map((item) => <div key={item.productId}><span>{item.quantity}× {item.name}</span><b>{money(item.total)}</b></div>)}</div><Link to="/">Conheça o MaisPedido</Link></section></main>;
}
