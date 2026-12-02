import { useEffect, useMemo, useRef, useState } from 'react';
import type { Business, ProductPizza } from '../../types';
import { api } from '../../services/api/client';
import {
  loadMenuCatalog,
  loadMenuCategories,
  saveMenuCatalog,
  saveMenuCategories,
  type MenuCatalogProduct
} from '../../services/menuCatalog';
import { completeCategories, scheduleText, type MenuProblem } from '../../utils/cardapio';
import { startingPrice } from '../../utils/productOptions';
import { compilePizzaMenu } from '../../utils/pizza';
import { buildExamples, examplePhotoFor, SEGMENTS, type Segment } from '../../utils/modelosCardapio';
import { MenuExamplesDialog } from './MenuExamplesDialog';
import { urlToDataUrl } from '../../utils/image';
import { Icon } from '../Icon';
import { ProductArt } from '../ProductArt';
import { ActionMenu } from './ActionMenu';
import { MenuCategoryDialog } from './MenuCategoryDialog';
import { MenuMassEdit } from './MenuMassEdit';
import { MenuProductForm } from './MenuProductForm';
import { isOff } from './MenuSoldOutDialog';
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
import {
  filtrarItens,
  gruposDeComplementos,
  mudarOpcao,
  mudarSituacao,
  NOME_SITUACAO,
  situacaoDoItem,
  type FiltroSituacao,
  type SituacaoItem
} from './cardapioVisao';

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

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
  const [view, setView] = useState<'board' | 'mass' | 'complementos'>('board');
  const [filtroSituacao, setFiltroSituacao] = useState<FiltroSituacao>('todos');
  const [marcados, setMarcados] = useState<Set<string>>(() => new Set());
  const [grupoAberto, setGrupoAberto] = useState<string | null>(null);
  const [massProblem, setMassProblem] = useState<MenuProblem | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [itemSearch, setItemSearch] = useState('');
  const [form, setForm] = useState<Form>(null);
  const [editingCategory, setEditingCategory] = useState<{ category: EditableCategory; isNew: boolean } | null>(null);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    const localProducts = loadMenuCatalog(business.id);
    api
      .storefrontAdmin()
      .then(async ({ products: remote, categories: remoteCategories }) => {
        if (!active) return;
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
  const persist = (next: MenuState, doneMessage = 'Cardápio publicado e atualizado.') => {
    // A tela já mostra os complementos montados das pizzas; o servidor confere e monta de novo.
    const shown = { ...next, products: compilePizzaMenu(next.products) };
    setMenu(shown);
    cache(shown);
    setMessage('Salvando cardápio…');
    const request = ++saveRequest.current;
    saveQueue.current = saveQueue.current
      .catch(() => undefined)
      .then(() => api.saveMenu(shown.products, shown.categories))
      .then(
        (saved) => {
          if (request !== saveRequest.current) return;
          setMenu({ products: saved.products, categories: saved.categories });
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

  /** Categoria aberta; sem ela, a tabela mostra todos os itens. */
  const categoriaAtual = categories.find((category) => category.id === selectedId) ?? null;
  const categoryNames = categories.map((category) => category.name);
  const pizzaCategories = useMemo(
    () => categories.filter((category) => category.pizza).map((category) => category.name),
    [categories]
  );
  /** Pizza nova: começa com os tamanhos (sem preço), bordas, complementos e adicionais da última da categoria. */
  const lastPizza = (category: string): ProductPizza | undefined =>
    productsOf(products, category)
      .filter((item) => item.pizza)
      .at(-1)?.pizza;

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

  const saveCategoryDialog = (category: EditableCategory) => {
    const result = saveCategory(menu, category);
    if ('error' in result) return result.error;
    const isNew = !categories.some((item) => item.id === category.id);
    persist(result, isNew ? `Categoria "${category.name.trim()}" criada.` : 'Categoria salva.');
    setSelectedId(category.id);
    setEditingCategory(null);
    // Categoria de pizza nova: já abre a primeira pizza.
    if (isNew && category.pizza) setForm({ category: category.name.trim() });
    return null;
  };

  const categoryActions = (category: EditableCategory, index: number) => {
    const inside = productsOf(products, category.name);
    return [
      { label: 'Editar categoria', onSelect: () => setEditingCategory({ category, isNew: false }) },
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
    const flavor = Boolean(product.pizza);
    return [
      {
        label: flavor ? 'Editar pizza' : 'Editar item',
        onSelect: () => setForm({ product, category: product.category })
      },
      {
        label: flavor ? 'Duplicar pizza' : 'Duplicar item',
        onSelect: () => {
          const next = duplicateProduct(products, product.id);
          persistProducts(next, flavor ? 'Pizza duplicada: troque o nome e os preços.' : 'Item duplicado.');
          // Pizza: a cópia já abre para trocar o nome (é o jeito rápido de cadastrar várias).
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

  const filtrados = filtrarItens(products, {
    categoria: categoriaAtual?.name ?? null,
    busca: itemSearch,
    situacao: filtroSituacao
  });
  const marcadosVisiveis = [...marcados].filter((id) => filtrados.some((item) => item.id === id));
  const todosMarcados = filtrados.length > 0 && filtrados.every((item) => marcados.has(item.id));
  const marcar = (id: string) =>
    setMarcados((atual) => {
      const proximo = new Set(atual);
      if (proximo.has(id)) proximo.delete(id);
      else proximo.add(id);
      return proximo;
    });
  const aplicarEmMassa = (situacao: SituacaoItem) => {
    if (!marcadosVisiveis.length) return;
    const nome = situacao === 'venda' ? 'à venda' : situacao === 'esgotado' ? 'esgotados' : 'pausados';
    persistProducts(
      mudarSituacao(products, new Set(marcadosVisiveis), situacao),
      `${plural(marcadosVisiveis.length, 'item', 'itens')} ${nome}.`
    );
    setMarcados(new Set());
  };
  const grupos = gruposDeComplementos(products);

  return (
    <section className="tela cardapio">
      <header className="tela-cabecalho">
        <div>
          <h1>Cardápio</h1>
          <p>Itens, preços e o que está à venda na vitrine do app agora.</p>
        </div>
        <div className="cardapio-acoes">
          <button type="button" className="botao-secundario" onClick={() => setExamplesOpen(true)}>
            Exemplos
          </button>
          <button
            type="button"
            className="botao-secundario"
            onClick={() => setEditingCategory({ category: { id: newId(), name: '' }, isNew: true })}
          >
            Nova categoria
          </button>
          <button
            type="button"
            className="botao-principal"
            disabled={!categories.length}
            title={categories.length ? undefined : 'Crie uma categoria primeiro'}
            onClick={() => {
              setView('board');
              setForm({ category: categoriaAtual?.name ?? categoryNames[0] ?? '' });
            }}
          >
            Novo item
          </button>
        </div>
      </header>

      <nav className="abas" role="tablist" aria-label="Cardápio">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'board'}
          className={view === 'board' ? 'is-ativa' : ''}
          onClick={() => setView('board')}
        >
          Itens ({products.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'complementos'}
          className={view === 'complementos' ? 'is-ativa' : ''}
          onClick={() => setView('complementos')}
        >
          Complementos ({grupos.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'mass'}
          className={view === 'mass' ? 'is-ativa' : ''}
          onClick={() => openMass('all')}
        >
          Edição em massa
        </button>
      </nav>

      {message && (
        <p className="tela-nota cardapio-aviso" role="status">
          {message}
        </p>
      )}
      {editingCategory && (
        <MenuCategoryDialog
          category={editingCategory.category}
          isNew={editingCategory.isNew}
          onSave={saveCategoryDialog}
          onClose={() => setEditingCategory(null)}
        />
      )}

      {view === 'mass' && (
        <MenuMassEdit
          key={massProblem}
          products={products}
          categories={categoryNames}
          initialProblem={massProblem}
          onChange={persistProducts}
          onMessage={setMessage}
          onEdit={(product) => setForm({ product, category: product.category })}
        />
      )}

      {view === 'complementos' && (
        <section className="cardapio-grupos" aria-label="Grupos de complementos">
          <p className="tela-nota">
            Desligue uma opção que acabou (um sabor, uma bebida) e ela some de todos os itens que usam o grupo. Nomes,
            preços e regras se mudam dentro do item.
          </p>
          {!grupos.length ? (
            <p className="tela-vazio">Nenhum item tem complementos ainda. Eles são criados dentro do item.</p>
          ) : (
            grupos.map((grupo) => {
              const aberto = grupoAberto === grupo.chave;
              return (
                <article key={grupo.chave} className={`cardapio-grupo${aberto ? ' is-aberto' : ''}`}>
                  <button
                    type="button"
                    className="cardapio-grupo-topo"
                    aria-expanded={aberto}
                    onClick={() => setGrupoAberto(aberto ? null : grupo.chave)}
                  >
                    <span>
                      <strong>
                        {grupo.nome}
                        <em className={grupo.obrigatorio ? 'is-obrigatorio' : 'is-opcional'}>
                          {grupo.obrigatorio ? 'Obrigatório' : 'Opcional'}
                        </em>
                      </strong>
                      <small>
                        Escolhe {grupo.min === grupo.max ? grupo.max : `de ${grupo.min} a ${grupo.max}`}, usado em{' '}
                        {plural(grupo.itens.length, 'item', 'itens')}, {plural(grupo.opcoes.length, 'opção', 'opções')}
                      </small>
                    </span>
                    <Icon name="chevronDown" />
                  </button>
                  {aberto && (
                    <ul>
                      {grupo.opcoes.map((opcao) => (
                        <li key={opcao.nome} className={opcao.disponivel ? '' : 'is-off'}>
                          <span>
                            <strong>{opcao.nome}</strong>
                            <small>{opcao.preco ? `+ ${money(opcao.preco)}` : 'Sem custo'}</small>
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={opcao.disponivel}
                            aria-label={`${opcao.nome} disponível`}
                            className={`interruptor${opcao.disponivel ? ' is-on' : ''}`}
                            onClick={() =>
                              persistProducts(
                                mudarOpcao(products, grupo.chave, opcao.nome, !opcao.disponivel),
                                opcao.disponivel ? `${opcao.nome} indisponível.` : `${opcao.nome} disponível.`
                              )
                            }
                          >
                            <i />
                          </button>
                        </li>
                      ))}
                      <li className="cardapio-grupo-uso">
                        Usado em: {grupo.itens.map((item) => item.nome).join(', ')}
                      </li>
                    </ul>
                  )}
                </article>
              );
            })
          )}
        </section>
      )}

      {view === 'board' && (
        <div className="cardapio-corpo">
          <aside className="cardapio-categorias" aria-label="Categorias">
            <button
              type="button"
              className={`cardapio-categoria${!categoriaAtual ? ' is-ativa' : ''}`}
              onClick={() => {
                setSelectedId(null);
                setMarcados(new Set());
              }}
            >
              <span>Todos os itens</span>
              <b>{products.length}</b>
            </button>
            {categories.map((category, index) => (
              <div key={category.id} className={`cardapio-categoria-linha${category.paused ? ' is-pausada' : ''}`}>
                <button
                  type="button"
                  className={`cardapio-categoria${categoriaAtual?.id === category.id ? ' is-ativa' : ''}`}
                  onClick={() => {
                    setSelectedId(category.id);
                    setMarcados(new Set());
                  }}
                >
                  <span>
                    {category.name}
                    {category.paused ? (
                      <small>Pausada</small>
                    ) : category.schedule ? (
                      <small>{scheduleText(category.schedule)}</small>
                    ) : null}
                  </span>
                  <b>{productsOf(products, category.name).length}</b>
                </button>
                <ActionMenu label={`Ações da categoria ${category.name}`} actions={categoryActions(category, index)} />
              </div>
            ))}
            {!categories.length && (
              <p className="tela-nota cardapio-sem-categoria">
                Crie a primeira categoria (Lanches, Pizzas, Bebidas…) para cadastrar itens.
              </p>
            )}
          </aside>

          <section className="cardapio-itens" aria-label={categoriaAtual ? `Itens de ${categoriaAtual.name}` : 'Itens'}>
            <div className="cardapio-filtros">
              <label className="campo">
                <span className="sr-only">Buscar item</span>
                <input
                  type="search"
                  value={itemSearch}
                  onChange={(event) => setItemSearch(event.target.value)}
                  placeholder="Buscar item"
                />
              </label>
              <label className="campo">
                <span className="sr-only">Situação</span>
                <select
                  value={filtroSituacao}
                  onChange={(event) => setFiltroSituacao(event.target.value as FiltroSituacao)}
                >
                  <option value="todos">Todas as situações</option>
                  <option value="venda">À venda</option>
                  <option value="esgotado">Esgotados</option>
                  <option value="pausado">Pausados</option>
                </select>
              </label>
              {categoriaAtual && (
                <button
                  type="button"
                  className="botao-secundario"
                  onClick={() => setForm({ category: categoriaAtual.name })}
                >
                  {categoriaAtual.pizza ? 'Nova pizza' : 'Novo item aqui'}
                </button>
              )}
            </div>

            {categoriaAtual?.paused && (
              <p className="cardapio-nota-pausa">
                Categoria pausada: nada dela aparece na vitrine.{' '}
                <button
                  type="button"
                  onClick={() =>
                    persist(
                      {
                        products,
                        categories: categories.map((item) =>
                          item.id === categoriaAtual.id ? { ...item, paused: undefined } : item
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

            <div className="tabela-rolagem">
              <div className="cardapio-massa" role="toolbar" aria-label="Ações nos itens marcados">
                <label>
                  <input
                    type="checkbox"
                    checked={todosMarcados}
                    disabled={!filtrados.length}
                    onChange={() => setMarcados(todosMarcados ? new Set() : new Set(filtrados.map((item) => item.id)))}
                  />
                  Marcar todos ({marcadosVisiveis.length})
                </label>
                <button type="button" disabled={!marcadosVisiveis.length} onClick={() => aplicarEmMassa('venda')}>
                  Pôr à venda
                </button>
                <button type="button" disabled={!marcadosVisiveis.length} onClick={() => aplicarEmMassa('esgotado')}>
                  Esgotar
                </button>
                <button type="button" disabled={!marcadosVisiveis.length} onClick={() => aplicarEmMassa('pausado')}>
                  Pausar
                </button>
              </div>
              <table className="tabela cardapio-tabela">
                <thead>
                  <tr>
                    <th scope="col" className="cardapio-col-marca">
                      <span className="sr-only">Marcar</span>
                    </th>
                    <th scope="col">Item</th>
                    {!categoriaAtual && (
                      <th scope="col" className="cardapio-col-categoria">
                        Categoria
                      </th>
                    )}
                    <th scope="col" className="is-numero">
                      Preço
                    </th>
                    <th scope="col">Situação</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filtrados.map((product, index) => {
                    const situacao = situacaoDoItem(product);
                    return (
                      <tr key={product.id} className={situacao !== 'venda' ? 'is-fora' : ''}>
                        <td className="cardapio-col-marca">
                          <input
                            type="checkbox"
                            checked={marcados.has(product.id)}
                            onChange={() => marcar(product.id)}
                            aria-label={`Marcar ${product.name}`}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="cardapio-item"
                            onClick={() => setForm({ product, category: product.category })}
                          >
                            <span className="cardapio-foto">
                              {product.image ? (
                                <img src={product.image} alt="" />
                              ) : (
                                <ProductArt category={product.category} name={product.name} />
                              )}
                            </span>
                            <span>
                              <strong>{product.name}</strong>
                              <small>
                                {product.schedule
                                  ? scheduleText(product.schedule)
                                  : product.optionGroups?.length && !product.pizza
                                    ? plural(
                                        product.optionGroups.length,
                                        'grupo de complementos',
                                        'grupos de complementos'
                                      )
                                    : product.description || 'Sem descrição'}
                              </small>
                            </span>
                          </button>
                        </td>
                        {!categoriaAtual && <td className="cardapio-col-categoria">{product.category}</td>}
                        <td className="is-numero">
                          {product.pizza ? (
                            <span className="cardapio-preco-de">
                              a partir de {money(Math.min(...product.pizza.sizes.map((size) => size.price)))}
                            </span>
                          ) : product.optionGroups?.length ? (
                            <span className="cardapio-preco-de">a partir de {money(startingPrice(product))}</span>
                          ) : (
                            <PriceInput
                              key={product.price}
                              product={product}
                              onCommit={(price) =>
                                setProduct(product.id, { price }, `Preço de ${product.name}: ${money(price)}.`)
                              }
                            />
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`cardapio-situacao is-${situacao}`}
                            title={situacao === 'venda' ? 'Marcar como esgotado' : 'Pôr à venda de novo'}
                            onClick={() =>
                              setProduct(
                                product.id,
                                situacao === 'venda' ? { soldOut: true } : { soldOut: false, available: true },
                                situacao === 'venda' ? `${product.name} esgotado.` : `${product.name} à venda de novo.`
                              )
                            }
                          >
                            <i aria-hidden="true" />
                            {NOME_SITUACAO[situacao]}
                          </button>
                        </td>
                        <td className="cardapio-col-acoes">
                          <ActionMenu
                            label={`Ações de ${product.name}`}
                            actions={productActions(product, index, filtrados.length)}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!filtrados.length && (
                <p className="tela-vazio cardapio-vazio">
                  {itemSearch || filtroSituacao !== 'todos'
                    ? 'Nenhum item com esse filtro.'
                    : categoriaAtual
                      ? `Nenhum item em ${categoriaAtual.name}. Use "Novo item aqui" para cadastrar o primeiro.`
                      : categories.length
                        ? 'Nenhum item ainda. Use "Novo item" para cadastrar o primeiro.'
                        : 'Comece criando uma categoria.'}
                </p>
              )}
            </div>
          </section>
        </div>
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
            persistProducts(filled, `Fotos de exemplo colocadas em ${count} ${count === 1 ? 'produto' : 'produtos'}.`);
          }}
          onClose={() => setExamplesOpen(false)}
          onAdd={async (segments: Segment[]) => {
            setExamplesOpen(false);
            const built = buildExamples(segments, [], newId);
            // Sem Biblioteca: os grupos dos exemplos ficam com as opções digitadas no próprio produto.
            built.products.forEach((product) => {
              product.optionGroups = product.optionGroups?.map(
                ({ libraryId: _libraryId, librarySize: _librarySize, ...group }) => group
              );
            });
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
                ...(built.pizzaCategories.includes(name) ? { pizza: true } : {})
              }));
            // Categoria de mesmo nome que já existe: vira do tipo Pizza para as pizzas novas.
            const updatedCategories = categories.map((item) =>
              built.pizzaCategories.some((name) => name.trim().toLowerCase() === item.name.trim().toLowerCase())
                ? { ...item, pizza: true }
                : item
            );
            persist(
              {
                categories: [...updatedCategories, ...newCategories],
                products: [...products, ...built.products]
              },
              `Exemplos de ${segments
                .map((segment) => SEGMENTS.find((item) => item.id === segment)?.label)
                .join(', ')} adicionados: ${built.products.length} produtos.`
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
          pizzaCategories={pizzaCategories}
          onMakePizzaCategory={(name) =>
            persist(
              {
                products,
                categories: categories.map((item) => (item.name === name ? { ...item, pizza: true } : item))
              },
              `"${name}" agora é uma categoria de pizza.`
            )
          }
          pizzaTemplate={form.product ? undefined : lastPizza(form.category || categoryNames[0] || '')}
          onClose={() => setForm(null)}
          onSave={(product, addAnother) => {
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
              exists ? 'Item salvo.' : `${product.name} adicionado ao cardápio.`
            );
            const category = categories.find((item) => item.name === product.category);
            if (category) setSelectedId(category.id);
            setForm(addAnother ? { category: product.category, nonce: Date.now() } : null);
          }}
        />
      )}
    </section>
  );
}
