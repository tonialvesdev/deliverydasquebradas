import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type CSSProperties,
  type FormEvent
} from 'react';
import { Link } from 'react-router-dom';
import type { AccessSummary, Business, StorefrontSettings } from '../types';
import { formatPlanPrice, PLAN_CATALOG } from '../config/planos';
import { fromDraftGroups, OptionGroupsEditor, toDraftGroups, type DraftOptionGroup } from './menu/OptionGroupsEditor';
import { hasRequiredChoice, startingPrice } from '../utils/productOptions';
import { loadMenuCatalog, saveMenuCatalog, type MenuCatalogProduct } from '../services/menuCatalog';
import { api } from '../services/api/client';
import { squareImage } from '../utils/image';
import { ProductArt } from './ProductArt';
import { CategoryIcon } from './pdv/CategoryIcon';
import { Icon } from './Icon';
import { PanelFallback } from './PanelFallback';
import { allowedArea } from '../pages/dashboard/moduleCatalog';
import { MenuImportDialog } from './menu/MenuImportDialog';
import { lazyNamed } from '../utils/lazyNamed';

// Cada módulo é um arquivo à parte, baixado só quando alguém o abre (o gestor de cardápio, abaixo, é o único que fica aqui).
const KitchenDisplay = lazyNamed(() => import('./kds/KitchenDisplay'), 'KitchenDisplay');
const CouponsPanel = lazyNamed(() => import('./vendas/CouponsPanel'), 'CouponsPanel');
const PromotionsPanel = lazyNamed(() => import('./vendas/PromotionsPanel'), 'PromotionsPanel');
const InvoicesPanel = lazyNamed(() => import('./fiscal/InvoicesPanel'), 'InvoicesPanel');
const RecoveryPanel = lazyNamed(() => import('./vendas/RecoveryPanel'), 'RecoveryPanel');
const CashbackPanel = lazyNamed(() => import('./vendas/CashbackPanel'), 'CashbackPanel');
const HoursPanel = lazyNamed(() => import('./configuracoes/HoursPanel'), 'HoursPanel');
const TeamPanel = lazyNamed(() => import('./configuracoes/TeamPanel'), 'TeamPanel');
const PaymentPanel = lazyNamed(() => import('./configuracoes/PaymentPanel'), 'PaymentPanel');
const ScheduledPanel = lazyNamed(() => import('./pedidos/ScheduledPanel'), 'ScheduledPanel');
const CashPanel = lazyNamed(() => import('./pedidos/CashPanel'), 'CashPanel');
const TablesPanel = lazyNamed(() => import('./configuracoes/TablesPanel'), 'TablesPanel');
const CouriersPanel = lazyNamed(() => import('./entregadores/CouriersPanel'), 'CouriersPanel');
const SatisfactionPanel = lazyNamed(() => import('./satisfacao/SatisfactionPanel'), 'SatisfactionPanel');
const CustomersPanel = lazyNamed(() => import('./crm/CustomersPanel'), 'CustomersPanel');
const RelationshipPanel = lazyNamed(() => import('./crm/RelationshipPanel'), 'RelationshipPanel');
const SalesFunnelPanel = lazyNamed(() => import('./crm/SalesFunnelPanel'), 'SalesFunnelPanel');
const CampaignsPanel = lazyNamed(() => import('./crm/CampaignsPanel'), 'CampaignsPanel');
const AttendantPanel = lazyNamed(() => import('./ia/AttendantPanel'), 'AttendantPanel');
const StockPanel = lazyNamed(() => import('./gestao/StockPanel'), 'StockPanel');
const StatusNoticesPanel = lazyNamed(() => import('./gestao/StatusNoticesPanel'), 'StatusNoticesPanel');
const ActivityPanel = lazyNamed(() => import('./gestao/ActivityPanel'), 'ActivityPanel');
const IfoodPanel = lazyNamed(() => import('./integracoes/IfoodPanel'), 'IfoodPanel');

export type OperationsModule =
  | 'scheduled'
  | 'cash'
  | 'menu'
  | 'kds'
  | 'invoices'
  | 'advanced'
  | 'payment'
  | 'salon-settings'
  | 'robot'
  | 'coupons'
  | 'promotions'
  | 'recovery'
  | 'cashback'
  | 'hours'
  | 'team'
  | 'couriers'
  | 'satisfaction'
  | 'crm-customers'
  | 'crm-relationship'
  | 'crm-funnel'
  | 'crm-campaigns'
  | 'stock'
  | 'status-notices'
  | 'activity'
  | 'ifood';

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

