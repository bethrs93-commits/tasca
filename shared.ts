/**
 * Gastos compartidos de cocina: ciclos (aceite) y conciliaciones mensuales (harina, panko),
 * propuestas de ajuste del coste estándar y su aprobación. Reglas R11–R17.
 *
 * Seguridad alimentaria: un ciclo es un registro económico, nunca una autorización de reutilización.
 */
import type { Ctx, SharedGroup, Snapshot } from './types'
import { audit, changes, fail, up } from './types'
import { find, groupForecast, groupStandard, monthPurchases } from './costs'
import { eventsGroup } from './activity'
import {
  businessDate,
  dateValid,
  isPosInt,
  monthBounds,
  nfmt,
  previousMonth,
  requireNonNeg,
  requirePos,
  euro,
  toCents,
} from './util'

export interface Review {
  sourceId: string
  sourceType: 'ciclo' | 'periodo'
  group: SharedGroup
  old: number
  newCost: number
  detail: string
}

/** Propuestas pendientes: ciclos cerrados y conciliaciones sin decisión. R14 */
export function reviews(snap: Snapshot): Review[] {
  const out: Review[] = []
  for (const c of snap.cycles.filter((x) => x.status === 'cerrado')) {
    if (
      snap.decisions.some(
        (d) => d.sourceType === 'ciclo' && d.sourceId === c.id,
      )
    )
      continue
    const g = find(snap.sharedGroups, c.groupId)
    if (!g || !c.servings) continue
    out.push({
      sourceId: c.id,
      sourceType: 'ciclo',
      group: g,
      old: groupStandard(snap, g),
      newCost: c.totalCost / c.servings,
      detail: `Ciclo cerrado el ${c.endDate}. ${nfmt(c.servings, 0)} raciones registradas; coste real ${euro(c.totalCost)}.`,
    })
  }
  for (const p of snap.periods) {
    if (
      snap.decisions.some(
        (d) => d.sourceType === 'periodo' && d.sourceId === p.id,
      )
    )
      continue
    const g = find(snap.sharedGroups, p.groupId)
    if (!g) continue
    const unit = find(snap.products, g.productId)?.unit ?? 'ud'
    out.push({
      sourceId: p.id,
      sourceType: 'periodo',
      group: g,
      old: groupStandard(snap, g),
      newCost: p.totalCost / p.servings,
      detail: `Conciliación ${p.month}. Consumo imputado ${nfmt(p.consumed, 2)} ${unit}; coste real ${euro(p.totalCost)}; ${nfmt(p.servings, 0)} raciones.`,
    })
  }
  return out
}

/** Aviso económico: ciclo abierto con más raciones que las previstas. R13 */
export function activeAlerts(snap: Snapshot, today: string) {
  const out: Array<{ cycleId: string; group: SharedGroup; observed: number }> =
    []
  for (const c of snap.cycles.filter((x) => x.status === 'abierto')) {
    const g = find(snap.sharedGroups, c.groupId)
    if (!g) continue
    const observed = eventsGroup(snap, g, c.startDate, today)
    if (observed > g.servings) out.push({ cycleId: c.id, group: g, observed })
  }
  return out
}

/** Gastos mensuales: exceso de raciones en el mes actual o conciliación pendiente del anterior. R16 */
export function monthlyAlerts(snap: Snapshot, today: string) {
  const current = today.slice(0, 7)
  const previous = previousMonth(current)
  const out: Array<{
    type: 'exceso' | 'pendiente'
    group: SharedGroup
    month: string
    observed: number
  }> = []
  for (const g of snap.sharedGroups.filter((x) => x.type === 'mensual')) {
    const [a, b] = monthBounds(current)
    const observed = eventsGroup(snap, g, a, b)
    if (
      observed > g.servings &&
      !snap.periods.some((p) => p.groupId === g.id && p.month === current)
    )
      out.push({ type: 'exceso', group: g, month: current, observed })
    const [pa, pb] = monthBounds(previous)
    const prev = eventsGroup(snap, g, pa, pb)
    if (
      prev > 0 &&
      !snap.periods.some((p) => p.groupId === g.id && p.month === previous)
    )
      out.push({ type: 'pendiente', group: g, month: previous, observed: prev })
  }
  return out
}

// ───────── Ciclos ─────────

