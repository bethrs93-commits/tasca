/**
 * Copias JSON compatibles con TASCA v0.8–v0.9.4 (HTML local). Reglas R61–R63.
 *
 * - `importBackup` convierte una copia del prototipo (euros con decimales) al modelo actual
 *   (céntimos y puntos básicos) sin perder registros; si algo no se reconoce, no se importa nada.
 * - `exportBackup` produce un JSON con la misma forma que el prototipo, para poder volver atrás.
 */
import type {
  Snapshot,
  Settings,
  TpvImport,
  TableSession,
  SessionLine,
  CatalogEntry,
  Reservation,
} from './types'
import { DEFAULT_SETTINGS, emptySnapshot } from './types'
import { factor, purchaseBaseCost } from './costs'
import {
  isNonNeg,
  isPosInt,
  norm,
  num,
  safeDate,
  toBp,
  toCents,
  fromBp,
  fromCents,
} from './util'

type Raw = Record<string, any>
const arr = (x: unknown): Raw[] => (Array.isArray(x) ? (x as Raw[]) : [])
const str = (x: unknown, d = '') =>
  x === undefined || x === null ? d : String(x)
const n0 = (x: unknown) => (Number.isFinite(Number(x)) ? Number(x) : 0)
const cents = (euros: unknown) => toCents(n0(euros))
const bp = (pct: unknown) => toBp(n0(pct))

export interface ImportPreview {
  safe: boolean
  summary: string
  warning: string
  snapshot: Snapshot | null
  /** Miniaturas de fotos de cierres incluidas en la copia (data URL) para guardarlas como archivos. */
  photos: Array<{ hash: string; dataUrl: string }>
  audit: Array<{ id: string; date: string; detail: string }>
}

const isV8 = (raw: Raw) =>
  raw &&
  raw.schema === 8 &&
  Array.isArray(raw.products) &&
  Array.isArray(raw.purchases) &&
  Array.isArray(raw.recipes)

export function importBackup(
  raw: unknown,
  today: string,
  newId: () => string,
): ImportPreview {
  if (!raw || typeof raw !== 'object')
    throw new Error('El archivo no contiene registros compatibles')
  return isV8(raw) ? importV8(raw, today) : importLegacy(raw, today, newId)
}

