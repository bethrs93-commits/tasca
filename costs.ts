/**
 * Costes: productos, compras, gastos compartidos, recetas y escandallos.
 * Reglas R01–R12 de docs/SPEC.md.
 */
import type {
  Product,
  Purchase,
  Recipe,
  RecipeIngredient,
  SharedGroup,
  Snapshot,
  Ctx,
  PurchaseUnit,
  ProductUnit,
} from './types'
import { audit, changes, fail, rm, up } from './types'
import {
  businessDate,
  dateValid,
  fromBp,
  requireNonNeg,
  requirePos,
  safeDate,
  toBp,
  toCents,
} from './util'

export const find = <T extends { id: string }>(
  list: T[],
  id: string | null | undefined,
) => list.find((x) => String(x.id) === String(id))

// ───────── Unidades ─────────

export const oneUnit = (u: ProductUnit) =>
  u === 'g' ? 'kg' : u === 'ml' ? 'L' : 'ud'
export function purchaseUnits(unit: ProductUnit): PurchaseUnit[] {
  return unit === 'g' ? ['g', 'kg'] : unit === 'ml' ? ['ml', 'L'] : ['ud']
}
export const factor = (u: PurchaseUnit) => (u === 'kg' || u === 'L' ? 1000 : 1)

// ───────── Precios de referencia ─────────

/** Base imponible de una compra en euros (sin IGIC si el precio lo incluía). R02 */
export function purchaseBaseCost(p: Purchase): number {
  const euros = p.priceCents / 100
  return p.priceMode === 'incluido'
    ? euros / (1 + fromBp(p.taxBp) / 100)
    : euros
}

/** Coste por unidad base (€/g, €/ml, €/ud) según la compra más reciente. R03 */
export function unitCost(
  snap: Pick<Snapshot, 'purchases'>,
  product: Product | undefined,
): number | null {
  if (!product) return null
  const buys = snap.purchases
    .filter((x) => x.productId === product.id)
    .sort(
      (a, b) =>
        (b.date || '').localeCompare(a.date || '') ||
        String(b.savedAt || '').localeCompare(String(a.savedAt || '')),
    )
  const buy = buys[0]
  return buy && buy.qtyBase > 0 ? purchaseBaseCost(buy) / buy.qtyBase : null
}

/** Coste de una cantidad. En modo neto se aplica la merma: bruto = neto / (1 − merma). R04 */
export function costProduct(
  snap: Pick<Snapshot, 'purchases' | 'products'>,
  productId: string,
  qty: number,
  mode: 'bruto' | 'neto' = 'bruto',
): number {
  const p = find(snap.products, productId)
  if (!p) return 0
  const c = unitCost(snap, p)
  if (c === null) return 0
  const gross = mode === 'neto' ? qty / (1 - (p.merma || 0) / 100) : qty
  return c * gross
}

export function groupForecast(
  snap: Pick<Snapshot, 'purchases' | 'products'>,
  g: SharedGroup,
): number | null {
  const u = unitCost(snap, find(snap.products, g.productId))
  return u === null ? null : u * g.quantity
}

/**
 * Coste estándar por ración de un gasto compartido. R08
 * Si hay un rendimiento aprobado, se valora con el precio actual del producto.
 */
export function groupStandard(
  snap: Pick<Snapshot, 'purchases' | 'products'>,
  g: SharedGroup,
): number {
  const current = unitCost(snap, find(snap.products, g.productId))
  if (g.standardUsagePerServing != null && current != null)
    return Number(g.standardUsagePerServing) * current
  return g.standardOverride != null
    ? Number(g.standardOverride)
    : (groupForecast(snap, g) ?? 0) / Math.max(1, g.servings)
}

export function hasGroupPrice(
  snap: Pick<Snapshot, 'purchases' | 'products'>,
  g: SharedGroup,
) {
  return groupForecast(snap, g) !== null || g.standardOverride != null
}

export const ingredientCost = (
  snap: Pick<Snapshot, 'purchases' | 'products'>,
  it: RecipeIngredient,
) => costProduct(snap, it.productId, Number(it.qty), it.mode)

export interface RecipeCost {
  ingredients: number
  shared: number
  total: number
  per: number
}

/** Escandallo: ingredientes + gastos compartidos (estándar × raciones). R05 */
export function recipeCost(
  snap: Pick<Snapshot, 'purchases' | 'products' | 'sharedGroups'>,
  r: Recipe,
): RecipeCost {
  const ingredients = (r.ingredients || []).reduce(
    (s, it) => s + ingredientCost(snap, it),
    0,
  )
  const shared = (r.groupIds || []).reduce((s, gid) => {
    const g = find(snap.sharedGroups, gid)
    return s + (g ? groupStandard(snap, g) * (r.servings || 1) : 0)
  }, 0)
  return {
    ingredients,
    shared,
    total: ingredients + shared,
    per: (ingredients + shared) / (r.servings || 1),
  }
}

