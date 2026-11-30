/** Utilidades puras: números en formato español, dinero, fechas y textos. */
import { fail } from './types'

export const TZ = 'Atlantic/Canary'

// ───────── Números y dinero ─────────

/** Convierte "10,25", "1.234,5", " 7 " o 7 en número (NaN si no es válido). */
export function num(x: unknown): number {
  if (typeof x === 'number') return x
  const s = String(x ?? '')
    .trim()
    .replace(/\s/g, '')
  if (!s) return NaN
  return Number(s.replace(',', '.'))
}

/** Lectura tolerante de importes de CSV/Excel: "1.234,56 €", "1,234.56", "2345,6". */
export function numFromCSV(raw: unknown): number {
  if (typeof raw === 'number') return raw
  let s = String(raw ?? '')
    .trim()
    .replace(/[€\s\u00a0]/g, '')
  if (!s) return NaN
  const comma = s.lastIndexOf(','),
    dot = s.lastIndexOf('.')
  if (comma >= 0 && dot >= 0)
    s =
      comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  else if (comma >= 0) s = s.replace(',', '.')
  else if (dot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  return Number(s)
}

export const isNonNeg = (x: number) => Number.isFinite(x) && x >= 0
export const isPosInt = (x: number) => Number.isInteger(x) && x >= 1

export function requirePos(v: unknown, label: string, whole = false): number {
  const n = num(v)
  if (!(whole ? isPosInt(n) : Number.isFinite(n) && n > 0))
    fail(
      label +
        ' debe ser ' +
        (whole ? 'un entero positivo' : 'un número mayor que cero'),
    )
  return n
}

export function requireNonNeg(v: unknown, label: string): number {
  const n = num(v)
  if (!isNonNeg(n)) fail(label + ' debe ser un número no negativo')
  return n
}

export const toCents = (euros: number) => Math.round(euros * 100)
export const fromCents = (cents: number) => cents / 100
/** Porcentaje (7, 9.5) → puntos básicos (700, 950). */
export const toBp = (pct: number) => Math.round(pct * 100)
export const fromBp = (bp: number) => bp / 100

export function nfmt(n: number, d = 2): string {
  return Number(n || 0).toLocaleString('es-ES', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })
}
/** Coste estimado en euros (4 decimales por defecto). */
export const euro = (n: number, d = 4) => nfmt(n, d) + ' €'
/** Importe en céntimos → "12,50 €". */
export const money = (cents: number) => nfmt(fromCents(cents), 2) + ' €'
export const smallMoney = (n: number) =>
  n > 0 && n < 0.00005 ? '‹ 0,0001 €' : euro(n)

// ───────── Textos ─────────

export function norm(s: unknown): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export const byName = <T extends { name: string }>(a: T, b: T) =>
  a.name.localeCompare(b.name, 'es')

// ───────── Fechas ─────────

/** Fecha de negocio (YYYY-MM-DD) en la zona horaria del restaurante. */
export function businessDate(now: Date, tz = TZ): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(now)
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** Hora local HH:MM en la zona del restaurante. */
export function businessTime(now: Date, tz = TZ): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(now)
}

export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)
}

export function dateValid(s: string | null | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T12:00:00Z')
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

export const timeValid = (s: string | null | undefined): s is string =>
  !!s && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)

export function safeDate(s: string | undefined, today: string): string {
  return dateValid(s) ? s : today
}

export function monthBounds(m: string): [string, string] {
  const [y, mo] = m.split('-').map(Number)
  return [
    `${m}-01`,
    `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`,
  ]
}

/** Día de la semana (0 = domingo) de una fecha de negocio. */
export const weekday = (date: string) =>
  new Date(date + 'T12:00:00Z').getUTCDay()

export function formatDateTime(
  iso: string | null | undefined,
  tz = TZ,
): string {
  if (!iso) return '—'
  try {
    return new Intl.DateTimeFormat('es-ES', {
      timeZone: tz,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

/** Minutos entre dos marcas en una misma fecha local (tiempos HH:MM). */
export function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}