export function openCycle(
  snap: Snapshot,
  d: { groupId: string; date?: string },
  ctx: Ctx,
) {
  const g = find(snap.sharedGroups, d.groupId)
  if (!g || g.type !== 'ciclo') fail('Selecciona un gasto de tipo ciclo')
  if (snap.cycles.some((c) => c.groupId === g.id && c.status === 'abierto'))
    fail('Ya existe un ciclo abierto para este gasto; debes cerrarlo antes')
  const totalCost = groupForecast(snap, g)
  if (totalCost === null)
    fail(
      'Registra primero una compra del producto para conocer el coste de la carga',
    )
  return audit(
    up(changes(), 'cycles', {
      id: ctx.id(),
      groupId: g.id,
      startDate: dateValid(d.date) ? d.date : businessDate(ctx.now),
      endDate: null,
      quantity: g.quantity,
      totalCost,
      status: 'abierto',
      servings: null,
      source: null,
      recordedServings: null,
      savedAt: ctx.now.toISOString(),
    }),
    'Ciclo abierto: ' + g.name,
  )
}

/** Cerrar un ciclo al sustituir realmente el producto. El estándar no cambia hasta aprobar. R12 */
export function closeCycle(
  snap: Snapshot,
  d: { id: string; endDate: string; servings?: string },
  ctx: Ctx,
) {
  const c = find(snap.cycles, d.id)
  if (!c || c.status !== 'abierto') fail('Ciclo no disponible')
  const g = find(snap.sharedGroups, c.groupId) ?? fail('Gasto no encontrado')
  const endDate = dateValid(d.endDate) ? d.endDate : businessDate(ctx.now)
  if (endDate < c.startDate)
    fail('La fecha de cierre no puede ser anterior a la carga')
  const observed = eventsGroup(snap, g, c.startDate, endDate)
  const today = businessDate(ctx.now)
  const overlapping = snap.cycles.some(
    (o) =>
      o.id !== c.id &&
      o.groupId === c.groupId &&
      o.startDate <= endDate &&
      (o.endDate || today) >= c.startDate,
  )
  const manual = String(d.servings ?? '').trim()
  if (overlapping && !manual)
    fail(
      'Hay ciclos con fechas solapadas para esta freidora (posible cambio el mismo día). Introduce las raciones reales de esta carga manualmente para evitar duplicidades.',
    )
  const servings = manual
    ? requirePos(manual, 'Raciones reales', true)
    : observed
  if (!isPosInt(servings))
    fail(
      'No hay raciones registradas. Introduce manualmente el número real de raciones elaboradas.',
    )
  return audit(
    up(changes(), 'cycles', {
      ...c,
      status: 'cerrado',
      endDate,
      servings,
      source: manual ? 'manual' : 'movimientos',
      recordedServings: observed,
    }),
    'Ciclo cerrado, pendiente de revisión: ' + g.name,
  )
}

export function reopenCycle(snap: Snapshot, id: string) {
  const c = find(snap.cycles, id)
  if (!c || c.status !== 'cerrado') fail('No se encuentra el ciclo cerrado')
  if (snap.decisions.some((d) => d.sourceType === 'ciclo' && d.sourceId === id))
    fail(
      'El cierre ya tiene una decisión registrada. No se puede alterar el historial aprobado.',
    )
  if (
    snap.cycles.some(
      (x) =>
        x.id !== id && x.groupId === c.groupId && x.startDate >= c.startDate,
    )
  )
    fail(
      'Existe un ciclo posterior; no se puede reabrir el anterior sin revisar el historial.',
    )
  return audit(
    up(changes(), 'cycles', {
      ...c,
      status: 'abierto',
      endDate: null,
      servings: null,
      source: null,
    }),
    'Cierre de ciclo anulado ' + id,
  )
}

// ───────── Conciliaciones mensuales ─────────

export interface PeriodInput {
  groupId: string
  month: string
  opening: string | number
  openingValue: string | number
  ending: string | number
  other: string | number
  servings?: string
}

export interface PeriodPreview {
  consumed: number
  servings: number
  totalCost: number
  observed: number
}

