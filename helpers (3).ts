import type { Changes, CollectionKey, Ctx, Snapshot } from '#/domain/types'
import { COLLECTIONS, emptySnapshot } from '#/domain/types'

let seq = 0
export const testCtx = (iso = '2026-12-05T12:00:00Z'): Ctx => ({
  now: new Date(iso),
  id: () => `id${++seq}`,
})

/** Aplica Changes sobre un Snapshot en memoria (igual que repo.applyChanges, sin SQLite). */
export function apply(s: Snapshot, c: Changes): Snapshot {
  const next: Snapshot = { ...s }
  for (const key of COLLECTIONS) {
    const pk = key === 'tpvLinks' ? 'code' : 'id'
    let list = [...(s[key] as unknown as Record<string, unknown>[])]
    const removed = c.remove[key] ?? []
    list = list.filter((r) => !removed.includes(r[pk] as string))
    for (const row of (c.upsert[key] ?? []) as unknown as Record<
      string,
      unknown
    >[]) {
      const i = list.findIndex((r) => r[pk] === row[pk])
      if (i >= 0) list[i] = row
      else list.push(row)
    }
    ;(next as unknown as Record<CollectionKey, unknown>)[key] = list
  }
  if (c.settings) next.settings = c.settings
  if (c.tpvProfiles) next.tpvProfiles = c.tpvProfiles
  return next
}

/** Ejecuta varios comandos encadenados. */
export function run(
  s: Snapshot,
  ...steps: Array<(s: Snapshot) => Changes>
): Snapshot {
  return steps.reduce((acc, step) => apply(acc, step(acc)), s)
}

export function base(): Snapshot {
  return emptySnapshot()
}
