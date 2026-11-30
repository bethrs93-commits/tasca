/**
 * Actividad (raciones elaboradas) y stock teórico.
 * Las ventas por producto importadas del TPV sustituyen, para el mismo día y receta,
 * a las ventas manuales (R09). Las cuentas de mesa NO generan actividad (R40).
 */
import type { MenuItem, Snapshot, SharedGroup, Recipe, Ctx } from './types'
import { audit, changes, fail, up } from './types'
import { find } from './costs'
import { businessDate, norm, requireNonNeg } from './util'

export function activeImports(
  snap: Pick<Snapshot, 'tpvImports'>,
  kind: 'cierre' | 'producto',
) {
  return snap.tpvImports.filter(
    (x) => x.kind === kind && x.status !== 'superseded',
  )
}
export const dailyEffective = (snap: Pick<Snapshot, 'tpvImports'>) =>
  activeImports(snap, 'cierre').sort((a, b) => a.date.localeCompare(b.date))
export const salesEffective = (snap: Pick<Snapshot, 'tpvImports'>) =>
  activeImports(snap, 'producto')

export function linkedMenu(
  snap: Pick<Snapshot, 'tpvLinks' | 'menuItems'>,
  code: string,
): MenuItem | undefined {
  const link = snap.tpvLinks.find((x) => norm(x.code) === norm(code))
  return link
    ? find(snap.menuItems, link.menuId)
    : snap.menuItems.find((x) => x.tpvCode && norm(x.tpvCode) === norm(code))
}

export interface ActivityRow {
  date: string
  recipeId: string
  qty: number
  kind: 'venta' | 'no-venta'
  groupIdsSnapshot: string[]
  source: string
}

export function importedRecipeRows(snap: Snapshot) {
  const all: Array<{
    date: string
    recipeId: string
    qty: number
    source: string
    menuItem: MenuItem
  }> = []
  for (const imp of salesEffective(snap))
    for (const row of imp.items || []) {
      const m = linkedMenu(snap, row.code)
      if (m && m.recipeId)
        all.push({
          date: imp.date,
          recipeId: m.recipeId,
          qty: row.qty,
          source: imp.id,
          menuItem: m,
        })
    }
  return all
}

export function combinedActivity(snap: Snapshot): ActivityRow[] {
  const imported = importedRecipeRows(snap)
  const has = new Set(imported.map((x) => x.date + '|' + x.recipeId))
  const manual: ActivityRow[] = snap.events
    .filter((e) => e.kind !== 'venta' || !has.has(e.date + '|' + e.recipeId))
    .map((e) => ({
      date: e.date,
      recipeId: e.recipeId,
      qty: Number(e.qty),
      kind: e.kind,
      groupIdsSnapshot: e.groupIdsSnapshot,
      source: 'manual',
    }))
  return [
    ...manual,
    ...imported.map((x) => ({
      date: x.date,
      recipeId: x.recipeId,
      qty: x.qty,
      kind: 'venta' as const,
      groupIdsSnapshot: find(snap.recipes, x.recipeId)?.groupIds ?? [],
      source: x.source,
    })),
  ]
}

/** Raciones registradas que usan un gasto compartido entre dos fechas (incluidas). */
export function eventsGroup(
  snap: Snapshot,
  g: SharedGroup,
  start: string,
  end: string,
): number {
  return combinedActivity(snap)
    .filter(
      (e) =>
        e.date >= start &&
        e.date <= end &&
        (
          e.groupIdsSnapshot ||
          find(snap.recipes, e.recipeId)?.groupIds ||
          []
        ).includes(g.id),
    )
    .reduce((s, e) => s + Number(e.qty || 0), 0)
}

export function ingredientPerRation(
  snap: Pick<Snapshot, 'products'>,
  recipe: Recipe,
  productId: string,
): number {
  const p = find(snap.products, productId)
  const per = (recipe.ingredients || [])
    .filter((i) => i.productId === productId)
    .reduce(
      (s, i) =>
        s + (i.mode === 'neto' ? i.qty / (1 - (p?.merma || 0) / 100) : i.qty),
      0,
    )
  return per / Math.max(1, Number(recipe.servings || 1))
}

export function theoreticalConsumed(snap: Snapshot, productId: string): number {
  let qty = 0
  for (const e of combinedActivity(snap)) {
    const r = find(snap.recipes, e.recipeId)
    if (r) qty += ingredientPerRation(snap, r, productId) * e.qty
  }
  return qty
}

export const purchasedQty = (
  snap: Pick<Snapshot, 'purchases'>,
  productId: string,
) =>
  snap.purchases
    .filter((x) => x.productId === productId)
    .reduce((s, x) => s + Number(x.qtyBase || 0), 0)

/** Stock teórico = compras − consumo teórico + ajustes de inventario. R10 */
export function stockQuantity(snap: Snapshot, productId: string): number {
  return (
    purchasedQty(snap, productId) -
    theoreticalConsumed(snap, productId) +
    snap.stockAdjustments
      .filter((x) => x.productId === productId)
      .reduce((s, x) => s + Number(x.delta || 0), 0)
  )
}

/** Recuento físico: registra un ajuste por la diferencia con el stock teórico. */
export function recordCount(
  snap: Snapshot,
  d: { productId: string; counted: string | number; reason?: string },
  ctx: Ctx,
) {
  const p = find(snap.products, d.productId) ?? fail('Selecciona un producto')
  const counted = requireNonNeg(d.counted, 'Cantidad contada')
  const theoretical = stockQuantity(snap, p.id)
  const delta = Math.round((counted - theoretical) * 1000) / 1000
  if (delta === 0)
    fail('El recuento coincide con el stock teórico; no hace falta ajuste')
  return audit(
    up(changes(), 'stockAdjustments', {
      id: ctx.id(),
      productId: p.id,
      delta,
      reason: String(d.reason || 'Inventario físico').trim(),
      date: businessDate(ctx.now),
    }),
    `Ajuste de inventario ${p.name}: ${delta > 0 ? '+' : ''}${delta} ${p.unit}`,
  )
}
