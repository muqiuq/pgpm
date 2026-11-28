import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fields, seedConfig } from '@/test/configFixture'
import { memoryDb } from '@/test/memoryDb'
import { loadCatalogue, type Catalogue } from './catalogue'
import type { PgpmDb } from './db'
import { fieldReadOnly, setFieldComment, setFieldValue, valuesByKey, fieldValuesOf } from './fields'
import { Repo } from './repo'
import {
  cancelRequest,
  createRequest,
  editRequest,
  eligibility,
  isOverdue,
  itemPersons,
  mayChange,
  openRequest,
  progress,
  recentlySubmitted,
  requestedOf,
  requestsOf,
  submitRequest,
} from './requests'
import type { AssignmentRoleRow, AssignmentRow, FieldDefinitionRow, FormRequestRow, ItemRow, PersonRow } from './rows'

const ANNA = '01970000-0000-7000-8000-00000000a001'
const CLARA = '01970000-0000-7000-8000-00000000c001'
const P_ANNA = '01970000-0000-7000-8000-0000000p0a01'
const P_CLARA = '01970000-0000-7000-8000-0000000p0c01'
const P_BEN = '01970000-0000-7000-8000-0000000p0b01'
const ITEM = '01970000-0000-7000-8000-0000000i0001'
const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, createdBy: null, updatedBy: null }
const at = '2026-11-28T09:00:00.000Z'
const local = { _local: { serverRev: 1, pending: false } }

function person(id: string, name: string, userId: string | null): PersonRow {
  return {
    ...synced,
    createdAt: at,
    updatedAt: at,
    id,
    source: userId ? 'microsoft' : 'manual',
    entraTenantId: null,
    entraObjectId: null,
    displayName: name,
    givenName: null,
    surname: null,
    email: null,
    userPrincipalName: null,
    userType: null,
    jobTitle: null,
    department: null,
    companyName: null,
    phone: null,
    mobilePhone: null,
    isActive: true,
    directorySyncedAt: null,
    notes: null,
    userId,
  }
}

/** The *Value* section with its number required (the fixture's has none). */
const required: FieldDefinitionRow = { ...fields.find((f) => f.key === 'business_value_chf')!, required: true }

