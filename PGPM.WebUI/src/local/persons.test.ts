import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReconcileAnswer, ReconcileRequest } from '@/api/persons'
import { FakeSyncServer } from '@/test/fakeSyncServer'
import { memoryDb, until } from '@/test/memoryDb'
import { testClient } from '@/test/syncClient'
import type { PgpmDb } from './db'
import { DAY, PersonsSync, storeDirectoryPerson, type UnknownPersons } from './persons'
import type { PersonRow } from './rows'

const NOW = Date.parse('2026-11-28T10:00:00Z')

const person = (id: string, extra: Partial<PersonRow> = {}): PersonRow =>
  ({
    id,
    source: 'microsoft',
    displayName: `Person ${id}`,
    email: null,
    isActive: true,
    userId: null,
    deleted: false,
    rev: 1,
    seq: 1,
    ...extra,
  }) as PersonRow

describe('only the persons one works with on the device (docs/18 §6)', () => {
  let db: PgpmDb
  let requests: ReconcileRequest[]
  let answer: (body: ReconcileRequest) => ReconcileAnswer
  let online: boolean
  let sync: PersonsSync

  beforeEach(async () => {
    db = memoryDb()
    requests = []
    online = true
    answer = () => ({ gone: [], rows: [] })
    sync = new PersonsSync({
      db: () => db,
      post: async (body) => {
        requests.push(body)
        return answer(body)
      },
      online: () => online,
      delay: 1,
      now: () => NOW,
    })
    // Reconciled an hour ago: no daily round unless a test asks for one.
    await db.setMeta('personsReconciledAt', NOW - 3600_000)
  })
  afterEach(async () => {
    sync.stop()
    await db.delete()
  })

  it('asks for the persons and users a pulled page names that are not on the device, and stores them', async () => {
    await db.synced('persons').bulkPut([person('p-here'), person('p-user', { userId: 'u-here' })])
    answer = (body) => ({
      gone: [],
      rows: [person('p-new'), person('p-of-ben', { userId: 'u-ben' })].filter(
        (p) => body.need?.includes(p.id) || body.needUsers?.includes(p.userId ?? ''),
      ),
    })
    sync.noted({
      assignments: [{ id: 'a1', itemId: 'i1', personId: 'p-new', createdBy: 'u-here', updatedBy: 'u-ben' }],
      items: [{ id: 'i1', ownerUserId: 'u-here', createdBy: 'u-ben', updatedBy: 'u-ben', statusLineChangedBy: null }],
      map_elements: [{ id: 'e1', mapId: 'm1', personId: 'p-here' }],
    })
    await until(() => requests.length === 1, 'the reconcile')
    expect(requests[0]).toEqual({ have: [], need: ['p-new'], needUsers: ['u-ben'] })
    await until(async () => !!(await db.synced('persons').get('p-of-ben')), 'the persons stored')
    expect(await db.synced('persons').get('p-new')).toMatchObject({ displayName: 'Person p-new' })
    // Nothing missing: nothing asked.
    sync.noted({ assignments: [{ id: 'a2', itemId: 'i1', personId: 'p-new', createdBy: 'u-ben', updatedBy: 'u-ben' }] })
    await new Promise((r) => setTimeout(r, 30))
    expect(requests).toHaveLength(1)
  })

  it('asks for a report’s author and a request’s requester, requested person and submitter (docs/16, docs/17)', async () => {
    sync.noted({
      status_reports: [{ id: 'r1', itemId: 'i1', createdBy: 'u-olga', updatedBy: 'u-olga' }],
      form_requests: [
        {
          id: 'q1',
          itemId: 'i1',
          personId: 'p-clara',
          createdBy: 'u-anna',
          updatedBy: 'u-anna',
          submittedBy: 'u-clara',
        },
      ],
    })
    await until(() => requests.length === 1, 'the reconcile')
    expect(requests[0]!.need).toEqual(['p-clara'])
    expect([...requests[0]!.needUsers!].sort()).toEqual(['u-anna', 'u-clara', 'u-olga'])
  })

  it('what was noted survives a reload before it was asked: the next instance asks for it', async () => {
    online = false
    sync.noted({ status_reports: [{ id: 'r1', itemId: 'i1', createdBy: 'u-olga', updatedBy: 'u-olga' }] })
    await new Promise((r) => setTimeout(r, 30))
    expect(requests).toHaveLength(0)
    // The tab reloads: a new instance, nothing noted in memory; the first sync run schedules it.
    sync.stop()
    online = true
    sync = new PersonsSync({
      db: () => db,
      post: async (body) => {
        requests.push(body)
        return answer(body)
      },
      online: () => online,
      delay: 1,
      now: () => NOW,
    })
    sync.schedule()
    await until(() => requests.length === 1, 'the reconcile after the reload')
    expect(requests[0]!.needUsers).toEqual(['u-olga'])
    // Asked: nothing pending any more.
    await until(
      async () => ((await db.getMeta('personsPending', null)) as { users: string[] } | null)?.users.length === 0,
      'cleared',
    )
  })

  it('after a removal sends every person of the device; those gone leave it, unless the outbox still names them', async () => {
    await db.synced('persons').bulkPut([person('p-stays'), person('p-goes'), person('p-picked')])
    await db.outbox.add({
      mutationId: 'm1',
      batch: 'b1',
      table: 'assignments',
      id: 'a9',
      op: 'insert',
      baseRev: null,
      changes: null,
      row: { id: 'a9', itemId: 'i1', personId: 'p-picked' },
      clientChangedAt: new Date(NOW).toISOString(),
    })
    answer = () => ({ gone: ['p-goes', 'p-picked'], rows: [] })
    sync.noted({ assignments: [{ id: 'a1', deleted: true }] })
    await until(() => requests.length === 1, 'the reconcile')
    expect(requests[0]!.have!.sort()).toEqual(['p-goes', 'p-picked', 'p-stays'])
    await until(async () => !(await db.synced('persons').get('p-goes')), 'the person gone')
    expect(await db.synced('persons').get('p-stays')).toBeTruthy()
    expect(await db.synced('persons').get('p-picked')).toBeTruthy()
    // Never pushed: the device's own business.
    expect((await db.outbox.toArray()).map((e) => e.table)).toEqual(['assignments'])
  })

  it('an eviction, and a person field’s new value, send every person too', async () => {
    await db.synced('persons').put(person('p1'))
    await db.synced('field_definitions').bulkPut([
      { id: 'f-person', type: 'person', sectionId: 's1' },
      { id: 'f-text', type: 'text', sectionId: 's1' },
    ])
    sync.noted({ field_values: [{ id: 'v1', itemId: 'i1', fieldId: 'f-text', value: ['p2'] }] })
    await new Promise((r) => setTimeout(r, 30))
    expect(requests).toHaveLength(0)
    sync.noted({ field_values: [{ id: 'v2', itemId: 'i1', fieldId: 'f-person', value: ['p2'] }] })
    await until(() => requests.length === 1, 'the field’s reconcile')
    expect(requests[0]).toEqual({ have: ['p1'], need: ['p2'], needUsers: [] })
    sync.noted({}, [{ kind: 'item', id: 'i1' }])
    await until(() => requests.length === 2, 'the eviction’s reconcile')
    expect(requests[1]!.have).toEqual(['p1'])
  })

  it('once a day – and the first time after the upgrade – checks every person and the device’s own references', async () => {
    await db.meta.delete('personsReconciledAt')
    await db.synced('persons').bulkPut([person('p1'), person('p2'), person('p3')])
    await db.synced('assignments').put({ id: 'a1', itemId: 'i1', personId: 'p-missing', deleted: false })
    await db.synced('items').put({ id: 'i1', type: 'note', ownerUserId: 'u-owner', deleted: false })
    answer = () => ({ gone: ['p2', 'p3'], rows: [person('p-missing')] })
    sync.schedule()
    await until(() => requests.length === 1, 'the upgrade’s reconcile')
    expect(requests[0]!.have!.sort()).toEqual(['p1', 'p2', 'p3'])
    expect(requests[0]!.need).toEqual(['p-missing'])
    expect(requests[0]!.needUsers).toEqual(['u-owner'])
    await until(async () => (await db.synced('persons').count()) === 2, 'the directory gone from the device')
    expect((await db.synced('persons').toCollection().primaryKeys()).sort()).toEqual(['p-missing', 'p1'])
    expect(await db.getMeta('personsReconciledAt', 0)).toBe(NOW)
    // Not again the same day.
    sync.schedule()
    await new Promise((r) => setTimeout(r, 30))
    expect(requests).toHaveLength(1)
  })

  it('remembers who the server has no person for, and asks again with the next daily round', async () => {
    sync.noted({ items: [{ id: 'i1', ownerUserId: 'u-deleted', createdBy: null, updatedBy: null }] })
    await until(() => requests.length === 1, 'the reconcile')
    await until(
      async () => (await db.getMeta<UnknownPersons>('personsUnknown', { persons: [], users: [] })).users.length === 1,
      'the unknown user',
    )
    sync.noted({ items: [{ id: 'i2', ownerUserId: 'u-deleted', createdBy: null, updatedBy: null }] })
    await new Promise((r) => setTimeout(r, 30))
    expect(requests).toHaveLength(1)
  })

  it('offline asks nothing; what was noted is asked once online again', async () => {
    online = false
    sync.noted({ assignments: [{ id: 'a1', itemId: 'i1', personId: 'p-new' }] })
    await new Promise((r) => setTimeout(r, 30))
    expect(requests).toHaveLength(0)
    online = true
    sync.schedule()
    await until(() => requests.length === 1, 'the reconcile')
    expect(requests[0]!.need).toEqual(['p-new'])
  })

  it('a failed request keeps what it was to ask for the next run', async () => {
    let fail = true
    const post = vi.fn(async (body: ReconcileRequest) => {
      requests.push(body)
      if (fail) throw new Error('offline')
      return { gone: [], rows: [] }
    })
    sync = new PersonsSync({ db: () => db, post, online: () => true, delay: 1, now: () => NOW })
    sync.noted({ assignments: [{ id: 'a1', itemId: 'i1', personId: 'p-new' }] })
    await until(() => requests.length === 1, 'the failed reconcile')
    fail = false
    sync.schedule()
    await until(() => requests.length === 2, 'the retry')
    expect(requests[1]!.need).toEqual(['p-new'])
  })

  it('a person picked from the directory is stored as the pull stores it', async () => {
    await storeDirectoryPerson(person('p-picked', { rev: 3, seq: 42 }), db)
    const stored = await db.synced('persons').get('p-picked')
    expect(stored).toMatchObject({ displayName: 'Person p-picked', _local: { serverRev: 3, pending: false } })
    expect(await db.outbox.count()).toBe(0)
  })

  it('sends at most 2,000 have and 1,000 need per request', async () => {
    await db.synced('persons').bulkPut(Array.from({ length: 4500 }, (_, i) => person(`p${i}`)))
    sync.noted({
      assignments: Array.from({ length: 1500 }, (_, i) => ({ id: `a${i}`, deleted: i === 0, personId: `n${i}` })),
    })
    await until(() => requests.length === 3, 'three requests', 5000)
    expect(requests.map((r) => [r.have!.length, r.need!.length])).toEqual([
      [2000, 1000],
      [2000, 499],
      [500, 0],
    ])
  })

  it('the engine hands every applied page to it: the pull’s and the live feed’s', async () => {
    const server = new FakeSyncServer()
    const ANA = '01970000-0000-7000-8000-00000000a001'
    const BEN = '01970000-0000-7000-8000-00000000b001'
    server.addUser({ id: ANA, name: 'Ana', groupIds: [] })
    server.addUser({ id: BEN, name: 'Ben', groupIds: [] })
    server.seed('items', { id: 'i-seed', type: 'note', title: 'Seed', ownerUserId: ANA, tags: [], pinned: false }, ANA)
    const pages: Record<string, unknown[]>[] = []
    const device = testClient(server, ANA, { engine: { pulled: (changes) => pages.push(changes) } })
    device.engine.start()
    await until(() => pages.some((p) => !!p.items), 'the pull’s page')
    await until(() => device.engine.status.connection === 'live', 'live')
    server.seed('items', { id: 'i-live', type: 'note', title: 'Live', ownerUserId: ANA, tags: [], pinned: false }, ANA)
    server.publish()
    await until(
      () => pages.some((p) => (p.items ?? []).some((r) => (r as { id: string }).id === 'i-live')),
      'the live page',
    )
    expect(DAY).toBe(86_400_000)
    await device.engine.stop()
    await device.db.delete()
  })
})
