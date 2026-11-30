/**
 * Importación de cierres diarios y ventas por producto del TPV externo (CSV / Excel).
 * Reglas R21–R27. TASCA no emite tickets ni facturas: solo lee lo que el TPV ya emitió.
 */
import type { Ctx, Snapshot, TpvItem, TpvMapping, TpvTotals } from './types'
import { audit, changes, fail, up } from './types'
import { activeImports, linkedMenu, salesEffective } from './activity'
import { dateValid, norm, numFromCSV, toCents } from './util'
import { find } from './costs'

export type TpvKind = 'cierre' | 'producto'

// ───────── Lectura de texto delimitado ─────────

export function decodeCSV(bytes: Uint8Array): string {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes)
  }
  return text.replace(/^\ufeff/, '')
}

export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false
  for (let i = 0; i < text.length; i++) {
    const x = text[i]
    if (x === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = !quoted
    } else if (x === delimiter && !quoted) {
      row.push(cell)
      cell = ''
    } else if ((x === '\n' || x === '\r') && !quoted) {
      if (x === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      if (row.some((z) => z.trim() !== '')) rows.push(row)
      row = []
      cell = ''
    } else cell += x
  }
  row.push(cell)
  if (row.some((z) => z.trim() !== '')) rows.push(row)
  return rows
}

export function detectSep(text: string): string {
  const lines = text.split(/\r?\n/).slice(0, 3).join('\n')
  return (
    [';', '\t', ','].sort(
      (a, b) =>
        (parseDelimited(lines, b)[0]?.length ?? 0) -
        (parseDelimited(lines, a)[0]?.length ?? 0),
    )[0] || ';'
  )
}

/** Fecha de una celda: ISO, dd/mm/aaaa o número de serie de Excel. */
export function dateFromCSV(raw: unknown): string | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  if (dateValid(s.slice(0, 10))) return s.slice(0, 10)
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
    return dateValid(iso) ? iso : null
  }
  if (/^\d{5}(?:\.\d+)?$/.test(s))
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000)
      .toISOString()
      .slice(0, 10)
  return null
}

const cleanHead = (x: string) => norm(x).replace(/[^a-z0-9]/g, '')
export function colIndex(headers: string[], patterns: string[]): number {
  const clean = headers.map(cleanHead)
  return clean.findIndex((v) =>
    patterns.some(
      (p) => cleanHead(p) === v || (cleanHead(p) && v.includes(cleanHead(p))),
    ),
  )
}

export const CIERRE_FIELDS: Array<[string, string]> = [
  ['date', 'Fecha'],
  ['gross', 'Total'],
  ['base', 'Base'],
  ['tax', 'IGIC'],
  ['cash', 'Efectivo'],
  ['card', 'Tarjeta'],
  ['tickets', 'Tickets'],
  ['covers', 'Comensales'],
]
export const PRODUCTO_FIELDS: Array<[string, string]> = [
  ['date', 'Fecha'],
  ['code', 'Código TPV'],
  ['name', 'Producto'],
  ['quantity', 'Cantidad'],
  ['total', 'Importe'],
]

const PATTERNS: Record<string, string[]> = {
  date: ['fecha', 'date', 'dia'],
  gross: ['total', 'importe total', 'ventas total', 'bruto', 'gross'],
  base: ['base', 'neto', 'venta neta'],
  tax: ['igic', 'iva', 'impuesto', 'tax'],
  cash: ['efectivo', 'cash', 'metalico'],
  card: ['tarjeta', 'card', 'tpv tarjeta'],
  tickets: ['tickets', 'numero tickets', 'operaciones'],
  covers: ['comensales', 'covers', 'clientes'],
  code: [
    'codigo',
    'cod',
    'sku',
    'referencia',
    'tpv code',
    'codigo tpv',
    'id producto',
  ],
  name: ['producto', 'plato', 'nombre', 'articulo', 'descripcion'],
  quantity: ['cantidad', 'qty', 'raciones', 'unidades', 'uds', 'ventas'],
  total: ['total', 'importe', 'ventas total'],
}

export const autoMapping = (key: string, headers: string[]) =>
  colIndex(headers, PATTERNS[key] ?? [key])

export interface ParsedTpv {
  errors: string[]
  totals: TpvTotals
  items: TpvItem[]
}

const emptyTotals = (): TpvTotals => ({
  grossCents: 0,
  netCents: 0,
  taxCents: 0,
  cashCents: 0,
  cardCents: 0,
  tickets: 0,
  covers: 0,
  differenceCents: 0,
})

