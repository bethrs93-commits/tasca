/**
 * Ventas en mesa (v0.9.4): cuentas abiertas por mesa, carta con precios congelados,
 * invitaciones y cierre con medio de pago declarado. Reglas R36–R45.
 *
 * NO es un TPV: no cobra, no emite tickets ni facturas y no suma a las ventas fiscales (R40).
 */
import type {
  CatalogEntry,
  Ctx,
  DiningTable,
  FiscalRequest,
  SessionLine,
  Snapshot,
  TableSession,
} from './types'
import { audit, changes, fail, up } from './types'
import { find } from './costs'
import { businessDate, norm, requirePos, toCents } from './util'

export function zoneOf(t: Pick<DiningTable, 'zone'>): string {
  const z = norm(t.zone || 'Sala')
  return z === 'terraza' ? 'Terraza' : z === 'sala' ? 'Sala' : t.zone || 'Sala'
}

/** Sala y Terraza siempre; después el resto de zonas creadas, en orden alfabético. R36 */
export function zones(snap: Pick<Snapshot, 'diningTables'>): string[] {
  const extra = [...new Set(snap.diningTables.map(zoneOf))]
    .filter((z) => z !== 'Sala' && z !== 'Terraza')
    .sort((a, b) => a.localeCompare(b, 'es'))
  return ['Sala', 'Terraza', ...extra]
}

export const openSessionFor = (
  snap: Pick<Snapshot, 'tableSessions'>,
  tableId: string,
) =>
  snap.tableSessions.find(
    (s) => s.tableId === tableId && s.status === 'abierta',
  ) ?? null

export function catalogNow(snap: Pick<Snapshot, 'menuItems'>): CatalogEntry[] {
  return snap.menuItems
    .filter((m) => m.active)
    .map((m) => ({
      id: m.id,
      name: m.name,
      category: m.category || 'Sin categoría',
      description: m.description || '',
      priceCents: m.priceCents,
      taxBp: m.taxBp,
      allergens: [...m.allergens],
    }))
}

export const lineTotalCents = (
  l: Pick<SessionLine, 'priceCents' | 'qty' | 'giftQty'>,
) => l.priceCents * Math.max(0, l.qty - (l.giftQty || 0))
export const sessionOriginalCents = (s: Pick<TableSession, 'lines'>) =>
  s.lines.reduce((a, l) => a + l.priceCents * l.qty, 0)
export const sessionGiftCents = (s: Pick<TableSession, 'lines'>) =>
  s.lines.reduce((a, l) => a + l.priceCents * (l.giftQty || 0), 0)
/** Total = Σ precio × (cantidad − invitadas). R38 */
export const sessionTotalCents = (s: Pick<TableSession, 'lines'>) =>
  s.lines.reduce((a, l) => a + lineTotalCents(l), 0)

function openGuard(snap: Snapshot, sessionId: string): TableSession {
  const s = find(snap.tableSessions, sessionId)
  if (!s || s.status !== 'abierta') fail('La cuenta no está abierta.')
  return s
}

/** Abrir cuenta: comensales obligatorios y copia de la carta vigente (precios, IGIC, categorías). R37 */
export function openSession(
  snap: Snapshot,
  d: { tableId: string; covers: string | number; notes?: string },
  ctx: Ctx,
) {
  const t =
    find(snap.diningTables, d.tableId) ?? fail('No se encuentra la mesa')
  if (openSessionFor(snap, t.id)) fail('La mesa ya tiene una cuenta abierta')
  const covers = requirePos(d.covers, 'Comensales', true)
  const now = ctx.now.toISOString()
  const s: TableSession = {
    id: ctx.id(),
    tableId: t.id,
    tableName: t.name,
    tableZone: zoneOf(t),
    status: 'abierta',
    date: businessDate(ctx.now),
    covers,
    notes: String(d.notes || '').trim(),
    openedAt: now,
    closedAt: null,
    lines: [],
    catalogSnapshot: catalogNow(snap),
    catalogCapturedAt: now,
    catalogLegacy: false,
    coversHistory: [{ at: now, covers }],
    payments: null,
    fiscalRequest: null,
    totalSnapshotCents: null,
  }
  return audit(
    up(changes(), 'tableSessions', s),
    `Cuenta abierta en ${t.name} para ${covers} comensales`,
    { entity: 'tableSessions', entityId: s.id },
  )
}

