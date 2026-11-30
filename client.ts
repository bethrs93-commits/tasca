import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import fs from 'node:fs'
import path from 'node:path'
import * as schema from './schema'

export type DB = BetterSQLite3Database<typeof schema> & {
  $client: Database.Database
}

/** Carpeta de datos: base de datos, adjuntos y copias. Configurable con TASCA_DATA_DIR. */
export const dataDir = () => path.resolve(process.env.TASCA_DATA_DIR ?? 'data')
export const dbPath = () =>
  process.env.TASCA_DB ?? path.join(dataDir(), 'tasca.db')

let instance: DB | null = null

export function openDb(file: string): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true })
  const sqlite = new Database(file)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('synchronous = FULL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('busy_timeout = 5000')
  const db: DB = drizzle(sqlite, { schema })
  migrate(db, {
    migrationsFolder: path.resolve(process.env.TASCA_MIGRATIONS ?? 'drizzle'),
  })
  return db
}

export function getDb(): DB {
  instance ??= openDb(dbPath())
  return instance
}
