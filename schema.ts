/**
 * Esquema SQLite de TASCA (Drizzle).
 *
 * Convenciones (ver docs/SPEC.md §3):
 * - Importes de dinero real (precios, compras, ventas, gastos, cobros): céntimos enteros (`*Cents`).
 * - Tipos impositivos (IGIC): puntos básicos (`*Bp`, 700 = 7 %).
 * - Costes estimados de escandallo (coste por ración, coste de un ciclo): REAL en euros,
 *   porque son estimaciones con 4 decimales, nunca movimientos de dinero.
 * - Cantidades de producto en su unidad base (g, ml, ud).
 * - Fechas de negocio `YYYY-MM-DD` (Atlantic/Canary); marcas de tiempo ISO-8601 UTC.
 */
import {
  integer,
  real,
  sqliteTable,
  text,
  index,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

const json = <T>(name: string) => text(name, { mode: 'json' }).$type<T>()

export type ProductUnit = 'g' | 'ml' | 'ud'
export type PurchaseUnit = 'g' | 'kg' | 'ml' | 'L' | 'ud'

// ───────────────────────────── Identidad ─────────────────────────────
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').$type<'admin' | 'staff'>().notNull().default('staff'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
})

export const authSessions = sqliteTable('auth_sessions', {
  id: text('id').primaryKey(), // sha-256 del token de sesión
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
})

// ───────────────────────────── Costes ─────────────────────────────
export const products = sqliteTable('products', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  unit: text('unit').$type<ProductUnit>().notNull(),
  merma: real('merma').notNull().default(0), // % de merma
  defaultQty: real('default_qty').notNull().default(0), // estimación por ración
  minQty: real('min_qty').notNull().default(0), // aviso de stock bajo
})

export const purchases = sqliteTable(
  'purchases',
  {
    id: text('id').primaryKey(),
    productId: text('product_id').notNull(),
    qty: real('qty').notNull(),
    unit: text('unit').$type<PurchaseUnit>().notNull(),
    qtyBase: real('qty_base').notNull(),
    priceCents: integer('price_cents').notNull(), // importe total registrado
    taxBp: integer('tax_bp').notNull().default(0),
    priceMode: text('price_mode').$type<'incluido' | 'excluido'>().notNull(),
    supplier: text('supplier').notNull().default(''),
    date: text('date').notNull(),
    savedAt: text('saved_at').notNull(),
  },
  (t) => [index('purchases_product_idx').on(t.productId)],
)

export const sharedGroups = sqliteTable('shared_groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  productId: text('product_id').notNull(),
  type: text('type').$type<'ciclo' | 'mensual'>().notNull(),
  quantity: real('quantity').notNull(),
  servings: integer('servings').notNull(),
  description: text('description').notNull().default(''),
  standardOverride: real('standard_override'),
  standardUsagePerServing: real('standard_usage_per_serving'),
})

export const cycles = sqliteTable('cycles', {
  id: text('id').primaryKey(),
  groupId: text('group_id').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date'),
  quantity: real('quantity').notNull(),
  totalCost: real('total_cost').notNull(),
  status: text('status').$type<'abierto' | 'cerrado'>().notNull(),
  servings: integer('servings'),
  source: text('source').$type<'manual' | 'movimientos'>(),
  recordedServings: integer('recorded_servings'),
  savedAt: text('saved_at').notNull(),
})

export const periods = sqliteTable('periods', {
  id: text('id').primaryKey(),
  groupId: text('group_id').notNull(),
  month: text('month').notNull(),
  opening: real('opening').notNull(),
  openingValueCents: integer('opening_value_cents').notNull(),
  ending: real('ending').notNull(),
  other: real('other').notNull(),
  purchased: real('purchased').notNull(),
  purchasedCost: real('purchased_cost').notNull(),
  consumed: real('consumed').notNull(),
  servings: integer('servings').notNull(),
  recordedServings: integer('recorded_servings').notNull(),
  totalCost: real('total_cost').notNull(),
  source: text('source').$type<'manual' | 'movimientos'>().notNull(),
  savedAt: text('saved_at').notNull(),
})

export const decisions = sqliteTable('decisions', {
  id: text('id').primaryKey(),
  sourceId: text('source_id').notNull(),
  sourceType: text('source_type').$type<'ciclo' | 'periodo'>().notNull(),
  groupId: text('group_id').notNull(),
  groupName: text('group_name').notNull(),
  oldCost: real('old_cost').notNull(),
  newCost: real('new_cost').notNull(),
  status: text('status').$type<'aprobado' | 'rechazado'>().notNull(),
  date: text('date').notNull(),
})

