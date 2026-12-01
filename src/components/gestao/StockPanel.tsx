import { Suspense, useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import { useModuleTab } from '../ModuleTabs';
import { lazyNamed } from '../../utils/lazyNamed';
import { api, type StockOverview } from '../../services/api/client';
import type { MenuProduct } from '../../types';
import {
  formatQuantity,
  isLowStock,
  linesCost,
  marginOf,
  MOVEMENT_LABELS,
  parseDecimal,
  productCosts,
  recipeId,
  STOCK_UNITS,
  type CmvReport,
  type Ingredient,
  type RecipeLine,
  type StockMovement,
  type StockUnit
} from '../../utils/estoque';
import { LoadingRows } from '../ui';

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const moneyPrecise = (value: number) =>
  value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4
  });
const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo'
  });
const percent = (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const dayOf = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(date);
const decimal = (value: number) => String(value).replace('.', ',');

type Tab = 'ingredients' | 'recipes' | 'costs' | 'report' | 'movements' | 'compras';
const TABS: { id: Tab; label: string }[] = [
  { id: 'ingredients', label: 'Insumos' },
  { id: 'recipes', label: 'Fichas técnicas' },
  { id: 'costs', label: 'Custo e margem' },
  { id: 'report', label: 'CMV do período' },
  { id: 'movements', label: 'Movimentações' },
  { id: 'compras', label: 'Previsão e compras' }
];
// A previsão de compras era uma tela à parte (agora aba): baixada só quando alguém a abre.
const ForecastPanel = lazyNamed(() => import('../estoque/ForecastPanel'), 'ForecastPanel');

type IngredientDraft = { id?: string; name: string; unit: StockUnit; cost: string; stock: string; minStock: string };
type MovementDraft = {
  ingredient: Ingredient;
  type: 'purchase' | 'adjustment' | 'loss';
  quantity: string;
  unitCost: string;
  reason: string;
};
const EMPTY_INGREDIENT: IngredientDraft = { name: '', unit: 'kg', cost: '', stock: '', minStock: '' };

/** Ficha técnica e estoque: insumos, receitas dos produtos, custo, margem e CMV. */
export function StockPanel({
  onBack,
  businessName,
  canSeeForecast = true
}: {
  onBack: () => void;
  businessName: string;
  /** A previsão usa os relatórios de vendas: só para quem tem essa permissão. */
  canSeeForecast?: boolean;
}) {
  const [data, setData] = useState<StockOverview | null>(null);
  const tabs = canSeeForecast ? TABS : TABS.filter((item) => item.id !== 'compras');
  const [tab, changeTab] = useModuleTab<Tab>(
    'estoque',
    tabs.map((item) => item.id),
    'ingredients'
  );
  const setTab = changeTab;
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(
    () =>
      api
        .stock()
        .then((overview) => {
          setData(overview);
          setError('');
        })
        .catch((reason) => {
          setData((current) => current ?? { ingredients: [], recipes: [], products: [] });
          setError(reason instanceof Error ? reason.message : 'Não foi possível carregar o estoque.');
        }),
    []
  );
  useEffect(() => {
    void load();
  }, [load]);

  const low = useMemo(() => (data?.ingredients ?? []).filter(isLowStock), [data]);
  const costs = useMemo(() => (data ? productCosts(data.products, data.recipes, data.ingredients) : []), [data]);

  return (
    <section
      className="operations-module store-tool stock-panel"
      style={{ '--module-accent': '#fcbe14' } as CSSProperties}
    >
      <header className="operations-module-header">
        <button type="button" onClick={onBack}>
          ‹ Início
        </button>
        <p>Gestão</p>
        <h1>Ficha técnica e estoque</h1>
        <span>
          Cadastre os insumos, monte a receita de cada produto e deixe o sistema dar baixa no estoque quando o pedido é
          aceito. O custo e a margem de cada prato saem da ficha.
        </span>
      </header>

      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="store-tool-message" role="status">
          {message}
        </p>
      )}
      {!data && <LoadingRows label="Carregando estoque…" />}

      {data && (
        <>
          {low.length > 0 && (
            <div className="stock-alert" role="status">
              <strong>
                {low.length === 1 ? '1 insumo com estoque baixo' : `${low.length} insumos com estoque baixo`}
              </strong>
              <span>
                {low
                  .slice(0, 6)
                  .map((item) => `${item.name} (${formatQuantity(item.stock, item.unit)})`)
                  .join(' · ')}
                {low.length > 6 ? ` e mais ${low.length - 6}` : ''}
              </span>
            </div>
          )}
          <div className="store-tool-tabs" role="tablist" aria-label="Áreas do estoque">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={tab === item.id ? 'active' : ''}
                onClick={() => {
                  setTab(item.id);
                  setMessage('');
                }}
              >
                {item.label}
                {item.id === 'ingredients' && low.length > 0 ? <b> {low.length}</b> : null}
              </button>
            ))}
          </div>
          {tab === 'ingredients' && <IngredientsTab data={data} onChanged={load} onMessage={setMessage} />}
          {tab === 'recipes' && <RecipesTab data={data} onChanged={load} onMessage={setMessage} />}
          {tab === 'costs' && <CostsTab costs={costs} />}
          {tab === 'report' && <ReportTab />}
          {tab === 'movements' && <MovementsTab ingredients={data.ingredients} />}
          {tab === 'compras' && (
            <Suspense fallback={<LoadingRows label="Carregando a previsão…" />}>
              <ForecastPanel onBack={onBack} businessName={businessName} embedded />
            </Suspense>
          )}
        </>
      )}
    </section>
  );
}

