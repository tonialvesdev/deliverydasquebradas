import { useEffect, useMemo, useState } from 'react';
import { api, type StaffOrderPayload } from '../../services/api/client';
import { menuProductTone, type MenuCatalogProduct } from '../../services/menuCatalog';
import { ProductArt } from '../ProductArt';
import type { StorefrontCustomerAddress, StorefrontOrder } from '../../types';
import { CategoryIcon } from './CategoryIcon';
import { money, occupiedTables as findOccupiedTables } from './orders';
import { draftKey, removeStoredValue, storedValue } from './storage';
import type { DraftExtraItem, PdvDraft, PdvFulfillment, PdvOrder } from './types';
import { Icon } from '../Icon';

type Props = {
  businessId: string;
  products: MenuCatalogProduct[];
  /** Endereço público da loja, necessário para calcular a taxa de entrega. */
  storefrontSlug: string;
  /** Pedidos do quadro, para saber quais mesas estão ocupadas. */
  orders: PdvOrder[];
  /** Pedido em edição; ausente quando é um pedido novo. */
  editingOrder?: PdvOrder;
  /** Ponto de partida do formulário: rascunho salvo, pedido em edição ou formulário vazio. */
  initial: PdvDraft;
  autoAccept: boolean;
  tableCount: number;
  onTableCountChange: (count: number) => void;
  onClose: () => void;
  /** Pedido gravado no servidor. `itemCount` serve para o aviso de novo pedido. */
  onSaved: (saved: StorefrontOrder, context: { editing: PdvOrder | undefined; itemCount: number }) => void;
};