function importV8(raw: Raw, today: string): ImportPreview {
  for (const k of [
    'products',
    'purchases',
    'recipes',
    'groups',
    'events',
    'cycles',
    'periods',
    'decisions',
    'audit',
  ])
    if (raw[k] !== undefined && !Array.isArray(raw[k]))
      throw new Error(
        'El archivo TASCA v0.8 tiene la sección ' + k + ' incorrecta',
      )
  const s = emptySnapshot()
  const photos: ImportPreview['photos'] = []

  s.products = arr(raw.products).map((p) => ({
    id: str(p.id),
    name: str(p.name),
    unit: (['g', 'ml', 'ud'].includes(p.unit) ? p.unit : 'ud') as
      'g' | 'ml' | 'ud',
    merma: n0(p.merma),
    defaultQty: n0(p.defaultQty),
    minQty: n0(p.minQty),
  }))
  s.purchases = arr(raw.purchases).map((p) => ({
    id: str(p.id),
    productId: str(p.productId),
    qty: n0(p.qty),
    unit: p.unit,
    qtyBase: n0(p.qtyBase) || n0(p.qty) * factor(p.unit),
    priceCents: cents(p.price),
    taxBp: bp(p.tax),
    priceMode: p.priceMode === 'excluido' ? 'excluido' : 'incluido',
    supplier: str(p.supplier),
    date: safeDate(p.date, today),
    savedAt: str(p.savedAt, today),
  }))
  s.sharedGroups = arr(raw.groups).map((g) => ({
    id: str(g.id),
    name: str(g.name),
    productId: str(g.productId),
    type: g.type === 'mensual' ? 'mensual' : 'ciclo',
    quantity: n0(g.quantity),
    servings: Math.max(1, Math.round(n0(g.servings))),
    description: str(g.description),
    standardOverride:
      g.standardOverride == null ? null : n0(g.standardOverride),
    standardUsagePerServing:
      g.standardUsagePerServing == null ? null : n0(g.standardUsagePerServing),
  }))
  s.cycles = arr(raw.cycles).map((c) => ({
    id: str(c.id),
    groupId: str(c.groupId),
    startDate: str(c.startDate),
    endDate: c.endDate ?? null,
    quantity: n0(c.quantity),
    totalCost: n0(c.totalCost),
    status: c.status === 'cerrado' ? 'cerrado' : 'abierto',
    servings: c.servings == null ? null : Math.round(n0(c.servings)),
    source: c.source ?? null,
    recordedServings:
      c.recordedServings == null ? null : Math.round(n0(c.recordedServings)),
    savedAt: str(c.savedAt, today),
  }))
  s.periods = arr(raw.periods).map((p) => ({
    id: str(p.id),
    groupId: str(p.groupId),
    month: str(p.month),
    opening: n0(p.opening),
    openingValueCents: cents(p.openingValue),
    ending: n0(p.ending),
    other: n0(p.other),
    purchased: n0(p.purchased),
    purchasedCost: n0(p.purchasedCost),
    consumed: n0(p.consumed),
    servings: Math.max(1, Math.round(n0(p.servings))),
    recordedServings: Math.round(n0(p.recordedServings)),
    totalCost: n0(p.totalCost),
    source: p.source === 'manual' ? 'manual' : 'movimientos',
    savedAt: str(p.savedAt, today),
  }))
  s.decisions = arr(raw.decisions).map((d) => ({
    id: str(d.id),
    sourceId: str(d.sourceId),
    sourceType: d.sourceType === 'periodo' ? 'periodo' : 'ciclo',
    groupId: str(d.groupId),
    groupName: str(d.groupName),
    oldCost: n0(d.oldCost),
    newCost: n0(d.newCost),
    status: d.status === 'rechazado' ? 'rechazado' : 'aprobado',
    date: str(d.date),
  }))
  s.recipes = arr(raw.recipes).map((r) => ({
    id: str(r.id),
    name: str(r.name),
    servings: Math.max(1, Math.round(n0(r.servings) || 1)),
    description: str(r.description),
    ingredients: arr(r.ingredients).map((i) => ({
      id: str(i.id),
      productId: str(i.productId),
      qty: n0(i.qty),
      mode: i.mode === 'neto' ? 'neto' : 'bruto',
    })),
    groupIds: Array.isArray(r.groupIds) ? r.groupIds.map(String) : [],
  }))
  s.events = arr(raw.events).map((e) => ({
    id: str(e.id),
    date: str(e.date),
    kind: e.kind === 'no-venta' ? 'no-venta' : 'venta',
    recipeId: str(e.recipeId),
    recipeName: str(e.recipeName),
    qty: Math.round(n0(e.qty)),
    salePriceCents:
      e.salePrice == null || e.salePrice === '' ? null : cents(e.salePrice),
    snapshotPer: e.snapshotPer == null ? null : n0(e.snapshotPer),
    groupIdsSnapshot: Array.isArray(e.groupIdsSnapshot)
      ? e.groupIdsSnapshot.map(String)
      : [],
    savedAt: str(e.savedAt, today),
  }))
  s.stockAdjustments = arr(raw.stockAdjustments).map((a, i) => ({
    id: str(a.id, 'adj-' + i),
    productId: str(a.productId),
    delta: n0(a.delta),
    reason: str(a.reason),
    date: str(a.date, today),
  }))
  s.menuItems = arr(raw.menu).map((m) => ({
    id: str(m.id),
    name: str(m.name),
    category: str(m.category),
    priceCents: cents(m.price),
    taxBp: bp(m.tax),
    description: str(m.description),
    tpvCode: str(m.tpvCode),
    recipeId: str(m.recipeId),
    active: m.active !== false,
    visibleWeb: !!m.visibleWeb,
    allergens: Array.isArray(m.allergens) ? m.allergens.map(String) : [],
  }))
  s.tpvImports = arr(raw.tpvImports).map((x): TpvImport => {
    const t = x.totals || {}
    if (x.photoThumb && x.photoHash)
      photos.push({ hash: str(x.photoHash), dataUrl: str(x.photoThumb) })
    return {
      id: str(x.id),
      date: str(x.date),
      kind: x.kind === 'producto' ? 'producto' : 'cierre',
      hash: str(x.hash),
      fileName: str(x.fileName),
      photoHash: str(x.photoHash),
      declaredCents: cents(x.declared),
      totals: {
        grossCents: cents(t.gross),
        netCents: cents(t.net),
        taxCents: cents(t.tax),
        cashCents: cents(t.cash),
        cardCents: cents(t.card),
        tickets: Math.round(n0(t.tickets)),
        covers: Math.round(n0(t.covers)),
        differenceCents: cents(t.difference),
      },
      items: arr(x.items).map((i) => ({
        code: str(i.code),
        name: str(i.name),
        qty: Math.round(n0(i.qty)),
        totalCents: cents(i.total),
      })),
      status: ['ok', 'mismatch', 'superseded'].includes(x.status)
        ? x.status
        : 'ok',
      supersedesIds: Array.isArray(x.supersedesIds)
        ? x.supersedesIds.map(String)
        : [],
      reviewedAt: x.reviewedAt ?? null,
      reviewNote: x.reviewNote ?? null,
      savedAt: str(x.savedAt, today),
    }
  })
  s.tpvLinks = arr(raw.tpvLinks).map((l) => ({
    code: str(l.code),
    menuId: str(l.menuId),
  }))
  s.diningTables = arr(raw.tables).map((t, i) => ({
    id: str(t.id),
    name: str(t.name),
    zone: str(t.zone, 'Sala') || 'Sala',
    shape: t.shape === 'round' ? 'round' : 'rect',
    combinable: !!t.combinable,
    x: n0(t.x ?? 16 + i * 118),
    y: n0(t.y ?? 16),
    w: n0(t.w ?? 108) || 108,
    h: n0(t.h ?? 79) || 79,
  }))
  s.reservations = arr(raw.reservations).map((r): Reservation => ({
    id: str(r.id),
    name: str(r.name),
    phone: str(r.phone),
    email: str(r.email),
    party: Math.max(1, Math.round(n0(r.party))),
    date: str(r.date),
    time: str(r.time),
    duration: Math.round(n0(r.duration) || 90),
    source: ['phone', 'walk_in', 'web'].includes(r.source) ? r.source : 'phone',
    status: [
      'booked',
      'confirmed',
      'seated',
      'completed',
      'no_show',
      'cancelled',
    ].includes(r.status)
      ? r.status
      : 'confirmed',
    notes: str(r.notes),
    tableIds: Array.isArray(r.tableIds) ? r.tableIds.map(String) : [],
    requestId: r.requestId ?? null,
    anonymizedAt: r.anonymizedAt ?? null,
    createdAt: str(r.createdAt, today),
    updatedAt: r.updatedAt ?? null,
  }))
  s.webRequests = arr(raw.webRequests).map((w) => ({
    id: str(w.id),
    firstName: str(w.firstName),
    lastName: str(w.lastName),
    phone: str(w.phone),
    email: str(w.email),
    party: Math.max(1, Math.round(n0(w.party))),
    date: str(w.date),
    time: str(w.time),
    notes: str(w.notes),
    status: w.status,
    createdAt: str(w.createdAt, today),
    respondedAt: w.respondedAt ?? null,
    replyMessage: w.replyMessage ?? null,
    offerMessage: w.offerMessage ?? null,
    offerDate: w.offerDate ?? null,
    offerTime: w.offerTime ?? null,
    offerTableIds: Array.isArray(w.offerTableIds)
      ? w.offerTableIds.map(String)
      : null,
    offerExpiresAt: w.offerExpiresAt ?? null,
    token: w.token || null,
    reservationId: w.reservationId ?? null,
    tableIds: Array.isArray(w.tableIds) ? w.tableIds.map(String) : null,
    acceptedAt: w.acceptedAt ?? null,
    history: arr(w.history).map((h) => ({
      at: str(h.at),
      action: str(h.action),
    })),
  }))
  const catalog = (list: Raw[]): CatalogEntry[] =>
    list.map((m) => ({
      id: str(m.id),
      name: str(m.name),
      category: str(m.category, 'Sin categoría'),
      description: str(m.description),
      priceCents: cents(m.price),
      taxBp: bp(m.tax),
      allergens: Array.isArray(m.allergens) ? m.allergens.map(String) : [],
    }))
  s.tableSessions = arr(raw.tableSessions).map((x): TableSession => {
    const lines: SessionLine[] = arr(x.lines).map((l) => ({
      id: str(l.id),
      menuId: str(l.menuId),
      name: str(l.name),
      category: str(l.category, 'Sin categoría'),
      qty: Math.max(1, Math.round(n0(l.qty))),
      giftQty: Math.round(n0(l.giftQty)),
      priceCents: cents(l.price),
      taxBp: bp(l.tax),
      recordedAt: str(l.recordedAt, today),
    }))
    const hasSnapshot = Array.isArray(x.catalogSnapshot)
    const p = x.payments
    return {
      id: str(x.id),
      tableId: str(x.tableId),
      tableName: str(x.tableName),
      tableZone: str(x.tableZone, 'Sala'),
      status: x.status === 'cerrada' ? 'cerrada' : 'abierta',
      date: str(x.date, today),
      covers: Math.max(1, Math.round(n0(x.covers))),
      notes: str(x.notes),
      openedAt: str(x.openedAt, today),
      closedAt: x.closedAt ?? null,
      lines,
      // R45: cuentas anteriores a v0.9.4 sin copia de carta: se conserva lo anotado y se marca.
      catalogSnapshot: hasSnapshot
        ? catalog(x.catalogSnapshot)
        : catalog(arr(raw.menu).filter((m) => m.active !== false)),
      catalogCapturedAt: str(x.catalogCapturedAt, today),
      catalogLegacy: !hasSnapshot || !!x.catalogLegacy,
      coversHistory: arr(x.coversHistory).map((h) => ({
        at: str(h.at),
        before: h.before,
        covers: n0(h.covers),
      })),
      payments: p
        ? {
            method: p.method ?? null,
            cashCents: cents(p.cash),
            cardCents: cents(p.card),
            totalCents: cents(p.total),
            tpvReference: str(p.tpvReference),
            recordedAt: str(p.recordedAt, today),
            kind: 'declaracion_interna_no_fiscal',
          }
        : null,
      fiscalRequest: x.fiscalRequest ?? null,
      totalSnapshotCents:
        x.totalSnapshot == null ? null : cents(x.totalSnapshot),
    }
  })
  s.expenses = arr(raw.expenseRecords).map((e) => ({
    id: str(e.id),
    date: str(e.date),
    supplier: str(e.supplier),
    category: str(e.category, 'otros'),
    baseCents: cents(e.base),
    taxCents: cents(e.tax),
    dueDate: str(e.dueDate),
    invoice: str(e.invoice),
    docName: str(e.docName),
    docHash: str(e.docHash),
    paid: !!e.paid,
    paidAt: e.paidAt ?? null,
  }))
  s.settings = mergeSettings(raw.settings, raw.webRequestSettings)
  s.tpvProfiles = {
    cierre: raw.tpvProfiles?.cierre ?? {},
    producto: raw.tpvProfiles?.producto ?? {},
  }

  const audit = arr(raw.audit).map((a) => ({
    id: str(a.id),
    date: str(a.date),
    detail: str(a.detail),
  }))
  return {
    safe: true,
    summary: `${s.products.length} productos, ${s.purchases.length} compras, ${s.recipes.length} recetas, ${s.sharedGroups.length} gastos compartidos, ${s.events.length} movimientos, ${s.menuItems.length} platos, ${s.diningTables.length} mesas, ${s.reservations.length} reservas, ${s.tableSessions.length} cuentas de mesa, ${s.tpvImports.length} importaciones TPV, ${s.expenses.length} gastos.`,
    warning: 'Copia de TASCA v0.8–v0.9.4: se conservarán todos los registros.',
    snapshot: s,
    photos,
    audit,
  }
}