/** Existencias iniciales + compras − finales − usos ajenos = consumo, valorado a media ponderada. R15 */
export function previewPeriod(
  snap: Snapshot,
  d: PeriodInput,
): PeriodPreview & {
  purchased: number
  purchasedCost: number
  opening: number
  openingValue: number
  ending: number
  other: number
} {
  const g = find(snap.sharedGroups, d.groupId)
  if (!g || g.type !== 'mensual') fail('Selecciona un gasto mensual')
  if (!/^\d{4}-\d{2}$/.test(d.month)) fail('Indica un mes válido')
  if (snap.periods.some((p) => p.groupId === g.id && p.month === d.month))
    fail('Esta conciliación ya existe; evita duplicar el mismo mes')
  const opening = requireNonNeg(d.opening, 'Existencias iniciales')
  const openingValue = requireNonNeg(d.openingValue, 'Valor inicial')
  const ending = requireNonNeg(d.ending, 'Existencias finales')
  const other = requireNonNeg(d.other, 'Usos ajenos')
  if (opening === 0 && openingValue > 0)
    fail('No puede existir valor inicial con existencias iniciales cero')
  const buy = monthPurchases(snap, g.productId, d.month)
  const available = opening + buy.quantity
  const consumed = available - ending - other
  if (consumed < -0.000001)
    fail(
      'Las existencias finales y usos ajenos superan las existencias iniciales y compras',
    )
  if (available <= 0)
    fail(
      'No hay existencias ni compras para este periodo. Registra existencias iniciales o compras.',
    )
  const unit = (openingValue + buy.cost) / available
  const totalCost = Math.max(0, consumed) * unit
  if (totalCost <= 0)
    fail('No hay coste imputable; revisa los datos de existencias y precios')
  const [start, end] = monthBounds(d.month)
  const observed = eventsGroup(snap, g, start, end)
  const manual = String(d.servings ?? '').trim()
  const servings = manual
    ? requirePos(manual, 'Raciones reales', true)
    : observed
  if (!isPosInt(servings))
    fail(
      'No hay actividad registrada. Introduce manualmente el número de raciones elaboradas.',
    )
  return {
    consumed,
    servings,
    totalCost,
    observed,
    purchased: buy.quantity,
    purchasedCost: buy.cost,
    opening,
    openingValue,
    ending,
    other,
  }
}

export function savePeriod(snap: Snapshot, d: PeriodInput, ctx: Ctx) {
  const p = previewPeriod(snap, d)
  const g = find(snap.sharedGroups, d.groupId)!
  return audit(
    up(changes(), 'periods', {
      id: ctx.id(),
      groupId: g.id,
      month: d.month,
      opening: p.opening,
      openingValueCents: toCents(p.openingValue),
      ending: p.ending,
      other: p.other,
      purchased: p.purchased,
      purchasedCost: p.purchasedCost,
      consumed: p.consumed,
      servings: p.servings,
      recordedServings: p.observed,
      totalCost: p.totalCost,
      source: String(d.servings ?? '').trim() ? 'manual' : 'movimientos',
      savedAt: ctx.now.toISOString(),
    }),
    `Conciliación mensual pendiente: ${g.name} ${d.month}`,
  )
}

export function removePeriod(snap: Snapshot, id: string) {
  const per = find(snap.periods, id) ?? fail('Conciliación no encontrada')
  if (
    snap.decisions.some((d) => d.sourceType === 'periodo' && d.sourceId === id)
  )
    fail(
      'Esta conciliación ya fue revisada y queda en el historial de auditoría.',
    )
  const c = changes()
  ;(c.remove.periods ??= []).push(per.id)
  return audit(c, 'Conciliación anulada ' + id)
}

// ───────── Decisiones ─────────

/**
 * Aprobar o rechazar una propuesta. Al aprobar se guarda el rendimiento (uso por ración),
 * no un importe fijo: el coste futuro sigue al precio de compra. No es retroactivo. R17
 */
export function decide(
  snap: Snapshot,
  d: { sourceId: string; sourceType: 'ciclo' | 'periodo'; approve: boolean },
  ctx: Ctx,
) {
  const p = reviews(snap).find(
    (x) => x.sourceId === d.sourceId && x.sourceType === d.sourceType,
  )
  if (!p) fail('Esta propuesta ya se revisó o dejó de estar disponible')
  const c = up(changes(), 'decisions', {
    id: ctx.id(),
    sourceId: p.sourceId,
    sourceType: p.sourceType,
    groupId: p.group.id,
    groupName: p.group.name,
    oldCost: p.old,
    newCost: p.newCost,
    status: d.approve ? 'aprobado' : 'rechazado',
    date: ctx.now.toISOString(),
  })
  if (d.approve) {
    let usage: number
    if (p.sourceType === 'ciclo') {
      const src = find(snap.cycles, p.sourceId)!
      usage = src.quantity / (src.servings || 1)
    } else {
      const src = find(snap.periods, p.sourceId)!
      usage = src.consumed / src.servings
    }
    up(c, 'sharedGroups', {
      ...p.group,
      standardUsagePerServing: usage,
      standardOverride: null,
    })
  }
  return audit(
    c,
    `${d.approve ? 'Aprobado' : 'Rechazado'} ajuste de ${p.group.name} de ${euro(p.old)} a ${euro(p.newCost)}`,
  )
}
