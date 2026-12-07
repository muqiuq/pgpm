import Dexie from 'dexie'
import { afterEach, describe, expect, it } from 'vitest'
import { memoryDb } from '@/test/memoryDb'
import { withoutLocal } from './db'
import {
  childrenOf,
  dbVersion,
  localStoreRevisions,
  localStores,
  rootTable,
  schemaVersions,
  tableDef,
  tables,
} from './tables'
import { isUuidV7, uuidv7 } from './uuid'

describe('the table registry (data model §14)', () => {
  it('has every synced table of the data model with its wire name, parents indexed in the child', () => {
    expect(tables.map((t) => t.name).sort()).toEqual(
      [
        'items',
        'item_shares',
        // doc 32 §4.3
        'comments',
        'groups',
        'persons',
        'user_settings',
        'statuses',
        'assignments',
        'item_links',
        'files',
        'sections',
        'field_definitions',
        'field_values',
        'item_sections',
        'project_templates',
        'template_statuses',
        'template_sections',
        'template_field_defaults',
        'template_milestones',
        'saved_views',
        'assignment_roles',
        'milestones',
        'dod_items',
        'maps',
        'map_shares',
        'map_layers',
        'map_elements',
        'form_requests',
        'report_types',
        'status_reports',
        'initiative_forms',
        'initiative_form_fields',
        'initiative_form_shares',
        'initiative_form_groups',
        'app_settings',
        'apps',
        'app_shares',
        'app_records',
      ].sort(),
    )
    for (const table of tables) {
      expect(table.name).toMatch(/^[a-z_]+$/)
      for (const parent of table.parents) {
        expect(tableDef(parent.table), `${table.name} → ${parent.table}`).toBeDefined()
        expect(table.indexes, `${table.name}.${parent.key} is indexed`).toContain(parent.key)
      }
      expect(table.since).toBeLessThanOrEqual(dbVersion)
    }
    expect(childrenOf('items').map((c) => c.table)).toEqual([
      // doc 32 §6: items below items.
      'items',
      'item_shares',
      'assignments',
      'item_links',
      'files',
      'field_values',
      'item_sections',
      'milestones',
      'form_requests',
      'status_reports',
      'comments',
    ])
    expect(childrenOf('milestones').map((c) => c.table)).toEqual(['assignments', 'dod_items'])
    expect(childrenOf('status_reports').map((c) => c.table)).toEqual(['files'])
    expect(childrenOf('initiative_forms').map((c) => c.table)).toEqual([
      'initiative_form_fields',
      'initiative_form_shares',
      'initiative_form_groups',
    ])
    expect(rootTable('item')?.name).toBe('items')
    expect(rootTable('map')?.name).toBe('maps')
    expect(rootTable('report')?.name).toBe('status_reports')
    // docs/25 §7.1: an app and its shares, which the server evicts together.
    expect(rootTable('app')?.name).toBe('apps')
    expect(childrenOf('apps').map((c) => c.table)).toEqual(['app_shares', 'app_records'])
    for (const ro of [
      'groups',
      'statuses',
      'sections',
      'field_definitions',
      'project_templates',
      'assignment_roles',
      'report_types',
      'initiative_forms',
      'initiative_form_fields',
      'initiative_form_shares',
      'initiative_form_groups',
    ]) {
      expect(tableDef(ro)?.writes, ro).toBe('none')
    }
    expect(tableDef('item_shares')?.writes).toBe('insert')
    expect(tableDef('map_shares')?.writes).toBe('insert')
    expect(tableDef('files')?.blobs).toBe(true)
  })

  it('declares every store once per version, the local stores in version 1, each version with its indexes', () => {
    const versions = schemaVersions()
    expect(versions.map((v) => v.version)).toEqual(Array.from({ length: dbVersion }, (_, i) => i + 1))
    expect(versions[0]!.stores).toMatchObject(localStores)
    expect(versions[0]!.stores.items).toBe('id, type, statusId, ownerUserId')
    expect(versions[1]!.stores.items).toBe('id, type, statusId, ownerUserId, originItemId')
    expect(versions[1]!.stores.files).toBe('id, itemId, mapId')
    expect(versions[1]!.stores.map_elements).toBe('id, mapId, layerId, itemId')
    // 3 (doc 13 §3): a person's cards, and the video uploads' bookkeeping beside their bytes.
    expect(versions[2]!.stores).toEqual({
      ...localStoreRevisions[3],
      map_elements: 'id, mapId, layerId, itemId, personId',
    })
    // 4 (doc 17): form requests.
    expect(versions[3]!.stores).toEqual({ form_requests: 'id, itemId, personId' })
    // 5 (doc 16): status reports, their types, a report's files.
    expect(versions[4]!.stores).toEqual({
      ...localStoreRevisions[5],
      files: 'id, itemId, mapId, reportId',
      report_types: 'id',
      status_reports: 'id, itemId, typeId',
    })
    // 6 (doc 20 §6.9): the initiative forms, their fields, shares and groups by form.
    expect(versions[5]!.stores).toEqual({
      initiative_forms: 'id',
      initiative_form_fields: 'id, formId',
      initiative_form_shares: 'id, formId',
      initiative_form_groups: 'id, formId',
    })
    const declared = new Set(versions.flatMap((v) => Object.keys(v.stores)))
    for (const table of tables) expect(declared).toContain(table.name)
  })
})