export function recipeIncomplete(snap: Snapshot, r: Recipe): boolean {
  const pids = [
    ...(r.ingredients || []).map((i) => i.productId),
    ...(r.groupIds || []).map(
      (gid) => find(snap.sharedGroups, gid)?.productId ?? '',
    ),
  ]
  return pids.some((pid) => unitCost(snap, find(snap.products, pid)) === null)
}

export function monthPurchases(
  snap: Pick<Snapshot, 'purchases'>,
  productId: string,
  month: string,
) {
  return snap.purchases
    .filter((x) => x.productId === productId && x.date?.startsWith(month))
    .reduce(
      (o, x) => ({
        quantity: o.quantity + x.qtyBase,
        cost: o.cost + purchaseBaseCost(x),
      }),
      { quantity: 0, cost: 0 },
    )
}

/** Un producto no puede estar a la vez como ingrediente directo y como gasto compartido en la misma receta. R06 */
export function conflicts(
  snap: Snapshot,
  r: Recipe,
  productId: string | null,
  groupId: string | null = null,
): boolean {
  const g = groupId ? find(snap.sharedGroups, groupId) : undefined
  if (g) return (r.ingredients || []).some((it) => it.productId === g.productId)
  return (r.groupIds || []).some(
    (gid) => find(snap.sharedGroups, gid)?.productId === productId,
  )
}

// ───────── Comandos: productos ─────────

export interface ProductInput {
  id?: string
  name: string
  unit: ProductUnit
  merma: string | number
  defaultQty?: string | number
  minQty?: string | number
}

export function saveProduct(snap: Snapshot, d: ProductInput, ctx: Ctx) {
  const name = String(d.name || '').trim()
  if (!name) fail('Escribe el nombre del producto')
  if (!['g', 'ml', 'ud'].includes(d.unit)) fail('Unidad no válida')
  const merma = requireNonNeg(d.merma, 'Merma')
  if (merma >= 100) fail('La merma debe ser menor del 100 %')
  const defaultQty = requireNonNeg(d.defaultQty ?? 0, 'Estimación')
  const minQty = requireNonNeg(d.minQty ?? 0, 'Stock mínimo')
  const c = changes()
  if (!d.id) {
    const p: Product = {
      id: ctx.id(),
      name,
      unit: d.unit,
      merma,
      defaultQty,
      minQty,
    }
    return audit(up(c, 'products', p), 'Producto añadido: ' + name)
  }
  const p = find(snap.products, d.id) ?? fail('Producto no encontrado')
  const used =
    snap.purchases.some((b) => b.productId === p.id) ||
    snap.recipes.some((r) => r.ingredients.some((i) => i.productId === p.id)) ||
    snap.sharedGroups.some((g) => g.productId === p.id)
  if (p.unit !== d.unit && used)
    fail(
      'No puedes cambiar la unidad de un producto que ya se usa en compras o recetas. Crea otro producto para una unidad diferente.',
    )
  return audit(
    up(c, 'products', { ...p, name, unit: d.unit, merma, defaultQty, minQty }),
    'Ficha de producto editada: ' + name,
  )
}

// ───────── Comandos: compras ─────────

export interface PurchaseInput {
  id?: string
  productId: string
  qty: string | number
  unit: PurchaseUnit
  price: string | number
  tax: string | number
  priceMode: 'incluido' | 'excluido'
  supplier?: string
  date?: string
}

export function savePurchase(snap: Snapshot, d: PurchaseInput, ctx: Ctx) {
  const p = find(snap.products, d.productId) ?? fail('Selecciona un producto')
  const qty = requirePos(d.qty, 'Cantidad')
  const price = requireNonNeg(d.price, 'Precio')
  const tax = requireNonNeg(d.tax, 'IGIC')
  if (tax >= 100) fail('Revisa el porcentaje de IGIC')
  if (!purchaseUnits(p.unit).includes(d.unit))
    fail(
      'La unidad de compra no corresponde al producto. Utiliza ' +
        purchaseUnits(p.unit).join(' o '),
    )
  if (!['incluido', 'excluido'].includes(d.priceMode))
    fail('Indica si el precio incluye IGIC')
  const body = {
    productId: p.id,
    qty,
    unit: d.unit,
    qtyBase: qty * factor(d.unit),
    priceCents: toCents(price),
    taxBp: toBp(tax),
    priceMode: d.priceMode,
    supplier: String(d.supplier || '').trim(),
    date: safeDate(d.date, businessDate(ctx.now)),
    savedAt: ctx.now.toISOString(),
  }
  const c = changes()
  if (!d.id)
    return audit(
      up(c, 'purchases', { id: ctx.id(), ...body }),
      'Compra registrada: ' + p.name,
    )
  const old = find(snap.purchases, d.id) ?? fail('Compra no encontrada')
  return audit(
    up(c, 'purchases', { ...old, ...body }),
    'Compra corregida: ' + p.name,
  )
}