export interface RecipeIngredient {
  id: string
  productId: string
  qty: number
  mode: 'bruto' | 'neto'
}

export const recipes = sqliteTable('recipes', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  servings: integer('servings').notNull(),
  description: text('description').notNull().default(''),
  ingredients: json<RecipeIngredient[]>('ingredients').notNull(),
  groupIds: json<string[]>('group_ids').notNull(),
})

export const events = sqliteTable('events', {
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  kind: text('kind').$type<'venta' | 'no-venta'>().notNull(),
  recipeId: text('recipe_id').notNull(),
  recipeName: text('recipe_name').notNull(),
  qty: integer('qty').notNull(),
  salePriceCents: integer('sale_price_cents'),
  snapshotPer: real('snapshot_per'),
  groupIdsSnapshot: json<string[]>('group_ids_snapshot').notNull(),
  savedAt: text('saved_at').notNull(),
})

export const stockAdjustments = sqliteTable('stock_adjustments', {
  id: text('id').primaryKey(),
  productId: text('product_id').notNull(),
  delta: real('delta').notNull(),
  reason: text('reason').notNull().default(''),
  date: text('date').notNull(),
})

// ───────────────────────────── Carta ─────────────────────────────
export const menuItems = sqliteTable('menu_items', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  category: text('category').notNull().default(''),
  priceCents: integer('price_cents').notNull(),
  taxBp: integer('tax_bp').notNull().default(0),
  description: text('description').notNull().default(''),
  tpvCode: text('tpv_code').notNull().default(''),
  recipeId: text('recipe_id').notNull().default(''),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  visibleWeb: integer('visible_web', { mode: 'boolean' })
    .notNull()
    .default(true),
  allergens: json<string[]>('allergens').notNull(),
})

// ───────────────────────────── TPV (importaciones) ─────────────────────────────
export interface TpvTotals {
  grossCents: number
  netCents: number
  taxCents: number
  cashCents: number
  cardCents: number
  tickets: number
  covers: number
  differenceCents: number
}
export interface TpvItem {
  code: string
  name: string
  qty: number
  totalCents: number
}

export const tpvImports = sqliteTable(
  'tpv_imports',
  {
    id: text('id').primaryKey(),
    date: text('date').notNull(),
    kind: text('kind').$type<'cierre' | 'producto'>().notNull(),
    hash: text('hash').notNull(),
    fileName: text('file_name').notNull(),
    photoHash: text('photo_hash').notNull().default(''),
    declaredCents: integer('declared_cents').notNull().default(0),
    totals: json<TpvTotals>('totals').notNull(),
    items: json<TpvItem[]>('items').notNull(),
    status: text('status').$type<'ok' | 'mismatch' | 'superseded'>().notNull(),
    supersedesIds: json<string[]>('supersedes_ids').notNull(),
    reviewedAt: text('reviewed_at'),
    reviewNote: text('review_note'),
    savedAt: text('saved_at').notNull(),
  },
  (t) => [uniqueIndex('tpv_imports_hash_idx').on(t.hash)],
)

export const tpvLinks = sqliteTable('tpv_links', {
  code: text('code').primaryKey(),
  menuId: text('menu_id').notNull(),
})

// ───────────────────────────── Sala y reservas ─────────────────────────────
export const diningTables = sqliteTable('dining_tables', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  zone: text('zone').notNull().default('Sala'),
  shape: text('shape').$type<'rect' | 'round'>().notNull().default('rect'),
  combinable: integer('combinable', { mode: 'boolean' })
    .notNull()
    .default(true),
  x: real('x').notNull().default(16),
  y: real('y').notNull().default(16),
  w: real('w').notNull().default(108),
  h: real('h').notNull().default(79),
})

export type ReservationStatus =
  'booked' | 'confirmed' | 'seated' | 'completed' | 'no_show' | 'cancelled'

export const reservations = sqliteTable(
  'reservations',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    phone: text('phone').notNull().default(''),
    email: text('email').notNull().default(''),
    party: integer('party').notNull(),
    date: text('date').notNull(),
    time: text('time').notNull(),
    duration: integer('duration').notNull(),
    source: text('source').$type<'phone' | 'walk_in' | 'web'>().notNull(),
    status: text('status').$type<ReservationStatus>().notNull(),
    notes: text('notes').notNull().default(''),
    tableIds: json<string[]>('table_ids').notNull(),
    requestId: text('request_id'),
    anonymizedAt: text('anonymized_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at'),
  },
  (t) => [index('reservations_date_idx').on(t.date)],
)