describe('the local database', () => {
  const dbs: ReturnType<typeof memoryDb>[] = []
  const open = () => {
    const db = memoryDb()
    dbs.push(db)
    return db
  }
  afterEach(async () => {
    for (const db of dbs.splice(0)) await db.delete()
  })

  it('opens with the synced tables and the local stores, and keeps meta values', async () => {
    const db = open()
    await db.open()
    const names = db.tables.map((t) => t.name).sort()
    expect(names).toEqual(
      [...tables.map((t) => t.name), 'outbox', 'conflicts', 'blobs', 'uploads', 'drafts', 'meta', 'app_screens'].sort(),
    )
    expect(await db.getMeta('cursor', 0)).toBe(0)
    await db.setMeta('cursor', 42)
    expect(await db.getMeta('cursor', 0)).toBe(42)
    await db.outbox.add({
      mutationId: uuidv7(),
      batch: uuidv7(),
      table: 'items',
      id: 'x',
      op: 'delete',
      baseRev: 1,
      changes: null,
      row: null,
      clientChangedAt: new Date().toISOString(),
    })
    expect(await db.outbox.where('[table+id]').equals(['items', 'x']).count()).toBe(1)
  })

  it('upgrades a version 1 database: the rows stay, the new index and tables are there', async () => {
    const name = `upgrade-${uuidv7()}`
    const { indexedDB, IDBKeyRange } = await import('fake-indexeddb')
    const old = new Dexie(name, { indexedDB, IDBKeyRange })
    old.version(1).stores(schemaVersions()[0]!.stores)
    await old.table('items').put({ id: 'p1', type: 'project', title: 'Old', originItemId: 'i1' })
    old.close()
    const db = memoryDb(name)
    dbs.push(db)
    expect(await db.synced('items').where('originItemId').equals('i1').primaryKeys()).toEqual(['p1'])
    expect(await db.synced('files').count()).toBe(0)
  })

  it('upgrades a version 2 database: the elements stay and are found by person, the uploads store is there', async () => {
    const name = `upgrade-${uuidv7()}`
    const { indexedDB, IDBKeyRange } = await import('fake-indexeddb')
    const old = new Dexie(name, { indexedDB, IDBKeyRange })
    for (const v of schemaVersions().slice(0, 2)) old.version(v.version).stores(v.stores)
    await old.table('map_elements').put({ id: 'e1', mapId: 'm1', layerId: 'l1', kind: 'person', personId: 'p1' })
    await old.table('blobs').put({ id: 'f1', bytes: new ArrayBuffer(1), cachedAt: '2026-11-28T00:00:00Z' })
    old.close()
    const db = memoryDb(name)
    dbs.push(db)
    expect(await db.synced('map_elements').where('personId').equals('p1').primaryKeys()).toEqual(['e1'])
    expect(await db.blobs.count()).toBe(1)
    await db.uploads.put({ id: 'f1', nextChunk: 3, error: 'Refused' })
    expect(await db.uploads.where('error').above('').primaryKeys()).toEqual(['f1'])
  })

  it('upgrades a version 3 database: the files stay and are found by report, the reports are there', async () => {
    const name = `upgrade-${uuidv7()}`
    const { indexedDB, IDBKeyRange } = await import('fake-indexeddb')
    const old = new Dexie(name, { indexedDB, IDBKeyRange })
    for (const v of schemaVersions().slice(0, 3)) old.version(v.version).stores(v.stores)
    await old.table('files').put({ id: 'f1', itemId: 'p1', mapId: null, reportId: 'r1', purpose: 'attachment' })
    old.close()
    const db = memoryDb(name)
    dbs.push(db)
    expect(await db.synced('files').where('reportId').equals('r1').primaryKeys()).toEqual(['f1'])
    await db.synced('status_reports').put({ id: 'r1', itemId: 'p1', typeId: 't1' })
    expect(await db.synced('status_reports').where('itemId').equals('p1').primaryKeys()).toEqual(['r1'])
  })

  it('upgrades a version 5 database: the reports stay, the initiative forms are there, found by form', async () => {
    const name = `upgrade-${uuidv7()}`
    const { indexedDB, IDBKeyRange } = await import('fake-indexeddb')
    const old = new Dexie(name, { indexedDB, IDBKeyRange })
    for (const v of schemaVersions().slice(0, 5)) old.version(v.version).stores(v.stores)
    await old.table('status_reports').put({ id: 'r1', itemId: 'p1', typeId: 't1' })
    old.close()
    const db = memoryDb(name)
    dbs.push(db)
    expect(await db.synced('status_reports').where('itemId').equals('p1').primaryKeys()).toEqual(['r1'])
    await db.synced('initiative_forms').put({ id: 'f1', name: 'AI use case proposal' })
    for (const table of ['initiative_form_fields', 'initiative_form_shares', 'initiative_form_groups']) {
      await db.synced(table).put({ id: `${table}-1`, formId: 'f1' })
      expect(await db.synced(table).where('formId').equals('f1').primaryKeys(), table).toEqual([`${table}-1`])
    }
  })

  it('strips the bookkeeping from a row', () => {
    const row = { id: 'a', title: 'T', _local: { serverRev: 1, pending: false } }
    expect(withoutLocal(row)).toEqual({ id: 'a', title: 'T' })
    expect(row._local).toBeDefined()
  })
})

describe('uuid v7', () => {
  it('has the version and variant and starts with the time', () => {
    const id = uuidv7(Date.UTC(2026, 10, 27))
    expect(isUuidV7(id)).toBe(true)
    expect(id.slice(0, 13)).toBe(uuidv7(Date.UTC(2026, 10, 27)).slice(0, 13))
    expect(uuidv7(1) < uuidv7(2 ** 40)).toBe(true)
    expect(new Set(Array.from({ length: 100 }, () => uuidv7())).size).toBe(100)
  })
})