export function removePurchase(snap: Snapshot, id: string) {
  const p = find(snap.purchases, id) ?? fail('Compra no encontrada')
  return audit(rm(changes(), 'purchases', p.id), 'Compra eliminada ' + p.id)
}

// ───────── Comandos: gastos compartidos ─────────

export interface GroupInput {
  id?: string
  name: string
  productId: string
  type: 'ciclo' | 'mensual'
  quantity: string | number
  servings: string | number
  description?: string
}

export function saveGroup(snap: Snapshot, d: GroupInput, ctx: Ctx) {
  const name = String(d.name || '').trim()
  if (!name) fail('Indica el nombre del gasto compartido')
  const p =
    find(snap.products, d.productId) ??
    fail('Selecciona el producto del catálogo')
  if (!['ciclo', 'mensual'].includes(d.type)) fail('Tipo de control no válido')
  const quantity = requirePos(d.quantity, 'Cantidad')
  const servings = requirePos(d.servings, 'Raciones', true)
  const body = {
    name,
    productId: p.id,
    type: d.type,
    quantity,
    servings,
    description: String(d.description || '').trim(),
  }
  const c = changes()
  if (!d.id)
    return audit(
      up(c, 'sharedGroups', {
        id: ctx.id(),
        ...body,
        standardOverride: null,
        standardUsagePerServing: null,
      }),
      'Gasto compartido creado: ' + name,
    )
  const g = find(snap.sharedGroups, d.id) ?? fail('Gasto no encontrado')
  if (
    snap.recipes.some(
      (r) =>
        r.groupIds.includes(g.id) &&
        r.ingredients.some((it) => it.productId === p.id),
    )
  )
    fail('Este cambio duplicaría un coste directo en una receta vinculada')
  if (
    g.type !== body.type &&
    (snap.cycles.some((x) => x.groupId === g.id) ||
      snap.periods.some((x) => x.groupId === g.id))
  )
    fail(
      'No puedes cambiar el tipo de gasto mientras existan registros de ciclos o conciliaciones',
    )
  return audit(
    up(c, 'sharedGroups', { ...g, ...body }),
    'Configuración de gasto compartido editada: ' + name,
  )
}

export function removeGroup(snap: Snapshot, id: string) {
  const g = find(snap.sharedGroups, id) ?? fail('Gasto no encontrado')
  if (
    snap.cycles.some((x) => x.groupId === id) ||
    snap.periods.some((x) => x.groupId === id)
  )
    fail(
      'No puedes eliminar un gasto con ciclos o conciliaciones registrados; conserva el historial.',
    )
  const c = rm(changes(), 'sharedGroups', id)
  for (const r of snap.recipes.filter((r) => r.groupIds.includes(id)))
    up(c, 'recipes', { ...r, groupIds: r.groupIds.filter((x) => x !== id) })
  return audit(c, 'Gasto eliminado ' + g.name)
}

// ───────── Comandos: recetas ─────────

export interface RecipeInput {
  id?: string
  name: string
  servings: string | number
  description?: string
}

export function saveRecipe(snap: Snapshot, d: RecipeInput, ctx: Ctx) {
  const name = String(d.name || '').trim()
  if (!name) fail('Escribe el nombre de la receta')
  const servings = requirePos(d.servings, 'Raciones', true)
  const description = String(d.description || '').trim()
  const c = changes()
  if (!d.id)
    return audit(
      up(c, 'recipes', {
        id: ctx.id(),
        name,
        servings,
        description,
        ingredients: [],
        groupIds: [],
      }),
      'Receta creada: ' + name,
    )
  const r = find(snap.recipes, d.id) ?? fail('No se encontró la receta')
  return audit(
    up(c, 'recipes', { ...r, name, servings, description }),
    'Receta editada: ' + name,
  )
}

export function removeRecipe(snap: Snapshot, id: string) {
  const r = find(snap.recipes, id) ?? fail('Receta no encontrada')
  if (snap.events.some((e) => e.recipeId === id))
    fail(
      'Esta receta tiene ventas/elaboraciones históricas: no la elimines. Puedes modificarla conservando los movimientos.',
    )
  return audit(rm(changes(), 'recipes', id), 'Receta eliminada ' + r.name)
}

