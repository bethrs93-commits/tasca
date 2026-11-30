/**
 * Puente entre el dominio (puro) y SQLite: cargar el `Snapshot` y aplicar `Changes`
 * en una única transacción, con su registro de auditoría.
 */
import { inArray, desc } from 'drizzle-orm'
import type { SQLiteTable } from 'drizzle-orm/sqlite-core'
import type { DB } from './db/client'
import * as t from './db/schema'
import type {
  Changes,
  CollectionKey,
  Snapshot,
  Settings,
  TpvProfiles,
} from '#/domain/types'
import { COLLECTIONS, DEFAULT_SETTINGS } from '#/domain/types'

const TABLES: Record<CollectionKey, SQLiteTable> = {
  products: t.products,
  purchases: t.purchases,
  sharedGroups: t.sharedGroups,
  cycles: t.cycles,
  periods: t.periods,
  decisions: t.decisions,
  recipes: t.recipes,
  events: t.events,
  stockAdjustments: t.stockAdjustments,
  menuItems: t.menuItems,
  tpvImports: t.tpvImports,
  tpvLinks: t.tpvLinks,
  diningTables: t.diningTables,
  reservations: t.reservations,
  webRequests: t.webRequests,
  tableSessions: t.tableSessions,
  expenses: t.expenses,
}

/** Columna de clave primaria de cada colección (tpvLinks usa el código). */
const pk = (key: CollectionKey) =>
  key === 'tpvLinks'
    ? t.tpvLinks.code
    : (TABLES[key] as unknown as { id: typeof t.products.id }).id

export function loadSnapshot(db: DB): Snapshot {
  const out = {} as Snapshot
  for (const key of COLLECTIONS)
    (out as unknown as Record<string, unknown[]>)[key] = db
      .select()
      .from(TABLES[key])
      .all()
  const settingsRows = db.select().from(t.settings).all()
  const get = <T>(k: string, d: T): T =>
    (settingsRows.find((r) => r.key === k)?.value as T) ?? d
  out.settings = {
    ...DEFAULT_SETTINGS,
    ...get<Partial<Settings>>('settings', {}),
  }
  out.tpvProfiles = {
    cierre: {},
    producto: {},
    ...get<Partial<TpvProfiles>>('tpvProfiles', {}),
  }
  return out
}

export function applyChanges(
  db: DB,
  c: Changes,
  userId?: string,
  newId: () => string = () => crypto.randomUUID(),
) {
  const now = new Date().toISOString()
  db.transaction((tx) => {
    for (const key of COLLECTIONS) {
      const ids = c.remove[key]
      if (ids?.length)
        tx.delete(TABLES[key])
          .where(inArray(pk(key), ids))
          .run()
      const rows = c.upsert[key] as Record<string, unknown>[] | undefined
      for (const row of rows ?? []) {
        const { [key === 'tpvLinks' ? 'code' : 'id']: _id, ...rest } = row
        tx.insert(TABLES[key])
          .values(row)
          .onConflictDoUpdate({ target: pk(key), set: rest })
          .run()
      }
    }
    if (c.settings)
      tx.insert(t.settings)
        .values({ key: 'settings', value: c.settings })
        .onConflictDoUpdate({
          target: t.settings.key,
          set: { value: c.settings },
        })
        .run()
    if (c.tpvProfiles)
      tx.insert(t.settings)
        .values({ key: 'tpvProfiles', value: c.tpvProfiles })
        .onConflictDoUpdate({
          target: t.settings.key,
          set: { value: c.tpvProfiles },
        })
        .run()
    for (const a of c.audit)
      tx.insert(t.auditLog)
        .values({
          id: newId(),
          date: now,
          userId: userId ?? null,
          detail: a.detail,
          entity: a.entity ?? null,
          entityId: a.entityId ?? null,
          before: a.before ?? null,
          after: a.after ?? null,
        })
        .run()
  })
}

/** Sustituye todos los datos de trabajo (importación de copia JSON). Usuarios y archivos se conservan. */
export function replaceAll(
  db: DB,
  s: Snapshot,
  audit: Array<{ id: string; date: string; detail: string }>,
  userId?: string,
) {
  db.transaction((tx) => {
    for (const key of COLLECTIONS) tx.delete(TABLES[key]).run()
    for (const key of COLLECTIONS)
      for (const row of s[key] as Record<string, unknown>[])
        tx.insert(TABLES[key]).values(row).run()
    tx.insert(t.settings)
      .values({ key: 'settings', value: s.settings })
      .onConflictDoUpdate({
        target: t.settings.key,
        set: { value: s.settings },
      })
      .run()
    tx.insert(t.settings)
      .values({ key: 'tpvProfiles', value: s.tpvProfiles })
      .onConflictDoUpdate({
        target: t.settings.key,
        set: { value: s.tpvProfiles },
      })
      .run()
    for (const a of audit)
      tx.insert(t.auditLog)
        .values({
          id: a.id || crypto.randomUUID(),
          date: a.date || new Date().toISOString(),
          userId: null,
          detail: '[copia] ' + a.detail,
        })
        .onConflictDoNothing()
        .run()
    tx.insert(t.auditLog)
      .values({
        id: crypto.randomUUID(),
        date: new Date().toISOString(),
        userId: userId ?? null,
        detail: 'Datos importados desde archivo JSON',
      })
      .run()
  })
}

export function recentAudit(db: DB, limit = 200) {
  return db
    .select()
    .from(t.auditLog)
    .orderBy(desc(t.auditLog.date))
    .limit(limit)
    .all()
}

export function allAudit(db: DB) {
  return db
    .select({
      id: t.auditLog.id,
      date: t.auditLog.date,
      detail: t.auditLog.detail,
    })
    .from(t.auditLog)
    .orderBy(t.auditLog.date)
    .all()
}