/** Interpreta filas según el tipo y la correspondencia de columnas (manual si existe). R22 */
export function rowsToData(
  headers: string[],
  rawRows: string[][],
  kind: TpvKind,
  date: string,
  declaredCents: number,
  manual: TpvMapping = {},
): ParsedTpv {
  const errors: string[] = []
  const pick = (key: string) =>
    manual[key] !== undefined ? manual[key] : autoMapping(key, headers)
  const idxDate = pick('date')
  const cell = (r: string[], i: number) => (i >= 0 ? r[i] : undefined)
  const checkDate = (row: string[], i: number) => {
    if (idxDate < 0) return
    const day = dateFromCSV(row[idxDate])
    if (!day) errors.push(`Fila ${i + 2}: fecha no válida (${row[idxDate]})`)
    else if (day !== date)
      errors.push(
        `Fila ${i + 2}: la fecha ${day} no coincide con el cierre ${date}`,
      )
  }
  if (rawRows.length === 0) errors.push('El archivo no contiene datos')

  if (kind === 'cierre') {
    const cols = {
      gross: pick('gross'),
      base: pick('base'),
      tax: pick('tax'),
      cash: pick('cash'),
      card: pick('card'),
      tickets: pick('tickets'),
      covers: pick('covers'),
    }
    if (cols.gross < 0)
      errors.push('El archivo no tiene una columna Total/Bruto identificable')
    const sum = {
      gross: 0,
      net: 0,
      tax: 0,
      cash: 0,
      card: 0,
      tickets: 0,
      covers: 0,
    }
    rawRows.forEach((row, i) => {
      if (!row.some((x) => String(x).trim())) return
      checkDate(row, i)
      const gross = numFromCSV(cell(row, cols.gross))
      if (!Number.isFinite(gross) || gross < 0) {
        errors.push(`Fila ${i + 2}: total inválido`)
        return
      }
      sum.gross += gross
      for (const [key, idx] of Object.entries(cols)) {
        if (key === 'gross' || idx < 0) continue
        const raw = cell(row, idx)
        const val = String(raw ?? '').trim() ? numFromCSV(raw) : 0
        if (!Number.isFinite(val) || val < 0) {
          errors.push(`Fila ${i + 2}: ${key} inválido`)
          continue
        }
        if (key === 'base') sum.net += val
        else sum[key as 'tax' | 'cash' | 'card' | 'tickets' | 'covers'] += val
      }
    })
    if (cols.base < 0) sum.net = sum.gross - sum.tax
    if (cols.base >= 0 && cols.tax < 0) sum.tax = sum.gross - sum.net
    const totals: TpvTotals = {
      grossCents: toCents(sum.gross),
      netCents: toCents(sum.net),
      taxCents: toCents(sum.tax),
      cashCents: toCents(sum.cash),
      cardCents: toCents(sum.card),
      tickets: Math.round(sum.tickets),
      covers: Math.round(sum.covers),
      differenceCents: 0,
    }
    totals.differenceCents = totals.grossCents - declaredCents
    return { errors, totals, items: [] }
  }

  const cCode = pick('code'),
    cName = pick('name'),
    cQty = pick('quantity'),
    cTotal = pick('total')
  if (cCode < 0 && cName < 0) errors.push('Falta una columna Código o Producto')
  if (cQty < 0) errors.push('Falta una columna Cantidad/Raciones')
  const items: TpvItem[] = []
  rawRows.forEach((row, i) => {
    if (!row.some((x) => String(x).trim())) return
    checkDate(row, i)
    const code = String(cell(row, cCode) ?? cell(row, cName) ?? '').trim()
    const name = String(cell(row, cName) ?? code).trim()
    const qty = numFromCSV(cell(row, cQty))
    const amount = cTotal >= 0 ? numFromCSV(cell(row, cTotal)) : 0
    if (!code) return errors.push(`Fila ${i + 2}: sin código ni producto`)
    if (!Number.isInteger(qty) || qty < 0)
      return errors.push(
        `Fila ${i + 2}: cantidad debe ser un entero no negativo`,
      )
    if (!Number.isFinite(amount) || amount < 0)
      return errors.push(`Fila ${i + 2}: importe no válido`)
    items.push({ code, name, qty, totalCents: toCents(amount) })
  })
  if (!items.length) errors.push('No se han reconocido ventas por producto')
  return {
    errors,
    items,
    totals: {
      ...emptyTotals(),
      grossCents: items.reduce((s, x) => s + x.totalCents, 0),
    },
  }
}

// ───────── Comandos ─────────

export interface TpvConfirmInput {
  kind: TpvKind
  date: string
  hash: string
  fileName: string
  photoHash: string
  declaredCents: number
  headers: string[]
  rawRows: string[][]
  mapping: TpvMapping
}

/**
 * Validaciones previas (las mismas en vista previa y confirmación):
 * foto y total declarado obligatorios en cierres (R21), sin archivos duplicados (R23).
 */
