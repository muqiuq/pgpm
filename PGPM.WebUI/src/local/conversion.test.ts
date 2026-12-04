import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AreaLevel } from '@/api/rights'
import { initiativeStatuses, seedConfig, seedInitiatives, statuses as configStatuses } from '@/test/configFixture'
import { memoryDb } from '@/test/memoryDb'
import { loadCatalogue } from './catalogue'
import type { PgpmDb } from './db'
import { fieldValuesOf, itemSectionsOf } from './fields'
import { FilePipeline, type HeldFile } from './files'
import type { ImageTools } from './images'
import { loadInitiativeForms, submitInitiative } from './initiatives'
import { convertedItem, convertedStatus, convertItem, createItem, noteContent, originChain, valueText } from './items'
import { Repo } from './repo'
import type { AssignmentRow, FieldDefinitionRow, FileRow, ItemRow, ItemShareRow, SectionRow, Stored } from './rows'

const ANA = '01970000-0000-7000-8000-00000000a001'
const PERSON = '01970000-0000-7000-8000-00000000b001'
const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, createdBy: null, updatedBy: null }
const at = '2026-11-01T00:00:00Z'
const local = { _local: { serverRev: 1, pending: false } }

const statuses = [...configStatuses, ...initiativeStatuses]

/** A triager: every target's Create and Initiatives: Triage. */
const triager = (right: AreaLevel) =>
  ['Ideas:Create', 'Projects:Create', 'Notes:Create', 'Initiatives:Triage'].includes(right.join(':'))

/** *Use case profile*: a section of initiatives and ideas (doc 20 §6.8), its values come along into an idea. */
const shared: SectionRow = {
  ...synced,
  id: 'sec-profile',
  createdAt: at,
  updatedAt: at,
  name: 'Use case profile',
  description: null,
  appliesTo: ['initiative', 'idea'],
  defaultFor: [],
  sortOrder: 12,
  collapsedByDefault: false,
  isArchived: false,
  canEdit: true,
}
const field = (key: string, label: string, type: FieldDefinitionRow['type'], config = {}): FieldDefinitionRow => ({
  ...synced,
  id: `f-${key}`,
  createdAt: at,
  updatedAt: at,
  sectionId: shared.id,
  key,
  label,
  helpText: null,
  type,
  config: { allowComment: true, ...config },
  required: false,
  defaultValue: null,
  sortOrder: 5,
  isArchived: false,
})
const dataBasis = field('data_basis', 'Data basis', 'text')

describe('what a converted initiative’s note lists (doc 20 §6.7)', () => {
  it('shows values as the pages do: option labels without points, Yes and No, names, dates', () => {
    const options = {
      options: [
        { id: 'fin', label: 'Finance', points: 5 },
        { id: 'hr', label: 'HR' },
      ],
    }
    expect(valueText(field('unit', 'Unit', 'select', options), 'fin')).toBe('Finance')
    expect(valueText(field('units', 'Units', 'multiselect', options), ['hr', 'fin'])).toBe('Finance, HR')
    expect(valueText(field('pd', 'Personal data', 'bool'), false)).toBe('No')
    expect(valueText(field('pd', 'Personal data', 'bool'), true)).toBe('Yes')
    expect(valueText(field('owner', 'Owner', 'person'), ['p1'], (id) => (id === 'p1' ? 'Petra' : undefined))).toBe(
      'Petra',
    )
    expect(valueText(field('due', 'Due', 'date'), '2026-12-01')).toBe(
      new Date(2026, 11, 1).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }),
    )
    expect(valueText(field('rough', 'Rough value', 'number', { unit: 'CHF' }), 15000)).toBe(
      `${(15000).toLocaleString()} CHF`,
    )
    expect(valueText(field('text', 'Text', 'text'), '  ')).toBe('')
  })

  it('is the description, the heading and the values as a list, several lines indented under their item', () => {
    expect(
      noteContent('Read the invoices.\n', 'From initiative IN-12', [
        { label: 'Which problem does it solve?', text: 'We type them.\nEvery day.' },
        { label: ' Business unit ', text: 'Finance' },
      ]),
    ).toBe(
      'Read the invoices.\n\n## From initiative IN-12\n\n- Which problem does it solve?: We type them.\n  Every day.\n- Business unit: Finance\n',
    )
    expect(noteContent(null, 'From initiative IN-12', [])).toBe('## From initiative IN-12\n')
  })
})

