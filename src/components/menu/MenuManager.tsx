import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import type { Business, OptionLibraryGroup, PizzaConfig, StorefrontSettings } from '../../types';
import { api } from '../../services/api/client';
import {
  loadMenuCatalog,
  loadMenuCategories,
  saveMenuCatalog,
  saveMenuCategories,
  type MenuCatalogProduct
} from '../../services/menuCatalog';
import { completeCategories, menuQuality, scheduleText, type MenuProblem } from '../../utils/cardapio';
import { startingPrice } from '../../utils/productOptions';
import { applyOptionLibrary } from '../../utils/optionLibrary';
import { compilePizzaMenu, sizePriceLine } from '../../utils/pizza';
import { PizzaSetupDialog, type ImportedFlavor } from './PizzaSetupDialog';
import { buildExamples, examplePhotoFor, SEGMENTS, type Segment } from '../../utils/modelosCardapio';
import { MenuExamplesDialog } from './MenuExamplesDialog';
import { urlToDataUrl } from '../../utils/image';
import { OptionLibraryDialog } from './OptionLibraryDialog';
import { Icon } from '../Icon';
import { ProductArt } from '../ProductArt';
import { CategoryIcon } from '../pdv/CategoryIcon';
import { ActionMenu } from './ActionMenu';
import { MenuCategoryDialog } from './MenuCategoryDialog';
import { MenuImportDialog } from './MenuImportDialog';
import { MenuMassEdit } from './MenuMassEdit';
import { MenuProductForm } from './MenuProductForm';
import { isOff, MenuSoldOutDialog } from './MenuSoldOutDialog';
import {
  deleteCategory,
  duplicateCategory,
  duplicateProduct,
  moveInList,
  moveProduct,
  newId,
  productsOf,
  saveCategory,
  updateProducts,
  type EditableCategory,
  type MenuState
} from './menuEditor';
import { PriceInput } from './PriceInput';

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Selos da categoria na lista: pausada, com horário ou fora de um canal. */
function categoryBadges(category: EditableCategory) {
  return [
    ...(category.paused ? [{ text: 'Pausada', tone: 'paused' }] : []),
    ...(category.schedule ? [{ text: scheduleText(category.schedule), tone: 'schedule' }] : []),
    ...(category.channels?.storefront === false ? [{ text: 'Só no PDV', tone: 'channel' }] : []),
    ...(category.channels?.pdv === false ? [{ text: 'Só no cardápio digital', tone: 'channel' }] : [])
  ];
}

/** `nonce`: "Salvar e adicionar outro" abre a janela de novo, vazia. */
type Form = { product?: MenuCatalogProduct; category: string; nonce?: number } | null;