function mergeSettings(raw: Raw | undefined, web: Raw | undefined): Settings {
  const s = { ...DEFAULT_SETTINGS, ...(raw || {}) }
  if (web?.replyMinutes) s.replyMinutes = n0(web.replyMinutes)
  if (web?.offerMinutes) s.offerMinutes = n0(web.offerMinutes)
  s.closedDays = Array.isArray(s.closedDays)
    ? s.closedDays.map(Number)
    : DEFAULT_SETTINGS.closedDays
  return s
}

/** Copias de versiones anteriores (v0.7): conversión conservadora; si hay dudas, no se importa. R62 */
function importLegacy(
  raw: Raw,
  today: string,
  newId: () => string,
): ImportPreview {
  const root =
    raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
      ? raw.data
      : raw.state && typeof raw.state === 'object'
        ? raw.state
        : raw
  const get = (o: Raw, keys: string[], d: unknown = undefined) => {
    for (const k of keys)
      if (o && Object.hasOwn(o, k) && o[k] !== undefined && o[k] !== null)
        return o[k]
    return d
  }
  const list = (keys: string[]) => arr(get(root, keys, []))
  const oldProducts = list(['products', 'productos', 'catalog', 'catalogo'])
  const oldPurchases = list([
    'purchases',
    'compras',
    'buyHistory',
    'historialCompras',
  ])
  const oldRecipes = list(['recipes', 'recetas', 'dishes', 'platos'])
  const oldGroups = list([
    'sharedExpenses',
    'sharedConsumables',
    'consumables',
    'consumibles',
    'shared',
    'gastosCompartidos',
  ])
  if (!oldProducts.length && !oldPurchases.length && !oldRecipes.length)
    throw new Error(
      'No se han reconocido los registros de productos, compras o recetas de esta copia. No se importará nada.',
    )
  const s = emptySnapshot()
  const errors: string[] = []
  const productsMap = new Map<string, string>(),
    groupsMap = new Map<string, string>()
  const readId = (x: Raw, i: number) =>
    String(get(x, ['id', 'productId', '_id', 'uuid'], i))

  oldProducts.forEach((x, i) => {
    const name = get(x, ['name', 'nombre', 'title', 'producto'], null)
    let unit = String(
      get(x, ['unit', 'unidad', 'baseUnit', 'unidadBase'], 'g'),
    ).toLowerCase()
    unit = ['kg', 'gr', 'gramos', 'gramo'].includes(unit)
      ? 'g'
      : ['l', 'litro', 'litros', 'mililitros'].includes(unit)
        ? 'ml'
        : ['unidad', 'unidades', 'u', 'lata', 'latas'].includes(unit)
          ? 'ud'
          : unit
    if (!name || !['g', 'ml', 'ud'].includes(unit))
      return errors.push(`Producto ${i + 1} sin nombre o unidad reconocible`)
    let merma = num(get(x, ['merma', 'waste', 'wastePct'], 0)),
      defaultQty = num(
        get(
          x,
          ['defaultQty', 'estimatePerServing', 'estimacion', 'estimate'],
          0,
        ),
      )
    if (!isNonNeg(merma) || merma >= 100) merma = 0
    if (!isNonNeg(defaultQty)) defaultQty = 0
    const p = {
      id: newId(),
      name: String(name),
      unit: unit as 'g' | 'ml' | 'ud',
      merma,
      defaultQty,
      minQty: 0,
    }
    s.products.push(p)
    productsMap.set(readId(x, i), p.id)
    productsMap.set(norm(p.name), p.id)
  })
  const pidOf = (x: Raw) => {
    const r = get(
      x,
      [
        'productId',
        'productoId',
        'product_id',
        'ingredientId',
        'producto',
        'product',
      ],
      null,
    )
    return productsMap.get(String(r)) || productsMap.get(norm(r)) || null
  }
  oldPurchases.forEach((x, i) => {
    const pid = pidOf(x)
    if (!pid) return errors.push(`Compra ${i + 1} sin producto reconocible`)
    const p = s.products.find((y) => y.id === pid)!
    const qty = num(get(x, ['qty', 'quantity', 'cantidad', 'amount'], NaN))
    let u = String(get(x, ['unit', 'unidad'], p.unit))
    const price = num(get(x, ['price', 'precio', 'total', 'totalPrice'], NaN))
    const tax = num(get(x, ['tax', 'igic'], 0))
    if (!isNonNeg(qty) || qty <= 0 || !isNonNeg(price))
      return errors.push(`Compra ${i + 1} sin cantidad o precio claros`)
    u =
      (
        {
          litros: 'L',
          gramos: 'g',
          kilogramos: 'kg',
          unidades: 'ud',
        } as Record<string, string>
      )[u] ?? u
    const allowed =
      p.unit === 'g' ? ['g', 'kg'] : p.unit === 'ml' ? ['ml', 'L'] : ['ud']
    if (!allowed.includes(u))
      return errors.push(`Compra ${i + 1} con unidad incompatible ${u}`)
    const mode = String(
      get(
        x,
        ['priceMode', 'taxMode'],
        get(x, ['taxIncluded'], true) ? 'incluido' : 'excluido',
      ),
    )
    s.purchases.push({
      id: newId(),
      productId: pid,
      qty,
      unit: u as 'g',
      qtyBase: qty * factor(u as 'g'),
      priceCents: toCents(price),
      taxBp: toBp(isNonNeg(tax) ? tax : 0),
      priceMode: ['excluido', 'sin', 'net'].includes(mode)
        ? 'excluido'
        : 'incluido',
      supplier: String(get(x, ['supplier', 'proveedor'], '') || ''),
      date: safeDate(String(get(x, ['date', 'fecha'], today)), today),
      savedAt: today,
    })
  })
  oldGroups.forEach((x, i) => {
    const pid = pidOf(x)
    if (!pid)
      return errors.push(`Consumible antiguo ${i + 1} sin producto asociado`)
    let quantity = num(
      get(
        x,
        [
          'quantity',
          'qty',
          'carga',
          'initial',
          'initialQty',
          'initialQuantity',
        ],
        NaN,
      ),
    )
    const servings = num(
      get(x, ['servings', 'raciones', 'yield', 'rations'], NaN),
    )
    const add = num(get(x, ['extra', 'reposiciones', 'refill', 'topUps'], 0))
    if (isNonNeg(add) && add > 0 && isNonNeg(quantity)) quantity += add
    const name = String(get(x, ['name', 'nombre'], `Gasto migrado ${i + 1}`))
    if (!isNonNeg(quantity) || quantity <= 0 || !isPosInt(servings))
      return errors.push(
        `Consumible ${name} sin carga o raciones identificables`,
      )
    const g = {
      id: newId(),
      name,
      productId: pid,
      type: 'ciclo' as const,
      quantity,
      servings,
      description:
        'Migrado del módulo anterior. Revisar importe y rendimiento.',
      standardOverride: null,
      standardUsagePerServing: null,
    }
    s.sharedGroups.push(g)
    groupsMap.set(String(get(x, ['id', '_id'], i)), g.id)
  })
  oldRecipes.forEach((x, i) => {
    const name = String(get(x, ['name', 'nombre', 'title'], ''))
    const servings = num(get(x, ['servings', 'raciones', 'portions'], 1))
    if (!name || !isPosInt(servings))
      return errors.push(`Receta ${i + 1} sin nombre o raciones válidos`)
    const r = {
      id: newId(),
      name,
      description: String(
        get(x, ['description', 'descripcion', 'detalle'], ''),
      ),
      servings,
      ingredients: [] as Snapshot['recipes'][number]['ingredients'],
      groupIds: [] as string[],
    }
    arr(get(x, ['ingredients', 'ingredientes', 'items', 'lines'], [])).forEach(
      (it, j) => {
        const pid = pidOf(it)
        const qty = num(
          get(it, ['qty', 'cantidad', 'quantity', 'amount', 'gramos'], NaN),
        )
        if (!pid || !Number.isFinite(qty) || qty <= 0)
          return errors.push(`Ingrediente ${j + 1} de ${name} no reconocido`)
        r.ingredients.push({
          id: newId(),
          productId: pid,
          qty,
          mode:
            get(it, ['mode', 'modo', 'weightMode'], 'bruto') === 'neto'
              ? 'neto'
              : 'bruto',
        })
      },
    )
    const groupRaw = get(
      x,
      ['groupIds', 'sharedIds', 'consumables', 'consumibles'],
      [],
    )
    if (Array.isArray(groupRaw))
      for (const a of groupRaw) {
        const gid = groupsMap.get(
          String(typeof a === 'object' && a ? (a as Raw).id : a),
        )
        if (gid) r.groupIds.push(gid)
        else errors.push('Vínculo antiguo de gasto no reconocido en ' + name)
      }
    s.recipes.push(r)
  })
  const safe =
    errors.length === 0 &&
    s.products.length + s.purchases.length + s.recipes.length > 0
  return {
    safe,
    summary: `Reconocidos: ${s.products.length}/${oldProducts.length} productos, ${s.purchases.length}/${oldPurchases.length} compras, ${s.recipes.length}/${oldRecipes.length} recetas, ${s.sharedGroups.length}/${oldGroups.length} gastos.`,
    warning: safe
      ? 'Conversión preliminar. Comprueba costes y mermas antes de trabajar con datos importados.'
      : `Importación bloqueada para evitar perder datos. Problemas detectados: ${errors.slice(0, 6).join('; ')}${errors.length > 6 ? ' …' : ''}.`,
    snapshot: safe ? s : null,
    photos: [],
    audit: [],
  }
}