export function checkTpvUpload(
  snap: Snapshot,
  d: {
    kind: TpvKind
    date: string
    hash: string
    photoHash: string
    declaredCents: number | null
  },
) {
  if (!['cierre', 'producto'].includes(d.kind))
    fail('Tipo de importación no válido')
  if (!dateValid(d.date)) fail('Selecciona una fecha válida')
  if (d.kind === 'cierre' && !d.photoHash)
    fail('Para importar un cierre diario debes adjuntar una foto del cierre Z')
  if (
    d.kind === 'cierre' &&
    (d.declaredCents === null ||
      !Number.isFinite(d.declaredCents) ||
      d.declaredCents < 0)
  )
    fail('Indica el total que aparece en la foto')
  if (snap.tpvImports.some((x) => x.hash === d.hash))
    fail(
      'Este archivo ya se importó anteriormente. No se permiten duplicados aunque pertenezcan a otra fecha.',
    )
}

/** Confirmar: reinterpreta en servidor, sustituye la versión vigente del día sin borrarla (R24) y marca descuadres (R25). */
export function confirmTpvImport(snap: Snapshot, d: TpvConfirmInput, ctx: Ctx) {
  checkTpvUpload(snap, d)
  if (d.rawRows.length < 1)
    fail('El archivo debe contener cabecera y al menos una fila')
  const parsed = rowsToData(
    d.headers,
    d.rawRows,
    d.kind,
    d.date,
    d.declaredCents,
    d.mapping,
  )
  if (parsed.errors.length)
    fail('Revisa los errores del archivo antes de confirmar')
  const old = activeImports(snap, d.kind).filter((x) => x.date === d.date)
  const c = changes()
  for (const imp of old) up(c, 'tpvImports', { ...imp, status: 'superseded' })
  const id = ctx.id()
  up(c, 'tpvImports', {
    id,
    date: d.date,
    kind: d.kind,
    hash: d.hash,
    fileName: d.fileName,
    photoHash: d.photoHash,
    declaredCents: d.kind === 'cierre' ? d.declaredCents : 0,
    totals: parsed.totals,
    items: parsed.items,
    status:
      d.kind === 'cierre' && parsed.totals.differenceCents !== 0
        ? 'mismatch'
        : 'ok',
    supersedesIds: old.map((x) => x.id),
    reviewedAt: null,
    reviewNote: null,
    savedAt: ctx.now.toISOString(),
  })
  if (Object.keys(d.mapping).length)
    c.tpvProfiles = { ...snap.tpvProfiles, [d.kind]: d.mapping }
  return audit(
    c,
    `Importación ${d.kind} ${d.date} ${d.fileName}${old.length ? ' (sustitución)' : ''}`,
    { entity: 'tpvImports', entityId: id },
  )
}

/** Un descuadre se revisa con una explicación obligatoria. R25 */
export function reviewMismatch(
  snap: Snapshot,
  d: { id: string; note: string },
  ctx: Ctx,
) {
  const i = find(snap.tpvImports, d.id)
  if (!i || i.status !== 'mismatch') fail('La importación no necesita revisión')
  if (i.reviewedAt) fail('El descuadre ya está revisado')
  const note = String(d.note || '').trim()
  if (!note) fail('Debes explicar el descuadre')
  return audit(
    up(changes(), 'tpvImports', {
      ...i,
      reviewedAt: ctx.now.toISOString(),
      reviewNote: note,
    }),
    `Descuadre revisado ${i.date}: ${note}`,
  )
}

/** Vincular un código TPV a un plato recalcula el consumo teórico sin reimportar. R26 */
export function linkTpvCode(
  snap: Snapshot,
  d: { code: string; menuId: string },
) {
  const m =
    find(snap.menuItems, d.menuId) ?? fail('Selecciona un plato de la carta')
  const code = String(d.code || '').trim()
  if (!code) fail('Código no válido')
  const c = changes()
  const existing = snap.tpvLinks.filter((x) => norm(x.code) === norm(code))
  if (existing.length)
    (c.remove.tpvLinks ??= []).push(...existing.map((x) => x.code))
  up(c, 'tpvLinks', { code, menuId: m.id })
  return audit(c, `Código TPV ${code} vinculado con ${m.name}`)
}

export function unmappedCodes(snap: Snapshot): string[] {
  const out: string[] = []
  for (const i of salesEffective(snap))
    for (const x of i.items || [])
      if (!linkedMenu(snap, x.code) && !out.includes(x.code)) out.push(x.code)
  return out
}

export const TPV_STATUS_ES: Record<string, string> = {
  ok: 'Correcto',
  mismatch: 'Descuadre pendiente',
  superseded: 'Sustituido',
}
