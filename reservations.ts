/** Sala, mesas y reservas internas. Reglas R28–R35. */
import type {
  Ctx,
  DiningTable,
  Reservation,
  ReservationStatus,
  Settings,
  Snapshot,
} from './types'
import { audit, changes, fail, up } from './types'
import { find } from './costs'
import {
  businessDate,
  dateValid,
  norm,
  requirePos,
  timeValid,
  weekday,
} from './util'

export const RES_STATUS_ES: Record<ReservationStatus, string> = {
  booked: 'Pendiente',
  confirmed: 'Confirmada',
  seated: 'Comensales sentados',
  completed: 'Finalizada',
  no_show: 'No se presentó',
  cancelled: 'Cancelada',
}
export const bookingStatusES = (v: string) =>
  RES_STATUS_ES[v as ReservationStatus] ?? v
export const SOURCE_ES: Record<string, string> = {
  phone: 'Por teléfono',
  walk_in: 'En persona',
  web: 'Web',
}

export const isClosed = (s: Settings, date: string) =>
  s.closedDays.includes(weekday(date))
export const outOfHours = (s: Settings, time: string) =>
  !(
    (time >= s.lunchStart && time < s.lunchEnd) ||
    (time >= s.dinnerStart && time < s.dinnerEnd)
  )

const toMin = (date: string, time: string) =>
  Date.parse(`${date}T${time}:00Z`) / 60000

/** Una cuenta de mesa abierta hoy bloquea la mesa para nuevas reservas del día. R33 */
export function tableFree(
  snap: Snapshot,
  tableId: string,
  date: string,
  time: string,
  duration = 90,
  ignore = '',
  today = '',
): boolean {
  if (
    today &&
    date === today &&
    snap.tableSessions.some(
      (s) => s.tableId === tableId && s.status === 'abierta',
    )
  )
    return false
  const start = toMin(date, time),
    end = start + duration
  return !snap.reservations.some(
    (r) =>
      r.id !== ignore &&
      !['cancelled', 'no_show'].includes(r.status) &&
      (r.tableIds || []).includes(tableId) &&
      start < toMin(r.date, r.time) + (r.duration || 90) &&
      end > toMin(r.date, r.time),
  )
}

export interface TableChoice {
  ids: string[]
  label: string
  waste: number
}

/**
 * Mesas libres para una franja: individuales y combinaciones de dos mesas combinables
 * de la misma zona. Las mesas no tienen plazas fijas. R29, R30
 */
export function availableChoices(
  snap: Snapshot,
  date: string,
  time: string,
  ignore = '',
  durationOverride: number | null = null,
  today = '',
): TableChoice[] {
  const duration = Number(durationOverride || snap.settings.duration || 90)
  const free = snap.diningTables.filter((t) =>
    tableFree(snap, t.id, date, time, duration, ignore, today),
  )
  const result: TableChoice[] = free.map((t) => ({
    ids: [t.id],
    label: `${t.name} · ${t.zone || 'Sala'}`,
    waste: 0,
  }))
  const combinable = free.filter((x) => x.combinable)
  for (let i = 0; i < combinable.length; i++)
    for (let j = i + 1; j < combinable.length; j++) {
      const a = combinable[i],
        b = combinable[j]
      if (a.zone !== b.zone) continue
      result.push({
        ids: [a.id, b.id],
        label: `${a.name} + ${b.name} · mesas combinadas`,
        waste: 1,
      })
    }
  return result.sort(
    (a, b) => a.waste - b.waste || a.label.localeCompare(b.label, 'es'),
  )
}

export const bookingsOn = (
  snap: Pick<Snapshot, 'reservations'>,
  date: string,
) =>
  snap.reservations
    .filter((r) => r.date === date)
    .sort((a, b) => a.time.localeCompare(b.time))
export const noShows = (snap: Pick<Snapshot, 'reservations'>, phone: string) =>
  phone
    ? snap.reservations.filter(
        (r) => r.phone === phone && r.status === 'no_show',
      ).length
    : 0
export const bookingTables = (
  snap: Pick<Snapshot, 'diningTables'>,
  r: Reservation,
) =>
  (r.tableIds || [])
    .map((id) => find(snap.diningTables, id)?.name ?? '?')
    .join(' + ')

export function nextStatus(
  status: ReservationStatus,
): ReservationStatus | null {
  const order: ReservationStatus[] = [
    'booked',
    'confirmed',
    'seated',
    'completed',
  ]
  const i = order.indexOf(status)
  return i < 0 || i >= order.length - 1 ? null : order[i + 1]
}

// ───────── Mesas ─────────

export interface TableInput {
  id?: string
  name: string
  zone?: string
  shape: 'rect' | 'round'
  combinable: boolean
  x?: number
  y?: number
  w?: number
  h?: number
}

