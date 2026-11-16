import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { MenuProduct, StorefrontOrder, User } from '../../src/types';
import { activityDetails } from '../../src/utils/atividades';
import {
  cmvReport,
  isLowStock,
  isStockUnit,
  mergeLines,
  MOVEMENT_LABELS,
  recipeId,
  round3,
  round4,
  type Ingredient,
  type Recipe,
  type StockMovement
} from '../../src/utils/estoque';
import { mutateCollection, readCollectionBy } from '../database/repository';
import { requireAuth, type AuthenticatedRequest } from '../middleware/requireAuth';
import { recordActivity } from '../services/activity';
import { currentBusiness } from '../services/currentBusiness';
import { INGREDIENTS, MOVEMENTS, RECIPES, recordManualMovement } from '../services/stock';
import { requirePermission } from '../services/team';
import { demandForecastFor, menuEngineeringFor } from '../services/relatorios';
import { wrap } from '../utils/asyncHandler';

/**
 * Ficha técnica e estoque: insumos, receitas dos produtos, movimentações, alertas de estoque baixo e CMV.
 * Quem edita o cardápio ('menu') mexe em tudo; quem vê relatórios ('reports') só consulta.
 */
const router = Router();
router.use(requireAuth);

const MAX_INGREDIENTS = 500;
const MAX_RECIPE_LINES = 40;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : NaN);

async function context(req: AuthenticatedRequest) {
  const business = await currentBusiness(req.userId!);
  const [user] = await readCollectionBy<User>('users', 'id', req.userId!);
  return { business, userName: user?.name?.trim() || 'Equipe' };
}

/** Produtos sem a foto (que é pesada): a tela só precisa de nome, preço e complementos. */
const lightProduct = ({ image: _image, ...product }: MenuProduct) => product;

router.get(
  '/',
  requirePermission('menu', 'reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const [ingredients, recipes, products] = await Promise.all([
      readCollectionBy<Ingredient>(INGREDIENTS, 'businessId', business.id),
      readCollectionBy<Recipe>(RECIPES, 'businessId', business.id),
      readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id)
    ]);
    res.json({
      ingredients: ingredients.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      recipes,
      products: products.map(lightProduct)
    });
  })
);

/** Insumos no mínimo ou abaixo dele: alimenta o aviso do Início. */
router.get(
  '/alerts',
  requirePermission('menu', 'reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const low = (await readCollectionBy<Ingredient>(INGREDIENTS, 'businessId', business.id))
      .filter(isLowStock)
      .sort((a, b) => a.stock / a.minStock - b.stock / b.minStock);
    res.json({
      count: low.length,
      items: low.slice(0, 20).map(({ id, name, unit, stock, minStock }) => ({ id, name, unit, stock, minStock }))
    });
  })
);

type IngredientInput = { name: string; unit: Ingredient['unit']; cost: number; minStock: number; stock: number };

function parseIngredient(body: unknown, requireStock: boolean): { value: IngredientInput } | { error: string } {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const name = text(input.name, 80);
  if (name.length < 2) return { error: 'Informe o nome do insumo.' };
  if (!isStockUnit(input.unit)) return { error: 'Escolha a unidade: un, g, kg, ml ou l.' };
  const cost = input.cost === undefined || input.cost === '' ? 0 : number(input.cost);
  const minStock = input.minStock === undefined || input.minStock === '' ? 0 : number(input.minStock);
  const stock = input.stock === undefined || input.stock === '' ? 0 : number(input.stock);
  if (!(cost >= 0 && cost <= 1_000_000)) return { error: 'Informe um custo por unidade válido (zero ou mais).' };
  if (!(minStock >= 0 && minStock <= 100_000_000)) return { error: 'Informe um estoque mínimo válido (zero ou mais).' };
  if (requireStock && !(stock >= 0 && stock <= 100_000_000))
    return { error: 'Informe um estoque atual válido (zero ou mais).' };
  return { value: { name, unit: input.unit, cost: round4(cost), minStock: round3(minStock), stock: round3(stock) } };
}

router.post(
  '/ingredients',
  requirePermission('menu'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const parsed = parseIngredient(req.body, true);
    if ('error' in parsed) return res.status(400).json({ message: parsed.error });
    const now = new Date().toISOString();
    const outcome = await mutateCollection<Ingredient, Ingredient | 'full' | 'duplicate'>(INGREDIENTS, (items) => {
      const own = items.filter((item) => item.businessId === business.id);
      if (own.length >= MAX_INGREDIENTS) return { items, result: 'full' };
      if (own.some((item) => item.name.toLocaleLowerCase('pt-BR') === parsed.value.name.toLocaleLowerCase('pt-BR')))
        return { items, result: 'duplicate' };
      const ingredient: Ingredient = {
        id: randomUUID(),
        businessId: business.id,
        ...parsed.value,
        createdAt: now,
        updatedAt: now
      };
      return { items: [...items, ingredient], result: ingredient };
    });
    if (outcome === 'full') return res.status(400).json({ message: `Limite de ${MAX_INGREDIENTS} insumos.` });
    if (outcome === 'duplicate' || !outcome)
      return res.status(409).json({ message: 'Já existe um insumo com este nome.' });
    await recordActivity(req, 'stock.ingredient', `Novo insumo: ${outcome.name}`);
    res.status(201).json(outcome);
  })
);

