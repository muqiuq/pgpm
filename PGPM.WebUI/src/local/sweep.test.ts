import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { memoryDb } from '@/test/memoryDb'
import { applyChanges, syncScope } from './apply'
import type { BlobRow, PgpmDb, StoredRow } from './db'
import type { Row } from './outbox'
import { sweepTombstones, TOMBSTONE_DAYS } from './sweep'

const NOW = Date.parse('2026-12-05T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const ago = (days: number) => new Date(NOW - days * DAY).toISOString()

const item = (id: string, deletedDaysAgo: number | null, extra: Row = {}): StoredRow => ({
  id,
  type: 'project',
  number: 1,
  title: `Project ${id}`,
  access: 'edit',
  rev: 2,
  seq: 1,
  deleted: deletedDaysAgo !== null,
  updatedAt: ago(deletedDaysAgo ?? 1),
  ...extra,
})
const below = (id: string, itemId: string, deletedDaysAgo: number | null): StoredRow => ({
  id,
  itemId,
  fieldId: 'f1',
  value: 'x',
  rev: 2,
  seq: 2,
  deleted: deletedDaysAgo !== null,
  updatedAt: ago(deletedDaysAgo ?? 1),
})

/** The device's sweep of deleted rows (docs/35 §6.2): old tombstones go, with what hangs below them. */
describe('sweepTombstones', () => {
  let db: PgpmDb

  beforeEach(async () => {
    db = memoryDb()
    await db
      .synced('items')
      .bulkPut([
        item('old', TOMBSTONE_DAYS + 5),
        item('young', TOMBSTONE_DAYS - 5),
        item('live', null),
        item('pending', TOMBSTONE_DAYS + 5),
        item('conflicted', TOMBSTONE_DAYS + 5),
      ])
    await db
      .synced('field_values')
      .bulkPut([
        below('v-old', 'old', TOMBSTONE_DAYS + 5),
        below('v-live', 'live', null),
        below('v-pending', 'pending', TOMBSTONE_DAYS + 5),
      ])
    await db.synced('files').put({
      id: 'f-old',
      itemId: 'old',
      mapId: null,
      reportId: null,
      name: 'a.pdf',
      deleted: true,
      updatedAt: ago(TOMBSTONE_DAYS + 5),
    })
    await db.blobs.put({
      id: 'f-old',
      bytes: new ArrayBuffer(4),
      type: 'application/pdf',
      size: 4,
      cachedAt: ago(40),
      origin: 'download',
      uploaded: true,
    } as BlobRow)
    // An unsent change below one, a conflict on another: both stay.
    await db.outbox.add({
      mutationId: 'm1',
      batch: 'b1',
      table: 'field_values',
      id: 'v-pending',
      op: 'patch',
      baseRev: 2,
      changes: { value: { old: 'x', new: 'y' } },
      row: null,
      clientChangedAt: ago(40),
    })
    await db.conflicts.put({
      id: 'c1',
      table: 'items',
      rowId: 'conflicted',
      mapId: null,
      kind: 'deleted_by_other',
      fields: {},
      baseRev: 1,
      createdAt: ago(40),
    })
  })
  afterEach(async () => {
    await db.delete()
  })

  const ids = async (table: string) => ((await db.synced(table).toCollection().primaryKeys()) as string[]).sort()

  it('removes tombstones older than 30 days with their children and bytes, keeps the rest', async () => {
    expect(await sweepTombstones(db, { now: NOW })).toBe(1)
    expect(await ids('items')).toEqual(['conflicted', 'live', 'pending', 'young'])
    expect(await ids('field_values')).toEqual(['v-live', 'v-pending'])
    expect(await ids('files')).toEqual([])
    expect(await db.blobs.get('f-old')).toBeUndefined()
  })

  it('runs at most once a day', async () => {
    await sweepTombstones(db, { now: NOW })
    await db.synced('items').put(item('later', TOMBSTONE_DAYS + 1))
    expect(await sweepTombstones(db, { now: NOW + DAY / 2 })).toBe(0)
    expect(await ids('items')).toContain('later')
    expect(await sweepTombstones(db, { now: NOW + DAY })).toBe(1)
    expect(await ids('items')).not.toContain('later')
  })

  it('takes a restored item back whole after the sweep, as a fresh device would', async () => {
    await sweepTombstones(db, { now: NOW })
    await db.transaction('rw', syncScope(db), async () => {
      await applyChanges(
        db,
        {
          items: [item('old', null, { rev: 3, seq: 10, title: 'Restored' })],
          field_values: [{ ...below('v-old', 'old', null), rev: 3, seq: 11 }],
        },
        [],
      )
    })
    expect(await db.synced('items').get('old')).toMatchObject({ title: 'Restored', deleted: false })
    expect(await db.synced('field_values').get('v-old')).toMatchObject({ itemId: 'old', deleted: false })
  })
})