export function saveTable(snap: Snapshot, d: TableInput, ctx: Ctx) {
  const name = String(d.name || '').trim()
  if (!name) fail('El nombre de mesa es obligatorio')
  if (
    snap.diningTables.some((t) => norm(t.name) === norm(name) && t.id !== d.id)
  )
    fail('Ya existe esa mesa')
  const zone = String(d.zone || 'Sala').trim() || 'Sala'
  const body = {
    name,
    zone,
    shape: d.shape === 'round' ? ('round' as const) : ('rect' as const),
    combinable: !!d.combinable,
  }
  const c = changes()
  if (!d.id) {
    const others = snap.diningTables.filter((x) => x.zone === zone).length
    const t: DiningTable = {
      id: ctx.id(),
      ...body,
      x: 16 + (others % 5) * 120,
      y: 18 + Math.floor(others / 5) * 100,
      w: 108,
      h: 79,
    }
    return audit(up(c, 'diningTables', t), 'Mesa guardada: ' + name)
  }
  const t = find(snap.diningTables, d.id) ?? fail('Mesa no encontrada')
  const geo: Partial<DiningTable> = {}
  for (const k of ['x', 'y', 'w', 'h'] as const)
    if (d[k] !== undefined)
      geo[k] = Math.max(k === 'w' || k === 'h' ? 48 : 0, Number(d[k]) || 0)
  return audit(
    up(c, 'diningTables', { ...t, ...body, ...geo }),
    'Mesa guardada: ' + name,
  )
}

/** Recolocar o redimensionar en el plano. */
export function moveTable(
  snap: Snapshot,
  d: { id: string; x: number; y: number; w: number; h: number },
) {
  const t = find(snap.diningTables, d.id) ?? fail('Mesa no encontrada')
  const clamp = (v: number, min: number) =>
    Math.max(min, Math.round(Number(v) || 0))
  return audit(
    up(changes(), 'diningTables', {
      ...t,
      x: clamp(d.x, 0),
      y: clamp(d.y, 0),
      w: clamp(d.w, 48),
      h: clamp(d.h, 48),
    }),
    `Plano: mesa ${t.name} recolocada/redimensionada`,
  )
}

// ───────── Horario ─────────

export function saveSettings(snap: Snapshot, d: Partial<Settings>) {
  const s = { ...snap.settings, ...d }
  for (const k of [
    'lunchStart',
    'lunchEnd',
    'dinnerStart',
    'dinnerEnd',
  ] as const)
    if (!timeValid(s[k])) fail('Indica horas válidas (HH:MM)')
  s.duration = requirePos(s.duration, 'Duración', true)
  if (s.duration < 15) fail('La duración mínima es de 15 minutos')
  s.onlineMax = requirePos(s.onlineMax, 'Máximo online', true)
  s.retentionMonths = requirePos(
    s.retentionMonths,
    'Plazo de conservación',
    true,
  )
  s.replyMinutes = requirePos(s.replyMinutes, 'Plazo de respuesta', true)
  s.offerMinutes = requirePos(s.offerMinutes, 'Validez de propuestas', true)
  s.closedDays = [
    ...new Set(
      (s.closedDays || []).filter(
        (x) => Number.isInteger(x) && x >= 0 && x <= 6,
      ),
    ),
  ].sort()
  if (s.lunchStart >= s.lunchEnd || s.dinnerStart >= s.dinnerEnd)
    fail(
      'Las horas de cierre del servicio deben ser posteriores a las de apertura',
    )
  const c = changes()
  c.settings = s
  return audit(c, 'Horario y ajustes actualizados')
}

// ───────── Reservas internas ─────────

export interface BookingInput {
  id?: string
  name: string
  phone?: string
  email?: string
  party: string | number
  date: string
  time: string
  duration: string | number
  source: 'phone' | 'walk_in' | 'web'
  status?: ReservationStatus
  notes?: string
  tableChoice: string // ids separados por coma
  overrideHours?: boolean
}

function validateBooking(
  snap: Snapshot,
  d: BookingInput,
  ignoreId: string,
  today: string,
  checkHours: boolean,
) {
  const party = requirePos(d.party, 'Comensales', true)
  const duration = requirePos(d.duration, 'Duración', true)
  if (duration < 15) fail('La duración mínima es de 15 minutos')
  if (!dateValid(d.date)) fail('Fecha de reserva inválida')
  if (!timeValid(d.time)) fail('Indica una hora válida')
  const name = String(d.name || '').trim()
  if (!name) fail('El nombre de la reserva es obligatorio')
  if (!['phone', 'walk_in', 'web'].includes(d.source))
    fail('Selecciona el origen de la reserva')
  const email = String(d.email || '').trim()
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fail('El correo electrónico no tiene un formato válido')
  if (
    checkHours &&
    (isClosed(snap.settings, d.date) || outOfHours(snap.settings, d.time)) &&
    !d.overrideHours
  )
    fail(
      'El restaurante está cerrado ese día o fuera del horario de servicio; confirma expresamente.',
    )
  const ids = String(d.tableChoice || '')
    .split(',')
    .filter(Boolean)
  if (!ids.length) fail('Selecciona una mesa disponible para esta reserva')
  const choices = availableChoices(
    snap,
    d.date,
    d.time,
    ignoreId,
    duration,
    today,
  )
  if (!choices.some((x) => x.ids.join(',') === ids.join(',')))
    fail(
      'La mesa o el horario ya no están disponibles. Elige otra mesa libre; los cambios no se han guardado.',
    )
  return { party, duration, name, email, ids }
}