router.put(
  '/ingredients/:id',
  requirePermission('menu'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const parsed = parseIngredient(req.body, false);
    if ('error' in parsed) return res.status(400).json({ message: parsed.error });
    const outcome = await mutateCollection<Ingredient, Ingredient | 'duplicate'>(INGREDIENTS, (items) => {
      const index = items.findIndex((item) => item.id === req.params.id && item.businessId === business.id);
      if (index < 0) return null;
      if (
        items.some(
          (item) =>
            item.businessId === business.id &&
            item.id !== req.params.id &&
            item.name.toLocaleLowerCase('pt-BR') === parsed.value.name.toLocaleLowerCase('pt-BR')
        )
      )
        return { items, result: 'duplicate' };
      // O estoque atual só muda por movimentação (compra, ajuste, perda ou venda), para ficar tudo registrado.
      const next = [...items];
      next[index] = {
        ...items[index],
        name: parsed.value.name,
        unit: parsed.value.unit,
        cost: parsed.value.cost,
        minStock: parsed.value.minStock,
        updatedAt: new Date().toISOString()
      };
      return { items: next, result: next[index] };
    });
    if (!outcome) return res.status(404).json({ message: 'Insumo não encontrado.' });
    if (outcome === 'duplicate') return res.status(409).json({ message: 'Já existe um insumo com este nome.' });
    await recordActivity(req, 'stock.ingredient', `Alterou o insumo ${outcome.name}`);
    res.json(outcome);
  })
);

router.delete(
  '/ingredients/:id',
  requirePermission('menu'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const recipes = await readCollectionBy<Recipe>(RECIPES, 'businessId', business.id);
    if (recipes.some((recipe) => recipe.lines.some((line) => line.ingredientId === req.params.id)))
      return res.status(409).json({ message: 'Este insumo está em fichas técnicas. Tire-o delas antes de excluir.' });
    const removed = await mutateCollection<Ingredient, Ingredient>(INGREDIENTS, (items) => {
      const found = items.find((item) => item.id === req.params.id && item.businessId === business.id);
      return found ? { items: items.filter((item) => item !== found), result: found } : null;
    });
    if (!removed) return res.status(404).json({ message: 'Insumo não encontrado.' });
    await recordActivity(req, 'stock.ingredient', `Excluiu o insumo ${removed.name}`);
    res.status(204).end();
  })
);

/** Compra (entrada com custo), ajuste (contagem, positivo ou negativo) ou perda (com motivo). */
router.post(
  '/ingredients/:id/movements',
  requirePermission('menu'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business, userName } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const type = req.body?.type as string;
    if (type !== 'purchase' && type !== 'adjustment' && type !== 'loss')
      return res.status(400).json({ message: 'Escolha o tipo: compra, ajuste ou perda.' });
    const quantity = number(req.body?.quantity);
    const reason = text(req.body?.reason, 120);
    const unitCost =
      req.body?.unitCost === undefined || req.body?.unitCost === null || req.body?.unitCost === ''
        ? undefined
        : number(req.body.unitCost);
    if (
      !Number.isFinite(quantity) ||
      Math.abs(quantity) > 100_000_000 ||
      (type !== 'adjustment' && quantity <= 0) ||
      (type === 'adjustment' && quantity === 0)
    )
      return res.status(400).json({
        message:
          type === 'adjustment'
            ? 'Informe a diferença do ajuste (diferente de zero).'
            : 'Informe uma quantidade maior que zero.'
      });
    if ((type === 'loss' || type === 'adjustment') && !reason)
      return res.status(400).json({
        message:
          type === 'loss'
            ? 'Diga o motivo da perda (ex.: vencimento, queda).'
            : 'Diga o motivo do ajuste (ex.: contagem do estoque).'
      });
    if (unitCost !== undefined && !(unitCost >= 0 && unitCost <= 1_000_000))
      return res.status(400).json({ message: 'Informe um custo por unidade válido.' });
    const outcome = await recordManualMovement(business.id, String(req.params.id), {
      type,
      quantity,
      unitCost: type === 'purchase' ? unitCost : undefined,
      reason: reason || undefined,
      by: userName
    });
    if (!outcome) return res.status(404).json({ message: 'Insumo não encontrado.' });
    await recordActivity(
      req,
      'stock.movement',
      activityDetails(
        MOVEMENT_LABELS[type],
        outcome.ingredient.name,
        `${outcome.movement.quantity > 0 ? '+' : ''}${outcome.movement.quantity} ${outcome.ingredient.unit}`,
        reason
      )
    );
    res.status(201).json(outcome);
  })
);