export interface IngredientInput {
  recipeId: string
  id?: string
  productId: string
  qty: string | number
  mode: 'bruto' | 'neto'
  scope?: 'lote' | 'racion'
}

export function saveIngredient(snap: Snapshot, d: IngredientInput, ctx: Ctx) {
  const r = find(snap.recipes, d.recipeId) ?? fail('Selecciona una receta')
  const p =
    find(snap.products, d.productId) ?? fail('Selecciona un ingrediente')
  const inputQty = requirePos(d.qty, 'Cantidad')
  const qty = !d.id && d.scope === 'racion' ? inputQty * r.servings : inputQty
  if (conflicts(snap, r, p.id))
    fail(
      'Ese producto ya está asociado como gasto compartido en esta receta. Evitamos contabilizarlo dos veces.',
    )
  const mode: RecipeIngredient['mode'] = d.mode === 'neto' ? 'neto' : 'bruto'
  const c = changes()
  if (!d.id)
    return audit(
      up(c, 'recipes', {
        ...r,
        ingredients: [
          ...r.ingredients,
          { id: ctx.id(), productId: p.id, qty, mode },
        ],
      }),
      `Ingrediente añadido: ${p.name} a ${r.name}`,
    )
  if (!r.ingredients.some((x) => x.id === d.id))
    fail('Ingrediente no encontrado')
  const ingredients = r.ingredients.map((x) =>
    x.id === d.id ? { ...x, productId: p.id, qty, mode } : x,
  )
  return audit(
    up(c, 'recipes', { ...r, ingredients }),
    `Ingrediente editado: ${p.name} en ${r.name}`,
  )
}

export function removeIngredient(
  snap: Snapshot,
  recipeId: string,
  ingredientId: string,
) {
  const r = find(snap.recipes, recipeId) ?? fail('Receta no encontrada')
  return audit(
    up(changes(), 'recipes', {
      ...r,
      ingredients: r.ingredients.filter((x) => x.id !== ingredientId),
    }),
    'Ingrediente quitado de ' + r.name,
  )
}

export function linkGroup(snap: Snapshot, recipeId: string, groupId: string) {
  const r = find(snap.recipes, recipeId)
  const g = find(snap.sharedGroups, groupId)
  if (!r || !g) fail('Selecciona receta y gasto compartido')
  if (r.groupIds.includes(g.id)) fail('Ya estaba asociado')
  if (conflicts(snap, r, null, g.id))
    fail(
      'El mismo producto ya figura como ingrediente directo en esta receta. Quítalo primero para evitar un coste duplicado.',
    )
  return audit(
    up(changes(), 'recipes', { ...r, groupIds: [...r.groupIds, g.id] }),
    `Gasto ${g.name} asignado a ${r.name}`,
  )
}

export function unlinkGroup(snap: Snapshot, recipeId: string, groupId: string) {
  const r = find(snap.recipes, recipeId) ?? fail('Receta no encontrada')
  return audit(
    up(changes(), 'recipes', {
      ...r,
      groupIds: r.groupIds.filter((x) => x !== groupId),
    }),
    'Gasto desvinculado de ' + r.name,
  )
}

// ───────── Comandos: movimientos de actividad ─────────

export interface EventInput {
  kind: 'venta' | 'no-venta'
  recipeId: string
  qty: string | number
  date?: string
  salePrice?: string
}

/** Cada movimiento guarda el coste vigente y los gastos asociados en ese momento. R07 */
export function addEvent(snap: Snapshot, d: EventInput, ctx: Ctx) {
  const r = find(snap.recipes, d.recipeId) ?? fail('Selecciona una receta')
  if (!['venta', 'no-venta'].includes(d.kind))
    fail('Tipo de movimiento no válido')
  const qty = requirePos(d.qty, 'Raciones', true)
  const salePrice = d.salePrice?.trim()
    ? requireNonNeg(d.salePrice, 'Precio de venta')
    : null
  const cost = recipeCost(snap, r)
  return audit(
    up(changes(), 'events', {
      id: ctx.id(),
      date: dateValid(d.date) ? d.date : businessDate(ctx.now),
      kind: d.kind,
      recipeId: r.id,
      recipeName: r.name,
      qty,
      salePriceCents: salePrice === null ? null : toCents(salePrice),
      snapshotPer: cost.per,
      groupIdsSnapshot: [...r.groupIds],
      savedAt: ctx.now.toISOString(),
    }),
    `Movimiento de producción: ${qty} raciones de ${r.name}`,
  )
}

export function removeEvent(snap: Snapshot, id: string) {
  const e = find(snap.events, id) ?? fail('Movimiento no encontrado')
  return audit(
    rm(changes(), 'events', e.id),
    'Movimiento de actividad eliminado ' + e.id,
  )
}
