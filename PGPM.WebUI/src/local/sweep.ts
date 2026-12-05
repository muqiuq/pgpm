import { removeTree, syncScope } from './apply'
import type { PgpmDb } from './db'
import { childrenOf, tables } from './tables'

/**
 * The device's sweep of deleted rows (docs/35 §6.2, P58). A tombstone keeps what was known of a row under its deleted
 * flag (apply.ts), and nothing removed it: not the server's pruning, not an admin's purge (only devices behind the
 * horizon reset). Once a day the leader removes the rows deleted longer than {@link TOMBSTONE_DAYS} ago, with what hangs
 * below them (`removeTree`: children, drafts, bytes) – unless the row or a row below it has an unsent change or a
 * conflict. Safe: a restore re-stamps the rows, and the pull delivers a live row whole whether the device had it or not;
 * a first sync never delivers tombstones of rows a device never had – so the device ends as a fresh one would.
 */
export const TOMBSTONE_DAYS = 30

const DAY = 24 * 60 * 60 * 1000

/** Removes the old tombstones, at most once a day (`force`: now). Answers how many rows were removed (roots). */
export async function sweepTombstones(db: PgpmDb, options: { now?: number; force?: boolean } = {}): Promise<number> {
  const now = options.now ?? Date.now()
  if (!options.force && now - (await db.getMeta<number>('tombstonesSweptAt', 0)) < DAY) return 0
  const cutoff = new Date(now - TOMBSTONE_DAYS * DAY).toISOString()
  let removed = 0
  for (const table of tables) {
    removed += await db.transaction('rw', syncScope(db), async () => {
      const old = (await db
        .synced(table.name)
        .filter((r) => r.deleted === true && typeof r.updatedAt === 'string' && r.updatedAt < cutoff)
        .primaryKeys()) as string[]
      let count = 0
      for (const id of old) {
        // A parent removed before took it along.
        if (!(await db.synced(table.name).get(id))) continue
        if (await pendingBelow(db, table.name, id)) continue
        await removeTree(db, table.name, id)
        count++
      }
      return count
    })
  }
  await db.setMeta('tombstonesSweptAt', now)
  return removed
}

/** Whether the row or one below it has an outbox entry or a conflict: then it stays. */
async function pendingBelow(db: PgpmDb, table: string, id: string): Promise<boolean> {
  if ((await db.outbox.where('[table+id]').equals([table, id]).count()) > 0) return true
  if ((await db.conflicts.where('[table+rowId]').equals([table, id]).count()) > 0) return true
  for (const child of childrenOf(table)) {
    const ids = (await db.synced(child.table).where(child.key).equals(id).primaryKeys()) as string[]
    for (const childId of ids) if (await pendingBelow(db, child.table, childId)) return true
  }
  return false
}
