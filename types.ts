import type * as s from '#/server/db/schema'

export type Product = typeof s.products.$inferSelect
export type Purchase = typeof s.purchases.$inferSelect
export type SharedGroup = typeof s.sharedGroups.$inferSelect
export type Cycle = typeof s.cycles.$inferSelect
export type Period = typeof s.periods.$inferSelect
export type Decision = typeof s.decisions.$inferSelect
export type Recipe = typeof s.recipes.$inferSelect
export type ActivityEvent = typeof s.events.$inferSelect
export type StockAdjustment = typeof s.stockAdjustments.$inferSelect
export type MenuItem = typeof s.menuItems.$inferSelect
export type TpvImport = typeof s.tpvImports.$inferSelect
export type TpvLink = typeof s.tpvLinks.$inferSelect
export type DiningTable = typeof s.diningTables.$inferSelect
export type Reservation = typeof s.reservations.$inferSelect
export type WebRequest = typeof s.webRequests.$inferSelect
export type TableSession = typeof s.tableSessions.$inferSelect
export type Expense = typeof s.expenses.$inferSelect
export type AuditEntry = typeof s.auditLog.$inferSelect

export type {
  RecipeIngredient,
  TpvTotals,
  TpvItem,
  ReservationStatus,
  WebRequestStatus,
  CatalogEntry,
  SessionLine,
  SessionPayment,
  FiscalRequest,
  ProductUnit,
  PurchaseUnit,
} from '#/server/db/schema'

export interface Settings {
  closedDays: number[] // 0 = domingo
  lunchStart: string
  lunchEnd: string
  dinnerStart: string
  dinnerEnd: string
  onlineMax: number
  duration: number
  retentionMonths: number
  replyMinutes: number // plazo objetivo para responder solicitudes web
  offerMinutes: number // validez de una propuesta enviada a un cliente
  restaurantName: string
}

export type TpvMapping = Partial<Record<string, number>>
export interface TpvProfiles {
  cierre: TpvMapping
  producto: TpvMapping
}

export const DEFAULT_SETTINGS: Settings = {
  closedDays: [1],
  lunchStart: '13:00',
  lunchEnd: '16:00',
  dinnerStart: '20:00',
  dinnerEnd: '23:30',
  onlineMax: 8,
  duration: 90,
  retentionMonths: 12,
  replyMinutes: 10,
  offerMinutes: 120,
  restaurantName: 'TASCA',
}

/** Todos los datos de trabajo del restaurante. Las funciones de dominio son puras sobre esta forma. */
export interface Snapshot {
  products: Product[]
  purchases: Purchase[]
  sharedGroups: SharedGroup[]
  cycles: Cycle[]
  periods: Period[]
  decisions: Decision[]
  recipes: Recipe[]
  events: ActivityEvent[]
  stockAdjustments: StockAdjustment[]
  menuItems: MenuItem[]
  tpvImports: TpvImport[]
  tpvLinks: TpvLink[]
  diningTables: DiningTable[]
  reservations: Reservation[]
  webRequests: WebRequest[]
  tableSessions: TableSession[]
  expenses: Expense[]
  settings: Settings
  tpvProfiles: TpvProfiles
}

export type CollectionKey = Exclude<keyof Snapshot, 'settings' | 'tpvProfiles'>

export const COLLECTIONS: CollectionKey[] = [
  'products',
  'purchases',
  'sharedGroups',
  'cycles',
  'periods',
  'decisions',
  'recipes',
  'events',
  'stockAdjustments',
  'menuItems',
  'tpvImports',
  'tpvLinks',
  'diningTables',
  'reservations',
  'webRequests',
  'tableSessions',
  'expenses',
]

export function emptySnapshot(): Snapshot {
  return {
    products: [],
    purchases: [],
    sharedGroups: [],
    cycles: [],
    periods: [],
    decisions: [],
    recipes: [],
    events: [],
    stockAdjustments: [],
    menuItems: [],
    tpvImports: [],
    tpvLinks: [],
    diningTables: [],
    reservations: [],
    webRequests: [],
    tableSessions: [],
    expenses: [],
    settings: { ...DEFAULT_SETTINGS },
    tpvProfiles: { cierre: {}, producto: {} },
  }
}

/**
 * Resultado de un comando de dominio: filas a insertar/actualizar o borrar y textos de auditoría.
 * El servidor lo aplica en una sola transacción.
 */
export interface Changes {
  upsert: { [K in CollectionKey]?: Snapshot[K] }
  remove: { [K in CollectionKey]?: string[] }
  settings?: Settings
  tpvProfiles?: TpvProfiles
  audit: Array<{
    detail: string
    entity?: string
    entityId?: string
    before?: unknown
    after?: unknown
  }>
}

export function changes(): Changes {
  return { upsert: {}, remove: {}, audit: [] }
}

export function up<TKey extends CollectionKey>(
  c: Changes,
  key: TKey,
  ...rows: Snapshot[TKey]
): Changes {
  const list = (c.upsert[key] ??= [] as unknown as Snapshot[TKey]) as unknown[]
  list.push(...(rows as unknown[]))
  return c
}

export function rm(c: Changes, key: CollectionKey, ...ids: string[]): Changes {
  ;(c.remove[key] ??= []).push(...ids)
  return c
}

export function audit(
  c: Changes,
  detail: string,
  extra: Omit<Changes['audit'][number], 'detail'> = {},
): Changes {
  c.audit.push({ detail, ...extra })
  return c
}

/** Error de regla de negocio: el mensaje se muestra tal cual al usuario. */
export class DomainError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DomainError'
  }
}

export function fail(message: string): never {
  throw new DomainError(message)
}

/** Contexto de ejecución de un comando: reloj, generador de ids y usuario. */
export interface Ctx {
  now: Date
  id: () => string
  userId?: string
}