/** Gestor de cardápio: categorias, itens, esgotados, edição em massa e qualidade do cadastro. */
export function MenuManager({ business, onBack }: { business: Business; onBack: () => void }) {
  const [menu, setMenu] = useState<MenuState>(() => {
    const products = loadMenuCatalog(business.id);
    return { products, categories: completeCategories(loadMenuCategories(business.id), products, business.id, newId) };
  });
  const { products, categories } = menu;
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const saveRequest = useRef(0);
  const [view, setView] = useState<'board' | 'mass'>('board');
  const [massProblem, setMassProblem] = useState<MenuProblem | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [categorySearch, setCategorySearch] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [form, setForm] = useState<Form>(null);
  const [editingCategory, setEditingCategory] = useState<{ category: EditableCategory; isNew: boolean } | null>(null);
  /** Categoria de pizza com a janela "Montar a pizza" aberta. */
  const [pizzaSetupId, setPizzaSetupId] = useState<string | null>(null);
  const [soldOutOpen, setSoldOutOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  /** Biblioteca de complementos (listas usadas em vários produtos). */
  const [library, setLibrary] = useState<OptionLibraryGroup[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [storefront, setStorefront] = useState<StorefrontSettings | null>(null);
  const dragged = useRef<{ kind: 'category' | 'product'; id: string } | null>(null);
  const itemsRef = useRef<HTMLElement>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const storefrontUrl = storefront
    ? `${String(import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '')}/pedido/${storefront.slug}`
    : '';

  useEffect(() => {
    let active = true;
    const localProducts = loadMenuCatalog(business.id);
    api
      .storefrontAdmin()
      .then(async ({ products: remote, settings, categories: remoteCategories, optionLibrary }) => {
        if (!active) return;
        setStorefront(settings);
        setLibrary(optionLibrary ?? []);
        if (remote.length) {
          const loaded = {
            products: remote,
            categories: completeCategories(remoteCategories ?? [], remote, business.id, newId)
          };
          setMenu(loaded);
          cache(loaded);
          return;
        }
        const migrated = await api.saveStorefrontCatalog(localProducts);
        if (active)
          setMenu({
            products: migrated,
            categories: completeCategories(remoteCategories ?? [], migrated, business.id, newId)
          });
      })
      .catch((error) => {
        if (active) setMessage(error instanceof Error ? error.message : 'Não foi possível sincronizar o cardápio.');
      });
    return () => {
      active = false;
    };
  }, [business.id]);

  /** Cópia local (o PDV desta e de outras abas lê daqui, inclusive sem internet). */
  const cache = (next: MenuState) => {
    saveMenuCatalog(business.id, next.products);
    saveMenuCategories(business.id, next.categories);
  };

  /** Grava produtos e categorias. Em fila: o servidor recebe na ordem certa e só a última resposta atualiza a tela. */
  const persist = (
    next: MenuState,
    doneMessage = 'Cardápio publicado e atualizado.',
    /** Biblioteca nova (quando mudou): vai junto e o servidor a aplica nos produtos ligados. */
    nextLibrary?: OptionLibraryGroup[]
  ) => {
    // A tela já mostra as opções da biblioteca nos produtos ligados e os complementos dos sabores de pizza;
    // o servidor confere e monta de novo.
    const linked = nextLibrary ? applyOptionLibrary(next.products, nextLibrary) : next.products;
    const shown = { ...next, products: compilePizzaMenu(linked, next.categories) };
    setMenu(shown);
    if (nextLibrary) setLibrary(nextLibrary);
    cache(shown);
    setMessage('Salvando cardápio…');
    const request = ++saveRequest.current;
    saveQueue.current = saveQueue.current
      .catch(() => undefined)
      .then(() => api.saveMenu(shown.products, shown.categories, nextLibrary))
      .then(
        (saved) => {
          if (request !== saveRequest.current) return;
          setMenu({ products: saved.products, categories: saved.categories });
          if (saved.optionLibrary) setLibrary(saved.optionLibrary);
          cache(saved);
          setMessage(doneMessage);
        },
        (error) => {
          if (request === saveRequest.current)
            setMessage(error instanceof Error ? error.message : 'Não foi possível publicar o cardápio.');
        }
      );
  };
  const persistProducts = (nextProducts: MenuCatalogProduct[], doneMessage?: string) =>
    persist(
      { products: nextProducts, categories: completeCategories(categories, nextProducts, business.id, newId) },
      doneMessage
    );

  const selected = categories.find((category) => category.id === selectedId) ?? categories[0];
  const quality = menuQuality(products);
  const offCount = products.filter(isOff).length + categories.filter((category) => category.paused).length;
  const categoryNames = categories.map((category) => category.name);
  const pizzaConfigs = useMemo(
    () =>
      Object.fromEntries(
        categories.flatMap((category) => (category.pizza ? [[category.name, category.pizza] as const] : []))
      ) as Record<string, PizzaConfig>,
    [categories]
  );
  const pizzaSetup = categories.find((category) => category.id === pizzaSetupId && category.pizza);

  /** Salvou a montagem da pizza: grava a categoria e, se veio da biblioteca, cria os sabores. */
  const savePizzaSetup = (
    categoryId: string,
    config: PizzaConfig,
    imported?: { flavors: ImportedFlavor[]; pause: string[] }
  ) => {
    const category = categories.find((item) => item.id === categoryId);
    if (!category) return setPizzaSetupId(null);
    const nextCategories = categories.map((item) => (item.id === categoryId ? { ...item, pizza: config } : item));
    let nextProducts = products;
    let created = 0;
    if (imported) {
      const same = (a: string, b: string) =>
        a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');
      for (const flavor of imported.flavors) {
        const existing = nextProducts.find(
          (item) => same(item.category, category.name) && same(item.name, flavor.name)
        );
        if (existing) {
          // Sabor que já existe na categoria: só recebe os preços por tamanho da lista.
          nextProducts = nextProducts.map((item) =>
            item.id === existing.id ? { ...item, sizePrices: { ...item.sizePrices, ...flavor.sizePrices } } : item
          );
          continue;
        }
        created += 1;
        nextProducts = [
          ...nextProducts,
          {
            id: newId(),
            name: flavor.name,
            description: '',
            category: category.name,
            price: 0,
            available: true,
            ...(flavor.soldOut ? { soldOut: true } : {}),
            sizePrices: flavor.sizePrices
          }
        ];
      }
      const pause = new Set(imported.pause);
      if (pause.size)
        nextProducts = nextProducts.map((item) => (pause.has(item.id) ? { ...item, available: false } : item));
    }
    persist(
      { categories: nextCategories, products: nextProducts },
      imported
        ? `Pizza de "${category.name}" montada com ${plural(created, 'sabor novo', 'sabores novos')}.${
            imported.pause.length
              ? ` ${plural(imported.pause.length, 'pizza antiga pausada', 'pizzas antigas pausadas')}.`
              : ''
          }`
        : `Pizza de "${category.name}" salva. Os sabores já usam os tamanhos, bordas e massas novos.`
    );
    setPizzaSetupId(null);
  };

  const visibleCategories = useMemo(() => {
    const term = categorySearch.trim().toLocaleLowerCase('pt-BR');
    return term ? categories.filter((category) => category.name.toLocaleLowerCase('pt-BR').includes(term)) : categories;
  }, [categories, categorySearch]);
  const items = useMemo(() => {
    if (!selected) return [];
    const term = itemSearch.trim().toLocaleLowerCase('pt-BR');
    return productsOf(products, selected.name).filter(
      (product) => !term || `${product.name} ${product.description}`.toLocaleLowerCase('pt-BR').includes(term)
    );
  }, [products, selected, itemSearch]);

  const setProduct = (id: string, change: Partial<MenuCatalogProduct>, doneMessage: string) =>
    persistProducts(
      products.map((product) => (product.id === id ? { ...product, ...change } : product)),
      doneMessage
    );

  const openMass = (problem: MenuProblem | 'all') => {
    setMassProblem(problem);
    setForm(null);
    setView('mass');
  };

  // Arrastar e soltar: categorias entre si, produtos dentro da categoria. Só a alça "⋮⋮" começa o
  // arraste (com a linha inteira arrastável, o mouse não conseguiria selecionar o texto do preço).
  const handleProps = (kind: 'category' | 'product', id: string) => ({
    draggable: !categorySearch && !itemSearch,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      dragged.current = { kind, id };
      event.dataTransfer.effectAllowed = 'move';
      const row = event.currentTarget.closest('li');
      if (row) event.dataTransfer.setDragImage(row, 16, 16);
    },
    onDragEnd: () => {
      dragged.current = null;
      setDropTarget(null);
    }
  });
  const dropProps = (kind: 'category' | 'product', id: string) => ({
    onDragOver: (event: DragEvent) => {
      if (dragged.current?.kind !== kind || dragged.current.id === id) return;
      event.preventDefault();
      setDropTarget(id);
    },
    onDragLeave: () => setDropTarget((current) => (current === id ? null : current)),
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      const from = dragged.current;
      dragged.current = null;
      setDropTarget(null);
      if (!from || from.kind !== kind || from.id === id) return;
      if (kind === 'category')
        persist({ products, categories: moveInList(categories, from.id, id) }, 'Ordem das categorias salva.');
      else persistProducts(moveProduct(products, from.id, id), 'Ordem dos itens salva.');
    }
  });

  const saveCategoryDialog = (category: EditableCategory) => {
    const result = saveCategory(menu, category);
    if ('error' in result) return result.error;
    const isNew = !categories.some((item) => item.id === category.id);
    persist(result, isNew ? `Categoria "${category.name.trim()}" criada.` : 'Categoria salva.');
    setSelectedId(category.id);
    setEditingCategory(null);
    // Categoria de pizza nova: já abre a montagem (tamanhos, bordas, massas e adicionais).
    if (isNew && category.pizza) setPizzaSetupId(category.id);
    return null;
  };

  const categoryActions = (category: EditableCategory, index: number) => {
    const inside = productsOf(products, category.name);
    return [
      { label: 'Editar categoria', onSelect: () => setEditingCategory({ category, isNew: false }) },
      ...(category.pizza ? [{ label: 'Tamanhos, bordas e massas', onSelect: () => setPizzaSetupId(category.id) }] : []),
      {
        label: 'Duplicar com os itens',
        onSelect: () => persist(duplicateCategory(menu, category.id), `Categoria "${category.name}" duplicada.`)
      },
      {
        label: category.paused ? 'Liberar categoria' : 'Pausar categoria',
        onSelect: () =>
          persist(
            {
              products,
              categories: categories.map((item) =>
                item.id === category.id ? { ...item, paused: category.paused ? undefined : true } : item
              )
            },
            category.paused ? `"${category.name}" voltou ao cardápio.` : `"${category.name}" pausada.`
          )
      },
      {
        label: 'Esgotar todos os itens',
        disabled: !inside.length || inside.every((item) => item.soldOut),
        onSelect: () =>
          persistProducts(
            updateProducts(products, new Set(inside.map((item) => item.id)), (item) => ({ ...item, soldOut: true })),
            `Todos os itens de "${category.name}" esgotados.`
          )
      },
      {
        label: 'Liberar todos os itens',
        disabled: !inside.some(isOff),
        onSelect: () =>
          persistProducts(
            updateProducts(products, new Set(inside.map((item) => item.id)), (item) => ({
              ...item,
              soldOut: false,
              available: true
            })),
            `Itens de "${category.name}" à venda.`
          )
      },
      'divider' as const,
      {
        label: 'Subir',
        disabled: index === 0,
        onSelect: () => persist({ products, categories: moveInList(categories, category.id, 'up') }, 'Ordem salva.')
      },
      {
        label: 'Descer',
        disabled: index === categories.length - 1,
        onSelect: () => persist({ products, categories: moveInList(categories, category.id, 'down') }, 'Ordem salva.')
      },
      'divider' as const,
      {
        label: 'Excluir categoria',
        danger: true,
        onSelect: () => {
          const warning = inside.length
            ? `Excluir "${category.name}" e ${plural(inside.length, 'item', 'itens')} dela? Isso não pode ser desfeito.`
            : `Excluir a categoria "${category.name}"?`;
          if (!window.confirm(warning)) return;
          persist(deleteCategory(menu, category.id), `Categoria "${category.name}" excluída.`);
          setSelectedId(null);
        }
      }
    ];
  };

  const productActions = (product: MenuCatalogProduct, index: number, total: number) => {
    const flavor = Boolean(product.sizePrices && pizzaConfigs[product.category]);
    return [
      {
        label: flavor ? 'Editar sabor' : 'Editar item',
        onSelect: () => setForm({ product, category: product.category })
      },
      {
        label: flavor ? 'Duplicar sabor' : 'Duplicar item',
        onSelect: () => {
          const next = duplicateProduct(products, product.id);
          persistProducts(next, flavor ? 'Sabor duplicado: troque o nome e os ingredientes.' : 'Item duplicado.');
          // Sabor: a cópia já abre para trocar o nome (é o jeito rápido de cadastrar vários).
          const copy = flavor ? next[next.findIndex((item) => item.id === product.id) + 1] : undefined;
          if (copy) setForm({ product: copy, category: copy.category });
        }
      },
      {
        label: product.available === false ? 'Voltar a vender' : 'Pausar (esconder)',
        onSelect: () =>
          setProduct(
            product.id,
            { available: product.available === false },
            product.available === false ? `${product.name} voltou ao cardápio.` : `${product.name} pausado.`
          )
      },
      'divider' as const,
      {
        label: 'Subir',
        disabled: index === 0 || Boolean(itemSearch),
        onSelect: () => persistProducts(moveProduct(products, product.id, 'up'), 'Ordem salva.')
      },
      {
        label: 'Descer',
        disabled: index === total - 1 || Boolean(itemSearch),
        onSelect: () => persistProducts(moveProduct(products, product.id, 'down'), 'Ordem salva.')
      },
      'divider' as const,
      {
        label: 'Excluir item',
        danger: true,
        onSelect: () => {
          if (!window.confirm(`Excluir "${product.name}" do cardápio?`)) return;
          persistProducts(
            products.filter((item) => item.id !== product.id),
            `${product.name} excluído.`
          );
          if (form?.product?.id === product.id) setForm(null);
        }
      }
    ];
  };

  return (
    <section className="operations-module menu-catalog" style={{ '--module-accent': '#c5fc14' } as CSSProperties}>
      <header className="operations-module-header menu-catalog-header">
        <div>
          <button type="button" onClick={onBack}>
            ‹ Início
          </button>
          <p>Catálogo de vendas</p>
          <h1>Gestor de cardápio</h1>
          <span>Categorias, itens, preços, esgotados e horários, tudo num lugar só.</span>
        </div>
        <div className="menu-header-actions">
          <button
            className="menu-import-button"
            type="button"
            title="Biblioteca de complementos: listas usadas em vários produtos (sabores, bordas, complementos)"
            onClick={() => setLibraryOpen(true)}
          >
            Biblioteca
          </button>
          <button
            className="menu-import-button"
            type="button"
            title="Exemplos de cardápio por tipo de loja: pizzaria, hamburgueria, açaí, japonês, marmitaria"
            onClick={() => setExamplesOpen(true)}
          >
            Exemplos
          </button>
          <button className="menu-import-button" type="button" onClick={() => setImportOpen(true)}>
            Importar com IA
          </button>
          <button
            className="menu-add-button"
            type="button"
            disabled={!categories.length}
            title={categories.length ? undefined : 'Crie uma categoria primeiro'}
            onClick={() => {
              setView('board');
              setForm({ category: selected?.name ?? '' });
            }}
          >
            <Icon name="plus" /> Adicionar item
          </button>
        </div>
      </header>

      <section className="menu-quality" aria-label="Qualidade do cardápio">
        <div className="menu-quality-score">
          <span>Qualidade do cardápio</span>
          <strong>{quality.score}%</strong>
          <i aria-hidden="true">
            <b style={{ width: `${quality.score}%` }} />
          </i>
          <small>
            {plural(products.length, 'item', 'itens')} em {plural(categories.length, 'categoria', 'categorias')}
          </small>
        </div>
        <button type="button" onClick={() => openMass('photo')} className={quality.photoPercent < 80 ? 'is-warn' : ''}>
          <strong>{quality.photoPercent}%</strong>
          <span>com foto</span>
          <small>{quality.photoPercent < 100 ? 'Ver itens sem foto' : 'Tudo com foto'}</small>
        </button>
        <button
          type="button"
          onClick={() => openMass('description')}
          className={quality.descriptionPercent < 80 ? 'is-warn' : ''}
        >
          <strong>{quality.descriptionPercent}%</strong>
          <span>com descrição</span>
          <small>{quality.descriptionPercent < 100 ? 'Ver itens sem descrição' : 'Tudo descrito'}</small>
        </button>
        <button type="button" onClick={() => setSoldOutOpen(true)} className={offCount ? 'is-alert' : ''}>
          <strong>{offCount}</strong>
          <span>esgotados ou pausados</span>
          <small>{offCount ? 'Ver e liberar' : 'Tudo à venda'}</small>
        </button>
      </section>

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

      <nav className="menu-tabs" aria-label="Modo do gestor">
        <button
          type="button"
          className={view === 'board' ? 'active' : ''}
          aria-pressed={view === 'board'}
          onClick={() => setView('board')}
        >
          Categorias e itens
        </button>
        <button
          type="button"
          className={view === 'mass' ? 'active' : ''}
          aria-pressed={view === 'mass'}
          onClick={() => openMass('all')}
        >
          Edição em massa
        </button>
      </nav>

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
            persistProducts(next, doneMessage);
          }}
        />
      )}
      {editingCategory && (
        <MenuCategoryDialog
          category={editingCategory.category}
          isNew={editingCategory.isNew}
          onSave={saveCategoryDialog}
          onClose={() => setEditingCategory(null)}
        />
      )}
      {soldOutOpen && (
        <MenuSoldOutDialog
          products={products}
          categories={categories}
          onRelease={(ids) =>
            persistProducts(
              updateProducts(products, new Set(ids), (item) => ({ ...item, soldOut: false, available: true })),
              ids.length === 1 ? 'Item à venda de novo.' : `${ids.length} itens à venda de novo.`
            )
          }
          onReleaseCategory={(id) =>
            persist(
              {
                products,
                categories: categories.map((item) => (item.id === id ? { ...item, paused: undefined } : item))
              },
              'Categoria liberada.'
            )
          }
          onClose={() => setSoldOutOpen(false)}
        />
      )}

      <div className="menu-catalog-layout">
        {view === 'mass' ? (
          <MenuMassEdit
            key={massProblem}
            products={products}
            categories={categoryNames}
            initialProblem={massProblem}
            onChange={persistProducts}
            onMessage={setMessage}
            onEdit={(product) => setForm({ product, category: product.category })}
          />
        ) : (
          <div className="menu-board">
            <aside className="menu-board-categories" aria-label="Categorias">
              <div className="menu-board-tools">
                <button
                  type="button"
                  className="menu-new-category"
                  onClick={() => setEditingCategory({ category: { id: newId(), name: '' }, isNew: true })}
                >
                  <Icon name="plus" /> Nova categoria
                </button>
                <input
                  type="search"
                  value={categorySearch}
                  onChange={(event) => setCategorySearch(event.target.value)}
                  placeholder="Buscar categoria"
                  aria-label="Buscar categoria"
                />
              </div>
              <ol className="menu-category-list">
                {visibleCategories.map((category) => {
                  const index = categories.indexOf(category);
                  const inside = productsOf(products, category.name);
                  const off = inside.filter(isOff).length;
                  return (
                    <li
                      key={category.id}
                      className={`${selected?.id === category.id ? 'active' : ''}${category.paused ? ' is-paused' : ''}${dropTarget === category.id ? ' is-drop-target' : ''}`}
                      {...dropProps('category', category.id)}
                    >
                      <span
                        className="menu-drag-handle"
                        aria-hidden="true"
                        title="Arraste para mudar a ordem"
                        {...handleProps('category', category.id)}
                      >
                        ⋮⋮
                      </span>
                      <button
                        type="button"
                        className="menu-category-pick"
                        aria-current={selected?.id === category.id}
                        onClick={() => {
                          setSelectedId(category.id);
                          setItemSearch('');
                          // No celular os itens ficam abaixo da lista de categorias: leva até eles.
                          if (window.matchMedia('(max-width: 900px)').matches)
                            requestAnimationFrame(() =>
                              itemsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                            );
                        }}
                      >
                        <span className="menu-category-icon" aria-hidden="true">
                          <CategoryIcon category={category.name} />
                        </span>
                        <span>
                          <strong>{category.name}</strong>
                          <small>
                            {category.pizza ? 'Pizza · ' : ''}
                            {category.pizza
                              ? plural(inside.length, 'sabor', 'sabores')
                              : plural(inside.length, 'item', 'itens')}
                            {off ? ` · ${off} fora de venda` : ''}
                          </small>
                        </span>
                      </button>
                      <ActionMenu
                        label={`Ações da categoria ${category.name}`}
                        actions={categoryActions(category, index)}
                      />
                      {categoryBadges(category).length > 0 && (
                        <span className="menu-badges">
                          {categoryBadges(category).map((badge) => (
                            <em key={badge.text} className={`is-${badge.tone}`}>
                              {badge.text}
                            </em>
                          ))}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
              {!categories.length && (
                <p className="menu-board-empty ui-empty">
                  Crie a primeira categoria (ex.: Pizzas, Lanches, Bebidas) para cadastrar itens.
                </p>
              )}
              {categories.length > 0 && !visibleCategories.length && (
                <p className="menu-board-empty ui-empty">Nenhuma categoria com “{categorySearch}”.</p>
              )}
            </aside>

            <section
              ref={itemsRef}
              className="menu-board-items"
              aria-label={selected ? `Itens de ${selected.name}` : 'Itens'}
            >
              {selected ? (
                <>
                  <header>
                    <div>
                      <h2>{selected.name}</h2>
                      <span>
                        {selected.pizza
                          ? `${plural(productsOf(products, selected.name).length, 'sabor', 'sabores')} · ${selected.pizza.sizes
                              .map((size) => size.name)
                              .join(', ')}`
                          : `${plural(productsOf(products, selected.name).length, 'item', 'itens')} · arraste para mudar a ordem`}
                      </span>
                    </div>
                    <div className="menu-board-items-tools">
                      <input
                        type="search"
                        value={itemSearch}
                        onChange={(event) => setItemSearch(event.target.value)}
                        placeholder={selected.pizza ? 'Buscar sabor' : 'Buscar item'}
                        aria-label={`Buscar ${selected.pizza ? 'sabor' : 'item'} em ${selected.name}`}
                      />
                      {selected.pizza && (
                        <button
                          type="button"
                          className="menu-pizza-setup-button"
                          onClick={() => setPizzaSetupId(selected.id)}
                        >
                          Tamanhos, bordas e massas
                        </button>
                      )}
                      <button
                        type="button"
                        className="menu-add-inline"
                        onClick={() => setForm({ category: selected.name })}
                      >
                        <Icon name="plus" /> {selected.pizza ? 'Adicionar sabor' : 'Item'}
                      </button>
                    </div>
                  </header>
                  {selected.paused && (
                    <p className="menu-board-note">
                      Categoria pausada: nada dela aparece para o cliente nem no PDV.{' '}
                      <button
                        type="button"
                        onClick={() =>
                          persist(
                            {
                              products,
                              categories: categories.map((item) =>
                                item.id === selected.id ? { ...item, paused: undefined } : item
                              )
                            },
                            'Categoria liberada.'
                          )
                        }
                      >
                        Liberar agora
                      </button>
                    </p>
                  )}
                  <ol className="menu-item-list">
                    {items.map((product, index) => (
                      <li
                        key={product.id}
                        className={`${isOff(product) ? 'is-off' : ''}${dropTarget === product.id ? ' is-drop-target' : ''}`}
                        {...dropProps('product', product.id)}
                      >
                        <span
                          className="menu-drag-handle"
                          aria-hidden="true"
                          title="Arraste para mudar a ordem"
                          {...handleProps('product', product.id)}
                        >
                          ⋮⋮
                        </span>
                        <span className="menu-item-photo">
                          {product.image ? (
                            <img src={product.image} alt="" />
                          ) : (
                            <ProductArt category={product.category} name={product.name} />
                          )}
                          {product.soldOut && <em>Esgotado</em>}
                        </span>
                        <button
                          type="button"
                          className="menu-item-copy"
                          onClick={() => setForm({ product, category: product.category })}
                        >
                          <strong>{product.name}</strong>
                          <small>
                            {product.available === false
                              ? 'Pausado · não aparece para o cliente'
                              : product.schedule
                                ? scheduleText(product.schedule)
                                : product.description || 'Sem descrição'}
                          </small>
                          {product.optionGroups?.length && !product.sizePrices ? (
                            <em>{product.optionGroups.map((group) => group.name).join(' · ')}</em>
                          ) : null}
                        </button>
                        {product.sizePrices && pizzaConfigs[product.category] ? (
                          <span className="menu-item-sizes" aria-label="Preço por tamanho">
                            {sizePriceLine(product.sizePrices, pizzaConfigs[product.category]).map((size) => (
                              <span key={size.id}>
                                <small>{size.name}</small>
                                {money(size.price)}
                              </span>
                            ))}
                          </span>
                        ) : product.optionGroups?.length ? (
                          <span className="menu-item-from" title="O preço final vem dos adicionais escolhidos">
                            a partir de {money(startingPrice(product))}
                          </span>
                        ) : (
                          <PriceInput
                            key={product.price}
                            product={product}
                            onCommit={(price) =>
                              setProduct(product.id, { price }, `Preço de ${product.name}: ${money(price)}.`)
                            }
                          />
                        )}
                        <label
                          className="menu-soldout-switch"
                          title={product.soldOut ? 'Liberar para venda' : 'Marcar como esgotado'}
                        >
                          <input
                            type="checkbox"
                            role="switch"
                            checked={Boolean(product.soldOut)}
                            onChange={() =>
                              setProduct(
                                product.id,
                                { soldOut: !product.soldOut },
                                product.soldOut ? `${product.name} à venda de novo.` : `${product.name} esgotado.`
                              )
                            }
                          />
                          <span>Esgotado</span>
                        </label>
                        <ActionMenu
                          label={`Ações de ${product.name}`}
                          actions={productActions(product, index, items.length)}
                        />
                      </li>
                    ))}
                  </ol>
                  {!items.length && (
                    <div className="menu-category-empty ui-empty">
                      <strong>{itemSearch ? `Nenhum item com “${itemSearch}”` : 'Nenhum item nesta categoria'}</strong>
                      {!itemSearch && (
                        <span>
                          {selected.pizza
                            ? 'Use “+ Adicionar sabor” para cadastrar o primeiro, ou “Tamanhos, bordas e massas” para trazer os sabores da Biblioteca.'
                            : 'Use “+ Item” para cadastrar o primeiro.'}
                        </span>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="menu-category-empty ui-empty">
                  <strong>Comece pelas categorias</strong>
                  <span>Crie “Pizzas”, “Bebidas”… e depois cadastre os itens de cada uma.</span>
                </div>
              )}
            </section>
          </div>
        )}

        {libraryOpen && (
          <OptionLibraryDialog
            library={library}
            products={products}
            onClose={() => setLibraryOpen(false)}
            onSave={(nextLibrary) => {
              setLibraryOpen(false);
              persist(
                { products, categories },
                'Biblioteca salva. Os produtos ligados a ela foram atualizados.',
                nextLibrary
              );
            }}
          />
        )}
        {examplesOpen && (
          <MenuExamplesDialog
            photoCandidates={products.filter((product) => !product.image && examplePhotoFor(product.name)).length}
            onFillPhotos={async () => {
              setExamplesOpen(false);
              setMessage('Colocando as fotos…');
              const filled = await Promise.all(
                products.map(async (product) => {
                  const url = !product.image ? examplePhotoFor(product.name) : undefined;
                  const image = url ? await urlToDataUrl(url).catch(() => undefined) : undefined;
                  return image ? { ...product, image } : product;
                })
              );
              const count = filled.filter((product, index) => product !== products[index]).length;
              persistProducts(
                filled,
                `Fotos de exemplo colocadas em ${count} ${count === 1 ? 'produto' : 'produtos'}.`
              );
            }}
            onClose={() => setExamplesOpen(false)}
            onAdd={async (segments: Segment[]) => {
              setExamplesOpen(false);
              const built = buildExamples(segments, library, newId);
              setMessage('Preparando os exemplos e as fotos…');
              // Foto que não carregar (sem internet, por exemplo) só deixa o produto sem foto.
              const images = await Promise.all(
                built.products.map((product) =>
                  built.photos[product.id] ? urlToDataUrl(built.photos[product.id]).catch(() => undefined) : undefined
                )
              );
              built.products.forEach((product, index) => {
                if (images[index]) product.image = images[index];
              });
              const known = (name: string) =>
                categories.some((item) => item.name.trim().toLowerCase() === name.trim().toLowerCase());
              const newCategories = built.categories
                .filter((name) => !known(name))
                .map((name) => ({
                  id: newId(),
                  name,
                  ...(built.pizzaCategories[name] ? { pizza: built.pizzaCategories[name] } : {})
                }));
              // Categoria de mesmo nome que já existe: vira de pizza (se ainda não é) para os sabores novos.
              const updatedCategories = categories.map((item) => {
                const pizza = Object.entries(built.pizzaCategories).find(
                  ([name]) => known(name) && name.trim().toLowerCase() === item.name.trim().toLowerCase()
                )?.[1];
                return pizza && !item.pizza ? { ...item, pizza } : item;
              });
              persist(
                {
                  categories: [...updatedCategories, ...newCategories],
                  products: [...products, ...built.products]
                },
                `Exemplos de ${segments
                  .map((segment) => SEGMENTS.find((item) => item.id === segment)?.label)
                  .join(', ')} adicionados: ${built.products.length} produtos.`,
                built.library
              );
              const first =
                newCategories[0] ?? categories.find((item) => known(item.name) && built.categories.includes(item.name));
              if (first) setSelectedId(first.id);
              setView('board');
            }}
          />
        )}
        {form && (
          <MenuProductForm
            key={form.product?.id ?? `novo-${form.category}-${form.nonce ?? 0}`}
            product={form.product}
            defaultCategory={form.category || categoryNames[0] || ''}
            categories={categoryNames}
            products={products}
            library={library}
            pizzaConfigs={pizzaConfigs}
            onClose={() => setForm(null)}
            onSave={(product, nextLibrary, addAnother) => {
              const exists = products.some((item) => item.id === product.id);
              // Excluído (pelo menu, pela categoria ou em massa) enquanto o formulário estava aberto:
              // salvar não pode trazer o item de volta.
              if (form.product && !exists) {
                setForm(null);
                setMessage(`${form.product.name} foi excluído enquanto você editava; nada foi salvo.`);
                return;
              }
              persist(
                {
                  categories,
                  products: exists
                    ? products.map((item) => (item.id === product.id ? product : item))
                    : [...products, product]
                },
                exists ? 'Item salvo.' : `${product.name} adicionado ao cardápio.`,
                nextLibrary
              );
              const category = categories.find((item) => item.name === product.category);
              if (category) setSelectedId(category.id);
              setForm(addAnother ? { category: product.category, nonce: Date.now() } : null);
            }}
          />
        )}
        {pizzaSetup?.pizza && (
          <PizzaSetupDialog
            categoryName={pizzaSetup.name}
            config={pizzaSetup.pizza}
            library={library}
            products={products}
            flavorCount={productsOf(products, pizzaSetup.name).filter((item) => item.sizePrices).length}
            onClose={() => setPizzaSetupId(null)}
            onSave={(config, imported) => savePizzaSetup(pizzaSetup.id, config, imported)}
          />
        )}
      </div>
    </section>
  );
}
