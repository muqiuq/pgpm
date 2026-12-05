import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { effectScope, type EffectScope } from 'vue'
import { memoryDb, until } from '@/test/memoryDb'
import type { PgpmDb, StoredRow } from './db'
import { BY_INDEX_MAX, linksOfType, rowsOfType } from './listLookups'
import type { Row } from './outbox'
import { useLive } from './useLive'

const item = (id: string, type: string, deleted = false): StoredRow => ({
  id,
  type,
  title: id,
  deleted,
  rev: 1,
  seq: 1,
})
const assignment = (id: string, itemId: string, deleted = false): StoredRow => ({
  id,
  itemId,
  personId: 'p1',
  sortOrder: 'a',
  deleted,
  rev: 1,
  seq: 1,
})
const link = (id: string, fromItemId: string, toItemId: string, deleted = false): StoredRow => ({
  id,
  fromItemId,
  toItemId,
  relation: 'relates_to',
  deleted,
  rev: 1,
  seq: 1,
})
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The item lists' lookups by index (docs/35 §4, P56). */
describe('listLookups', () => {
  let db: PgpmDb
  let scope: EffectScope

  beforeEach(async () => {
    db = memoryDb()
    scope = effectScope()
    await db
      .synced('items')
      .bulkPut([
        item('p1', 'project'),
        item('p2', 'project'),
        item('i1', 'idea'),
        item('n1', 'note'),
        item('i9', 'idea', true),
      ])
    await db
      .synced('assignments')
      .bulkPut([assignment('a1', 'p1'), assignment('a2', 'p2', true), assignment('a3', 'i1'), assignment('a4', 'n1')])
    await db
      .synced('item_links')
      .bulkPut([
        link('l1', 'p1', 'i1'),
        link('l2', 'n1', 'p2'),
        link('l3', 'i1', 'n1'),
        link('l4', 'p1', 'i9'),
        link('l5', 'p1', 'p2', true),
      ])
  })
  afterEach(async () => {
    scope.stop()
    await db.delete()
  })

  it('reads the live rows of the type’s items only', async () => {
    expect((await rowsOfType<Row>(db, 'project', 'assignments')).map((r) => r.id)).toEqual(['a1'])
    expect((await rowsOfType<Row>(db, 'idea', 'assignments')).map((r) => r.id)).toEqual(['a3'])
    expect(await rowsOfType(db, 'lead', 'assignments')).toEqual([])
  })

  it('reads the links both ways, each once, with the types of the live items at their other ends', async () => {
    const { links, types } = await linksOfType(db, 'project')
    expect(links.map((l) => l.id).sort()).toEqual(['l1', 'l2', 'l4'])
    expect(Object.fromEntries(types)).toEqual({ p1: 'project', p2: 'project', i1: 'idea', n1: 'note' })
  })

  it('reads the table whole above the limit, with the same answer', async () => {
    const many: StoredRow[] = Array.from({ length: BY_INDEX_MAX + 1 }, (_, i) => item(`m${i}`, 'lead'))
    await db.synced('items').bulkPut(many)
    await db.synced('assignments').bulkPut([assignment('a-m', 'm7'), assignment('a-m2', 'm8', true)])
    expect((await rowsOfType<Row>(db, 'lead', 'assignments')).map((r) => r.id)).toEqual(['a-m'])
  })

  it('doesn’t re-run a live list of projects for another type’s change, does for a project’s', async () => {
    let runs = 0
    const live = scope.run(() =>
      useLive(async () => {
        runs++
        return await rowsOfType<Row>(db, 'project', 'assignments')
      }, [] as Row[]),
    )!
    await until(() => live.loaded.value, 'the first answer')
    runs = 0
    await db.synced('assignments').put({ ...assignment('a4', 'n1'), sortOrder: 'b' })
    await db.synced('items').put({ ...item('n1', 'note'), title: 'ticked' })
    await db.synced('assignments').put(assignment('a5', 'i1'))
    await pause(100)
    expect(runs).toBe(0)
    await db.synced('assignments').put(assignment('a6', 'p2'))
    await until(() => live.value.value.length === 2, 'the project’s new assignment')
    expect(runs).toBeGreaterThanOrEqual(1)
  })
})
