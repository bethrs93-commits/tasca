/** Carta y precios. Reglas R18–R20. */
import type { Ctx, MenuItem, Snapshot } from './types'
import { audit, changes, fail, up } from './types'
import { find, recipeCost } from './costs'
import { norm, requireNonNeg, toBp, toCents, fromBp } from './util'

export const ALLERGENS: Array<[string, string]> = [
  ['gluten', 'Gluten'],
  ['crustaceos', 'Crustáceos'],
  ['huevos', 'Huevos'],
  ['pescado', 'Pescado'],
  ['cacahuetes', 'Cacahuetes'],
  ['soja', 'Soja'],
  ['leche', 'Leche'],
  ['frutos', 'Frutos de cáscara'],
  ['apio', 'Apio'],
  ['mostaza', 'Mostaza'],
  ['sesamo', 'Sésamo'],
  ['sulfitos', 'Sulfitos'],
  ['altramuces', 'Altramuces'],
  ['moluscos', 'Moluscos'],
]
export const allergenLabel = (id: string) =>
  ALLERGENS.find((x) => x[0] === id)?.[1] ?? id

export interface MenuInput {
  id?: string
  name: string
  category?: string
  price: string | number
  tax: string | number
  description?: string
  tpvCode?: string
  recipeId?: string
  active: boolean
  visibleWeb: boolean
  allergens: string[]
}

/** Cada código TPV es único en la carta. R18 */
export function saveMenuItem(snap: Snapshot, d: MenuInput, ctx: Ctx) {
  const name = String(d.name || '').trim()
  if (!name) fail('Indica el nombre del plato')
  const price = requireNonNeg(d.price, 'Precio')
  const tax = requireNonNeg(d.tax, 'IGIC')
  if (tax > 100) fail('Tipo IGIC no válido')
  const code = String(d.tpvCode || '').trim()
  if (
    code &&
    snap.menuItems.some(
      (m) => m.tpvCode && norm(m.tpvCode) === norm(code) && m.id !== d.id,
    )
  )
    fail('Ya existe otro plato con ese código TPV. Cada código debe ser único.')
  const recipeId = String(d.recipeId || '')
  if (recipeId && !find(snap.recipes, recipeId)) fail('Receta no encontrada')
  const allergens = (d.allergens || []).filter((a) =>
    ALLERGENS.some((x) => x[0] === a),
  )
  const body = {
    name,
    category: String(d.category || '').trim(),
    priceCents: toCents(price),
    taxBp: toBp(tax),
    description: String(d.description || '').trim(),
    tpvCode: code,
    recipeId,
    active: !!d.active,
    visibleWeb: !!d.visibleWeb,
    allergens,
  }
  const c = changes()
  if (!d.id)
    return audit(
      up(c, 'menuItems', { id: ctx.id(), ...body }),
      'Plato creado: ' + name,
    )
  const m = find(snap.menuItems, d.id) ?? fail('No se encuentra el plato')
  return audit(up(c, 'menuItems', { ...m, ...body }), 'Plato editado: ' + name)
}

export function toggleMenuArchive(snap: Snapshot, id: string) {
  const m = find(snap.menuItems, id) ?? fail('No se encuentra el plato')
  const active = !m.active
  return audit(
    up(changes(), 'menuItems', { ...m, active }),
    (active ? 'Reactivado' : 'Archivado') + ' plato ' + m.name,
  )
}

/** Margen bruto orientativo sobre precio sin IGIC. R19 */
export function menuMargin(
  snap: Snapshot,
  m: MenuItem,
): { cost: number | null; margin: number | null } {
  const recipe = find(snap.recipes, m.recipeId)
  if (!recipe) return { cost: null, margin: null }
  const cost = recipeCost(snap, recipe).per
  const net = m.priceCents / 100 / (1 + fromBp(m.taxBp) / 100)
  return { cost, margin: net > 0 ? (100 * (net - cost)) / net : null }
}

/** Carta pública: solo platos activos y visibles en web. R20 */
export function publicMenu(snap: Pick<Snapshot, 'menuItems'>, search = '') {
  const q = norm(search)
  return snap.menuItems
    .filter((m) => m.active && m.visibleWeb)
    .filter((m) => norm(m.name + ' ' + m.description).includes(q))
    .sort(
      (a, b) =>
        (a.category || '').localeCompare(b.category || '', 'es') ||
        a.name.localeCompare(b.name, 'es'),
    )
}