export function updateCovers(
  snap: Snapshot,
  d: { sessionId: string; covers: string | number },
  ctx: Ctx,
) {
  const s = openGuard(snap, d.sessionId)
  const covers = requirePos(d.covers, 'Comensales', true)
  if (covers === s.covers) fail('El número de comensales no ha cambiado.')
  return audit(
    up(changes(), 'tableSessions', {
      ...s,
      covers,
      coversHistory: [
        ...s.coversHistory,
        { at: ctx.now.toISOString(), before: s.covers, covers },
      ],
    }),
    `Comensales corregidos en ${s.tableName} de ${s.covers} a ${covers}`,
  )
}

/** Añadir un plato a precio histórico (el de la copia de la carta de la cuenta). R37 */
export function addDish(
  snap: Snapshot,
  d: { sessionId: string; menuId: string },
  ctx: Ctx,
) {
  const s = openGuard(snap, d.sessionId)
  const m =
    s.catalogSnapshot.find((x) => x.id === d.menuId) ??
    fail('Ese plato no estaba en la carta al abrir la cuenta')
  const line: SessionLine = {
    id: ctx.id(),
    menuId: m.id,
    name: m.name,
    category: m.category,
    qty: 1,
    giftQty: 0,
    priceCents: m.priceCents,
    taxBp: m.taxBp,
    recordedAt: ctx.now.toISOString(),
  }
  return audit(
    up(changes(), 'tableSessions', { ...s, lines: [...s.lines, line] }),
    `${m.name} anotado a precio histórico en ${s.tableName}`,
  )
}

/** Editar cantidad e invitadas: 0 ≤ invitadas ≤ cantidad. R39 */
export function editLine(
  snap: Snapshot,
  d: {
    sessionId: string
    lineId: string
    qty: string | number
    giftQty: string | number
  },
) {
  const s = openGuard(snap, d.sessionId)
  const l =
    s.lines.find((x) => x.id === d.lineId) ??
    fail('No se encuentra el plato en la cuenta')
  const qty = requirePos(d.qty, 'Cantidad', true)
  const gift = Number(d.giftQty)
  if (!Number.isInteger(gift) || gift < 0 || gift > qty)
    fail('Las unidades invitadas deben estar entre cero y la cantidad total')
  const lines = s.lines.map((x) =>
    x.id === l.id ? { ...x, qty, giftQty: gift } : x,
  )
  return audit(
    up(changes(), 'tableSessions', { ...s, lines }),
    `Modificación ${l.name} ${JSON.stringify({ qty: l.qty, giftQty: l.giftQty })} → ${JSON.stringify({ qty, giftQty: gift })} en ${s.tableName}`,
  )
}

/** Invitar todas las unidades o quitar la invitación. R39 */
export function toggleGift(
  snap: Snapshot,
  d: { sessionId: string; lineId: string },
) {
  const s = openGuard(snap, d.sessionId)
  const l =
    s.lines.find((x) => x.id === d.lineId) ??
    fail('No se encuentra el plato en la cuenta')
  const giftQty = l.giftQty === l.qty ? 0 : l.qty
  const lines = s.lines.map((x) => (x.id === l.id ? { ...x, giftQty } : x))
  return audit(
    up(changes(), 'tableSessions', { ...s, lines }),
    `Invitación ${l.name} ${l.giftQty}→${giftQty} unidades en ${s.tableName}`,
  )
}

export function removeLine(
  snap: Snapshot,
  d: { sessionId: string; lineId: string },
) {
  const s = openGuard(snap, d.sessionId)
  const l =
    s.lines.find((x) => x.id === d.lineId) ??
    fail('No se encuentra el plato en la cuenta')
  return audit(
    up(changes(), 'tableSessions', {
      ...s,
      lines: s.lines.filter((x) => x.id !== l.id),
    }),
    `Retirado ${l.name} de la cuenta ${s.tableName}`,
  )
}

export interface PayInput {
  sessionId: string
  method: 'efectivo' | 'tarjeta' | 'mixto'
  cash?: string | number
  card?: string | number
  docType: 'ninguno' | 'proforma' | 'simplificada' | 'completa'
  customerName?: string
  customerTaxId?: string
  customerAddress?: string
  customerEmail?: string
  tpvReference?: string
}

/**
 * Cerrar cuenta registrando el medio de pago declarado (control interno, no fiscal).
 * Mixto: efectivo + tarjeta deben sumar exactamente el total (R41).
 * Factura completa: razón social, NIF y domicilio obligatorios para trasladarlos al TPV (R43).
 */
