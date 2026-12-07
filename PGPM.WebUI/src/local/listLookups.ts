import type { PgpmDb, StoredRow } from './db'
import type { ItemLinkRow, ItemRow, ItemType } from './rows'

/**
 * The rows an item list needs besides its items (docs/35 §4, P56), read **by index** for the items of one type: a
 * `liveQuery` over these observes only the items of the type and the keys read, so a change of another type's rows –
 * a ticked task, an idea's report – doesn't wake the list of projects. A whole-table read observed the whole table.
 *
 * One `equals` per item, in parallel (a `getAll` of a key range each): Dexie's `anyOf` walks a cursor row by row and
 * was 20 times slower than reading the whole table (docs/07 §2.4). Above {@link BY_INDEX_MAX} items the table is read
 * whole and filtered: so many requests cost more than they save, and most changes concern such a list anyway.
 */
export const BY_INDEX_MAX = 2000

/** The ids of the items of a type on this device (keys only, by the `type` index), deleted ones too. */
export async function idsOfType(db: PgpmDb, type: ItemType): Promise<string[]> {
  return (await db.synced('items').where('type').equals(type).primaryKeys()) as string[]
}

/** The rows of `table` whose `key` is one of `ids`, deleted ones too (doc 32 §2.3: the shown items' children, by index). */
export const rowsOfIds = (db: PgpmDb, table: string, key: string, ids: readonly string[]) => rowsOf(db, table, key, ids)

/** The rows of `table` whose `key` is one of `ids`, deleted ones too. */
async function rowsOf(db: PgpmDb, table: string, key: string, ids: readonly string[]): Promise<StoredRow[]> {
  if (!ids.length) return []
  const store = db.synced(table)
  if (ids.length > BY_INDEX_MAX) {
    const wanted = new Set(ids)
    return (await store.toArray()).filter((r) => wanted.has(r[key] as string))
  }
  return (await Promise.all(ids.map((id) => store.where(key).equals(id).toArray()))).flat()
}

/** The live rows of `table` whose `key` names an item of `type`. */
export async function rowsOfType<T>(db: PgpmDb, type: ItemType, table: string, key = 'itemId'): Promise<T[]> {
  const rows = await rowsOf(db, table, key, await idsOfType(db, type))
  return rows.filter((r) => !r.deleted) as unknown as T[]
}

export interface TypeLinks {
  /** The live links from or to an item of the type, each once. */
  links: ItemLinkRow[]
  /** The types of the items at both ends, by id: the list's own items and the live items at the other ends. */
  types: Map<string, ItemType>
}

/**
 * The links of the items of a type, both directions, and the types of the items at their other ends – read for those
 * items only (`bulkGet`), not every item on the device.
 */
export async function linksOfType(db: PgpmDb, type: ItemType): Promise<TypeLinks> {
  const ids = await idsOfType(db, type)
  const types = new Map<string, ItemType>()
  if (!ids.length) return { links: [], types }
  const [outgoing, incoming] = await Promise.all([
    rowsOf(db, 'item_links', 'fromItemId', ids),
    rowsOf(db, 'item_links', 'toItemId', ids),
  ])
  const byId = new Map<string, ItemLinkRow>()
  for (const row of [...outgoing, ...incoming] as unknown as ItemLinkRow[]) if (!row.deleted) byId.set(row.id, row)
  const links = [...byId.values()]
  const mine = new Set(ids)
  for (const id of ids) types.set(id, type)
  const others = [...new Set(links.flatMap((l) => [l.fromItemId, l.toItemId]).filter((id) => !mine.has(id)))]
  if (others.length) {
    const rows = (await db.synced('items').bulkGet(others)) as unknown as (ItemRow | undefined)[]
    for (const row of rows) if (row && !row.deleted) types.set(row.id, row.type)
  }
  return { links, types }
}