/** Exporta con la forma del prototipo v0.9.4 (euros), para poder abrirla en el HTML si hiciera falta. R63 */
export function exportBackup(
  s: Snapshot,
  audit: Array<{ id: string; date: string; detail: string }>,
) {
  const e = fromCents
  return {
    schema: 8,
    app: 'TASCA (TanStack Start)',
    exportedAt: new Date().toISOString(),
    products: s.products,
    purchases: s.purchases.map((p) => ({
      ...p,
      price: e(p.priceCents),
      tax: fromBp(p.taxBp),
      baseCost: purchaseBaseCost(p),
    })),
    groups: s.sharedGroups,
    cycles: s.cycles,
    periods: s.periods.map((p) => ({
      ...p,
      openingValue: e(p.openingValueCents),
    })),
    decisions: s.decisions,
    recipes: s.recipes,
    events: s.events.map((x) => ({
      ...x,
      salePrice: x.salePriceCents == null ? null : e(x.salePriceCents),
    })),
    stockAdjustments: s.stockAdjustments,
    menu: s.menuItems.map((m) => ({
      ...m,
      price: e(m.priceCents),
      tax: fromBp(m.taxBp),
    })),
    tpvImports: s.tpvImports.map((x) => ({
      ...x,
      declared: e(x.declaredCents),
      totals: {
        gross: e(x.totals.grossCents),
        net: e(x.totals.netCents),
        tax: e(x.totals.taxCents),
        cash: e(x.totals.cashCents),
        card: e(x.totals.cardCents),
        tickets: x.totals.tickets,
        covers: x.totals.covers,
        difference: e(x.totals.differenceCents),
      },
      items: x.items.map((i) => ({
        code: i.code,
        name: i.name,
        qty: i.qty,
        total: e(i.totalCents),
      })),
    })),
    tpvLinks: s.tpvLinks,
    tpvProfiles: s.tpvProfiles,
    tables: s.diningTables,
    reservations: s.reservations,
    webRequests: s.webRequests,
    webRequestSettings: {
      replyMinutes: s.settings.replyMinutes,
      offerMinutes: s.settings.offerMinutes,
    },
    tableSessions: s.tableSessions.map((x) => ({
      ...x,
      lines: x.lines.map((l) => ({
        ...l,
        price: e(l.priceCents),
        tax: fromBp(l.taxBp),
      })),
      catalogSnapshot: x.catalogSnapshot.map((m) => ({
        ...m,
        price: e(m.priceCents),
        tax: fromBp(m.taxBp),
      })),
      payments: x.payments
        ? {
            ...x.payments,
            cash: e(x.payments.cashCents),
            card: e(x.payments.cardCents),
            total: e(x.payments.totalCents),
          }
        : null,
      totalSnapshot:
        x.totalSnapshotCents == null ? null : e(x.totalSnapshotCents),
    })),
    expenseRecords: s.expenses.map((x) => ({
      ...x,
      base: e(x.baseCents),
      tax: e(x.taxCents),
    })),
    settings: s.settings,
    audit,
  }
}
