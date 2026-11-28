import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { engine } from '@/local/boot'
import { useDatabase, type PgpmDb } from '@/local/db'
import type { Connection } from '@/local/sync'
import { memoryDb, until } from '@/test/memoryDb'
import { pushPatience, stuckReason, useSyncStore } from './sync'

afterEach(() => {
  vi.useRealTimers()
  Object.assign(engine.status, { connection: 'stopped', syncing: false, pushWaitingSince: null, lastPushFailed: false })
})

describe('the first sync after signing in (docs/03 §12.6)', () => {
  const db = memoryDb()
  afterEach(async () => {
    useDatabase(null)
    await db.delete()
  })

  it('runs while the engine does and this device never synced; one sync ends it', async () => {
    useDatabase(db)
    setActivePinia(createPinia())
    const sync = useSyncStore()
    // A stopped engine (signed out) never syncs: nothing to wait for.
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(sync.firstSync).toBe(false)
    engine.status.connection = 'starting'
    await until(() => sync.firstSync, 'the first sync')
    engine.status.connection = 'live'
    expect(sync.firstSync).toBe(true)
    await db.setMeta('lastSyncAt', '2026-11-27T10:00:00Z')
    await until(() => !sync.firstSync, 'synced once')
  })
})

describe('the red “not synced” note (docs/19 §3.1)', () => {
  it('names why changes don’t get through, for each row of the table', () => {
    const at = (connection: Connection, lastPushFailed = false, overdue = false) =>
      stuckReason({ connection, lastPushFailed }, overdue)
    expect(at('offline')).toBe('offline')
    expect(at('signed-out')).toBe('signed-out')
    expect(at('stopped')).toBe('signed-out')
    expect(at('live', true)).toBe('not-syncing')
    expect(at('online', true)).toBe('not-syncing')
    expect(at('live', false, true)).toBe('not-syncing')
    // Offline wins over a failed push: the browser says why.
    expect(at('offline', true, true)).toBe('offline')
    for (const connection of ['live', 'online', 'starting', 'follower'] as const) expect(at(connection)).toBeNull()
  })
})

describe('the red note in the store (docs/19 §3.1)', () => {
  let db: PgpmDb
  afterEach(async () => {
    useDatabase(null)
    await db.delete()
  })

  async function pending(count: number) {
    const entry = { batch: 'b', table: 'items', op: 'delete' as const, baseRev: 1, changes: null, row: null }
    await db.outbox.bulkAdd(
      Array.from({ length: count }, (_, i) => ({
        ...entry,
        mutationId: `m${i}`,
        id: `i${i}`,
        clientChangedAt: '2026-11-28T10:00:00Z',
      })),
    )
  }

  async function store(changes: number) {
    db = memoryDb()
    useDatabase(db)
    setActivePinia(createPinia())
    const sync = useSyncStore()
    engine.status.connection = 'live'
    if (changes) await pending(changes)
    await until(() => sync.pendingCount === changes, 'the pending changes')
    return sync
  }

  it('is red with changes waiting that don’t get through, with the words of §3.1', async () => {
    const sync = await store(3)
    expect(sync.notSynced).toBe(false)
    expect(sync.notSyncedText).toBeNull()

    engine.status.connection = 'offline'
    expect(sync.notSynced).toBe(true)
    expect(sync.notSyncedText).toBe('Offline · 3 changes not synced')
    expect(sync.stuckLabel).toBe('Offline')
    engine.status.connection = 'signed-out'
    expect(sync.notSyncedText).toBe('Sign in to sync · 3 changes not synced')
    engine.status.connection = 'stopped'
    expect(sync.notSyncedText).toBe('Sign in to sync · 3 changes not synced')
    engine.status.connection = 'live'
    engine.status.lastPushFailed = true
    expect(sync.notSyncedText).toBe('Not syncing · 3 changes not synced')

    // The catch-up after coming back: the server answers, the requests are under way – Syncing, not red.
    Object.assign(engine.status, { connection: 'online', syncing: true, lastPushFailed: false })
    engine.status.pushWaitingSince = Date.now()
    await nextTick()
    expect(sync.state).toBe('syncing')
    expect(sync.notSynced).toBe(false)
    expect(sync.stuck).toBeNull()

    engine.status.syncing = false
    await db.outbox.delete(1)
    await until(() => sync.pendingCount === 2, 'one through')
    engine.status.connection = 'offline'
    expect(sync.notSyncedText).toBe('Offline · 2 changes not synced')
  })

  it('without changes waiting, offline stays grey (decision #1); the reason stays for saved()', async () => {
    const sync = await store(0)
    engine.status.connection = 'offline'
    expect(sync.notSynced).toBe(false)
    expect(sync.stuck).toBe('offline')
    await pending(1)
    await until(() => sync.notSynced, 'red with the change')
    expect(sync.notSyncedText).toBe('Offline · 1 change not synced')
  })

  it('the 5 s rule: a request without an answer for longer turns it red, its answer clears it', async () => {
    const sync = await store(1)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    engine.status.pushWaitingSince = Date.now()
    await nextTick()
    vi.advanceTimersByTime(pushPatience - 1)
    expect(sync.notSynced).toBe(false)
    expect(sync.state).toBe('live')
    vi.advanceTimersByTime(1)
    expect(sync.notSynced).toBe(true)
    expect(sync.notSyncedText).toBe('Not syncing · 1 change not synced')

    // Answered: the next request starts the 5 s anew.
    engine.status.pushWaitingSince = null
    await nextTick()
    expect(sync.notSynced).toBe(false)
    engine.status.pushWaitingSince = Date.now()
    await nextTick()
    vi.advanceTimersByTime(pushPatience - 1)
    expect(sync.notSynced).toBe(false)

    // A follower tab hears of a request late: overdue at once.
    engine.status.pushWaitingSince = Date.now() - pushPatience - 1000
    await nextTick()
    expect(sync.notSynced).toBe(true)
    // Its timeout fails it: red until the next answer, through the retry's wait.
    Object.assign(engine.status, { pushWaitingSince: null, lastPushFailed: true })
    await nextTick()
    expect(sync.notSyncedText).toBe('Not syncing · 1 change not synced')
    engine.status.pushWaitingSince = Date.now()
    await nextTick()
    expect(sync.notSynced).toBe(true)
    Object.assign(engine.status, { pushWaitingSince: null, lastPushFailed: false })
    await nextTick()
    expect(sync.notSynced).toBe(false)
  })
})