/** Formulário de novo pedido (ou de edição): cardápio, cliente, entrega, pagamento e totais. */
export function PdvOrderBuilder({ businessId, products: catalogProducts, storefrontSlug, orders, editingOrder, initial, autoAccept, tableCount, onTableCountChange, onClose, onSaved }: Props) {
  const editingOrderId = editingOrder?.id ?? null;
  const setTableCount = (update: number | ((current: number) => number)) => onTableCountChange(typeof update === 'function' ? update(tableCount) : update);

  const [activeCategory, setActiveCategory] = useState('Todos');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Record<string, number>>(initial.cart);
  const [extraItems, setExtraItems] = useState<DraftExtraItem[]>(initial.extraItems);
  const [customer, setCustomer] = useState(initial.customer);
  const [phone, setPhone] = useState(initial.phone);
  const [address, setAddress] = useState(initial.address);
  const [addressNumber, setAddressNumber] = useState(initial.addressNumber);
  const [cep, setCep] = useState(initial.cep);
  const [neighborhood, setNeighborhood] = useState(initial.neighborhood);
  const [city, setCity] = useState(initial.city);
  const [state, setState] = useState(initial.state);
  const [complement, setComplement] = useState(initial.complement);
  const [fulfillment, setFulfillment] = useState<PdvFulfillment>(initial.fulfillment);
  const [selectedTable, setSelectedTable] = useState<number | null>(initial.selectedTable);
  const [payment, setPayment] = useState(initial.payment);
  const [note, setNote] = useState(initial.note);
  const [deliveryFee, setDeliveryFee] = useState<number | null>(initial.deliveryFee);
  const [deliveryFeedback, setDeliveryFeedback] = useState(initial.deliveryFeedback);
  const [deliveryQuoteLoading, setDeliveryQuoteLoading] = useState(false);
  const [cepLoading, setCepLoading] = useState(false);
  const [formError, setFormError] = useState('');
  const [savingOrder, setSavingOrder] = useState(false);
  const [hasSavedDraft, setHasSavedDraft] = useState(() => storedValue<PdvDraft | null>(draftKey(businessId), null) !== null);

  // O rascunho é gravado a cada alteração; só pedidos novos têm rascunho (editar não deve sobrescrevê-lo).
  const meaningful = Object.keys(cart).length > 0 || extraItems.length > 0 || Boolean(customer.trim() || phone.trim() || address.trim() || cep.trim() || note.trim() || complement.trim() || selectedTable);
  useDraftPersistence({
    enabled: editingOrderId === null,
    meaningful,
    businessId,
    draft: { cart, extraItems, customer, phone, address, addressNumber, cep, neighborhood, city, state, complement, fulfillment, selectedTable, payment, note, deliveryFee, deliveryFeedback, savedAt: '' },
    onSaved: setHasSavedDraft,
    onError: () => setFormError('Não foi possível salvar este rascunho neste computador.')
  });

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
  const occupiedTables = useMemo(() => findOccupiedTables(orders), [orders]);
  const tables = Array.from({ length: tableCount }, (_, index) => index + 1);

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

  const handleClose = () => onClose();

  const submit = async () => {
    if (savingOrder) return;
    if (!hasDraftItems) return setFormError('Adicione pelo menos um item ao pedido.');
    if (!customer.trim()) return setFormError('Informe o nome do cliente.');
    if (fulfillment === 'delivery' && !deliveryAddressComplete) return setFormError('Informe CEP, rua, número, cidade e UF.');
    if (fulfillment === 'delivery' && deliveryFee === null) return setFormError('Calcule a taxa de entrega antes de gerar o pedido.');
    if (fulfillment === 'table' && !selectedTable) return setFormError('Escolha uma mesa disponível.');
    const tableOccupant = selectedTable ? occupiedTables.get(selectedTable) : undefined;
    if (fulfillment === 'table' && tableOccupant && tableOccupant.id !== editingOrderId) return setFormError('Esta mesa acabou de ser ocupada. Escolha outra.');

    const payload: StaffOrderPayload = {
      source: 'pdv',
      status: autoAccept ? 'preparing' : 'waiting',
      customerName: customer.trim(),
      customerPhone: phone.trim(),
      fulfillment,
      tableNumber: fulfillment === 'table' ? selectedTable! : undefined,
      address: fulfillment === 'delivery' ? { cep: cep.replace(/\D/g, ''), street: address.trim(), number: addressNumber.trim(), complement: complement.trim(), neighborhood: neighborhood.trim(), city: city.trim(), state: state.trim().toUpperCase() } : undefined,
      items: [
        ...cartItems.map((item) => ({ productId: item.id, name: item.name, quantity: item.quantity, unitPrice: item.price })),
        ...extraItems.map((item) => ({ name: item.name, quantity: 1, unitPrice: item.price }))
      ],
      deliveryFee: appliedDeliveryFee,
      paymentLabel: payment,
      note: note.trim() || undefined
    };
    setSavingOrder(true);
    setFormError('');
    try {
      const saved = editingOrder?.storefrontOrderId
        ? await api.updateStaffOrder(editingOrder.storefrontOrderId, payload)
        : await api.createStaffOrder(payload);
      removeStoredValue(draftKey(businessId));
      onSaved(saved, { editing: editingOrder, itemCount: draftItemCount });
    } catch (error) {
      // O rascunho continua salvo: nada do que foi digitado se perde.
      setFormError(error instanceof Error ? error.message : 'Não foi possível salvar o pedido. Tente novamente.');
      setSavingOrder(false);
    }
  };

  return (
    <section className="pdv-panel pdv-order-builder">
      <header className="pdv-builder-header">
        <div><button type="button" className="pdv-back" onClick={handleClose} aria-label={editingOrderId ? 'Voltar aos detalhes' : 'Voltar ao painel'}>‹</button><div><p className="eyebrow">PDV</p><h1>{editingOrderId ? `Editar pedido #${editingOrderId}` : 'Novo pedido'}</h1></div></div>
        <div className="pdv-builder-status"><span>{draftItemCount} itens</span><strong>{money(orderTotal)}</strong></div>
      </header>
      <div className="pdv-builder">
        <main className="pdv-catalog">
          <div className="pdv-catalog-tools">
            <label className="pdv-product-search"><span aria-hidden="true"><Icon name="search" /></span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar item no cardápio" aria-label="Buscar item no cardápio" /></label>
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
                <span className={`pdv-product-symbol tone-${menuProductTone(product.id)} ${product.image ? 'has-image' : ''}`}>{product.image ? <img src={product.image} alt="" /> : <ProductArt category={product.category} name={product.name} />}</span>
                <span className="pdv-product-copy"><strong>{product.name}</strong><small>{product.description}</small></span>
                <span className="pdv-product-price">{money(product.price)} <i aria-hidden="true"><Icon name="plus" /></i></span>
              </button>
            ))}
            {!filteredProducts.length && <div className="pdv-product-empty"><strong>Nenhum item encontrado</strong><span>Tente outro nome ou escolha uma categoria.</span></div>}
          </div>
        </main>
        <aside className="pdv-cart" aria-label="Resumo do novo pedido">
          <header><div><span className="pdv-cart-icon" aria-hidden="true"><Icon name="bag" /></span><div><h2>Itens do pedido</h2><small>{hasDraftItems ? `${draftItemCount} ${draftItemCount > 1 ? 'itens' : 'item'}` : 'Pedido ainda vazio'}</small></div></div>{hasDraftItems && <button type="button" onClick={() => { setCart({}); setExtraItems([]); invalidateDeliveryQuote(); }}>Limpar</button>}</header>
          <div className="pdv-cart-items">
            {!hasDraftItems ? <div className="pdv-cart-empty"><span aria-hidden="true"><Icon name="plus" /></span><strong>Comece pelo cardápio</strong><p>Os itens selecionados aparecem aqui para você revisar.</p></div> : <>{cartItems.map((item) => (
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
            <button type="button" className="pdv-create-order" onClick={() => void submit()} disabled={savingOrder || (fulfillment === 'delivery' && deliveryFee === null)}>{savingOrder ? 'Salvando…' : editingOrderId ? 'Atualizar pedido' : 'Gerar pedido'} <span>›</span></button>
          </div>
        </aside>
      </div>
    </section>
  );
}

/** Grava o rascunho do pedido a cada alteração (e o apaga quando o formulário volta a ficar vazio). */
function useDraftPersistence({ enabled, meaningful, businessId, draft, onSaved, onError }: {
  enabled: boolean;
  meaningful: boolean;
  businessId: string;
  draft: PdvDraft;
  onSaved: (hasDraft: boolean) => void;
  onError: () => void;
}) {
  const serialized = JSON.stringify(draft);
  useEffect(() => {
    if (!enabled) return;
    if (!meaningful) {
      removeStoredValue(draftKey(businessId));
      onSaved(false);
      return;
    }
    try {
      window.localStorage.setItem(draftKey(businessId), JSON.stringify({ ...JSON.parse(serialized), savedAt: new Date().toISOString() }));
      onSaved(true);
    } catch {
      onError();
    }
  }, [serialized, enabled, meaningful, businessId]);
}