function IngredientsTab({
  data,
  onChanged,
  onMessage
}: {
  data: StockOverview;
  onChanged: () => Promise<unknown>;
  onMessage: (text: string) => void;
}) {
  const [draft, setDraft] = useState<IngredientDraft | null>(null);
  const [movement, setMovement] = useState<MovementDraft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const used = useMemo(
    () => new Set(data.recipes.flatMap((recipe) => recipe.lines.map((line) => line.ingredientId))),
    [data.recipes]
  );

  const saveIngredient = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const cost = parseDecimal(draft.cost);
    const stock = parseDecimal(draft.stock);
    const minStock = parseDecimal(draft.minStock);
    if ([cost, stock, minStock].some((value) => Number.isNaN(value) || value < 0)) {
      setFormError('Use só números, sem valores negativos.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      const payload = { name: draft.name, unit: draft.unit, cost, minStock };
      if (draft.id) await api.updateIngredient(draft.id, payload);
      else await api.createIngredient({ ...payload, stock });
      onMessage(draft.id ? `${draft.name} atualizado.` : `${draft.name} cadastrado.`);
      setDraft(null);
      await onChanged();
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  const saveMovement = async (event: FormEvent) => {
    event.preventDefault();
    if (!movement) return;
    const typed = parseDecimal(movement.quantity);
    // No ajuste a pessoa informa a contagem; o sistema registra a diferença.
    const quantity =
      movement.type === 'adjustment' ? Math.round((typed - movement.ingredient.stock) * 1000) / 1000 : typed;
    const unitCost = movement.unitCost.trim() ? parseDecimal(movement.unitCost) : undefined;
    if (!movement.quantity.trim() || Number.isNaN(typed) || (unitCost !== undefined && Number.isNaN(unitCost))) {
      setFormError('Informe a quantidade com números (ex.: 2,5).');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      await api.stockMovement(movement.ingredient.id, {
        type: movement.type,
        quantity,
        unitCost: movement.type === 'purchase' ? unitCost : undefined,
        reason: movement.reason
      });
      onMessage(`${MOVEMENT_LABELS[movement.type]} de ${movement.ingredient.name} registrada.`);
      setMovement(null);
      await onChanged();
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : 'Não foi possível registrar.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (ingredient: Ingredient) => {
    try {
      await api.deleteIngredient(ingredient.id);
      onMessage(`${ingredient.name} excluído.`);
      await onChanged();
    } catch (reason) {
      onMessage(reason instanceof Error ? reason.message : 'Não foi possível excluir.');
    } finally {
      setConfirmDelete(null);
    }
  };

  const edit = (ingredient: Ingredient) => {
    setMovement(null);
    setFormError('');
    setDraft({
      id: ingredient.id,
      name: ingredient.name,
      unit: ingredient.unit,
      cost: decimal(ingredient.cost),
      stock: decimal(ingredient.stock),
      minStock: ingredient.minStock ? decimal(ingredient.minStock) : ''
    });
  };
  const startMovement = (ingredient: Ingredient, type: MovementDraft['type']) => {
    setDraft(null);
    setFormError('');
    setMovement({ ingredient, type, quantity: '', unitCost: '', reason: '' });
  };

  return (
    <>
      <div className="store-tool-toolbar">
        <button
          type="button"
          className="store-tool-primary"
          disabled={Boolean(draft)}
          onClick={() => {
            setMovement(null);
            setFormError('');
            setDraft(EMPTY_INGREDIENT);
          }}
        >
          + Novo insumo
        </button>
      </div>

      {draft && (
        <form className="store-tool-form" onSubmit={saveIngredient}>
          <h2>{draft.id ? 'Editar insumo' : 'Novo insumo'}</h2>
          <div className="store-tool-grid">
            <label>
              <span>Nome</span>
              <input
                autoFocus
                required
                maxLength={80}
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                placeholder="Ex.: Muçarela"
              />
            </label>
            <label>
              <span>Unidade de medida</span>
              <select
                value={draft.unit}
                onChange={(event) => setDraft({ ...draft, unit: event.target.value as StockUnit })}
              >
                {STOCK_UNITS.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Custo por {draft.unit} (R$)</span>
              <input
                inputMode="decimal"
                value={draft.cost}
                onChange={(event) => setDraft({ ...draft, cost: event.target.value })}
                placeholder="0,00"
              />
            </label>
            {!draft.id && (
              <label>
                <span>Estoque atual ({draft.unit})</span>
                <input
                  inputMode="decimal"
                  value={draft.stock}
                  onChange={(event) => setDraft({ ...draft, stock: event.target.value })}
                  placeholder="0"
                />
              </label>
            )}
            <label>
              <span>Estoque mínimo ({draft.unit})</span>
              <input
                inputMode="decimal"
                value={draft.minStock}
                onChange={(event) => setDraft({ ...draft, minStock: event.target.value })}
                placeholder="Sem alerta"
              />
            </label>
          </div>
          {draft.id && (
            <p className="store-tool-hint">
              O estoque atual muda só por compra, ajuste, perda ou pelos pedidos, para tudo ficar registrado.
            </p>
          )}
          {formError && (
            <p className="store-tool-error" role="alert">
              {formError}
            </p>
          )}
          <div className="store-tool-actions">
            <button type="button" onClick={() => setDraft(null)} disabled={busy}>
              Cancelar
            </button>
            <button type="submit" className="store-tool-primary" disabled={busy}>
              {busy ? 'Salvando…' : 'Salvar insumo'}
            </button>
          </div>
        </form>
      )}

      {movement && (
        <form className="store-tool-form" onSubmit={saveMovement}>
          <h2>
            {MOVEMENT_LABELS[movement.type]} · {movement.ingredient.name}
          </h2>
          <div className="store-tool-grid">
            <label>
              <span>
                {movement.type === 'adjustment'
                  ? `Quantidade contada agora (${movement.ingredient.unit})`
                  : `Quantidade (${movement.ingredient.unit})`}
              </span>
              <input
                autoFocus
                inputMode="decimal"
                value={movement.quantity}
                onChange={(event) => setMovement({ ...movement, quantity: event.target.value })}
                placeholder={movement.type === 'adjustment' ? decimal(movement.ingredient.stock) : '0'}
              />
            </label>
            {movement.type === 'purchase' && (
              <label>
                <span>Custo por {movement.ingredient.unit} (R$)</span>
                <input
                  inputMode="decimal"
                  value={movement.unitCost}
                  onChange={(event) => setMovement({ ...movement, unitCost: event.target.value })}
                  placeholder={`Atual: ${moneyPrecise(movement.ingredient.cost)}`}
                />
              </label>
            )}
            <label>
              <span>{movement.type === 'purchase' ? 'Observação (opcional)' : 'Motivo'}</span>
              <input
                maxLength={120}
                value={movement.reason}
                onChange={(event) => setMovement({ ...movement, reason: event.target.value })}
                placeholder={
                  movement.type === 'loss'
                    ? 'Ex.: vencido, caiu no chão'
                    : movement.type === 'adjustment'
                      ? 'Ex.: contagem do mês'
                      : 'Ex.: nota 1234'
                }
              />
            </label>
          </div>
          {movement.type === 'purchase' && (
            <p className="store-tool-hint">
              Com o custo informado, o custo do insumo passa a ser a média entre o que havia em estoque e a compra nova.
            </p>
          )}
          {movement.type === 'adjustment' &&
            movement.quantity.trim() !== '' &&
            !Number.isNaN(parseDecimal(movement.quantity)) && (
              <p className="store-tool-hint">
                Diferença registrada:{' '}
                {formatQuantity(
                  Math.round((parseDecimal(movement.quantity) - movement.ingredient.stock) * 1000) / 1000,
                  movement.ingredient.unit
                )}
              </p>
            )}
          {formError && (
            <p className="store-tool-error" role="alert">
              {formError}
            </p>
          )}
          <div className="store-tool-actions">
            <button type="button" onClick={() => setMovement(null)} disabled={busy}>
              Cancelar
            </button>
            <button type="submit" className="store-tool-primary" disabled={busy}>
              {busy ? 'Registrando…' : 'Registrar'}
            </button>
          </div>
        </form>
      )}

      {data.ingredients.length === 0 && !draft && (
        <p className="store-tool-empty ui-empty">
          <strong>Nenhum insumo ainda.</strong> Comece pelos ingredientes que mais pesam no custo: queijo, carne,
          farinha, embalagens.
        </p>
      )}
      {data.ingredients.length > 0 && (
        <div className="store-tool-table-wrap">
          <table className="store-tool-table stock-table">
            <thead>
              <tr>
                <th>Insumo</th>
                <th>Estoque</th>
                <th>Mínimo</th>
                <th>Custo</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.ingredients.map((ingredient) => (
                <tr key={ingredient.id}>
                  <td>
                    <strong>{ingredient.name}</strong>
                  </td>
                  <td data-label="Estoque" className={ingredient.stock < 0 ? 'stock-negative' : ''}>
                    {formatQuantity(ingredient.stock, ingredient.unit)}
                  </td>
                  <td data-label="Mínimo">
                    {ingredient.minStock ? formatQuantity(ingredient.minStock, ingredient.unit) : '—'}
                  </td>
                  <td data-label="Custo">
                    {moneyPrecise(ingredient.cost)} / {ingredient.unit}
                  </td>
                  <td data-label="Situação">
                    {isLowStock(ingredient) ? (
                      <em className="store-tool-badge cash-short">
                        {ingredient.stock <= 0 ? 'Acabou' : 'Estoque baixo'}
                      </em>
                    ) : (
                      <em className="store-tool-badge is-ok">Em dia</em>
                    )}
                  </td>
                  <td>
                    {confirmDelete === ingredient.id ? (
                      <div className="store-tool-confirm">
                        <span>
                          {used.has(ingredient.id)
                            ? 'Está em fichas técnicas: tire-o delas primeiro.'
                            : `Excluir ${ingredient.name}?`}
                        </span>
                        <button type="button" onClick={() => setConfirmDelete(null)}>
                          Voltar
                        </button>
                        {!used.has(ingredient.id) && (
                          <button type="button" className="danger" onClick={() => void remove(ingredient)}>
                            Excluir
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="store-tool-row-actions">
                        <button type="button" onClick={() => startMovement(ingredient, 'purchase')}>
                          Compra
                        </button>
                        <button type="button" onClick={() => startMovement(ingredient, 'adjustment')}>
                          Ajuste
                        </button>
                        <button type="button" onClick={() => startMovement(ingredient, 'loss')}>
                          Perda
                        </button>
                        <button type="button" onClick={() => edit(ingredient)}>
                          Editar
                        </button>
                        <button type="button" className="danger-text" onClick={() => setConfirmDelete(ingredient.id)}>
                          Excluir
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="store-tool-hint">
        A baixa acontece quando o pedido é aceito (entra em preparo), uma vez só por pedido. Se o pedido for cancelado,
        os insumos voltam ao estoque.
      </p>
    </>
  );
}

type RecipeTarget = { productId: string; optionId?: string };
type LineDraft = { ingredientId: string; quantity: string };

function RecipesTab({
  data,
  onChanged,
  onMessage
}: {
  data: StockOverview;
  onChanged: () => Promise<unknown>;
  onMessage: (text: string) => void;
}) {
  const [productId, setProductId] = useState('');
  const [optionKey, setOptionKey] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const product = data.products.find((item) => item.id === productId);
  const options = useMemo(
    () =>
      product?.optionGroups?.flatMap((group) =>
        group.options.map((option) => ({ id: option.id, label: `${group.name}: ${option.name}` }))
      ) ?? [],
    [product]
  );
  const target: RecipeTarget | null = product ? { productId: product.id, optionId: optionKey || undefined } : null;
  const hasRecipe = (candidate: MenuProduct, option?: string) =>
    data.recipes.some((recipe) => recipe.id === recipeId(candidate.id, option) && recipe.lines.length > 0);

  // Ao trocar de produto ou complemento, carrega a ficha salva.
  useEffect(() => {
    if (!target) {
      setLines([]);
      return;
    }
    const saved = data.recipes.find((recipe) => recipe.id === recipeId(target.productId, target.optionId));
    setLines(
      (saved?.lines ?? []).map((line) => ({ ingredientId: line.ingredientId, quantity: decimal(line.quantity) }))
    );
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, optionKey, data.recipes]);

  const parsed: RecipeLine[] = lines
    .filter((line) => line.ingredientId)
    .map((line) => ({ ingredientId: line.ingredientId, quantity: parseDecimal(line.quantity) }));
  const cost = linesCost(
    parsed.filter((line) => line.quantity > 0),
    data.ingredients
  );
  const optionPrice =
    product?.optionGroups?.flatMap((group) => group.options).find((option) => option.id === optionKey)?.price ?? 0;
  const price = !product ? 0 : optionKey ? optionPrice : productCosts([product], [], [])[0].price;
  const margin = marginOf(price, cost);

  const save = async () => {
    if (!target) return;
    if (parsed.some((line) => !(line.quantity > 0))) {
      setError('Informe a quantidade de cada insumo (maior que zero).');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.saveRecipe({ ...target, lines: parsed });
      onMessage(parsed.length ? 'Ficha técnica salva.' : 'Ficha técnica removida.');
      await onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar a ficha.');
    } finally {
      setBusy(false);
    }
  };

  if (data.ingredients.length === 0)
    return (
      <p className="store-tool-empty ui-empty">
        <strong>Cadastre os insumos primeiro.</strong> Depois, aqui, você diz quanto de cada um vai em cada produto.
      </p>
    );
  return (
    <>
      <div className="store-tool-form">
        <h2>Ficha técnica</h2>
        <div className="store-tool-grid">
          <label>
            <span>Produto do cardápio</span>
            <select
              value={productId}
              onChange={(event) => {
                setProductId(event.target.value);
                setOptionKey('');
              }}
            >
              <option value="">Escolha um produto…</option>
              {data.products.map((item) => (
                <option key={item.id} value={item.id}>
                  {hasRecipe(item) ? '✓ ' : ''}
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          {options.length > 0 && (
            <label>
              <span>Ficha de</span>
              <select value={optionKey} onChange={(event) => setOptionKey(event.target.value)}>
                <option value="">O produto inteiro</option>
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {hasRecipe(product!, option.id) ? '✓ ' : ''}Só o complemento — {option.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {data.products.length === 0 && (
          <p className="store-tool-hint">Cadastre produtos no Gestor de cardápio para montar as fichas.</p>
        )}

        {product && (
          <>
            <div className="recipe-lines">
              {lines.length === 0 && (
                <p className="store-tool-hint">
                  {optionKey
                    ? 'Este complemento ainda não consome insumos. Adicione o que ele usa (ex.: borda recheada usa catupiry).'
                    : 'Esta receita ainda está vazia. Adicione os insumos que vão em uma unidade do produto.'}
                </p>
              )}
              {lines.map((line, index) => {
                const ingredient = data.ingredients.find((item) => item.id === line.ingredientId);
                return (
                  <div className="recipe-line" key={index}>
                    <select
                      aria-label="Insumo"
                      value={line.ingredientId}
                      onChange={(event) =>
                        setLines(
                          lines.map((item, position) =>
                            position === index ? { ...item, ingredientId: event.target.value } : item
                          )
                        )
                      }
                    >
                      <option value="">Insumo…</option>
                      {data.ingredients.map((item) => (
                        <option
                          key={item.id}
                          value={item.id}
                          disabled={lines.some(
                            (other, position) => position !== index && other.ingredientId === item.id
                          )}
                        >
                          {item.name} ({item.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="Quantidade"
                      inputMode="decimal"
                      value={line.quantity}
                      placeholder="Quantidade"
                      onChange={(event) =>
                        setLines(
                          lines.map((item, position) =>
                            position === index ? { ...item, quantity: event.target.value } : item
                          )
                        )
                      }
                    />
                    <span className="recipe-unit">{ingredient?.unit ?? ''}</span>
                    <b className="recipe-cost">
                      {ingredient && parseDecimal(line.quantity) > 0
                        ? moneyPrecise(parseDecimal(line.quantity) * ingredient.cost)
                        : ''}
                    </b>
                    <button
                      type="button"
                      className="recipe-remove"
                      aria-label="Tirar insumo"
                      onClick={() => setLines(lines.filter((_, position) => position !== index))}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                className="recipe-add"
                onClick={() => setLines([...lines, { ingredientId: '', quantity: '' }])}
              >
                + Adicionar insumo
              </button>
            </div>
            <div className="store-tool-metrics recipe-summary">
              <article>
                <span>Custo {optionKey ? 'do complemento' : 'do produto'}</span>
                <strong>{money(cost)}</strong>
              </article>
              <article>
                <span>
                  {optionKey
                    ? 'Preço do complemento'
                    : product.optionGroups?.some((group) => group.min >= 1)
                      ? 'Preço (a partir de)'
                      : 'Preço de venda'}
                </span>
                <strong>{money(price)}</strong>
              </article>
              <article>
                <span>Margem</span>
                <strong>{cost > 0 ? `${money(margin.margin)} · ${percent(margin.percent)}` : '—'}</strong>
              </article>
            </div>
            {error && (
              <p className="store-tool-error" role="alert">
                {error}
              </p>
            )}
            <div className="store-tool-actions">
              <button type="button" className="store-tool-primary" disabled={busy} onClick={() => void save()}>
                {busy ? 'Salvando…' : 'Salvar ficha'}
              </button>
            </div>
          </>
        )}
        {!product && data.products.length > 0 && (
          <p className="store-tool-hint">
            Escolha um produto para ver e editar a ficha técnica. Os que já têm ficha aparecem com ✓.
          </p>
        )}
      </div>
    </>
  );
}

function CostsTab({ costs }: { costs: ReturnType<typeof productCosts> }) {
  const withRecipe = costs.filter((item) => item.hasRecipe);
  const average = withRecipe.length
    ? Math.round((withRecipe.reduce((sum, item) => sum + item.marginPercent, 0) / withRecipe.length) * 10) / 10
    : 0;
  if (!costs.length)
    return (
      <p className="store-tool-empty ui-empty">
        <strong>Nenhum produto no cardápio.</strong> Cadastre produtos no Gestor de cardápio para ver custo e margem.
      </p>
    );
  return (
    <>
      <div className="store-tool-metrics">
        <article>
          <span>Produtos com ficha técnica</span>
          <strong>
            {withRecipe.length}
            <small> de {costs.length}</small>
          </strong>
        </article>
        <article>
          <span>Margem média</span>
          <strong>{withRecipe.length ? percent(average) : '—'}</strong>
          <small>Entre os produtos com ficha</small>
        </article>
      </div>
      <div className="store-tool-table-wrap">
        <table className="store-tool-table">
          <thead>
            <tr>
              <th>Produto</th>
              <th>Preço</th>
              <th>Custo (CMV)</th>
              <th>Margem R$</th>
              <th>Margem %</th>
            </tr>
          </thead>
          <tbody>
            {costs.map((item) => (
              <tr key={item.productId}>
                <td>
                  <strong>{item.name}</strong>
                  <br />
                  <small>{item.category}</small>
                </td>
                <td>
                  {item.hasOptions ? 'a partir de ' : ''}
                  {money(item.price)}
                </td>
                {item.hasRecipe ? (
                  <>
                    <td>{money(item.cost)}</td>
                    <td>{money(item.margin)}</td>
                    <td>
                      <em className={`store-tool-badge ${item.marginPercent < 30 ? 'is-paused' : 'is-ok'}`}>
                        {percent(item.marginPercent)}
                      </em>
                    </td>
                  </>
                ) : (
                  <td colSpan={3}>
                    <em className="store-tool-badge is-muted">Sem ficha técnica</em>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="store-tool-hint">
        O custo vem da ficha do produto com o custo atual de cada insumo. Complementos têm ficha própria e entram no
        custo dos pedidos, mas não neste valor base.
      </p>
    </>
  );
}

function ReportTab() {
  const today = dayOf(new Date());
  const [range, setRange] = useState({ from: dayOf(new Date(Date.now() - 29 * 86_400_000)), to: today });
  const [report, setReport] = useState<CmvReport | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setReport(null);
    setError('');
    api
      .stockReport(range.from, range.to)
      .then((value) => {
        if (active) setReport(value);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Não foi possível gerar o relatório.');
      });
    return () => {
      active = false;
    };
  }, [range]);

  const preset = (days: number) => setRange({ from: dayOf(new Date(Date.now() - (days - 1) * 86_400_000)), to: today });
  return (
    <>
      <div className="store-tool-periods">
        <button type="button" onClick={() => preset(7)}>
          7 dias
        </button>
        <button type="button" onClick={() => preset(30)}>
          30 dias
        </button>
        <button type="button" onClick={() => setRange({ from: `${today.slice(0, 8)}01`, to: today })}>
          Este mês
        </button>
        <span className="store-tool-dates">
          <input
            type="date"
            aria-label="De"
            value={range.from}
            max={range.to}
            onChange={(event) => event.target.value && setRange({ ...range, from: event.target.value })}
          />{' '}
          até{' '}
          <input
            type="date"
            aria-label="Até"
            value={range.to}
            min={range.from}
            max={today}
            onChange={(event) => event.target.value && setRange({ ...range, to: event.target.value })}
          />
        </span>
      </div>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!report && !error && <LoadingRows label="Calculando o CMV…" />}
      {report && (
        <>
          <div className="store-tool-metrics">
            <article>
              <span>Faturamento</span>
              <strong>{money(report.revenue)}</strong>
              <small>
                {report.orders} {report.orders === 1 ? 'pedido concluído' : 'pedidos concluídos'}
              </small>
            </article>
            <article>
              <span>CMV (custo dos insumos)</span>
              <strong>{money(report.cmv)}</strong>
              <small>
                {report.revenue > 0
                  ? `${percent(Math.round((report.cmv / report.revenue) * 1000) / 10)} do faturamento`
                  : 'Sem vendas no período'}
              </small>
            </article>
            <article>
              <span>Margem bruta</span>
              <strong>{money(report.grossMargin)}</strong>
              <small>{report.revenue > 0 ? percent(report.grossMarginPercent) : '—'}</small>
            </article>
            <article>
              <span>Itens com ficha técnica</span>
              <strong>{report.orders ? percent(report.coveragePercent) : '—'}</strong>
              <small>O CMV só conta esses itens</small>
            </article>
          </div>
          {report.withoutRecipe.length > 0 && (
            <div className="stock-alert is-info">
              <strong>
                {report.withoutRecipe.length === 1
                  ? '1 produto vendido sem ficha técnica'
                  : `${report.withoutRecipe.length} produtos vendidos sem ficha técnica`}
              </strong>
              <span>
                {report.withoutRecipe
                  .slice(0, 8)
                  .map((item) => `${item.name} (${item.quantity} un · ${money(item.revenue)})`)
                  .join(' · ')}
                {report.withoutRecipe.length > 8 ? ` e mais ${report.withoutRecipe.length - 8}` : ''}. O CMV e a margem
                do período ficam otimistas até você montar a ficha deles.
              </span>
            </div>
          )}
          {report.products.length === 0 ? (
            <p className="store-tool-empty ui-empty">
              <strong>Nenhuma venda concluída neste período.</strong> Pedidos cancelados ou em andamento não entram.
            </p>
          ) : (
            <div className="store-tool-table-wrap">
              <table className="store-tool-table">
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>Vendidos</th>
                    <th>Faturamento</th>
                    <th>CMV</th>
                    <th>Margem</th>
                  </tr>
                </thead>
                <tbody>
                  {report.products.map((row) => (
                    <tr key={row.productId}>
                      <td>
                        <strong>{row.name}</strong>
                      </td>
                      <td>{row.quantity}</td>
                      <td>{money(row.revenue)}</td>
                      {row.hasRecipe ? (
                        <>
                          <td>{money(row.cmv)}</td>
                          <td>
                            {row.revenue > 0 ? (
                              <em className="store-tool-badge is-ok">
                                {percent(Math.round(((row.revenue - row.cmv) / row.revenue) * 1000) / 10)}
                              </em>
                            ) : (
                              '—'
                            )}
                          </td>
                        </>
                      ) : (
                        <td colSpan={2}>
                          <em className="store-tool-badge is-muted">Sem ficha técnica</em>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="store-tool-hint">Considera os pedidos concluídos do período e o custo atual de cada insumo.</p>
        </>
      )}
    </>
  );
}

function MovementsTab({ ingredients }: { ingredients: Ingredient[] }) {
  const [filter, setFilter] = useState('');
  const [items, setItems] = useState<StockMovement[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setItems(null);
    api
      .stockMovements(filter || undefined)
      .then((list) => {
        if (active) setItems(list);
      })
      .catch((reason) => {
        if (active) {
          setItems([]);
          setError(reason instanceof Error ? reason.message : 'Não foi possível carregar as movimentações.');
        }
      });
    return () => {
      active = false;
    };
  }, [filter]);
  const unitOf = (id: string) => ingredients.find((item) => item.id === id)?.unit ?? 'un';
  return (
    <>
      <div className="store-tool-toolbar">
        <label className="stock-filter">
          <span>Insumo</span>
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="">Todos</option>
            {ingredients.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && (
        <p className="store-tool-error" role="alert">
          {error}
        </p>
      )}
      {!items && <LoadingRows label="Carregando movimentações…" />}
      {items?.length === 0 && !error && (
        <p className="store-tool-empty ui-empty">
          <strong>Nenhuma movimentação ainda.</strong> Compras, ajustes, perdas e a baixa dos pedidos aparecem aqui.
        </p>
      )}
      {items && items.length > 0 && (
        <div className="store-tool-table-wrap">
          <table className="store-tool-table">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Insumo</th>
                <th>Tipo</th>
                <th>Quantidade</th>
                <th>Detalhe</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>{when(item.at)}</td>
                  <td>
                    <strong>{item.ingredientName}</strong>
                  </td>
                  <td>
                    <em className={`store-tool-badge ${item.quantity < 0 ? 'is-muted' : 'is-ok'}`}>
                      {MOVEMENT_LABELS[item.type]}
                    </em>
                  </td>
                  <td className={item.quantity < 0 ? 'stock-out' : 'stock-in'}>
                    {item.quantity > 0 ? '+' : ''}
                    {formatQuantity(item.quantity, unitOf(item.ingredientId))}
                  </td>
                  <td>
                    {[
                      item.orderNumber ? `Pedido #${item.orderNumber}` : '',
                      item.reason,
                      item.unitCost !== undefined ? `custo ${moneyPrecise(item.unitCost)}` : '',
                      item.by ? `por ${item.by}` : ''
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