describe('form requests on the device (doc 17)', () => {
  let db: PgpmDb
  let catalogue: Catalogue
  const as = (userId: string) => new Repo({ db: () => db, userId: () => userId })

  beforeEach(async () => {
    db = memoryDb()
    await seedConfig(db)
    await db.synced('field_definitions').put({ ...required, ...local } as never)
    catalogue = await loadCatalogue(db)
    await db.synced('persons').bulkPut([
      { ...person(P_ANNA, 'Anna Muster', ANNA), ...local },
      { ...person(P_CLARA, 'Clara Roth', CLARA), ...local },
      { ...person(P_BEN, 'Ben Manual', null), ...local },
    ] as never[])
    await db.synced('items').put({
      ...synced,
      createdAt: at,
      updatedAt: at,
      id: ITEM,
      type: 'project',
      number: 12,
      title: 'Invoice bot',
      access: 'manage',
      ownerUserId: ANNA,
      ...local,
    } as never)
    await db.synced('item_sections').put({
      ...synced,
      createdAt: at,
      updatedAt: at,
      id: 'is-1',
      itemId: ITEM,
      sectionId: 'sec-value',
      sortOrder: 10,
      ...local,
    } as never)
  })
  afterEach(async () => {
    await db.delete()
  })

  const value = () => catalogue.sectionById.get('sec-value')!
  const ask = (
    repo: Repo,
    personId = P_CLARA,
    message: string | null = 'The savings, please',
    dueOn: string | null = '2026-12-05',
  ) => repo.transaction((tx) => createRequest(tx, { itemId: ITEM, section: value(), personId, message, dueOn }))
  const synchronize = async (id: string) =>
    db.synced('form_requests').update(id, { rev: 1, _local: { serverRev: 1, pending: false } } as never)
  const setAccess = async (access: ItemRow['access']) => db.synced('items').update(ITEM, { access } as never)

  it('asks through the outbox, open; asking again while open edits the request', async () => {
    const id = await ask(as(ANNA))
    const [insert] = await db.outbox.toArray()
    expect(insert!.op).toBe('insert')
    expect(insert!.row).toMatchObject({
      itemId: ITEM,
      sectionId: 'sec-value',
      personId: P_CLARA,
      message: 'The savings, please',
    })
    expect(insert!.row).not.toHaveProperty('state')
    const stored = (await requestsOf(db, ITEM))[0]!
    expect([stored.state, stored.createdBy, stored.revision]).toEqual(['open', ANNA, null])

    await synchronize(id)
    expect(await ask(as(ANNA), P_CLARA, '  By Friday  ', null)).toBe(id)
    expect((await requestsOf(db, ITEM)).map((r) => [r.id, r.message, r.dueOn])).toEqual([[id, 'By Friday', null]])
    await expect(ask(as(ANNA), P_CLARA, 'x'.repeat(1001))).rejects.toThrow('At most 1,000 characters')
  })

  it('asks only with edit on the item, for a section the user may edit and the item shows', async () => {
    await setAccess('report')
    await expect(ask(as(ANNA))).rejects.toThrow('You need edit access')
    await setAccess('edit')
    await expect(
      as(ANNA).transaction((tx) =>
        createRequest(tx, { itemId: ITEM, section: catalogue.sectionById.get('sec-rb')!, personId: P_CLARA }),
      ),
    ).rejects.toThrow('you can only ask for what you could fill out')
    await expect(
      as(ANNA).transaction((tx) =>
        createRequest(tx, { itemId: ITEM, section: catalogue.sectionById.get('sec-feas')!, personId: P_CLARA }),
      ),
    ).rejects.toThrow('doesn’t show Feasibility')
  })

  it('edits and cancels by the requester or a manager; a request the server hasn’t seen simply goes', async () => {
    const unsent = await ask(as(ANNA))
    await as(ANNA).transaction((tx) => cancelRequest(tx, unsent))
    expect(await requestsOf(db, ITEM)).toEqual([])
    expect(await db.outbox.count()).toBe(0)

    const id = await ask(as(ANNA))
    await synchronize(id)
    await db.outbox.clear()
    await setAccess('edit')
    await expect(as(CLARA).transaction((tx) => editRequest(tx, id, { message: 'Mine' }))).rejects.toThrow(
      'Only the requester or a manager',
    )
    await as(ANNA).transaction((tx) => editRequest(tx, id, { message: 'Before the board', dueOn: '2026-12-09' }))
    await as(ANNA).transaction((tx) => cancelRequest(tx, id))
    const patches = await db.outbox.toArray()
    expect(patches.map((p) => Object.keys(p.changes ?? {}))).toEqual([['message', 'dueOn', 'state']])
    expect(patches[0]!.changes!.state).toEqual({ old: 'open', new: 'cancelled' })
    await expect(as(ANNA).transaction((tx) => cancelRequest(tx, id))).rejects.toThrow('cancelled already')
  })

  it('makes the section editable for the person asked with report access while it is open, and nothing else', async () => {
    await setAccess('report')
    const item = (await db.synced('items').get(ITEM)) as unknown as ItemRow
    const field = catalogue.fieldByKey.get('business_value_chf')!
    expect(fieldReadOnly(item, value(), field)).toBe('You can read this item, not change it.')
    expect(fieldReadOnly(item, value(), field, true)).toBeNull()
    expect(fieldReadOnly({ ...item, access: 'read' }, value(), field, true)).not.toBeNull()
    expect(fieldReadOnly(item, catalogue.sectionById.get('sec-rb')!, field, true)).toBeNull()
    await expect(as(CLARA).transaction((tx) => setFieldValue(tx, ITEM, field, 120000))).rejects.toThrow('not change it')

    // Anna (manage) asks; Clara's device has the request (with her report access).
    await setAccess('manage')
    const id = await ask(as(ANNA))
    await synchronize(id)
    await setAccess('report')
    expect(await requestedOf(db, ITEM, 'sec-value', CLARA)).toBe(true)
    expect(await requestedOf(db, ITEM, 'sec-feas', CLARA)).toBe(false)
    expect(await requestedOf(db, ITEM, 'sec-value', ANNA)).toBe(false)
    await db.outbox.clear()
    await as(CLARA).transaction((tx) => setFieldValue(tx, ITEM, field, 120000, { section: value() }))
    await expect(
      as(CLARA).transaction((tx) => setFieldValue(tx, ITEM, catalogue.fieldByKey.get('feas_data_access')!, 4)),
    ).rejects.toThrow('not change it')
    await expect(
      as(CLARA).transaction((tx) => setFieldComment(tx, ITEM, catalogue.fieldByKey.get('strategic_advantages')!, 'x')),
    ).rejects.toThrow('takes no comment')
    expect((await db.outbox.toArray()).map((e) => [e.table, e.op])).toEqual([['field_values', 'insert']])
  })

  it('submits offline after the values, refusing while a required field is empty or for someone else', async () => {
    const id = await ask(as(ANNA))
    await synchronize(id)
    await setAccess('report')
    await db.outbox.clear()
    const values = async () => valuesByKey(catalogue, await fieldValuesOf(db, ITEM))
    const submit = async (userId: string, personId: string) =>
      as(userId).transaction(async (tx) => submitRequest(tx, id, { personId, catalogue, values: await values() }))
    expect(progress(catalogue, 'sec-value', await values())).toEqual({
      filled: 0,
      total: 1,
      missing: ['Estimated business value'],
    })
    await expect(submit(CLARA, P_CLARA)).rejects.toThrow(
      'This required field has no value yet: Estimated business value.',
    )
    await expect(submit(ANNA, P_ANNA)).rejects.toThrow('Only the person asked')
    await as(CLARA).transaction((tx) => setFieldValue(tx, ITEM, required, 120000))
    expect(progress(catalogue, 'sec-value', await values()).filled).toBe(1)
    await submit(CLARA, P_CLARA)
    const outbox = await db.outbox.orderBy('seq').toArray()
    expect(outbox.map((e) => [e.table, e.op])).toEqual([
      ['field_values', 'insert'],
      ['form_requests', 'patch'],
    ])
    expect(outbox[1]!.changes).toEqual({ state: { old: 'open', new: 'submitted' } })
    // Submitted: read-only for her again.
    expect(await requestedOf(db, ITEM, 'sec-value', CLARA)).toBe(false)
    await expect(as(CLARA).transaction((tx) => setFieldValue(tx, ITEM, required, 1))).rejects.toThrow('not change it')
  })

  it('lists who may be asked: offline only who has no account, online the server’s reasons', () => {
    const assignment = (id: string, personId: string, roleId: string | null, sortOrder: string): AssignmentRow => ({
      ...synced,
      createdAt: at,
      updatedAt: at,
      id,
      itemId: ITEM,
      milestoneId: null,
      personId,
      role: null,
      roleId,
      sortOrder,
    })
    const owner = {
      ...synced,
      createdAt: at,
      updatedAt: at,
      id: 'r-po',
      name: 'Project owner',
      sortOrder: 40,
      isArchived: false,
      grants: 'report',
      receivesRequests: true,
    } as AssignmentRoleRow
    const persons = new Map(
      [P_ANNA, P_CLARA, P_BEN].map((id, i) => [
        id,
        person(id, ['Anna Muster', 'Clara Roth', 'Ben Manual'][i]!, [ANNA, CLARA, null][i]!),
      ]),
    )
    const onItem = itemPersons(
      [
        assignment('a3', P_BEN, null, 'a2'),
        assignment('a1', P_ANNA, null, 'a0'),
        assignment('a2', P_CLARA, 'r-po', 'a1'),
      ],
      persons,
      new Map([[owner.id, owner]]),
    )
    expect(onItem.map((p) => [p.person.displayName, p.role, p.receives])).toEqual([
      ['Anna Muster', null, false],
      ['Clara Roth', 'Project owner', true],
      ['Ben Manual', null, false],
    ])
    expect(eligibility(onItem, null).map((p) => p.reason)).toEqual([null, null, 'no account'])
    const online = new Map<string, string | null>([
      [P_ANNA, 'hidden'],
      [P_CLARA, null],
      [P_BEN, 'no_account'],
    ])
    expect(eligibility(onItem, online).map((p) => p.reason)).toEqual(['can’t see this section', null, 'no account'])
  })

  it('knows overdue, recent, and who may change a request', () => {
    const request = {
      state: 'open',
      dueOn: '2026-12-05',
      submittedAt: null,
      createdBy: ANNA,
    } as unknown as FormRequestRow
    expect([isOverdue(request, '2026-12-05'), isOverdue(request, '2026-12-06')]).toEqual([false, true])
    expect(isOverdue({ ...request, state: 'submitted' }, '2026-12-06')).toBe(false)
    const now = Date.parse('2026-12-20T00:00:00Z')
    expect(recentlySubmitted({ state: 'submitted', submittedAt: '2026-12-10T00:00:00Z' }, now)).toBe(true)
    expect(recentlySubmitted({ state: 'submitted', submittedAt: '2026-12-01T00:00:00Z' }, now)).toBe(false)
    expect([mayChange(request, { access: 'edit' }, ANNA), mayChange(request, { access: 'edit' }, CLARA)]).toEqual([
      true,
      false,
    ])
    expect(mayChange(request, { access: 'manage' }, CLARA)).toBe(true)
    expect(mayChange(request, { access: 'report' }, ANNA)).toBe(false)
    expect(
      openRequest(
        [request as FormRequestRow & { sectionId: string; personId: string }].map((r) => ({
          ...r,
          sectionId: 's',
          personId: 'p',
        })),
        's',
        'p',
      ),
    ).toBeDefined()
  })
})