const emptyProduct = {
  name: '',
  description: '',
  category: 'Combos',
  price: '',
  available: true,
  image: '',
  optionGroups: [] as DraftOptionGroup[]
};
const productCategories = ['Combos', 'Pizzas tradicionais', 'Pizzas especiais', 'Bebidas', 'Sobremesas'];

function MenuManager({ business, onBack }: { business: Business; onBack: () => void }) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [products, setProducts] = useState<MenuCatalogProduct[]>(() => loadMenuCatalog(business.id));
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const saveRequest = useRef(0);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('Todas');
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [draft, setDraft] = useState(emptyProduct);
  const [message, setMessage] = useState('');
  const [storefront, setStorefront] = useState<StorefrontSettings | null>(null);
  const storefrontUrl = storefront
    ? `${String(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '')}/pedido/${storefront.slug}`
    : '';

  useEffect(() => {
    let active = true;
    const localProducts = loadMenuCatalog(business.id);
    api
      .storefrontAdmin()
      .then(async ({ products, settings }) => {
        if (!active) return;
        setStorefront(settings);
        if (products.length) {
          setProducts(products);
          saveMenuCatalog(business.id, products);
          return;
        }
        const migrated = await api.saveStorefrontCatalog(localProducts);
        if (active) setProducts(migrated);
      })
      .catch((error) => {
        if (active) setMessage(error instanceof Error ? error.message : 'Não foi possível sincronizar o cardápio.');
      });
    return () => {
      active = false;
    };
  }, [business.id]);

  const persistProducts = (next: MenuCatalogProduct[], doneMessage = 'Cardápio publicado e atualizado.') => {
    setProducts(next);
    saveMenuCatalog(business.id, next);
    setMessage('Salvando cardápio…');
    // Cada envio leva o cardápio inteiro: em fila, o servidor recebe na ordem certa,
    // e só a resposta do último envio atualiza a tela (uma resposta antiga não desfaz a edição nova).
    const request = ++saveRequest.current;
    saveQueue.current = saveQueue.current
      .catch(() => undefined)
      .then(() => api.saveStorefrontCatalog(next))
      .then(
        (saved) => {
          if (request !== saveRequest.current) return;
          setProducts(saved);
          saveMenuCatalog(business.id, saved);
          setMessage(doneMessage);
        },
        (error) => {
          if (request === saveRequest.current)
            setMessage(error instanceof Error ? error.message : 'Não foi possível publicar o cardápio.');
        }
      );
  };

  const handleImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    // A foto é recortada e reduzida aqui: uma foto de celular de vários MB vira ~100 KB,
    // que cabe no banco e abre rápido no cardápio do cliente.
    squareImage(file, { size: 640 })
      .then((image) => {
        setDraft((current) => ({ ...current, image }));
        setMessage('');
      })
      .catch((error) => {
        setMessage(error instanceof Error ? error.message : 'Não foi possível usar essa foto.');
        event.target.value = '';
      });
  };

  const openNewProduct = () => {
    setEditingProductId(null);
    setDraft(emptyProduct);
    setCategoryOpen(false);
    setMessage('');
    setFormOpen(true);
  };

  const openProductEditor = (product: MenuCatalogProduct) => {
    setEditingProductId(product.id);
    setDraft({
      name: product.name,
      description: product.description,
      category: product.category,
      price: product.price.toFixed(2).replace('.', ','),
      available: product.available,
      image: product.image ?? '',
      optionGroups: toDraftGroups(product.optionGroups)
    });
    setCategoryOpen(false);
    setMessage('');
    setFormOpen(true);
  };

  const closeProductForm = () => {
    setFormOpen(false);
    setEditingProductId(null);
    setCategoryOpen(false);
    setDraft(emptyProduct);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const addProduct = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const price = Number(String(draft.price || '0').replace(',', '.'));
    const parsedGroups = fromDraftGroups(draft.optionGroups);
    if ('error' in parsedGroups) {
      setMessage(parsedGroups.error);
      return;
    }
    // Preço base zero só com escolha obrigatória (o preço vem do tamanho, por exemplo).
    const zeroAllowed = hasRequiredChoice({ optionGroups: parsedGroups.groups });
    if (
      !draft.name.trim() ||
      !draft.category.trim() ||
      !Number.isFinite(price) ||
      price < 0 ||
      (price === 0 && !zeroAllowed)
    ) {
      setMessage(
        zeroAllowed
          ? 'Preencha nome, categoria e um preço válido.'
          : 'Preencha nome, categoria e um preço válido. Para preço zero, crie uma escolha obrigatória (ex.: Tamanho).'
      );
      return;
    }
    const product: MenuCatalogProduct = {
      id: editingProductId ?? globalThis.crypto?.randomUUID?.() ?? `product-${Date.now()}`,
      name: draft.name.trim(),
      description: draft.description.trim(),
      category: draft.category.trim(),
      price,
      available: draft.available,
      image: draft.image || undefined,
      optionGroups: parsedGroups.groups.length ? parsedGroups.groups : undefined
    };
    persistProducts(
      editingProductId
        ? products.map((current) => (current.id === editingProductId ? product : current))
        : [product, ...products]
    );
    setSelectedCategory(product.category);
    setDraft(emptyProduct);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setFormOpen(false);
    setEditingProductId(null);
  };

  const toggleAvailability = (id: string) => {
    persistProducts(
      products.map((product) => (product.id === id ? { ...product, available: !product.available } : product))
    );
  };

  const categories = new Set(products.map((product) => product.category)).size;
  const activeProducts = products.filter((product) => product.available).length;
  const categoryFilters = [
    'Todas',
    ...Array.from(new Set([...productCategories, ...products.map((product) => product.category)]))
  ];
  const visibleProducts =
    selectedCategory === 'Todas' ? products : products.filter((product) => product.category === selectedCategory);

  return (
    <section className="operations-module menu-catalog" style={{ '--module-accent': '#58677c' } as CSSProperties}>
      <header className="operations-module-header menu-catalog-header">
        <div>
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Catálogo de vendas</p>
          <h1>Gestor de cardápio</h1>
          <span>Cadastre produtos, fotos, preços e disponibilidade em um só lugar.</span>
        </div>
        <div className="menu-header-actions">
          <button className="menu-import-button" type="button" onClick={() => setImportOpen(true)}>
            Importar com IA
          </button>
          <button className="menu-add-button" type="button" onClick={openNewProduct}>
            <Icon name="plus" /> Adicionar item
          </button>
        </div>
      </header>

      <div className="operations-metrics menu-catalog-metrics">
        <article>
          <span>Produtos cadastrados</span>
          <strong>{products.length}</strong>
          <small>{categories} categorias no cardápio</small>
        </article>
        <article>
          <span>Disponíveis</span>
          <strong>{activeProducts}</strong>
          <small>Prontos para receber pedidos</small>
        </article>
        <article>
          <span>Indisponíveis</span>
          <strong>{products.length - activeProducts}</strong>
          <small>Ocultos temporariamente</small>
        </article>
      </div>

      {storefront && (
        <section className="menu-publish-card">
          <div>
            <span>Link público do cardápio</span>
            <strong>{storefrontUrl}</strong>
            <small>
              {storefront.acceptingOrders ? 'Loja aberta para novos pedidos' : 'Loja pausada para novos pedidos'}
            </small>
          </div>
          <div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(storefrontUrl);
                setMessage('Link do cardápio copiado.');
              }}
            >
              Copiar link
            </button>
            <a href={storefrontUrl} target="_blank" rel="noreferrer">
              Abrir cardápio
            </a>
            <button
              type="button"
              className={storefront.acceptingOrders ? 'is-pause' : ''}
              onClick={() => {
                void api
                  .saveStorefrontSettings({ acceptingOrders: !storefront.acceptingOrders })
                  .then(setStorefront)
                  .catch((error) =>
                    setMessage(error instanceof Error ? error.message : 'Não foi possível alterar a loja.')
                  );
              }}
            >
              {storefront.acceptingOrders ? 'Pausar pedidos' : 'Receber pedidos'}
            </button>
          </div>
        </section>
      )}

      {message && (
        <div className="menu-form-message" role="status">
          {message}
        </div>
      )}
      {importOpen && (
        <MenuImportDialog
          products={products}
          onClose={() => setImportOpen(false)}
          onImport={(next, doneMessage) => {
            setImportOpen(false);
            setSelectedCategory('Todas');
            persistProducts(next, doneMessage);
          }}
        />
      )}

      <div className={`menu-catalog-layout${formOpen ? ' form-is-open' : ''}`}>
        <section className="menu-products-panel">
          <header>
            <div>
              <h2>Categorias</h2>
              <span>Selecione uma categoria para visualizar seus produtos.</span>
            </div>
            <b>{categoryFilters.length - 1}</b>
          </header>
          <nav className="menu-category-filter" aria-label="Filtrar itens por categoria">
            {categoryFilters.map((category) => {
              const count =
                category === 'Todas'
                  ? products.length
                  : products.filter((product) => product.category === category).length;
              return (
                <button
                  type="button"
                  className={selectedCategory === category ? 'active' : ''}
                  aria-pressed={selectedCategory === category}
                  key={category}
                  onClick={() => setSelectedCategory(category)}
                >
                  <span aria-hidden="true" className="menu-category-icon">
                    <CategoryIcon category={category === 'Todas' ? 'Todos' : category} />
                  </span>
                  <strong>{category}</strong>
                  <small>
                    {count} {count === 1 ? 'item' : 'itens'}
                  </small>
                </button>
              );
            })}
          </nav>
          <div className="menu-items-heading">
            <div>
              <h3>{selectedCategory === 'Todas' ? 'Todos os itens' : selectedCategory}</h3>
              <span>Use o controle para pausar ou publicar um produto.</span>
            </div>
            <b>{visibleProducts.length}</b>
          </div>
          <div className="menu-product-grid">
            {visibleProducts.map((product) => (
              <article className="menu-product-card" key={product.id}>
                <div className={`menu-product-photo${product.image ? ' has-image' : ''}`}>
                  {product.image ? (
                    <img src={product.image} alt={`Foto de ${product.name}`} />
                  ) : (
                    <ProductArt category={product.category} name={product.name} />
                  )}
                </div>
                <div className="menu-product-copy">
                  <small>{product.category}</small>
                  <strong>{product.name}</strong>
                  <p>{product.description || 'Sem descrição cadastrada'}</p>
                  <b>
                    {product.optionGroups?.length
                      ? `a partir de ${money(startingPrice(product))}`
                      : money(product.price)}
                  </b>
                  {product.optionGroups?.length ? (
                    <em className="menu-product-options-tag">
                      {product.optionGroups.map((group) => group.name).join(' · ')}
                    </em>
                  ) : null}
                </div>
                <div className="menu-product-actions">
                  <button
                    className={`menu-product-status${product.available ? ' is-available' : ''}`}
                    type="button"
                    onClick={() => toggleAvailability(product.id)}
                    aria-pressed={product.available}
                  >
                    <i />
                    {product.available ? 'Disponível' : 'Indisponível'}
                  </button>
                  <button
                    className="menu-product-edit"
                    type="button"
                    onClick={() => openProductEditor(product)}
                    aria-label={`Editar ${product.name}`}
                  >
                    <span aria-hidden="true">
                      <Icon name="pencil" />
                    </span>{' '}
                    Editar
                  </button>
                </div>
              </article>
            ))}
            {visibleProducts.length === 0 && (
              <div className="menu-category-empty">
                <strong>Nenhum item nesta categoria</strong>
                <span>Use “Adicionar item” para cadastrar o primeiro produto.</span>
              </div>
            )}
          </div>
        </section>

        {formOpen && (
          <aside
            className="menu-product-form-panel"
            aria-label={editingProductId ? 'Editar produto do cardápio' : 'Adicionar item ao cardápio'}
          >
            <header>
              <div>
                <span>{editingProductId ? 'Produto existente' : 'Novo produto'}</span>
                <h2>{editingProductId ? 'Editar produto' : 'Adicionar item'}</h2>
              </div>
              <button type="button" aria-label="Fechar formulário" onClick={closeProductForm}>
                ×
              </button>
            </header>
            <form onSubmit={addProduct}>
              <div
                className={`menu-photo-upload${draft.image ? ' has-image' : ''}`}
                onClick={() => fileInputRef.current?.click()}
              >
                {draft.image ? (
                  <img src={draft.image} alt="Pré-visualização do produto" />
                ) : (
                  <div>
                    <b aria-hidden="true">
                      <Icon name="camera" />
                    </b>
                    <strong>Adicionar foto</strong>
                    <span>JPG, PNG ou WebP · até 10 MB</span>
                  </div>
                )}
                <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImage} />
                {draft.image && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setDraft((current) => ({ ...current, image: '' }));
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                  >
                    Trocar foto
                  </button>
                )}
              </div>
              <label>
                Nome do produto
                <input
                  required
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  placeholder="Ex.: Pizza Portuguesa"
                />
              </label>
              <label>
                Descrição
                <textarea
                  value={draft.description}
                  onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                  placeholder="Ingredientes ou detalhes do item"
                  rows={3}
                />
              </label>
              <div className="menu-form-row">
                <div className="menu-form-field">
                  <span>Categoria</span>
                  <div className={`menu-category-select${categoryOpen ? ' is-open' : ''}`}>
                    <button
                      type="button"
                      aria-haspopup="listbox"
                      aria-expanded={categoryOpen}
                      onClick={() => setCategoryOpen((open) => !open)}
                    >
                      <span>{draft.category}</span>
                      <i aria-hidden="true" />
                    </button>
                    {categoryOpen && (
                      <div role="listbox" aria-label="Categorias do produto">
                        {productCategories.map((category) => (
                          <button
                            type="button"
                            role="option"
                            aria-selected={draft.category === category}
                            key={category}
                            onClick={() => {
                              setDraft({ ...draft, category });
                              setCategoryOpen(false);
                            }}
                          >
                            {category}
                            <span aria-hidden="true">✓</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <label>
                  {draft.optionGroups.some((group) => group.min >= 1) ? 'Preço base (R$)' : 'Preço (R$)'}
                  <input
                    required={!draft.optionGroups.some((group) => group.min >= 1)}
                    inputMode="decimal"
                    value={draft.price}
                    onChange={(event) => setDraft({ ...draft, price: event.target.value })}
                    placeholder="0,00"
                  />
                </label>
              </div>
              <OptionGroupsEditor
                groups={draft.optionGroups}
                onChange={(optionGroups) => setDraft((current) => ({ ...current, optionGroups }))}
              />
              <label className="menu-availability">
                <input
                  type="checkbox"
                  checked={draft.available}
                  onChange={(event) => setDraft({ ...draft, available: event.target.checked })}
                />
                <span>
                  <strong>Produto disponível</strong>
                  <small>O item poderá ser usado em novos pedidos.</small>
                </span>
              </label>
              <div className="menu-form-actions">
                <button type="button" onClick={closeProductForm}>
                  Cancelar
                </button>
                <button type="submit">{editingProductId ? 'Salvar alterações' : 'Salvar produto'}</button>
              </div>
            </form>
          </aside>
        )}
      </div>
    </section>
  );
}

type ComingSoonModule = Exclude<
  OperationsModule,
  | 'invoices'
  | 'menu'
  | 'kds'
  | 'coupons'
  | 'promotions'
  | 'recovery'
  | 'cashback'
  | 'hours'
  | 'team'
  | 'payment'
  | 'scheduled'
  | 'cash'
  | 'salon-settings'
  | 'couriers'
  | 'satisfaction'
  | 'crm-customers'
  | 'crm-relationship'
  | 'crm-funnel'
  | 'crm-campaigns'
  | 'robot'
  | 'stock'
  | 'status-notices'
  | 'activity'
  | 'ifood'
>;

/**
 * Áreas ainda em desenvolvimento. Mostram o que vem e o que usar enquanto isso,
 * sem números de exemplo: o cliente não pode achar que a função já existe.
 */
const COMING_SOON: Record<
  ComingSoonModule,
  { eyebrow: string; title: string; description: string; accent: string; planned: string[]; meanwhile: string }
> = {
  advanced: {
    eyebrow: 'Saúde da operação',
    title: 'Gestão avançada',
    accent: '#7653bd',
    description: 'Financeiro, estoque e compras no mesmo lugar dos pedidos.',
    planned: [
      'Financeiro: contas a pagar e a receber',
      'Estoque com baixa automática pelos pedidos',
      'Compras e fornecedores'
    ],
    meanwhile: 'faturamento, ticket médio e recompra estão na Visão geral e no Diagnóstico.'
  }
};

/** Módulos do plano CRM, com o que cada um faz (para quem ainda não tem o plano). */
const CRM_MODULES: Partial<
  Record<OperationsModule, { title: string; description: string; benefits: string[]; plan?: 'crm_ai' }>
> = {
  'crm-customers': {
    title: 'Clientes',
    description: 'Todos os seus clientes num lugar, com histórico de pedidos, etiquetas e anotações.',
    benefits: [
      'Ficha de cada cliente com o que ele pede e quanto gasta',
      'Etiquetas (VIP, sem cebola…) e anotações da equipe',
      'Busca e filtros por etapa'
    ]
  },
  'crm-relationship': {
    title: 'Relacionamento',
    description: 'Saiba quem está pedindo sempre, quem sumiu e quem precisa de um empurrão.',
    benefits: [
      'Clientes separados sozinhos: primeiro pedido, recorrentes, em risco e inativos',
      'Mensagem pronta no WhatsApp para cada etapa',
      'Quem volta a pedir aparece como recuperado'
    ]
  },
  'crm-funnel': {
    title: 'Funil de vendas',
    description: 'Os contatos que ainda não pediram, do anúncio até o primeiro pedido.',
    benefits: [
      'Leads dos formulários da Meta e das conversas do WhatsApp',
      'Etapas de contato e negociação',
      'O lead que faz pedido vai sozinho para "Ganhou"'
    ]
  },
  'crm-campaigns': {
    title: 'Campanhas no WhatsApp',
    description: 'Mensagem pronta para um grupo de clientes, como quem está em risco, com cupom e o link do cardápio.',
    benefits: [
      'Segmentos prontos: quem sumiu, segundo pedido e clientes fiéis',
      'Mensagem com o nome de cada cliente, o cupom e o link do cardápio',
      'Mostra quantos voltaram a pedir e quanto gastaram'
    ]
  },
  robot: {
    title: 'Atendente de IA no WhatsApp',
    description: 'Responde na hora as dúvidas dos clientes com as informações da sua loja e manda o link do cardápio.',
    benefits: [
      'Cardápio, preços, horário e entrega respondidos a qualquer hora',
      'Envia o link do cardápio para o cliente pedir',
      'Reclamações e pedidos de atendimento vão para a sua equipe'
    ],
    plan: 'crm_ai'
  },
  recovery: {
    title: 'Recuperador de vendas',
    description: 'Clientes que começaram o pedido no cardápio digital e não finalizaram.',
    benefits: [
      'Lista dos checkouts abandonados há mais de 20 minutos',
      'Mensagem pronta no WhatsApp, com cupom se você quiser',
      'Mostra quanto foi recuperado'
    ]
  },
  cashback: {
    title: 'Cashback',
    description: 'Parte do valor volta como crédito para o cliente usar no próximo pedido.',
    benefits: [
      'Você escolhe o percentual, o pedido mínimo e a validade',
      'O cliente vê o saldo no cardápio digital',
      'Clientes com saldo e quanto foi usado no mês'
    ]
  }
};

function PlanLockedPanel({ module, onBack }: { module: OperationsModule; onBack: () => void }) {
  const content = CRM_MODULES[module]!;
  const crm = PLAN_CATALOG.find((plan) => plan.id === (content.plan ?? 'crm'))!;
  return (
    <section
      className="operations-module operations-coming-soon plan-locked"
      style={{ '--module-accent': '#3273ff' } as CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Plano {crm.name}</p>
        <h1>
          {content.title} <em className="coming-soon-tag is-plan">Plano {crm.name}</em>
        </h1>
        <span>{content.description}</span>
      </header>
      <div className="coming-soon-card">
        <h2>O que você ganha</h2>
        <ul>
          {content.benefits.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p>
          Faz parte do plano <b>{crm.name}</b> ({formatPlanPrice(crm.price)}/mês)
          {content.plan
            ? ', junto com tudo do CRM e os agentes de IA.'
            : ', junto com clientes, funis, recuperador de vendas e cashback.'}
        </p>
        <Link className="plan-locked-cta" to="/planos">
          Conhecer o plano {crm.name}
        </Link>
      </div>
    </section>
  );
}

/** Escolhe o módulo e mostra o carregamento enquanto o arquivo dele é baixado. */
export function OperationsModulePanel(props: ComponentProps<typeof OperationsModulePanelContent>) {
  return (
    <Suspense fallback={<PanelFallback />}>
      <OperationsModulePanelContent {...props} />
    </Suspense>
  );
}

function OperationsModulePanelContent({
  module,
  business,
  access,
  onBack
}: {
  module: OperationsModule;
  business: Business;
  access: AccessSummary;
  onBack: () => void;
}) {
  if (!allowedArea(access.permissions, module))
    return (
      <section className="operations-module operations-coming-soon">
        <header className="operations-module-header">
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Acesso</p>
          <h1>Sem acesso a esta área</h1>
          <span>Seu usuário não tem permissão para abrir esta tela. Se precisar, peça ao dono do estabelecimento.</span>
        </header>
      </section>
    );
  if (CRM_MODULES[module] && !access.features.includes(CRM_MODULES[module]!.plan ? 'ai' : 'crm'))
    return <PlanLockedPanel module={module} onBack={onBack} />;

  if (module === 'menu') {
    return <MenuManager business={business} onBack={onBack} />;
  }

  if (module === 'kds') {
    return <KitchenDisplay business={business} onBack={onBack} />;
  }

  if (module === 'coupons') return <CouponsPanel onBack={onBack} />;
  if (module === 'invoices')
    return <InvoicesPanel onBack={onBack} canConfigure={access.permissions.includes('settings')} />;
  if (module === 'promotions')
    return <PromotionsPanel onBack={onBack} canEdit={access.permissions.includes('marketing')} />;
  if (module === 'recovery') return <RecoveryPanel onBack={onBack} />;
  if (module === 'cashback') return <CashbackPanel onBack={onBack} canEdit={access.permissions.includes('settings')} />;
  if (module === 'hours') return <HoursPanel onBack={onBack} />;
  if (module === 'team') return <TeamPanel onBack={onBack} />;
  if (module === 'payment') return <PaymentPanel onBack={onBack} />;
  if (module === 'salon-settings') return <TablesPanel onBack={onBack} businessName={business.name} />;
  if (module === 'scheduled')
    return <ScheduledPanel onBack={onBack} canEdit={access.permissions.includes('settings')} />;
  if (module === 'cash') return <CashPanel onBack={onBack} canSeeHistory={access.permissions.includes('reports')} />;
  if (module === 'couriers') return <CouriersPanel onBack={onBack} />;
  if (module === 'satisfaction') return <SatisfactionPanel onBack={onBack} />;
  if (module === 'crm-customers') return <CustomersPanel businessName={business.name} onBack={onBack} />;
  if (module === 'crm-relationship') return <RelationshipPanel businessName={business.name} onBack={onBack} />;
  if (module === 'crm-funnel') return <SalesFunnelPanel onBack={onBack} />;
  if (module === 'robot') return <AttendantPanel onBack={onBack} />;
  if (module === 'crm-campaigns') return <CampaignsPanel businessName={business.name} onBack={onBack} />;
  if (module === 'stock') return <StockPanel onBack={onBack} />;
  if (module === 'status-notices') return <StatusNoticesPanel onBack={onBack} />;
  if (module === 'activity') return <ActivityPanel onBack={onBack} />;
  if (module === 'ifood') return <IfoodPanel businessId={business.id} onBack={onBack} />;

  const content = COMING_SOON[module];
  return (
    <section
      className="operations-module operations-coming-soon"
      style={{ '--module-accent': content.accent } as CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>{content.eyebrow}</p>
        <h1>
          {content.title} <em className="coming-soon-tag">Em breve</em>
        </h1>
        <span>{content.description}</span>
      </header>
      <div className="coming-soon-card">
        <h2>O que vem nesta área</h2>
        <ul>
          {content.planned.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p>
          <b>Enquanto isso:</b> {content.meanwhile}
        </p>
      </div>
    </section>
  );
}
