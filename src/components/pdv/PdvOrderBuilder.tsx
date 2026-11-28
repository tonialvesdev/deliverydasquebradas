import { useEffect, useMemo, useRef, useState } from 'react';
import type { Marketplace } from '../../utils/canalDeVenda';
import { api, type StaffOrderPayload } from '../../services/api/client';
import { isNetworkError, queueOfflineOrder } from '../../services/offlineOrders';
import { assertOfflineAllowed } from '../../services/offlineLicense';
import { menuProductTone, type MenuCatalogCategory, type MenuCatalogProduct } from '../../services/menuCatalog';
import { ProductArt } from '../ProductArt';
import type { StorefrontOrder } from '../../types';
import { menuFor } from '../../utils/cardapio';
import { completeAddress, useAutoCep, useDeliveryQuote } from '../../hooks/useDeliveryQuote';
import { CategoryIcon } from './CategoryIcon';
import { money, occupiedTables as findOccupiedTables } from './orders';
import { draftKey, removeStoredValue, storedValue } from './storage';
import type { DraftExtraItem, PdvDraft, PdvFulfillment, PdvOrder } from './types';
import { Icon } from '../Icon';
import { ProductOptionsDialog } from '../ProductOptionsDialog';
import { itemDetails, startingPrice } from '../../utils/productOptions';
import type { MenuProduct, StorefrontCustomerAddress } from '../../types';
import {
  addressIdentity,
  repeatOrder,
  shortAddress,
  sinceLabel,
  type CustomerHistory
} from '../../utils/clienteFrequente';

/** Partes do endereço que mudam a taxa de entrega. */
const addressKey = (cep: string, street: string, number: string, city: string, state: string) =>
  [cep.replace(/\D/g, ''), street.trim(), number.trim(), city.trim(), state.trim().toUpperCase()].join('|');

