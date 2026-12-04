import { describe, expect, it } from 'vitest'
import { memoryDb, until } from '@/test/memoryDb'
import { Repo } from '@/local/repo'
import type { StorageSnapshot, StoredWrite } from './sandbox/app'
import { DeviceAppStorage, type StorageApp } from './storage'

/** The device's storage (docs/29-app-storage.md §4.2): IndexedDB `app_records`, the outbox, the watch. */

const BEN = '01970000-0000-7000-8000-00000000b001'
const ANNA = '01970000-0000-7000-8000-00000000a001'
const APP: StorageApp = {
  id: '01970000-0000-7000-8000-0000000000a1',
  datasets: ['me'],
  flags: { write: false, saveNew: false, delete: false, ai: false },
}

function make() {
  const db = memoryDb()
  const repo = new Repo({ db: () => db, userId: () => BEN })
  const storage = new DeviceAppStorage({
    db: () => db,
    repo,
    me: () => ({ id: BEN, name: 'Ben' }),
    appWritesUse: () => false,
  })
  /** A row as the sync brings it: someone else's. */
  const arrive = (row: Record<string, unknown>) =>
    db.synced('app_records').put({ appId: APP.id, rev: 1, deleted: false, ...row } as never)
  return { db, repo, storage, arrive }
}

const set = (
  scope: 'shared' | 'mine',
  collection: string,
  key: string,
  value: unknown,
  old?: unknown,
): StoredWrite => ({
  scope,
  collection,
  key,
  op: 'set',
  value,
  existed: old !== undefined,
  old: old ?? null,
  line: 1,
})

describe('the device’s storage', () => {
  it('hands in shared entries and the user’s own, never another user’s', async () => {
    const { storage, arrive } = make()
    await arrive({ id: 'r1', userId: null, collection: 'votes', key: 'a', value: { c: 'A' }, updatedBy: ANNA })
    await arrive({ id: 'r2', userId: ANNA, collection: 'prefs', key: 'sort', value: 'secret' })
    await arrive({ id: 'r3', userId: BEN, collection: 'prefs', key: 'sort', value: 'due' })
    const snap = JSON.parse(await storage.snapshot(APP)) as StorageSnapshot
    expect(snap.shared.votes?.map((e) => e.value)).toEqual([{ c: 'A' }])
    expect(snap.mine.prefs?.map((e) => e.value)).toEqual(['due'])
    expect(snap.canShare).toBe(true)
  })

  it('saves a good run’s writes in one batch, through the outbox', async () => {
    const { db, storage } = make()
    const applied = await storage.apply(
      APP,
      [set('shared', 'votes', 'k1', { c: 'B' }), set('mine', 'prefs', 'sort', 'title')],
      {
        press: true,
      },
    )
    expect(applied).toEqual({ saved: 2, refused: [] })
    const outbox = await db.outbox.toArray()
    expect(outbox.map((e) => [e.table, e.op])).toEqual([
      ['app_records', 'insert'],
      ['app_records', 'insert'],
    ])
    expect(new Set(outbox.map((e) => e.batch)).size).toBe(1)
    expect(outbox[1]?.row).toMatchObject({ userId: BEN, collection: 'prefs', key: 'sort', value: 'title' })
    expect(outbox[0]?.row).toMatchObject({ userId: null })
  })

  it('refuses a shared write made on a value someone changed since (compare-and-set)', async () => {
    const { storage, arrive } = make()
    await arrive({ id: 'q', userId: null, collection: 'q', key: 'text', value: 'theirs', updatedBy: ANNA })
    await arrive({ id: 'pa', userId: ANNA, collection: 'x', key: 'x', value: 1 })
    const { refused } = await storage.apply(APP, [set('shared', 'q', 'text', 'mine', 'what I read')], { press: true })
    expect(refused[0]).toMatchObject({ key: 'text', reason: 'Someone changed it first.' })
    const ok = await storage.apply(APP, [set('shared', 'q', 'text', 'mine', 'theirs')], { press: true })
    expect(ok.saved).toBe(1)
  })

  it('refuses shared writes outside a press, and where the guard says no', async () => {
    const { storage } = make()
    expect((await storage.apply(APP, [set('shared', 'v', 'k', 1)], { press: false })).refused).toHaveLength(1)
    const reads = { ...APP, datasets: ['items' as const] }
    const { refused } = await storage.apply(reads, [set('shared', 'v', 'k', 1), set('mine', 'v', 'k', 1)], {
      press: true,
    })
    expect(refused.map((r) => r.reason)).toEqual([
      'Saving to this app’s shared storage needs the app’s Write flag: the app reads PGPM data.',
    ])
  })

  it('tells of others’ changes, never of its own writes', async () => {
    const { storage, arrive } = make()
    await storage.snapshot(APP)
    let changes = 0
    const stop = storage.watch(APP.id, () => (changes += 1))
    await new Promise((r) => setTimeout(r, 50))
    await storage.apply(APP, [set('mine', 'prefs', 'sort', 'due')], { press: false })
    await new Promise((r) => setTimeout(r, 100))
    expect(changes).toBe(0)
    await arrive({ id: 'v1', userId: null, collection: 'votes', key: 'a', value: 1, updatedBy: ANNA })
    await until(() => changes === 1, 'the change from elsewhere')
    stop()
  })

  it('hands conflicts in once, then they are done with', async () => {
    const { db, storage, arrive } = make()
    await arrive({ id: 'q', userId: null, collection: 'q', key: 'text', value: 'theirs', updatedBy: ANNA })
    await db.conflicts.add({
      id: 'c1',
      table: 'app_records',
      rowId: 'q',
      mapId: null,
      kind: 'field',
      fields: { value: { mine: 'mine', theirs: 'theirs', by: ANNA, at: '2026-12-04T10:00:00Z' } },
      baseRev: 1,
      createdAt: '2026-12-04T10:00:00Z',
    })
    const snap = JSON.parse(await storage.snapshot(APP)) as StorageSnapshot
    expect(snap.conflicts).toEqual([
      { collection: 'q', key: 'text', yours: 'mine', theirs: 'theirs', by: null, at: '2026-12-04T10:00:00Z' },
    ])
    await storage.conflictsTaken(APP.id)
    expect(await db.conflicts.count()).toBe(0)
    expect(await db.getMeta('resolved', [])).toEqual([
      { table: 'app_records', id: 'q', field: 'value', resolution: 'theirs' },
    ])
  })
})