describe('converting an initiative (doc 20 §6.7)', () => {
  let db: PgpmDb
  let repo: Repo
  let files: FilePipeline
  const images: ImageTools = { describe: async () => ({ width: 4, height: 3, thumbnail: null }) }

  beforeEach(async () => {
    db = memoryDb()
    repo = new Repo({ db: () => db, userId: () => ANA })
    files = new FilePipeline({
      db: () => db,
      repo,
      online: () => false,
      images,
      objectUrls: { create: () => 'blob:x', revoke: () => {} },
    })
    await seedConfig(db)
    await seedInitiatives(db)
    await db.synced('sections').put({ ...shared, ...local } as never)
    await db.synced('field_definitions').put({ ...dataBasis, ...local } as never)
    await db.synced('persons').put({ id: PERSON, displayName: 'Ana Muster', userId: ANA, isActive: true } as never)
  })
  afterEach(async () => {
    await db.delete()
  })

  /** An initiative of the AI form, numbered IN-12 as the server would, with a value in *Use case profile* too. */
  async function submitted(held: HeldFile[] = [], notes?: string): Promise<Stored<ItemRow>> {
    const form = (await loadInitiativeForms(db)).byId.get('form-ai')!
    const item = await submitInitiative({ repo, files }, form, {
      title: 'Invoice recognition',
      description: 'Read the invoices for us.',
      values: {
        'f-problem': 'We type every invoice.\nEvery single day.',
        'f-expected_output': 'Booked invoices',
        ...(notes ? { 'f-proposal_notes': notes } : {}),
      },
      files: held,
      personId: PERSON,
    })
    await repo.transaction(async (tx) => {
      await tx.create('item_sections', { itemId: item.id, sectionId: shared.id, sortOrder: 30 })
      await tx.create('field_values', {
        itemId: item.id,
        fieldId: dataBasis.id,
        value: 'ERP exports',
        comment: 'Ask IT',
      })
    })
    const row = (await db.synced('items').get(item.id)) as Stored<ItemRow>
    await db.synced('items').put({ ...row, number: 12 } as never)
    return (await db.synced('items').get(item.id)) as Stored<ItemRow>
  }

  it('into an idea: the sections that apply to ideas with values and comments, its default sections, the Submitter; Accepted', async () => {
    const initiative = await submitted()
    await db.outbox.clear()
    const result = await convertItem(repo, initiative.id, statuses, { to: 'idea', allows: triager })
    expect(result.item).toMatchObject({
      type: 'idea',
      title: 'Invoice recognition',
      description: 'Read the invoices for us.',
      originItemId: initiative.id,
      statusId: 's-idea-new',
    })
    expect(result.sourceStatus?.name).toBe('Accepted')
    expect((await db.synced('items').get(initiative.id))?.statusId).toBe('s-initiative-accepted')
    const catalogue = await loadCatalogue(db)
    // Its default sections and the initiative's that apply to ideas – not Proposal nor Triage.
    expect((await itemSectionsOf(db, result.item.id)).map((s) => catalogue.sectionById.get(s.sectionId)!.name)).toEqual(
      ['Value', 'Feasibility', 'Review board decision', 'Use case profile'],
    )
    const values = await fieldValuesOf(db, result.item.id)
    expect(values.find((v) => v.fieldId === dataBasis.id)).toMatchObject({ value: 'ERP exports', comment: 'Ask IT' })
    expect(values.some((v) => v.fieldId === 'f-problem')).toBe(false)
    // The Submitter comes along (decision #10), with the form's shares.
    const assignments = (await db
      .synced('assignments')
      .where('itemId')
      .equals(result.item.id)
      .toArray()) as unknown as AssignmentRow[]
    expect(assignments).toMatchObject([{ personId: PERSON, role: 'Submitter', roleId: 'role-submitter' }])
    const shares = (await db
      .synced('item_shares')
      .where('itemId')
      .equals(result.item.id)
      .toArray()) as unknown as ItemShareRow[]
    expect(shares).toHaveLength(2)
    // One batch, and converted on the device before the server says so.
    expect(new Set((await db.outbox.toArray()).map((e) => e.batch)).size).toBe(1)
    expect((await convertedItem(db, (await db.synced('items').get(initiative.id)) as ItemRow))?.id).toBe(result.item.id)
    await expect(convertItem(repo, initiative.id, statuses, { to: 'note', allows: triager })).rejects.toThrow(
      'converted already',
    )
    // The idea's origin, and a project made of it: the chain.
    const project = await convertItem(repo, result.item.id, statuses, { to: 'project', allows: triager })
    expect((await originChain(db, project.item)).map((o) => o?.id)).toEqual([result.item.id, initiative.id])
  })

  it('into a note: the description, From initiative IN-12 and the submitted values as text; files, no sections', async () => {
    const held: HeldFile[] = []
    const sink = files.heldSink('new:initiatives:form-ai', (f) => held.push(f))
    const pdf = await sink.store(new File([new Uint8Array([37, 80, 68, 70])], 'brief.pdf'), 'attachment')
    const chart = await sink.store(new File([new Uint8Array([1, 2, 3])], 'chart.png', { type: 'image/png' }), 'image')
    const initiative = await submitted(held, `See ![chart](${chart!.url})`)
    await db.outbox.clear()
    const result = await convertItem(repo, initiative.id, statuses, { to: 'note', title: 'Invoices', allows: triager })
    const copies = (await db.synced('files').where('itemId').equals(result.item.id).toArray()) as unknown as FileRow[]
    const image = copies.find((f) => f.purpose === 'embedded')!
    expect(copies.map((f) => f.fileName).sort()).toEqual(['brief.pdf', 'chart.png'])
    expect(image.sectionId).toBeUndefined()
    expect(copies.some((f) => f.id === pdf!.id || f.id === chart!.id)).toBe(false)
    expect(result.item).toMatchObject({ type: 'note', title: 'Invoices', statusId: null, originItemId: initiative.id })
    // The form's fields with a value, in its order – the preset too, not Use case profile (no form field) nor Triage.
    expect(result.item.description).toBe(
      [
        'Read the invoices for us.',
        '',
        '## From initiative IN-12',
        '',
        '- Which problem does it solve?: We type every invoice.',
        '  Every single day.',
        '- Expected output: Booked invoices',
        '- Source: Initiative form',
        `- Notes: See ![chart](/api/v1/files/${image.id}/chart.png)`,
        '',
      ].join('\n'),
    )
    expect(await itemSectionsOf(db, result.item.id)).toEqual([])
    expect(await fieldValuesOf(db, result.item.id)).toEqual([])
    expect(result.copied).toMatchObject({ files: 2, sections: 0, values: 0, assignments: 1 })
    expect((await db.synced('items').get(initiative.id))?.statusId).toBe('s-initiative-accepted')
  })

  it('refuses what the user may not: another type, without Initiatives: Triage, without the target’s Create', async () => {
    const initiative = await submitted()
    const without = (missing: string) => (right: AreaLevel) => right.join(':') !== missing && triager(right)
    await expect(convertItem(repo, initiative.id, statuses, { to: 'lead' as never, allows: triager })).rejects.toThrow(
      'An initiative doesn’t become a lead.',
    )
    await expect(
      convertItem(repo, initiative.id, statuses, { to: 'idea', allows: without('Initiatives:Triage') }),
    ).rejects.toThrow('Converting an initiative takes Initiatives: Triage.')
    await expect(
      convertItem(repo, initiative.id, statuses, { to: 'note', allows: without('Notes:Create') }),
    ).rejects.toThrow('Converting into a note takes Notes: Create.')
    const idea = await repo.transaction((tx) =>
      createItem(tx, { type: 'idea', title: 'An idea', statusId: 's-idea-new', shares: [] }),
    )
    await expect(convertItem(repo, idea.id, statuses, { to: 'note', allows: triager })).rejects.toThrow(
      'An idea doesn’t become a note.',
    )
    expect(convertedStatus(statuses, 'initiative')?.name).toBe('Accepted')
    expect(
      convertedStatus(
        statuses.map((s) => ({ ...s, isArchived: s.onConvert === true })),
        'idea',
      ),
    ).toBeNull()
  })

  it('into a project: an image of a section the user can’t edit stays with the idea, one of an editable section comes along', async () => {
    // *Confidential*: ideas and projects, the user may read it, not edit it (docs/14 §2.6) – the server refuses its files.
    const confidential: SectionRow = { ...shared, id: 'sec-conf', appliesTo: ['idea', 'project'], canEdit: false }
    const open = { ...field('open_md', 'Open notes', 'markdown'), sectionId: 'sec-data' }
    const secret = { ...field('secret_md', 'Secret notes', 'markdown'), sectionId: confidential.id }
    await db.synced('sections').put({ ...confidential, ...local } as never)
    await db.synced('field_definitions').bulkPut([open, secret].map((f) => ({ ...f, ...local })) as never)
    const idea = await repo.transaction((tx) =>
      createItem(tx, { type: 'idea', title: 'An idea', statusId: 's-idea-new', shares: [] }),
    )
    const image = (id: string, sectionId: string) => ({
      ...synced,
      ...local,
      id,
      createdAt: at,
      updatedAt: at,
      itemId: idea.id,
      mapId: null,
      sectionId,
      purpose: 'embedded',
      fileName: `${id}.png`,
      contentType: 'image/png',
      sizeBytes: 3,
      sha256: id.slice(-1).repeat(64),
      status: 'available',
    })
    await db.synced('files').bulkPut([image('img-a', 'sec-data'), image('img-b', confidential.id)] as never)
    await repo.transaction(async (tx) => {
      await tx.create('item_sections', { itemId: idea.id, sectionId: 'sec-data', sortOrder: 10 })
      await tx.create('item_sections', { itemId: idea.id, sectionId: confidential.id, sortOrder: 20 })
      await tx.create('field_values', { itemId: idea.id, fieldId: open.id, value: '![a](/api/v1/files/img-a/a.png)' })
      await tx.create('field_values', { itemId: idea.id, fieldId: secret.id, value: '![b](/api/v1/files/img-b/b.png)' })
    })
    await db.outbox.clear()

    const result = await convertItem(repo, idea.id, statuses, { to: 'project', allows: triager })
    const copies = (await db.synced('files').where('itemId').equals(result.item.id).toArray()) as unknown as FileRow[]
    expect(copies).toMatchObject([{ fileName: 'img-a.png', sectionId: 'sec-data' }])
    expect(result.copied.files).toBe(1)
    const values = await fieldValuesOf(db, result.item.id)
    expect(values.find((v) => v.fieldId === open.id)?.value).toBe(`![a](/api/v1/files/${copies[0]!.id}/a.png)`)
    expect(values.some((v) => v.fieldId === secret.id)).toBe(false)
  })

  it('ends the chain where an origin is not on the device', async () => {
    const idea = await repo.transaction((tx) =>
      createItem(tx, {
        type: 'idea',
        title: 'From elsewhere',
        statusId: 's-idea-new',
        shares: [],
        values: { originItemId: 'not-here' },
      }),
    )
    expect(await originChain(db, idea)).toEqual([null])
    expect(await originChain(db, { id: 'x', originItemId: null })).toEqual([])
  })
})
