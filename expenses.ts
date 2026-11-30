/** Gastos generales y facturas recibidas. Reglas R53–R55. */
import type { Ctx, Expense, Snapshot } from './types'
import { audit, changes, fail, up } from './types'
import { find } from './costs'
import { dateValid, requireNonNeg, toCents } from './util'

export const EXPENSE_CATEGORIES = [
  'personal',
  'alquiler',
  'suministros',
  'servicios',
  'mantenimiento',
  'otros',
]

export interface ExpenseInput {
  date: string
  supplier: string
  category: string
  base: string | number
  tax: string | number
  dueDate?: string
  invoice?: string
  docName?: string
  docHash?: string
}

export function saveExpense(_snap: Snapshot, d: ExpenseInput, ctx: Ctx) {
  const base = requireNonNeg(d.base, 'Base')
  const tax = requireNonNeg(d.tax, 'IGIC')
  const supplier = String(d.supplier || '').trim()
  if (!supplier || !dateValid(d.date)) fail('Completa proveedor y fecha')
  if (d.dueDate && !dateValid(d.dueDate)) fail('Vencimiento inválido')
  if (!EXPENSE_CATEGORIES.includes(d.category)) fail('Categoría no válida')
  const e: Expense = {
    id: ctx.id(),
    date: d.date,
    supplier,
    category: d.category,
    baseCents: toCents(base),
    taxCents: toCents(tax),
    dueDate: d.dueDate || '',
    invoice: String(d.invoice || '').trim(),
    docName: d.docName || '',
    docHash: d.docHash || '',
    paid: false,
    paidAt: null,
  }
  return audit(up(changes(), 'expenses', e), 'Gasto registrado: ' + supplier)
}

export function togglePaid(snap: Snapshot, id: string, ctx: Ctx) {
  const e = find(snap.expenses, id) ?? fail('Gasto no encontrado')
  const paid = !e.paid
  return audit(
    up(changes(), 'expenses', {
      ...e,
      paid,
      paidAt: paid ? ctx.now.toISOString() : null,
    }),
    'Estado de pago corregido: ' + e.supplier,
  )
}
