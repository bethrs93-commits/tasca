/** Avisos del día, informes mensuales y exportación para gestoría. Reglas R56–R60. */
import type { Snapshot } from './types'
import { dailyEffective, importedRecipeRows, stockQuantity } from './activity'
import { reviews, activeAlerts, monthlyAlerts } from './shared'
import { webPending, minutesLeft } from './webRequests'
import { addDays, money, nfmt, fromCents } from './util'

export interface Notice {
  tone: 'warn' | 'error'
  text: string
  link?: string
}

/** Avisos operativos para la pantalla de inicio. R56 */
export function todayNotifications(
  snap: Snapshot,
  today: string,
  now: Date,
): Notice[] {
  const out: Notice[] = []
  const diffDays = (x: string) =>
    Math.floor(
      (Date.parse(x + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) /
        86400000,
    )
  const yesterday = addDays(today, -1)
  const daily = dailyEffective(snap)
  if (!daily.some((x) => x.date === yesterday))
    out.push({
      tone: 'warn',
      text: `Falta el cierre del TPV de ayer (${yesterday}).`,
      link: '/app/ventas?tab=cierres',
    })
  for (const i of daily.filter((x) => x.status === 'mismatch' && !x.reviewedAt))
    out.push({
      tone: 'error',
      text: `Descuadre en el cierre del ${i.date}: ${money(i.totals.differenceCents)}. Requiere revisión.`,
      link: '/app/ventas?tab=historial',
    })
  for (const x of snap.expenses.filter((e) => !e.paid && e.dueDate)) {
    const d = diffDays(x.dueDate)
    if (d <= 7)
      out.push({
        tone: d < 0 ? 'error' : 'warn',
        text: `${d < 0 ? 'Factura vencida' : 'Próximo vencimiento'}: ${x.supplier} · ${x.dueDate}`,
        link: '/app/gastos',
      })
  }
  for (const p of snap.products) {
    if (p.minQty > 0) {
      const q = stockQuantity(snap, p.id)
      if (q < p.minQty)
        out.push({
          tone: 'warn',
          text: `Stock bajo: ${p.name} (${nfmt(q, 1)} ${p.unit}).`,
          link: '/app/carta',
        })
    }
  }
  for (const r of webPending(snap)) {
    const left = minutesLeft(r, now, snap.settings.replyMinutes)
    out.push({
      tone: left <= 0 ? 'error' : 'warn',
      text: `Solicitud WEB pendiente · ${r.firstName} ${r.lastName} · ${r.party} personas · ${r.date} ${r.time} · ${left <= 0 ? `fuera del plazo de ${snap.settings.replyMinutes} min` : `restan ${left} min`}`,
      link: '/app/reservas?tab=solicitudes',
    })
  }
  return out
}

/** Contador del menú lateral: ajustes pendientes + avisos de gastos compartidos + solicitudes web. */
export function badgeCount(snap: Snapshot, today: string): number {
  return (
    reviews(snap).length +
    activeAlerts(snap, today).length +
    monthlyAlerts(snap, today).length +
    webPending(snap).length
  )
}

export interface MonthSales {
  grossCents: number
  netCents: number
  taxCents: number
  tickets: number
  covers: number
}

/** Ventas del mes: solo cierres vigentes del TPV (las cuentas de mesa no cuentan). R57 */
export function businessSalesMonth(snap: Snapshot, month: string): MonthSales {
  return dailyEffective(snap)
    .filter((x) => x.date.startsWith(month))
    .reduce(
      (v, x) => ({
        grossCents: v.grossCents + x.totals.grossCents,
        netCents: v.netCents + x.totals.netCents,
        taxCents: v.taxCents + x.totals.taxCents,
        tickets: v.tickets + x.totals.tickets,
        covers: v.covers + x.totals.covers,
      }),
      { grossCents: 0, netCents: 0, taxCents: 0, tickets: 0, covers: 0 },
    )
}

export function monthReport(snap: Snapshot, month: string) {
  const sales = businessSalesMonth(snap, month)
  const expensesBase = snap.expenses
    .filter((e) => e.date.startsWith(month))
    .reduce((s, e) => s + e.baseCents, 0)
  const rations = importedRecipeRows(snap)
    .filter((e) => e.date.startsWith(month))
    .reduce((s, e) => s + e.qty, 0)
  const closed = snap.tableSessions.filter(
    (s) => s.status === 'cerrada' && s.date.startsWith(month),
  )
  return {
    sales,
    expensesBase,
    balance: sales.netCents - expensesBase,
    averageTicket: sales.tickets
      ? Math.round(sales.grossCents / sales.tickets)
      : null,
    rations,
    closes: dailyEffective(snap).filter((i) => i.date.startsWith(month)),
    tableCovers: closed.reduce((a, s) => a + s.covers, 0), // R58: no se suman a los del TPV
    tableAccounts: closed.length,
  }
}

const csvCell = (x: unknown) => {
  let s = String(x ?? '')
  if (/^[=+@-]/.test(s) && !/^-?\d/.test(s)) s = "'" + s // evita inyección de fórmulas
  return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}
/** Sin separador de miles para que la gestoría pueda importarlo sin ambigüedad. */
const dec = (cents: number) => fromCents(cents).toFixed(2).replace('.', ',')

/** CSV para la gestoría: UTF-8 con BOM, «;», coma decimal y huella del adjunto. R59 */
export function gestoriaCsv(snap: Snapshot, month: string): string {
  const rows: unknown[][] = [
    [
      'Tipo',
      'Fecha',
      'Proveedor/Origen',
      'Categoría',
      'Base',
      'IGIC',
      'Total',
      'Adjunto',
    ],
  ]
  for (const i of dailyEffective(snap).filter((x) => x.date.startsWith(month)))
    rows.push([
      'Venta TPV',
      i.date,
      'TPV',
      'ventas',
      dec(i.totals.netCents),
      dec(i.totals.taxCents),
      dec(i.totals.grossCents),
      i.photoHash || '',
    ])
  for (const e of snap.expenses.filter((x) => x.date.startsWith(month)))
    rows.push([
      'Gasto',
      e.date,
      e.supplier,
      e.category,
      dec(e.baseCents),
      dec(e.taxCents),
      dec(e.baseCents + e.taxCents),
      e.docHash || '',
    ])
  return '\ufeff' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n')
}