/** Reserva interna (teléfono, en persona o web registrada a mano). El teléfono es opcional. R31 */
export function createBooking(snap: Snapshot, d: BookingInput, ctx: Ctx) {
  const today = businessDate(ctx.now)
  const v = validateBooking(snap, d, '', today, true)
  const r: Reservation = {
    id: ctx.id(),
    name: v.name,
    phone: String(d.phone || '').trim(),
    email: v.email,
    party: v.party,
    date: d.date,
    time: d.time,
    duration: v.duration,
    source: d.source,
    status: 'confirmed',
    notes: String(d.notes || '').trim(),
    tableIds: v.ids,
    requestId: null,
    anonymizedAt: null,
    createdAt: ctx.now.toISOString(),
    updatedAt: null,
  }
  return audit(
    up(changes(), 'reservations', r),
    `Reserva registrada: ${v.name} ${d.date} ${d.time}`,
    { entity: 'reservations', entityId: r.id },
  )
}

/** Edición: la propia reserva no cuenta como conflicto; el cambio queda auditado con antes y después. R32 */
export function updateBooking(
  snap: Snapshot,
  d: BookingInput & { id: string },
  ctx: Ctx,
) {
  const r = find(snap.reservations, d.id) ?? fail('La reserva ya no existe')
  const changedTime = d.date !== r.date || d.time !== r.time
  const v = validateBooking(snap, d, r.id, businessDate(ctx.now), changedTime)
  const status = d.status ?? r.status
  if (!(status in RES_STATUS_ES)) fail('Estado de reserva inválido')
  const next: Reservation = {
    ...r,
    name: v.name,
    phone: String(d.phone || '').trim(),
    email: v.email,
    party: v.party,
    date: d.date,
    time: d.time,
    duration: v.duration,
    source: d.source,
    status,
    tableIds: v.ids,
    notes: String(d.notes || '').trim(),
    updatedAt: ctx.now.toISOString(),
  }
  const c = up(changes(), 'reservations', next)
  if (r.requestId) {
    const req = find(snap.webRequests, r.requestId)
    if (req)
      up(c, 'webRequests', {
        ...req,
        history: [
          ...req.history,
          {
            at: ctx.now.toISOString(),
            action:
              'Reserva confirmada modificada desde la agenda por el restaurante',
          },
        ],
      })
  }
  return audit(c, 'Edición de reserva ' + next.name, {
    entity: 'reservations',
    entityId: r.id,
    before: r,
    after: next,
  })
}

export function setBookingStatus(
  snap: Snapshot,
  d: { id: string; action: 'next' | 'no_show' | 'cancel' },
) {
  const r = find(snap.reservations, d.id) ?? fail('Reserva no encontrada')
  let status: ReservationStatus
  if (d.action === 'next') {
    const n = nextStatus(r.status)
    if (!n) fail('Esta reserva no tiene otro estado en el flujo normal')
    status = n
  } else if (d.action === 'no_show') {
    if (r.status === 'cancelled')
      fail('No puedes marcar no-show una reserva cancelada')
    status = 'no_show'
  } else {
    if (r.status === 'cancelled') fail('La reserva ya está cancelada')
    status = 'cancelled'
  }
  const label =
    d.action === 'cancel'
      ? 'Reserva cancelada ' + r.name
      : d.action === 'no_show'
        ? 'Ausencia registrada: ' + r.name
        : `Reserva ${r.name} pasó a ${bookingStatusES(status)}`
  return audit(up(changes(), 'reservations', { ...r, status }), label)
}

/** Anonimiza clientes cuya última reserva supera el plazo de conservación (RGPD). R35 */
export function anonymizeReservations(snap: Snapshot, ctx: Ctx) {
  const cutoff = new Date(ctx.now)
  cutoff.setUTCMonth(
    cutoff.getUTCMonth() - Number(snap.settings.retentionMonths || 12),
  )
  const limit = cutoff.toISOString().slice(0, 10)
  const last: Record<string, string> = {}
  for (const r of snap.reservations) {
    if (!r.phone || r.anonymizedAt) continue
    last[r.phone] =
      !last[r.phone] || last[r.phone] < r.date ? r.date : last[r.phone]
  }
  const c = changes()
  let count = 0
  for (const r of snap.reservations)
    if (r.phone && !r.anonymizedAt && last[r.phone] < limit) {
      up(c, 'reservations', {
        ...r,
        name: 'Cliente anonimizado',
        phone: '',
        email: '',
        notes: '',
        anonymizedAt: ctx.now.toISOString(),
      })
      count++
    }
  if (!count) fail('No hay reservas pendientes de anonimización.')
  return audit(c, 'Reservas anonimizadas: ' + count)
}
