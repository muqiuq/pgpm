import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AreaLevel } from '@/api/rights'
import { fields as configFields, G_TEAM, seedConfig, statuses, templateId } from '@/test/configFixture'
import { memoryDb } from '@/test/memoryDb'
import type { PgpmDb } from './db'
import { fieldValuesOf, itemSectionsOf, setFieldValue } from './fields'
import { addLink, assignmentsOf, assignPerson, createItem, duplicateItem } from './items'
import { assignToMilestone, dodItemsOf, duplicateMilestone, milestoneAssignmentsOf, milestonesOf } from './milestones'
import { Repo } from './repo'
import type { FileRow, ItemLinkRow, ItemRow, StatusRow, Stored } from './rows'
import { createConfiguredItem } from './templates'

const ANA = '01970000-0000-7000-8000-00000000a001'
const PERSON = '01970000-0000-7000-8000-00000000b001'
const FILE = '01970000-0000-7000-8000-0000000c0001'
const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, createdBy: null, updatedBy: null }
const at = '2026-11-01T00:00:00Z'
const local = { _local: { serverRev: 1, pending: false } }
const field = (key: string) => configFields.find((f) => f.key === key)!
/** The fixture's statuses and a lead status. */
const withLeads: StatusRow[] = [
  ...statuses,
  { ...statuses.find((s) => s.itemType === 'idea' && s.isDefault)!, id: 's-lead-new', itemType: 'lead', name: 'New' },
]