router.get(
  '/movements',
  requirePermission('menu', 'reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const ingredientId = typeof req.query.ingredientId === 'string' ? req.query.ingredientId : '';
    const limit = Math.min(300, Math.max(1, Math.floor(Number(req.query.limit)) || 100));
    const all = await readCollectionBy<StockMovement>(MOVEMENTS, 'businessId', business.id);
    res.json(
      all
        .filter((item) => !ingredientId || item.ingredientId === ingredientId)
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, limit)
    );
  })
);

/** Define a ficha técnica de um produto (ou de uma opção dele); sem linhas, apaga a ficha. */
router.put(
  '/recipes',
  requirePermission('menu'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const productId = text(req.body?.productId, 100);
    const optionId = text(req.body?.optionId, 100) || undefined;
    const product = (await readCollectionBy<MenuProduct>('menu-products', 'businessId', business.id)).find(
      (item) => item.id === productId
    );
    if (!product) return res.status(404).json({ message: 'Produto não encontrado.' });
    const option = optionId
      ? product.optionGroups?.flatMap((group) => group.options).find((item) => item.id === optionId)
      : undefined;
    if (optionId && !option) return res.status(404).json({ message: 'Complemento não encontrado neste produto.' });
    const rawLines = Array.isArray(req.body?.lines)
      ? (req.body.lines.slice(0, MAX_RECIPE_LINES) as Record<string, unknown>[])
      : [];
    const ingredients = await readCollectionBy<Ingredient>(INGREDIENTS, 'businessId', business.id);
    const lines = [];
    for (const raw of rawLines) {
      const quantity = number(raw?.quantity);
      if (!ingredients.some((item) => item.id === raw?.ingredientId))
        return res.status(400).json({ message: 'Um dos insumos da ficha não existe mais.' });
      if (!(quantity > 0 && quantity <= 1_000_000))
        return res.status(400).json({ message: 'Informe a quantidade de cada insumo (maior que zero).' });
      lines.push({ ingredientId: String(raw.ingredientId), quantity });
    }
    const id = recipeId(productId, optionId);
    const merged = mergeLines(lines);
    const saved = await mutateCollection<Recipe, Recipe | null>(RECIPES, (items) => {
      const rest = items.filter((item) => !(item.id === id && item.businessId === business.id));
      if (!merged.length) return { items: rest, result: null };
      const recipe: Recipe = {
        id,
        businessId: business.id,
        productId,
        ...(optionId ? { optionId } : {}),
        lines: merged,
        updatedAt: new Date().toISOString()
      };
      return { items: [...rest, recipe], result: recipe };
    });
    await recordActivity(
      req,
      'stock.recipe',
      activityDetails(
        `${option ? `${product.name} · ${option.name}` : product.name}`,
        merged.length ? `${merged.length} ${merged.length === 1 ? 'insumo' : 'insumos'}` : 'ficha removida'
      )
    );
    res.json(saved);
  })
);

/** CMV, margem bruta e produtos sem ficha técnica nos pedidos concluídos do período. */
router.get(
  '/report',
  requirePermission('menu', 'reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const from = String(req.query.from || '');
    const to = String(req.query.to || '');
    const days = (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000;
    if (!DAY.test(from) || !DAY.test(to) || !Number.isFinite(days) || days < 0)
      return res.status(400).json({ message: 'Informe um período válido.' });
    if (days > 366) return res.status(400).json({ message: 'Escolha um período de até 366 dias.' });
    const [orders, recipes, ingredients] = await Promise.all([
      readCollectionBy<StorefrontOrder>('storefront-orders', 'businessId', business.id),
      readCollectionBy<Recipe>(RECIPES, 'businessId', business.id),
      readCollectionBy<Ingredient>(INGREDIENTS, 'businessId', business.id)
    ]);
    res.json(cmvReport(orders, recipes, ingredients, from, to));
  })
);

/** Engenharia de cardápio: cada prato com ficha técnica num quadrante (vende muito/pouco × margem alta/baixa). */
router.get(
  '/menu-engineering',
  requirePermission('menu', 'reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    res.json(await menuEngineeringFor(business.id, days));
  })
);

/** Previsão de pedidos dos próximos 7 dias e lista de compras pelas fichas técnicas. */
router.get(
  '/forecast',
  requirePermission('menu', 'reports'),
  wrap(async (req: AuthenticatedRequest, res) => {
    const { business } = await context(req);
    if (!business) return res.status(404).json({ message: 'Estabelecimento não encontrado.' });
    res.json(await demandForecastFor(business.id));
  })
);

export default router;