type Props = {
  businessId: string;
  products: MenuCatalogProduct[];
  /** Ordem, pausa, horário e canal das categorias (o PDV mostra o que está liberado para ele). */
  categories: MenuCatalogCategory[];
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
export function PdvOrderBuilder({
  businessId,
  products: catalogProducts,
  categories: menuCategories,
  storefrontSlug,
  orders,
  editingOrder,
  initial,
  autoAccept,
  tableCount,
  onTableCountChange,
  onClose,
  onSaved
}: Props) {
  const editingOrderId = editingOrder?.id ?? null;
  const setTableCount = (update: number | ((current: number) => number)) =>
    onTableCountChange(typeof update === 'function' ? update(tableCount) : update);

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
  // Nome e endereço achados pelo telefone (WhatsApp ou último pedido). Só preenche o que está vazio
  // ou o que a própria busca preencheu antes; o que a equipe digitou nunca é trocado.
  const [lookupHint, setLookupHint] = useState('');
  const [history, setHistory] = useState<CustomerHistory | null>(null);
  const [repeatNotice, setRepeatNotice] = useState('');
  const autoName = useRef('');
  // CEP posto pelo próprio sistema (endereço salvo do cliente): a busca do CEP não troca a rua que o cliente já usou.
  const savedCep = useRef('');
  useEffect(() => {
    const digits = phone.replace(/\D/g, '');
    setRepeatNotice('');
    // Telefone mudou: o cartão do cliente anterior sai já (se a busca falhar, não fica o de outra pessoa).
    setHistory(null);
    if (digits.length < 10) {
      setLookupHint('');
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      api
        .customerLookup(digits)
        .then((found) => {
          if (!active) return;
          setHistory(found.history?.orders ? found.history : null);
          if (found.name && (!customer.trim() || customer === autoName.current)) {
            autoName.current = found.name;
            setCustomer(found.name);
          }
          // Quantas vezes pediu, quanto gastou e onde mora ficam no cartão do cliente logo abaixo.
          setLookupHint(
            found.source === 'whatsapp'
              ? 'Nome do WhatsApp'
              : found.source === 'order'
                ? 'Nome do último pedido'
                : 'Cliente novo'
          );
          const saved = found.address;
          if (saved?.street && !address.trim() && !cep.trim()) {
            savedCep.current = (saved.cep ?? '').replace(/\D/g, '');
            setCep(saved.cep ?? '');
            setAddress(saved.street ?? '');
            setAddressNumber(saved.number ?? '');
            setNeighborhood(saved.neighborhood ?? '');
            setCity(saved.city ?? '');
            setState(saved.state ?? '');
            setComplement(saved.complement ?? '');
          }
        })
        .catch(() => undefined);
    }, 450);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
    // Só quando o telefone muda: nome e endereço são lidos no momento da busca.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone]);
  const [fulfillment, setFulfillment] = useState<PdvFulfillment>(initial.fulfillment);
  const [selectedTable, setSelectedTable] = useState<number | null>(initial.selectedTable);
  const [payment, setPayment] = useState(initial.payment);
  // Pedido do iFood (sem a integração) ou do 99Food lançado à mão: o CRM soma as vendas de cada app.
  const [marketplace, setMarketplace] = useState<Marketplace | ''>('');
  const [note, setNote] = useState(initial.note);
  const [cepFeedback, setCepFeedback] = useState('');
  const [formError, setFormError] = useState('');
  // Endereço de quando o formulário abriu, para saber se a taxa já cobrada ainda vale.
  const [initialAddressKey] = useState(() =>
    addressKey(initial.cep, initial.address, initial.addressNumber, initial.city, initial.state)
  );
  const [savingOrder, setSavingOrder] = useState(false);
  const [choosing, setChoosing] = useState<MenuCatalogProduct | null>(null);
  const [hasSavedDraft, setHasSavedDraft] = useState(
    () => storedValue<PdvDraft | null>(draftKey(businessId), null) !== null
  );

  // O rascunho é gravado a cada alteração; só pedidos novos têm rascunho (editar não deve sobrescrevê-lo).
  const meaningful =
    Object.keys(cart).length > 0 ||
    extraItems.length > 0 ||
    Boolean(
      customer.trim() ||
        phone.trim() ||
        address.trim() ||
        cep.trim() ||
        note.trim() ||
        complement.trim() ||
        selectedTable
    );
  useDraftPersistence({
    enabled: editingOrderId === null,
    meaningful,
    businessId,
    draft: {
      cart,
      extraItems,
      customer,
      phone,
      address,
      addressNumber,
      cep,
      neighborhood,
      city,
      state,
      complement,
      fulfillment,
      selectedTable,
      payment,
      note,
      deliveryFee: null,
      deliveryFeedback: '',
      savedAt: ''
    },
    onSaved: setHasSavedDraft,
    onError: () => setFormError('Não foi possível salvar este rascunho neste computador.')
  });

  // O PDV fica aberto o dia todo: a cada minuto confere de novo os horários (a categoria "Almoço"
  // aparece às 11h e some às 15h sem precisar recarregar a tela).
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
  useEffect(() => {
    const timer = window.setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 15_000);
    return () => window.clearInterval(timer);
  }, []);
  // Pausado, fora do horário ou de categoria fora do PDV não aparece; esgotado aparece, mas não entra no pedido.
  const availableProducts = useMemo(
    () => menuFor(catalogProducts, menuCategories, 'pdv', new Date(minute * 60_000)),
    [catalogProducts, menuCategories, minute]
  );
  const categories = useMemo(
    () => ['Todos', ...Array.from(new Set(availableProducts.map((product) => product.category)))],
    [availableProducts]
  );
  const filteredProducts = useMemo(
    () =>
      availableProducts.filter((product) => {
        const inCategory = activeCategory === 'Todos' || product.category === activeCategory;
        const term = search.trim().toLocaleLowerCase('pt-BR');
        return (
          inCategory && (!term || `${product.name} ${product.description}`.toLocaleLowerCase('pt-BR').includes(term))
        );
      }),
    [activeCategory, availableProducts, search]
  );
  const cartItems = catalogProducts
    .filter((product) => cart[product.id])
    .map((product) => ({ ...product, quantity: cart[product.id] }));
  const subtotal =
    cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0) +
    extraItems.reduce((sum, item) => sum + item.price * (item.quantity ?? 1), 0);
  const hasDraftItems = cartItems.length > 0 || extraItems.length > 0;
  const draftItemCount =
    cartItems.reduce((sum, item) => sum + item.quantity, 0) +
    extraItems.reduce((sum, item) => sum + (item.quantity ?? 1), 0);
  const deliveryAddress = completeAddress({
    cep,
    street: address,
    number: addressNumber,
    complement,
    neighborhood,
    city,
    state
  });
  const deliveryAddressComplete = Boolean(deliveryAddress);
  // Ao editar um pedido, a taxa já cobrada continua valendo enquanto o endereço não mudar.
  const keepChargedFee =
    editingOrderId !== null &&
    initial.deliveryFee !== null &&
    addressKey(cep, address, addressNumber, city, state) === initialAddressKey;
  // Sem botão: a taxa é calculada sozinha assim que o endereço fica completo.
  const quote = useDeliveryQuote({
    slug: storefrontSlug,
    address: deliveryAddress,
    subtotal,
    enabled: fulfillment === 'delivery' && hasDraftItems && !keepChargedFee
  });
  const deliveryFee = keepChargedFee ? initial.deliveryFee : quote.status === 'ready' ? quote.fee : null;
  const cepLoading = useAutoCep(
    cep,
    (found) => {
      if (savedCep.current && found.cep.replace(/\D/g, '') === savedCep.current) return;
      setCep(found.cep);
      setAddress(found.street);
      setNeighborhood(found.neighborhood);
      setCity(found.city);
      setState(found.state);
      setCepFeedback(
        found.street ? 'Endereço encontrado. Falta só o número.' : 'CEP encontrado. Complete a rua e o número.'
      );
    },
    (message) => setCepFeedback(message)
  );
  const appliedDeliveryFee = fulfillment === 'delivery' ? (deliveryFee ?? 0) : 0;
  const orderTotal = subtotal + appliedDeliveryFee;
  const deliveryStatus = !deliveryAddressComplete
    ? cepFeedback
    : keepChargedFee
      ? `Taxa de entrega: ${money(initial.deliveryFee ?? 0)}`
      : !hasDraftItems
        ? 'Adicione os itens para calcular a entrega.'
        : quote.status === 'loading'
          ? 'Calculando a taxa de entrega…'
          : quote.status === 'ready'
            ? `Taxa de entrega: ${money(quote.fee)}`
            : quote.status === 'error'
              ? quote.message
              : '';
  const occupiedTables = useMemo(() => findOccupiedTables(orders), [orders]);
  const tables = Array.from({ length: tableCount }, (_, index) => index + 1);

  const changeQuantity = (id: string, delta: number) => {
    setCart((current) => {
      const quantity = (current[id] ?? 0) + delta;
      const next = { ...current };
      if (quantity <= 0) delete next[id];
      else next[id] = quantity;
      return next;
    });
  };

  /** Mudou o endereço: a taxa é recalculada sozinha; só limpa o aviso de erro. */
  const invalidateDeliveryQuote = () => setFormError('');

  /** Endereço já usado pelo cliente: um clique preenche tudo e a taxa é recalculada. */
  const applySavedAddress = (saved: StorefrontCustomerAddress | null) => {
    savedCep.current = (saved?.cep ?? '').replace(/\D/g, '');
    setCep(saved?.cep ?? '');
    setAddress(saved?.street ?? '');
    setAddressNumber(saved?.number ?? '');
    setNeighborhood(saved?.neighborhood ?? '');
    setCity(saved?.city ?? '');
    setState(saved?.state ?? '');
    setComplement(saved?.complement ?? '');
    setCepFeedback('');
    invalidateDeliveryQuote();
  };
  const currentAddressKey = addressIdentity({ cep, street: address, number: addressNumber, complement });

  /** Coloca no carrinho os itens do último pedido que ainda estão à venda. */
  const repeatLastOrder = () => {
    if (!history) return;
    const { simple, withChoices, missing } = repeatOrder(
      history.lastItems,
      availableProducts.filter((product) => !product.soldOut)
    );
    if (simple.length)
      setCart((current) => {
        const next = { ...current };
        simple.forEach((item) => (next[item.productId] = (next[item.productId] ?? 0) + item.quantity));
        return next;
      });
    if (withChoices.length)
      setExtraItems((current) => [
        ...current,
        ...withChoices.map((item, index) => ({
          id: `repetir-${Date.now()}-${current.length + index}`,
          name: item.name,
          price: item.price,
          productId: item.productId,
          quantity: item.quantity,
          options: item.options,
          note: item.note
        }))
      ]);
    const added = simple.length + withChoices.length;
    setRepeatNotice(
      !added
        ? 'Nenhum item do último pedido está à venda agora.'
        : missing.length
          ? `Itens adicionados. Fora do cardápio agora: ${missing.join(', ')}.`
          : 'Itens do último pedido adicionados ao carrinho.'
    );
    invalidateDeliveryQuote();
  };

  const handleClose = () => onClose();

  const submit = async () => {
    if (savingOrder) return;
    if (!hasDraftItems) return setFormError('Adicione pelo menos um item ao pedido.');
    if (!customer.trim()) return setFormError('Informe o nome do cliente.');
    if (fulfillment === 'delivery' && !deliveryAddressComplete)
      return setFormError('Informe CEP, rua, número, cidade e UF.');
    if (fulfillment === 'delivery' && deliveryFee === null)
      return setFormError(quote.status === 'error' ? quote.message : 'Aguarde o cálculo da taxa de entrega.');
    if (fulfillment === 'table' && !selectedTable) return setFormError('Escolha uma mesa disponível.');
    const tableOccupant = selectedTable ? occupiedTables.get(selectedTable) : undefined;
    if (fulfillment === 'table' && tableOccupant && tableOccupant.id !== editingOrderId)
      return setFormError('Esta mesa acabou de ser ocupada. Escolha outra.');

    const payload: StaffOrderPayload = {
      source: 'pdv',
      ...(marketplace && !editingOrder ? { marketplace } : {}),
      status: autoAccept ? 'preparing' : 'waiting',
      customerName: customer.trim(),
      customerPhone: phone.trim(),
      fulfillment,
      tableNumber: fulfillment === 'table' ? selectedTable! : undefined,
      address:
        fulfillment === 'delivery'
          ? {
              cep: cep.replace(/\D/g, ''),
              street: address.trim(),
              number: addressNumber.trim(),
              complement: complement.trim(),
              neighborhood: neighborhood.trim(),
              city: city.trim(),
              state: state.trim().toUpperCase()
            }
          : undefined,
      items: [
        ...cartItems.map((item) => ({
          productId: item.id,
          name: item.name,
          quantity: item.quantity,
          unitPrice: item.price
        })),
        ...extraItems.map((item) => ({
          productId: item.productId,
          name: item.name,
          quantity: item.quantity ?? 1,
          unitPrice: item.price,
          options: item.options,
          note: item.note
        }))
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
      // Sem conexão com o servidor, o pedido novo fica guardado neste computador e sobe sozinho depois.
      // Edição não entra na fila: o pedido original está no servidor e precisa dele para mudar.
      if (!editingOrder && isNetworkError(error)) {
        try {
          // Sem licença em dia (prazo sem internet passou, conta bloqueada), o pedido não fica guardado.
          await assertOfflineAllowed();
          const provisional = queueOfflineOrder(businessId, payload, Math.max(0, ...orders.map((order) => order.id)));
          removeStoredValue(draftKey(businessId));
          onSaved(provisional, { editing: undefined, itemCount: draftItemCount });
          return;
        } catch (queueError) {
          error = queueError;
        }
      }
      // O rascunho continua salvo: nada do que foi digitado se perde.
      setFormError(error instanceof Error ? error.message : 'Não foi possível salvar o pedido. Tente novamente.');
      setSavingOrder(false);
    }
  };

  return (
    <section className="pdv-panel pdv-order-builder">
      <header className="pdv-builder-header">
        <div>
          <button
            type="button"
            className="pdv-back"
            onClick={handleClose}
            aria-label={editingOrderId ? 'Voltar aos detalhes' : 'Voltar ao painel'}
          >
            ‹
          </button>
          <div>
            <p className="eyebrow">PDV</p>
            <h1>{editingOrderId ? `Editar pedido #${editingOrderId}` : 'Novo pedido'}</h1>
          </div>
        </div>
        <div className="pdv-builder-status">
          <span>{draftItemCount} itens</span>
          <strong>{money(orderTotal)}</strong>
        </div>
      </header>
      <div className="pdv-builder">
        <main className="pdv-catalog">
          <div className="pdv-catalog-tools">
            <label className="pdv-product-search">
              <span aria-hidden="true">
                <Icon name="search" />
              </span>
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar item no cardápio"
                aria-label="Buscar item no cardápio"
              />
            </label>
            <button type="button" className="pdv-drafts">
              Rascunhos <b>{hasSavedDraft ? 1 : 0}</b>
            </button>
          </div>
          <div className="pdv-category-strip" role="tablist" aria-label="Categorias do cardápio">
            {categories.map((category) => {
              const productCount =
                category === 'Todos'
                  ? availableProducts.length
                  : availableProducts.filter((product) => product.category === category).length;
              return (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeCategory === category}
                  className={activeCategory === category ? 'active' : ''}
                  onClick={() => setActiveCategory(category)}
                  key={category}
                >
                  <span className="pdv-category-icon">
                    <CategoryIcon category={category} />
                  </span>
                  <span className="pdv-category-copy">
                    <strong>{category}</strong>
                    <small>
                      {productCount} {productCount === 1 ? 'item' : 'itens'}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="pdv-products-heading">
            <div>
              <h2>{activeCategory === 'Todos' ? 'Cardápio' : activeCategory}</h2>
              <span>
                {filteredProducts.length}{' '}
                {/pizza/i.test(activeCategory)
                  ? filteredProducts.length === 1
                    ? 'sabor'
                    : 'sabores'
                  : filteredProducts.length === 1
                    ? 'opção'
                    : 'opções'}
              </span>
            </div>
            <small>Selecione um item para adicionar ao pedido</small>
          </div>
          <div className="pdv-product-grid">
            {filteredProducts.map((product) => (
              <button
                type="button"
                className={`pdv-product-card${product.soldOut ? ' is-sold-out' : ''}`}
                key={product.id}
                disabled={product.soldOut}
                title={product.soldOut ? 'Esgotado: libere no Gestor de cardápio' : undefined}
                onClick={() => (product.optionGroups?.length ? setChoosing(product) : changeQuantity(product.id, 1))}
              >
                <span
                  className={`pdv-product-symbol tone-${menuProductTone(product.id)} ${product.image ? 'has-image' : ''}`}
                >
                  {product.image ? (
                    <img src={product.image} alt="" />
                  ) : (
                    <ProductArt category={product.category} name={product.name} />
                  )}
                </span>
                <span className="pdv-product-copy">
                  <strong>{product.name}</strong>
                  <small>{product.description}</small>
                </span>
                <span className="pdv-product-price">
                  {product.soldOut ? (
                    'Esgotado'
                  ) : (
                    <>
                      {product.optionGroups?.length
                        ? `a partir de ${money(startingPrice(product))}`
                        : money(product.price)}{' '}
                      <i aria-hidden="true">
                        <Icon name="plus" />
                      </i>
                    </>
                  )}
                </span>
              </button>
            ))}
            {!filteredProducts.length && (
              <div className="pdv-product-empty">
                <strong>Nenhum item encontrado</strong>
                <span>Tente outro nome ou escolha uma categoria.</span>
              </div>
            )}
          </div>
        </main>
        <aside className="pdv-cart" aria-label="Resumo do novo pedido">
          <header>
            <div>
              <span className="pdv-cart-icon" aria-hidden="true">
                <Icon name="bag" />
              </span>
              <div>
                <h2>Itens do pedido</h2>
                <small>
                  {hasDraftItems ? `${draftItemCount} ${draftItemCount > 1 ? 'itens' : 'item'}` : 'Pedido ainda vazio'}
                </small>
              </div>
            </div>
            {hasDraftItems && (
              <button
                type="button"
                onClick={() => {
                  setCart({});
                  setExtraItems([]);
                  invalidateDeliveryQuote();
                }}
              >
                Limpar
              </button>
            )}
          </header>
          <div className="pdv-cart-items">
            {!hasDraftItems ? (
              <div className="pdv-cart-empty">
                <span aria-hidden="true">
                  <Icon name="plus" />
                </span>
                <strong>Comece pelo cardápio</strong>
                <p>Os itens selecionados aparecem aqui para você revisar.</p>
              </div>
            ) : (
              <>
                {cartItems.map((item) => (
                  <article key={item.id}>
                    <div>
                      <strong>{item.name}</strong>
                      <small>{money(item.price)} cada</small>
                    </div>
                    <div className="pdv-quantity">
                      <button
                        type="button"
                        onClick={() => changeQuantity(item.id, -1)}
                        aria-label={`Diminuir ${item.name}`}
                      >
                        −
                      </button>
                      <b>{item.quantity}</b>
                      <button
                        type="button"
                        onClick={() => changeQuantity(item.id, 1)}
                        aria-label={`Aumentar ${item.name}`}
                      >
                        +
                      </button>
                    </div>
                    <strong>{money(item.price * item.quantity)}</strong>
                  </article>
                ))}
                {extraItems.map((item) => (
                  <article key={item.id} className="pdv-extra-item">
                    <div>
                      <strong>
                        {item.quantity && item.quantity > 1 ? `${item.quantity}x ` : ''}
                        {item.name}
                      </strong>
                      <small>
                        {item.options?.length || item.note ? itemDetails(item) : 'Item preservado do pedido'}
                      </small>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setExtraItems((current) => current.filter((candidate) => candidate.id !== item.id));
                        invalidateDeliveryQuote();
                      }}
                    >
                      Remover
                    </button>
                    <strong>{money(item.price * (item.quantity ?? 1))}</strong>
                  </article>
                ))}
              </>
            )}
          </div>
          <div className="pdv-checkout">
            <div className="pdv-fulfillment">
              <button
                type="button"
                className={fulfillment === 'delivery' ? 'active' : ''}
                onClick={() => {
                  setFulfillment('delivery');
                  invalidateDeliveryQuote();
                }}
              >
                Entrega
              </button>
              <button
                type="button"
                className={fulfillment === 'pickup' ? 'active' : ''}
                onClick={() => {
                  setFulfillment('pickup');
                  invalidateDeliveryQuote();
                }}
              >
                Retirada
              </button>
              <button
                type="button"
                className={fulfillment === 'table' ? 'active' : ''}
                onClick={() => {
                  setFulfillment('table');
                  invalidateDeliveryQuote();
                }}
              >
                Mesa
              </button>
            </div>
            {fulfillment === 'table' && (
              <section className="pdv-table-picker" aria-label="Escolha uma mesa">
                <header>
                  <div>
                    <strong>Escolha uma mesa</strong>
                    <span>{tableCount} cadastradas</span>
                  </div>
                  <div className="pdv-table-legend">
                    <span>
                      <i className="free" /> Vaga
                    </span>
                    <span>
                      <i className="busy" /> Ocupada
                    </span>
                  </div>
                </header>
                <div className="pdv-table-grid">
                  {tables.map((table) => {
                    const occupied = occupiedTables.get(table);
                    const occupiedByAnother = Boolean(occupied && occupied.id !== editingOrderId);
                    return (
                      <button
                        type="button"
                        key={table}
                        disabled={occupiedByAnother}
                        className={`${occupiedByAnother ? 'is-occupied' : 'is-free'}${selectedTable === table ? ' is-selected' : ''}`}
                        onClick={() => setSelectedTable(table)}
                        aria-pressed={selectedTable === table}
                      >
                        <span>Mesa {table}</span>
                        {occupiedByAnother && occupied ? (
                          <>
                            <strong>{occupied.customer}</strong>
                            <b>{occupied.total}</b>
                          </>
                        ) : (
                          <strong>{occupied?.id === editingOrderId ? 'Mesa atual' : 'Disponível'}</strong>
                        )}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="pdv-add-table"
                  onClick={() => setTableCount((current) => Math.min(current + 1, 50))}
                  disabled={tableCount >= 50}
                >
                  <span>+</span> Adicionar mesa
                </button>
              </section>
            )}
            <div className="pdv-customer-fields">
              <label>
                <span>Nome do cliente</span>
                <input
                  value={customer}
                  onChange={(event) => setCustomer(event.target.value)}
                  placeholder="Ex.: Maria Silva"
                />
              </label>
              <label>
                <span>Telefone</span>
                <input
                  value={phone}
                  inputMode="tel"
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder="(11) 99999-9999"
                />
                {lookupHint && <small className="pdv-lookup-hint">{lookupHint}</small>}
              </label>
              {history && (
                <section className="pdv-customer-history wide" aria-label="Histórico do cliente na loja">
                  <dl>
                    <div>
                      <dt>Pedidos</dt>
                      <dd>{history.orders}</dd>
                    </div>
                    <div>
                      <dt>Total gasto</dt>
                      <dd>{money(history.spent)}</dd>
                    </div>
                    <div>
                      <dt>Média por pedido</dt>
                      <dd>{money(history.average)}</dd>
                    </div>
                    <div>
                      <dt>Último pedido</dt>
                      <dd>{sinceLabel(history.lastOrderAt)}</dd>
                    </div>
                  </dl>
                  {fulfillment === 'delivery' && history.addresses.length > 0 && (
                    <div className="pdv-saved-addresses" role="group" aria-label="Endereços que o cliente já usou">
                      {history.addresses.map((saved) => {
                        const key = addressIdentity(saved);
                        return (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={key === currentAddressKey}
                            onClick={() => applySavedAddress(saved)}
                          >
                            <Icon name="pin" />
                            <span>{shortAddress(saved)}</span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        className="is-other"
                        aria-pressed={
                          !!address.trim() &&
                          !history.addresses.some((saved) => addressIdentity(saved) === currentAddressKey)
                        }
                        onClick={() => applySavedAddress(null)}
                      >
                        Outro endereço
                      </button>
                    </div>
                  )}
                  {history.lastItems.length > 0 && !editingOrder && (
                    <div className="pdv-repeat-order">
                      <button type="button" onClick={repeatLastOrder}>
                        Repetir último pedido
                      </button>
                      <small>
                        {history.lastItems
                          .map((item) => (item.quantity > 1 ? `${item.quantity}x ${item.name}` : item.name))
                          .join(', ')}
                      </small>
                    </div>
                  )}
                  {repeatNotice && (
                    <p className="pdv-repeat-notice" role="status">
                      {repeatNotice}
                    </p>
                  )}
                </section>
              )}
              {fulfillment === 'delivery' && (
                <>
                  <label className="wide pdv-cep">
                    <span>CEP obrigatório</span>
                    <span>
                      <input
                        value={cep}
                        maxLength={9}
                        inputMode="numeric"
                        autoComplete="postal-code"
                        onChange={(event) => {
                          savedCep.current = '';
                          setCep(event.target.value);
                          setCepFeedback('');
                          invalidateDeliveryQuote();
                        }}
                        placeholder="00000-000"
                      />
                      {cepLoading && (
                        <em className="pdv-cep-status" role="status">
                          Buscando…
                        </em>
                      )}
                    </span>
                  </label>
                  <label className="wide">
                    <span>Rua</span>
                    <input
                      value={address}
                      onChange={(event) => {
                        setAddress(event.target.value);
                        invalidateDeliveryQuote();
                      }}
                      placeholder="Ex.: Rua das Flores"
                    />
                  </label>
                  <label>
                    <span>Número</span>
                    <input
                      value={addressNumber}
                      onChange={(event) => {
                        setAddressNumber(event.target.value);
                        invalidateDeliveryQuote();
                      }}
                      placeholder="400"
                    />
                  </label>
                  <label>
                    <span>Bairro</span>
                    <input
                      value={neighborhood}
                      onChange={(event) => {
                        setNeighborhood(event.target.value);
                        invalidateDeliveryQuote();
                      }}
                      placeholder="Centro"
                    />
                  </label>
                  <label>
                    <span>Cidade</span>
                    <input
                      value={city}
                      onChange={(event) => {
                        setCity(event.target.value);
                        invalidateDeliveryQuote();
                      }}
                      placeholder="Rio de Janeiro"
                    />
                  </label>
                  <label>
                    <span>UF</span>
                    <input
                      value={state}
                      maxLength={2}
                      onChange={(event) => {
                        setState(event.target.value.toUpperCase());
                        invalidateDeliveryQuote();
                      }}
                      placeholder="RJ"
                    />
                  </label>
                  <label className="wide">
                    <span>Complemento</span>
                    <input
                      value={complement}
                      onChange={(event) => setComplement(event.target.value)}
                      placeholder="Ex.: Apto. 42, bloco B ou fundos"
                    />
                  </label>
                  {deliveryStatus && (
                    <p
                      className={`pdv-delivery-feedback${quote.status === 'error' && deliveryAddressComplete && !keepChargedFee ? ' is-error' : ''}${quote.status === 'loading' && !keepChargedFee ? ' is-loading' : ''}`}
                      role="status"
                    >
                      {deliveryStatus}
                    </p>
                  )}
                </>
              )}
              <label className="wide">
                <span>Observação do pedido</span>
                <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ex.: sem cebola" />
              </label>
            </div>
            {!editingOrder && (
              <label className="pdv-payment">
                <span>Pedido veio de</span>
                <select
                  value={marketplace}
                  onChange={(event) => setMarketplace(event.target.value as Marketplace | '')}
                  aria-describedby="pdv-marketplace-hint"
                >
                  <option value="">Balcão, telefone ou mesa</option>
                  <option value="ifood">iFood</option>
                  <option value="99food">99Food</option>
                </select>
                <small id="pdv-marketplace-hint">Conta nas vendas por plataforma do CRM.</small>
              </label>
            )}
            <label className="pdv-payment">
              <span>Forma de pagamento</span>
              <select value={payment} onChange={(event) => setPayment(event.target.value)}>
                <option>Pix</option>
                <option>Cartão na entrega</option>
                <option>Cartão online</option>
                <option>Cartão</option>
                <option>Dinheiro</option>
                <option>Pagamento a confirmar</option>
              </select>
            </label>
            <div className="pdv-totals">
              <span>
                Subtotal <b>{money(subtotal)}</b>
              </span>
              <span>
                {fulfillment === 'delivery' ? 'Entrega' : fulfillment === 'table' ? 'Mesa' : 'Retirada'}{' '}
                <b>
                  {fulfillment === 'delivery'
                    ? deliveryFee !== null
                      ? money(deliveryFee)
                      : quote.status === 'loading'
                        ? 'Calculando…'
                        : 'A calcular'
                    : fulfillment === 'table'
                      ? selectedTable
                        ? `Nº ${selectedTable}`
                        : 'Não selecionada'
                      : 'Balcão'}
                </b>
              </span>
              <strong>
                Total <b>{money(orderTotal)}</b>
              </strong>
            </div>
            {formError && (
              <p className="pdv-form-error" role="alert">
                {formError}
              </p>
            )}
            <button
              type="button"
              className="pdv-create-order"
              onClick={() => void submit()}
              disabled={savingOrder || (fulfillment === 'delivery' && deliveryFee === null)}
            >
              {savingOrder ? 'Salvando…' : editingOrderId ? 'Atualizar pedido' : 'Gerar pedido'} <span>›</span>
            </button>
          </div>
        </aside>
      </div>
      {choosing && (
        <ProductOptionsDialog
          product={choosing as MenuProduct}
          onClose={() => setChoosing(null)}
          onConfirm={(choices) => {
            setExtraItems((current) => [
              ...current,
              ...choices.map((choice, index) => ({
                id: `opcoes-${Date.now()}-${current.length + index}`,
                name: choosing.name,
                price: choice.unitPrice,
                productId: choosing.id,
                quantity: choice.quantity,
                options: choice.options,
                note: choice.note || undefined
              }))
            ]);
            setChoosing(null);
            invalidateDeliveryQuote();
          }}
        />
      )}
    </section>
  );
}

/** Grava o rascunho do pedido a cada alteração (e o apaga quando o formulário volta a ficar vazio). */
function useDraftPersistence({
  enabled,
  meaningful,
  businessId,
  draft,
  onSaved,
  onError
}: {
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
      window.localStorage.setItem(
        draftKey(businessId),
        JSON.stringify({ ...JSON.parse(serialized), savedAt: new Date().toISOString() })
      );
      onSaved(true);
    } catch {
      onError();
    }
  }, [serialized, enabled, meaningful, businessId]);
}