describe('duplicating an item (doc 23 §6)', () => {
  let db: PgpmDb
  let repo: Repo

  beforeEach(async () => {
    db = memoryDb()
    repo = new Repo({ db: () => db, userId: () => ANA })
    await seedConfig(db)
    await db.synced('persons').put({ id: PERSON, displayName: 'Petra', isActive: true, ...local } as never)
  })
  afterEach(async () => {
    await db.delete()
  })

  /**
   * A project from *AI use case* that ran a while: started 2027-01-10, its scope cleared, notes with an embedded image, the
   * first gate decided with its criteria done, a person on it and on a milestone, a link to an ambition.
   */
  async function project(): Promise<{ source: Stored<ItemRow>; ambition: Stored<ItemRow> }> {
    await db.synced('files').put({
      ...synced,
      ...local,
      id: FILE,
      createdAt: at,
      updatedAt: at,
      itemId: null,
      mapId: null,
      purpose: 'embedded',
      fileName: 'chart.png',
      contentType: 'image/png',
      sizeBytes: 6,
      sha256: '1'.repeat(64),
      status: 'available',
    } as never)
    const made = await repo.transaction(async (tx) => {
      const source = await createConfiguredItem(tx, {
        type: 'project',
        title: 'Invoice recognition',
        statusId: 's-project-poc',
        shares: [{ groupId: G_TEAM, access: 'edit' }],
        templateId,
        startDate: '2027-01-10',
        values: { description: 'Read the invoices.', color: '#16a34a', projectEndDate: '2027-06-30' },
      })
      const ambition = await createItem(tx, {
        type: 'project',
        title: 'AI ambition',
        statusId: 's-project-poc',
        shares: [],
      })
      await addLink(tx, source.id, ambition.id, 'contributes_to')
      await assignPerson(tx, source.id, PERSON, 'Responsible')
      await setFieldValue(tx, source.id, field('scope'), null)
      return { source, ambition }
    })
    await db.synced('files').update(FILE, { itemId: made.source.id })
    await repo.transaction(async (tx) => {
      await setFieldValue(tx, made.source.id, field('notes_md'), `![Chart](/api/v1/files/${FILE}/chart.png)`)
      const [gate] = await milestonesOf(db, made.source.id)
      await tx.patch('milestones', gate!.id, { status: 'done', decision: 'go', decisionNote: 'Fine.' })
      for (const d of await dodItemsOf(db, gate!.id)) await tx.patch('dod_items', d.id, { state: 'done', note: 'Yes.' })
    })
    const [, prototype] = await milestonesOf(db, made.source.id)
    await assignToMilestone(repo, prototype!.id, PERSON, 'Builder')
    await db.outbox.clear()
    return { source: (await db.synced('items').get(made.source.id)) as Stored<ItemRow>, ambition: made.ambition }
  }

  it('copies a project in one batch: sections and values as they are, files, milestones starting over, links – and moves the dates with the start', async () => {
    const { source, ambition } = await project()
    const { item, copied } = await duplicateItem(repo, source.id, statuses, {
      title: 'Copy of Invoice recognition',
      shares: [{ groupId: G_TEAM, access: 'edit' }],
      startDate: '2027-01-24',
    })
    expect(item).toMatchObject({
      type: 'project',
      title: 'Copy of Invoice recognition',
      color: '#16a34a',
      statusId: 's-project-preparing',
      projectTemplateId: templateId,
      projectStartDate: '2027-01-24',
      projectEndDate: '2027-07-14',
      originItemId: null,
      statusLine: null,
    })
    expect(item.description).toBe('Read the invoices.')
    expect(copied).toMatchObject({ files: 1, milestones: 3, assignments: 0, links: 1 })

    // The sections in the original's order; its values; the scope it cleared stays empty (no default).
    expect((await itemSectionsOf(db, item.id)).map((s) => s.sectionId)).toEqual(
      (await itemSectionsOf(db, source.id)).map((s) => s.sectionId),
    )
    const values = new Map((await fieldValuesOf(db, item.id)).map((v) => [v.fieldId, v.value]))
    expect(values.get('f-is_ai_system')).toBe(true)
    expect(values.has('f-scope')).toBe(false)
    // The embedded image: a copy of the project's own, the text pointing at it.
    const [image] = (await db.synced('files').where('itemId').equals(item.id).toArray()) as unknown as FileRow[]
    expect(image).toMatchObject({ purpose: 'embedded', sha256: '1'.repeat(64) })
    expect(values.get('f-notes_md')).toBe(`![Chart](/api/v1/files/${image!.id}/chart.png)`)

    // Milestones and gates: two weeks later, planned, pending, every criterion open again; no persons.
    const milestones = await milestonesOf(db, item.id)
    expect(milestones.map((m) => [m.title, m.dueDate, m.status, m.decision ?? null])).toEqual([
      ['Ready for test', '2027-01-24', 'planned', 'pending'],
      ['Prototype built', '2027-02-21', 'planned', null],
      ['PoC decision', '2027-03-21', 'planned', 'pending'],
    ])
    expect(milestones[0]).toMatchObject({ onGoStatusId: 's-project-poc', decisionNote: null })
    const criteria = await dodItemsOf(db, milestones[0]!.id)
    expect(criteria.map((d) => [d.text, d.state, d.note ?? null])).toEqual([
      ['Key persons defined', 'open', null],
      ['Test phase prepared', 'open', null],
    ])
    expect(await milestoneAssignmentsOf(db, milestones[1]!.id)).toEqual([])
    expect(await assignmentsOf(db, item.id)).toEqual([])
    const links = (
      (await db.synced('item_links').where('fromItemId').equals(item.id).toArray()) as unknown as ItemLinkRow[]
    ).map((l) => [l.toItemId, l.relation])
    expect(links).toEqual([[ambition.id, 'contributes_to']])

    // One batch; the original unchanged.
    const outbox = await db.outbox.toArray()
    expect(new Set(outbox.map((e) => e.batch)).size).toBe(1)
    expect(outbox.some((e) => e.id === source.id)).toBe(false)
  })

  it('takes the persons along when asked, and leaves out milestones and links when not', async () => {
    const { source } = await project()
    const withPersons = await duplicateItem(repo, source.id, statuses, {
      title: 'With the team',
      shares: [],
      persons: true,
    })
    expect(withPersons.item.projectStartDate).toBe('2027-01-10')
    expect((await assignmentsOf(db, withPersons.item.id)).map((a) => [a.personId, a.role])).toEqual([
      [PERSON, 'Responsible'],
    ])
    const [, prototype] = await milestonesOf(db, withPersons.item.id)
    expect((await milestoneAssignmentsOf(db, prototype!.id)).map((a) => [a.personId, a.role])).toEqual([
      [PERSON, 'Builder'],
    ])
    expect(prototype!.dueDate).toBe('2027-02-07')

    const bare = await duplicateItem(repo, source.id, statuses, {
      title: 'Bare',
      shares: [],
      milestones: false,
      links: false,
    })
    expect(bare.copied).toMatchObject({ milestones: 0, links: 0, assignments: 0 })
    expect(await milestonesOf(db, bare.item.id)).toEqual([])
  })

  it('copies a note’s pin and a lead’s figures; an idea gets only the sections the original has', async () => {
    const { note, lead, idea } = await repo.transaction(async (tx) => ({
      note: await createItem(tx, { type: 'note', title: 'Note', shares: [], values: { pinned: true } }),
      lead: await createItem(tx, {
        type: 'lead',
        title: 'Lead',
        statusId: 's-lead-new',
        shares: [],
        values: { leadOrganisation: 'ACME', leadValue: 12000, leadProbability: 40 },
      }),
      // No sections at all, though *Value* and *Feasibility* are default for ideas.
      idea: await createItem(tx, { type: 'idea', title: 'Idea', statusId: 's-idea-new', shares: [] }),
    }))
    expect((await duplicateItem(repo, note.id, statuses, { title: 'Note 2', shares: [] })).item).toMatchObject({
      type: 'note',
      pinned: true,
      statusId: null,
    })
    expect((await duplicateItem(repo, lead.id, withLeads, { title: 'Lead 2', shares: [] })).item).toMatchObject({
      leadOrganisation: 'ACME',
      leadValue: 12000,
      leadProbability: 40,
      leadCurrency: 'CHF',
    })
    const copy = (await duplicateItem(repo, idea.id, statuses, { title: 'Idea 2', shares: [] })).item
    expect(await itemSectionsOf(db, copy.id)).toEqual([])
  })

  it('starts a project without a start when the start is cleared: the end and due dates stay', async () => {
    const { source } = await project()
    const { item } = await duplicateItem(repo, source.id, statuses, { title: 'No start', shares: [], startDate: null })
    expect(item).toMatchObject({ projectStartDate: null, projectEndDate: '2027-06-30' })
    expect((await milestonesOf(db, item.id)).map((m) => m.dueDate)).toEqual(
      (await milestonesOf(db, source.id)).map((m) => m.dueDate),
    )
  })

  it('leaves the images of a section the user can’t edit with the original: the server would refuse them', async () => {
    const { source } = await project()
    // *Data & platform* holds the notes and their image; the user may read it, not edit it (docs/14 §2.6).
    await db.synced('files').update(FILE, { sectionId: 'sec-data' })
    await db.synced('sections').update('sec-data', { canEdit: false })
    // The description shows the image too: it keeps pointing at the original's.
    const description = `See ![Chart](/api/v1/files/${FILE}/chart.png)`
    await db.synced('items').update(source.id, { description })

    const { item, copied } = await duplicateItem(repo, source.id, statuses, { title: 'Copy', shares: [] })
    expect(copied.files).toBe(0)
    expect(await db.synced('files').where('itemId').equals(item.id).toArray()).toEqual([])
    expect(item.description).toBe(description)
    expect((await fieldValuesOf(db, item.id)).some((v) => v.fieldId === 'f-notes_md')).toBe(false)
    const outbox = await db.outbox.toArray()
    expect(outbox.some((e) => e.table === 'files')).toBe(false)
  })

  it('says how many files it left out: an attachment still uploading from another device', async () => {
    const { source } = await project()
    await db.synced('files').put({
      ...synced,
      ...local,
      id: '01970000-0000-7000-8000-0000000c0002',
      createdAt: at,
      updatedAt: at,
      itemId: source.id,
      mapId: null,
      purpose: 'attachment',
      fileName: 'brief.pdf',
      contentType: 'application/pdf',
      sizeBytes: 4,
      sha256: '2'.repeat(64),
      status: 'pending',
    } as never)
    const { item, copied, leftOut } = await duplicateItem(repo, source.id, statuses, { title: 'Copy', shares: [] })
    expect(copied.files).toBe(1)
    expect(leftOut).toEqual({ files: 1 })
    const copies = (await db.synced('files').where('itemId').equals(item.id).toArray()) as unknown as FileRow[]
    expect(copies.map((f) => f.fileName)).toEqual(['chart.png'])
  })

  it('refuses an initiative, read access and a missing Create right', async () => {
    const { source } = await project()
    const noProjects = (right: AreaLevel) => right.join(':') !== 'Projects:Create'
    await expect(
      duplicateItem(repo, source.id, statuses, { title: 'X', shares: [], allows: noProjects }),
    ).rejects.toThrow('takes Projects: Create')
    await db.synced('items').put({ ...source, access: 'read' })
    await expect(duplicateItem(repo, source.id, statuses, { title: 'X', shares: [] })).rejects.toThrow(
      'not duplicate it',
    )
    await db.synced('items').put({ ...source, type: 'initiative', access: 'manage' })
    await expect(duplicateItem(repo, source.id, statuses, { title: 'X', shares: [] })).rejects.toThrow(
      'aren’t duplicated',
    )
  })
})