export interface WebHistory {
  at: string
  action: string
}
export type WebRequestStatus =
  | 'pendiente'
  | 'aceptada'
  | 'rechazada'
  | 'propuesta_enviada'
  | 'confirmada'
  | 'no_aceptada'
  | 'caducada'

export const webRequests = sqliteTable('web_requests', {
  id: text('id').primaryKey(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  party: integer('party').notNull(),
  date: text('date').notNull(),
  time: text('time').notNull(),
  notes: text('notes').notNull().default(''),
  status: text('status').$type<WebRequestStatus>().notNull(),
  createdAt: text('created_at').notNull(),
  respondedAt: text('responded_at'),
  replyMessage: text('reply_message'),
  offerMessage: text('offer_message'),
  offerDate: text('offer_date'),
  offerTime: text('offer_time'),
  offerTableIds: json<string[]>('offer_table_ids'),
  offerExpiresAt: text('offer_expires_at'),
  token: text('token'),
  reservationId: text('reservation_id'),
  tableIds: json<string[]>('table_ids'),
  acceptedAt: text('accepted_at'),
  history: json<WebHistory[]>('history').notNull(),
})

// ───────────────────────────── Ventas en mesa ─────────────────────────────
export interface CatalogEntry {
  id: string
  name: string
  category: string
  description: string
  priceCents: number
  taxBp: number
  allergens: string[]
}
export interface SessionLine {
  id: string
  menuId: string
  name: string
  category: string
  qty: number
  giftQty: number
  priceCents: number
  taxBp: number
  recordedAt: string
}
export interface CoversChange {
  at: string
  before?: number
  covers: number
}
export interface SessionPayment {
  method: 'efectivo' | 'tarjeta' | 'mixto' | null
  cashCents: number
  cardCents: number
  totalCents: number
  tpvReference: string
  recordedAt: string
  kind: 'declaracion_interna_no_fiscal'
}
export interface FiscalRequest {
  type: 'proforma' | 'simplificada' | 'completa'
  status: 'proforma_no_fiscal' | 'pendiente_emision_tpv'
  customerName: string
  customerTaxId: string
  customerAddress: string
  customerEmail: string
  createdAt: string
}

export const tableSessions = sqliteTable(
  'table_sessions',
  {
    id: text('id').primaryKey(),
    tableId: text('table_id').notNull(),
    tableName: text('table_name').notNull(),
    tableZone: text('table_zone').notNull(),
    status: text('status').$type<'abierta' | 'cerrada'>().notNull(),
    date: text('date').notNull(),
    covers: integer('covers').notNull(),
    notes: text('notes').notNull().default(''),
    openedAt: text('opened_at').notNull(),
    closedAt: text('closed_at'),
    lines: json<SessionLine[]>('lines').notNull(),
    catalogSnapshot: json<CatalogEntry[]>('catalog_snapshot').notNull(),
    catalogCapturedAt: text('catalog_captured_at').notNull(),
    catalogLegacy: integer('catalog_legacy', { mode: 'boolean' })
      .notNull()
      .default(false),
    coversHistory: json<CoversChange[]>('covers_history').notNull(),
    payments: json<SessionPayment>('payments'),
    fiscalRequest: json<FiscalRequest>('fiscal_request'),
    totalSnapshotCents: integer('total_snapshot_cents'),
  },
  (t) => [index('table_sessions_table_idx').on(t.tableId, t.status)],
)

// ───────────────────────────── Gastos ─────────────────────────────
export const expenses = sqliteTable('expenses', {
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  supplier: text('supplier').notNull(),
  category: text('category').notNull(),
  baseCents: integer('base_cents').notNull(),
  taxCents: integer('tax_cents').notNull(),
  dueDate: text('due_date').notNull().default(''),
  invoice: text('invoice').notNull().default(''),
  docName: text('doc_name').notNull().default(''),
  docHash: text('doc_hash').notNull().default(''),
  paid: integer('paid', { mode: 'boolean' }).notNull().default(false),
  paidAt: text('paid_at'),
})

// ───────────────────────────── Transversal ─────────────────────────────
export const files = sqliteTable('files', {
  sha256: text('sha256').primaryKey(),
  path: text('path').notNull(),
  thumbPath: text('thumb_path'),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  originalName: text('original_name').notNull(),
  uploadedAt: text('uploaded_at').notNull(),
})

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: json<unknown>('value').notNull(),
})

export const auditLog = sqliteTable('audit_log', {
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  userId: text('user_id'),
  detail: text('detail').notNull(),
  entity: text('entity'),
  entityId: text('entity_id'),
  before: json<unknown>('before'),
  after: json<unknown>('after'),
})