export function closeSession(snap: Snapshot, d: PayInput, ctx: Ctx) {
  const s = openGuard(snap, d.sessionId)
  if (!s.lines.length) fail('Añade al menos un plato antes de cerrar la cuenta')
  const total = sessionTotalCents(s)
  if (!['efectivo', 'tarjeta', 'mixto'].includes(d.method))
    fail('Método de pago incorrecto')
  let cash = 0,
    card = 0
  if (d.method === 'efectivo') cash = total
  if (d.method === 'tarjeta') card = total
  if (d.method === 'mixto') {
    const c = Number(String(d.cash ?? '').replace(',', '.')),
      k = Number(String(d.card ?? '').replace(',', '.'))
    if (!Number.isFinite(c) || !Number.isFinite(k) || c < 0 || k < 0)
      fail('Introduce importes positivos')
    cash = toCents(c)
    card = toCents(k)
    if (cash + card !== total)
      fail(
        `Los importes no coinciden con el total: ${((cash + card) / 100).toFixed(2).replace('.', ',')} € frente a ${(total / 100).toFixed(2).replace('.', ',')} €`,
      )
  }
  if (!['ninguno', 'proforma', 'simplificada', 'completa'].includes(d.docType))
    fail('Selecciona un documento válido')
  const tx = (x?: string) => String(x || '').trim()
  if (
    d.docType === 'completa' &&
    (!tx(d.customerName) || !tx(d.customerTaxId) || !tx(d.customerAddress))
  )
    fail(
      'Para preparar la factura completa indica razón social, identificador fiscal y domicilio',
    )
  const now = ctx.now.toISOString()
  const fiscalRequest: FiscalRequest | null =
    d.docType === 'ninguno'
      ? null
      : {
          type: d.docType,
          status:
            d.docType === 'proforma'
              ? 'proforma_no_fiscal'
              : 'pendiente_emision_tpv',
          customerName: d.docType === 'completa' ? tx(d.customerName) : '',
          customerTaxId: d.docType === 'completa' ? tx(d.customerTaxId) : '',
          customerAddress:
            d.docType === 'completa' ? tx(d.customerAddress) : '',
          customerEmail: d.docType === 'completa' ? tx(d.customerEmail) : '',
          createdAt: now,
        }
  const next: TableSession = {
    ...s,
    status: 'cerrada',
    closedAt: now,
    totalSnapshotCents: total,
    payments: {
      method: d.method,
      cashCents: cash,
      cardCents: card,
      totalCents: total,
      tpvReference: tx(d.tpvReference),
      recordedAt: now,
      kind: 'declaracion_interna_no_fiscal',
    },
    fiscalRequest,
  }
  return audit(
    up(changes(), 'tableSessions', next),
    `Cierre de cuenta ${s.tableName} ${(total / 100).toFixed(2)} €: ${d.method}; documento ${d.docType}`,
    { entity: 'tableSessions', entityId: s.id },
  )
}

/** Registrar la referencia del ticket/factura que emitió el TPV en una cuenta cerrada. R44 */
export function setTpvReference(
  snap: Snapshot,
  d: { sessionId: string; reference: string },
  ctx: Ctx,
) {
  const s = find(snap.tableSessions, d.sessionId)
  if (!s || s.status !== 'cerrada') fail('No se encuentra la cuenta cerrada')
  const payments = s.payments ?? {
    method: null,
    cashCents: 0,
    cardCents: 0,
    totalCents: s.totalSnapshotCents ?? 0,
    tpvReference: '',
    recordedAt: ctx.now.toISOString(),
    kind: 'declaracion_interna_no_fiscal' as const,
  }
  return audit(
    up(changes(), 'tableSessions', {
      ...s,
      payments: { ...payments, tpvReference: String(d.reference || '').trim() },
    }),
    'Referencia del TPV registrada en cuenta de ' + s.tableName,
  )
}

export const PAY_ES: Record<string, string> = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  mixto: 'Mixto',
}
export function docLabel(s: TableSession): string {
  switch (s.fiscalRequest?.type) {
    case 'completa':
      return 'Factura completa — preparar en TPV'
    case 'simplificada':
      return 'Factura simplificada — preparar en TPV'
    case 'proforma':
      return 'Proforma no fiscal'
    default:
      return '—'
  }
}