describe('duplicating a milestone or gate (doc 23 §7)', () => {
  let db: PgpmDb
  let repo: Repo

  beforeEach(async () => {
    db = memoryDb()
    repo = new Repo({ db: () => db, userId: () => ANA })
    await seedConfig(db)
    await db.synced('persons').put({ id: PERSON, displayName: 'Petra', isActive: true, ...local } as never)
  })
  afterEach(async () => {
    await db.delete()
  })

  it('puts *Copy of …* right after it, with its criteria open and its persons, starting over', async () => {
    const source = await repo.transaction((tx) =>
      createConfiguredItem(tx, {
        type: 'project',
        title: 'P',
        statusId: 's-project-poc',
        shares: [],
        templateId,
        startDate: '2027-01-10',
      }),
    )
    const [gate, next] = await milestonesOf(db, source.id)
    await repo.transaction(async (tx) => {
      await tx.patch('milestones', gate!.id, { decision: 'go', color: '#dc2626' })
      for (const d of await dodItemsOf(db, gate!.id)) await tx.patch('dod_items', d.id, { state: 'done' })
    })
    await assignToMilestone(repo, gate!.id, PERSON)

    const copy = await duplicateMilestone(repo, gate!.id)
    const list = await milestonesOf(db, source.id)
    expect(list.map((m) => m.id)).toEqual([gate!.id, copy.id, next!.id, list[3]!.id])
    expect(copy).toMatchObject({
      kind: 'gate',
      title: 'Copy of Ready for test',
      dueDate: '2027-01-10',
      color: '#dc2626',
      status: 'planned',
      decision: 'pending',
      onGoStatusId: 's-project-poc',
    })
    expect((await dodItemsOf(db, copy.id)).map((d) => d.state)).toEqual(['open', 'open'])
    expect((await milestoneAssignmentsOf(db, copy.id)).map((a) => [a.personId, a.role])).toEqual([
      [PERSON, 'Review board'],
    ])

    await db.synced('items').put({ ...(await db.synced('items').get(source.id))!, access: 'report' } as never)
    await expect(duplicateMilestone(repo, gate!.id)).rejects.toThrow()
  })
})
