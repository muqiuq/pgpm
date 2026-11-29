import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isProxy, reactive, ref } from 'vue'
import { FakeSyncServer } from '@/test/fakeSyncServer'
import {
  fields,
  G_BOARD,
  G_TEAM,
  initiativeFormFields,
  initiativeFormGroups,
  initiativeForms,
  initiativeFormShares,
  initiativeFields,
  initiativeSections,
  initiativeStatuses,
  sections,
  seedConfig,
  seedInitiatives,
  submitterRole,
} from '@/test/configFixture'
import { memoryDb, until } from '@/test/memoryDb'
import { testClient, type TestClient } from '@/test/syncClient'
import { applyResults, syncScope } from './apply'
import { buildCatalogue, loadCatalogue } from './catalogue'
import type { PgpmDb } from './db'
import { fieldValuesOf, itemSectionsOf } from './fields'
import { FilePipeline, type HeldFile } from './files'
import { createItem } from './items'
import type { ImageTools } from './images'
import {
  askedFields,
  buildInitiativeForms,
  formLabels,
  formsAvailableTo,
  initialValues,
  initiativeDraftKey,
  initiativeDrafts,
  loadInitiativeForms,
  parseInitiativeDraft,
  submissionErrors,
  SubmissionError,
  submitInitiative,
  type InitiativeForm,
} from './initiatives'
import { Repo } from './repo'
import type { AssignmentRow, FileRow, ItemRow, ItemShareRow } from './rows'

const ANA = '01970000-0000-7000-8000-00000000a001'
const PERSON = '01970000-0000-7000-8000-00000000b001'

describe('the initiative forms on the device (doc 20 §6.4)', () => {
  const catalogue = buildCatalogue([...sections, ...initiativeSections], [...fields, ...initiativeFields])
  const rows = {
    forms: initiativeForms,
    fields: initiativeFormFields,
    shares: initiativeFormShares,
    groups: initiativeFormGroups,
  }

  it('has the live forms in order with their fields, shares and groups; archived ones by id only', () => {
    const set = buildInitiativeForms(rows, catalogue)
    expect(set.forms.map((f) => f.form.name)).toEqual(['AI use case proposal', 'General initiative'])
    expect(set.byId.get('form-old')?.form.isArchived).toBe(true)
    const ai = set.byId.get('form-ai')!
    expect(ai.fields.map((f) => [f.field.key, f.row.mode, f.section.name])).toEqual([
      ['problem', 'require', 'Proposal'],
      ['expected_output', 'ask', 'Proposal'],
      ['idea_source', 'preset', 'Proposal'],
      ['proposal_notes', 'ask', 'Proposal'],
      ['business_unit', 'ask', 'Proposal'],
    ])
    expect(askedFields(ai).map((f) => f.field.key)).toEqual([
      'problem',
      'expected_output',
      'proposal_notes',
      'business_unit',
    ])
    expect(ai.shares.map((s) => [s.groupId, s.access])).toEqual([
      [G_TEAM, 'edit'],
      [G_BOARD, 'read'],
    ])
    expect(ai.groupIds).toEqual([])
    expect(set.byId.get('form-general')!.groupIds).toEqual([G_BOARD])
    expect(formLabels(ai.form)).toEqual({ title: 'Name of the use case', description: 'What should AI do?' })
    expect(formLabels(set.byId.get('form-general')!.form)).toEqual({ title: 'Title', description: 'Description' })
    // The asked fields start with their own defaults.
    expect(initialValues(ai)).toEqual({ 'f-expected_output': 'A report' })
  })

  it('leaves out fields the user doesn’t see, archived ones and those of sections not for initiatives', () => {
    const hidden = buildCatalogue(
      [...sections, ...initiativeSections],
      [...fields, ...initiativeFields]
        .filter((f) => f.key !== 'problem')
        .map((f) => (f.key === 'business_unit' ? { ...f, isArchived: true } : f)),
    )
    const odd = { ...initiativeFormFields[0]!, id: 'ff-odd', fieldId: 'f-scope', sortOrder: 5 }
    const set = buildInitiativeForms({ ...rows, fields: [...rows.fields, odd] }, hidden)
    expect(set.byId.get('form-ai')!.fields.map((f) => f.field.key)).toEqual([
      'expected_output',
      'idea_source',
      'proposal_notes',
    ])
  })

  it('offers a form to everyone who may submit unless it names groups, an admin every one, nobody without the right', () => {
    const { forms } = buildInitiativeForms(rows, catalogue)
    const names = (list: readonly InitiativeForm[]) => list.map((f) => f.form.name)
    expect(names(formsAvailableTo(forms, { isAdmin: false, groupIds: [G_TEAM], maySubmit: true }))).toEqual([
      'AI use case proposal',
    ])
    expect(names(formsAvailableTo(forms, { isAdmin: false, groupIds: [G_BOARD], maySubmit: true }))).toEqual([
      'AI use case proposal',
      'General initiative',
    ])
    expect(names(formsAvailableTo(forms, { isAdmin: true, groupIds: [], maySubmit: true }))).toEqual([
      'AI use case proposal',
      'General initiative',
    ])
    expect(formsAvailableTo(forms, { isAdmin: false, groupIds: [G_BOARD], maySubmit: false })).toEqual([])
  })
})

describe('submitting an initiative (doc 20 §6.3)', () => {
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
    await db.synced('persons').put({ id: PERSON, displayName: 'Ana Muster', userId: ANA, isActive: true } as never)
  })
  afterEach(async () => {
    await db.delete()
  })

  const formOf = async (id: string) => (await loadInitiativeForms(db)).byId.get(id)!
  const filled = {
    title: 'Invoice recognition',
    description: 'Read the invoices for us.',
    values: {
      'f-problem': 'We type every invoice.',
      'f-expected_output': 'Booked invoices',
      'f-idea_source': 'workshop',
    },
    personId: PERSON,
  }

  it('writes the whole initiative in one batch: item, the form’s shares, sections, values, Submitter', async () => {
    await seedInitiatives(db)
    const item = await submitInitiative({ repo, files }, await formOf('form-ai'), filled)
    const outbox = await db.outbox.orderBy('seq').toArray()
    expect(new Set(outbox.map((e) => e.batch)).size).toBe(1)
    expect(outbox.map((e) => `${e.op} ${e.table}`)).toEqual([
      'insert items',
      'insert item_shares',
      'insert item_shares',
      'insert item_sections',
      'insert item_sections',
      'insert field_values',
      'insert field_values',
      'insert field_values',
      'insert field_values',
      'insert assignments',
    ])
    expect(outbox[0]!.row).toMatchObject({
      type: 'initiative',
      title: 'Invoice recognition',
      description: 'Read the invoices for us.',
      initiativeFormId: 'form-ai',
      statusId: 's-initiative-submitted',
      color: null,
    })
    expect((await db.synced('items').get(item.id)) as unknown as ItemRow).toMatchObject({ type: 'initiative' })
    // The form's shares, exactly: group and access.
    const shares = (await db
      .synced('item_shares')
      .where('itemId')
      .equals(item.id)
      .toArray()) as unknown as ItemShareRow[]
    expect(shares.map((s) => `${s.groupId} ${s.access}`).sort()).toEqual([`${G_TEAM} edit`, `${G_BOARD} read`].sort())
    // The form's sections first, then those default for initiatives.
    const catalogue = await loadCatalogue(db)
    expect((await itemSectionsOf(db, item.id)).map((s) => catalogue.sectionById.get(s.sectionId)!.name)).toEqual([
      'Proposal',
      'Triage',
    ])
    // The asked values, the preset's (not what was sent for it), the fields' own defaults – none in Triage, which the
    // submitter may not edit; a field left empty stays empty.
    const values = Object.fromEntries(
      (await fieldValuesOf(db, item.id)).map((v) => [catalogue.fieldById.get(v.fieldId)!.key, v.value]),
    )
    expect(values).toEqual({
      problem: 'We type every invoice.',
      expected_output: 'Booked invoices',
      idea_source: 'initiative_form',
      proposal_stage: 'Raw idea',
    })
    const assignments = (await db
      .synced('assignments')
      .where('itemId')
      .equals(item.id)
      .toArray()) as unknown as AssignmentRow[]
    expect(assignments).toMatchObject([{ personId: PERSON, role: 'Submitter', roleId: 'role-submitter' }])
  })

  it('stores the page’s reactive values as plain ones: an asked and a preset multiselect', async () => {
    // The page keeps its values and the forms in refs, so a list arrives as Vue's proxy, which IndexedDB can't clone
    // (DataCloneError on the AI use case proposal's *Strategic advantages*, found end to end).
    await seedInitiatives(db)
    const unit = initiativeFields.find((f) => f.key === 'business_unit')!
    const config = { options: ['efficiency', 'quality', 'legal'].map((id) => ({ id, label: id })) }
    await db.synced('field_definitions').bulkPut([
      { ...unit, id: 'f-advantages', key: 'advantages', label: 'Advantages', type: 'multiselect', config },
      { ...unit, id: 'f-risks', key: 'risks', label: 'Risks', type: 'multiselect', config },
    ] as never)
    const asked = initiativeFormFields.find((f) => f.id === 'ff-unit')!
    await db.synced('initiative_form_fields').bulkPut([
      { ...asked, id: 'ff-advantages', fieldId: 'f-advantages', sortOrder: 60 },
      { ...asked, id: 'ff-risks', fieldId: 'f-risks', mode: 'preset', presetValue: ['legal'], sortOrder: 70 },
    ] as never)
    const form = reactive(await formOf('form-ai'))
    const values = ref<Record<string, unknown>>({ 'f-problem': 'We type every invoice.' })
    values.value = { ...values.value, 'f-advantages': ['efficiency', 'quality'] }
    expect(isProxy(values.value['f-advantages'])).toBe(true)
    const item = await submitInitiative({ repo, files }, form as InitiativeForm, { ...filled, values: values.value })
    const catalogue = await loadCatalogue(db)
    const stored = Object.fromEntries(
      (await fieldValuesOf(db, item.id)).map((v) => [catalogue.fieldById.get(v.fieldId)!.key, v.value]),
    )
    expect(stored).toMatchObject({ advantages: ['efficiency', 'quality'], risks: ['legal'] })
  })

  it('leaves an asked field the submitter emptied empty, without its default', async () => {
    await seedInitiatives(db)
    const item = await submitInitiative({ repo, files }, await formOf('form-ai'), {
      ...filled,
      values: { 'f-problem': 'We type every invoice.', 'f-expected_output': '  ' },
    })
    const catalogue = await loadCatalogue(db)
    const keys = (await fieldValuesOf(db, item.id)).map((v) => catalogue.fieldById.get(v.fieldId)!.key).sort()
    expect(keys).toEqual(['idea_source', 'problem', 'proposal_stage'])
  })

  it('refuses before writing anything: the required ones named, values the field refuses', async () => {
    await seedInitiatives(db)
    const form = await formOf('form-ai')
    const refused = await submitInitiative({ repo, files }, form, { title: ' ', values: {} }).catch((e: unknown) => e)
    expect(refused).toBeInstanceOf(SubmissionError)
    expect((refused as SubmissionError).missing).toEqual([
      'Name of the use case',
      'What should AI do?',
      'Which problem does it solve?',
    ])
    expect((refused as SubmissionError).message).toBe(
      'Missing: Name of the use case, What should AI do?, Which problem does it solve?.',
    )
    expect(Object.keys((refused as SubmissionError).errors)).toEqual(['title', 'description', 'f-problem'])
    expect(submissionErrors(form, { ...filled, values: { 'f-problem': 42 } }).errors).toEqual({
      'f-problem': 'A text.',
    })
    expect(await db.outbox.count()).toBe(0)
    expect(await db.synced('items').count()).toBe(0)
    // A form without a required description and fields: the title alone.
    expect(submissionErrors(await formOf('form-general'), { title: 'Better coffee' })).toEqual({
      errors: {},
      missing: [],
    })
  })

  it('assigns no Submitter without the role, without a person, or to a person the device knows was deleted', async () => {
    await seedInitiatives(db, { submitter: false })
    const first = await submitInitiative({ repo, files }, await formOf('form-ai'), filled)
    expect(await db.synced('assignments').where('itemId').equals(first.id).count()).toBe(0)
    await seedInitiatives(db)
    const gone = '01970000-0000-7000-8000-00000000b009'
    await db.synced('persons').put({ id: gone, displayName: 'Gone', userId: null, deleted: true } as never)
    const second = await submitInitiative({ repo, files }, await formOf('form-ai'), { ...filled, personId: gone })
    expect(await db.synced('assignments').where('itemId').equals(second.id).count()).toBe(0)
    const third = await submitInitiative({ repo, files }, await formOf('form-general'), { title: 'Better coffee' })
    expect(await db.synced('assignments').where('itemId').equals(third.id).count()).toBe(0)
  })

  it('assigns the submitter’s own person whose row the device doesn’t hold yet (a user without data)', async () => {
    await seedInitiatives(db)
    await db.synced('persons').delete(PERSON)
    const item = await submitInitiative({ repo, files }, await formOf('form-ai'), filled)
    const assignments = (await db
      .synced('assignments')
      .where('itemId')
      .equals(item.id)
      .toArray()) as unknown as AssignmentRow[]
    expect(assignments).toMatchObject([{ personId: PERSON, role: 'Submitter', roleId: 'role-submitter' }])
  })

  it('takes files only where the form allows them: attachments, and the images the texts show', async () => {
    await seedInitiatives(db)
    const held: HeldFile[] = []
    const sink = files.heldSink('new:initiatives:form-ai', (f) => held.push(f))
    const pdf = await sink.store(new File([new Uint8Array([37, 80, 68, 70])], 'brief.pdf'), 'attachment')
    const shown = await sink.store(new File([new Uint8Array([1, 2, 3])], 'flow.png', { type: 'image/png' }), 'image')
    const noted = await sink.store(new File([new Uint8Array([4, 5, 6])], 'notes.png', { type: 'image/png' }), 'image')
    const dropped = await sink.store(new File([new Uint8Array([7, 8, 9])], 'old.png', { type: 'image/png' }), 'image')
    const item = await submitInitiative({ repo, files }, await formOf('form-ai'), {
      ...filled,
      description: `Like this: ![flow](${shown!.url})`,
      values: { ...filled.values, 'f-proposal_notes': `![notes](${noted!.url})` },
      files: held,
    })
    const outbox = await db.outbox.orderBy('seq').toArray()
    expect(new Set(outbox.map((e) => e.batch)).size).toBe(1)
    expect(outbox.slice(-3).map((e) => `${e.op} ${e.table}`)).toEqual(['insert files', 'insert files', 'insert files'])
    const rows = (await db.synced('files').where('itemId').equals(item.id).toArray()) as unknown as FileRow[]
    const byId = new Map(rows.map((f) => [f.id, f]))
    expect(byId.get(pdf!.id)).toMatchObject({ purpose: 'attachment', fileName: 'brief.pdf', mapId: null })
    expect(byId.get(pdf!.id)?.reportId).toBeUndefined()
    expect(byId.get(shown!.id)).toMatchObject({ purpose: 'embedded' })
    expect(byId.get(shown!.id)?.sectionId).toBeUndefined()
    // A Markdown field's image belongs to the field's section (docs/14 §2.6).
    expect(byId.get(noted!.id)).toMatchObject({ purpose: 'embedded', sectionId: 'sec-proposal' })
    // An image no text shows stays held, for the caller to drop with its draft.
    expect(byId.has(dropped!.id)).toBe(false)
    expect((await db.blobs.get(pdf!.id))?.held).toBeUndefined()
    expect((await db.blobs.get(dropped!.id))?.held).toBe('new:initiatives:form-ai')

    // A form without attachments refuses them, before anything is written.
    await db.outbox.clear()
    const general = await formOf('form-general')
    await expect(
      submitInitiative({ repo, files }, general, { title: 'Better coffee', files: [held[0]!] }),
    ).rejects.toThrow('General initiative takes no attachments.')
    expect(await db.outbox.count()).toBe(0)
  })

  it('keeps drafts per form, newest first; a broken one is skipped', async () => {
    const put = (formId: string, id: string, savedAt: string, text?: string) =>
      db.drafts.put({
        key: initiativeDraftKey(formId, id),
        revision: null,
        text: text ?? JSON.stringify({ id, formId, title: id, description: '', values: {}, files: [] }),
        savedAt,
      })
    await put('form-ai', 'd1', '2026-11-28T10:00:00.000Z')
    await put('form-ai', 'd2', '2026-11-29T10:00:00.000Z')
    await put('form-ai', 'd3', '2026-11-30T10:00:00.000Z', '{not json')
    await put('form-general', 'd4', '2026-11-30T10:00:00.000Z')
    expect((await initiativeDrafts(db, 'form-ai')).map((d) => [d.key, d.draft.title])).toEqual([
      ['new:initiatives:form-ai:d2', 'd2'],
      ['new:initiatives:form-ai:d1', 'd1'],
    ])
    // Older drafts lack nothing they need.
    expect(parseInitiativeDraft(JSON.stringify({ id: 'd5', formId: 'form-ai' }))).toEqual({
      id: 'd5',
      formId: 'form-ai',
      title: '',
      description: '',
      values: {},
      files: [],
    })
    expect(parseInitiativeDraft('{"id": 1}')).toBeNull()
  })

  it('brings a submission the server refused back as a draft of its form, its files held again (doc 20 §6.3)', async () => {
    await seedInitiatives(db)
    const key = initiativeDraftKey('form-ai', 'd1')
    const held: HeldFile[] = []
    const pdf = await files
      .heldSink(key, (f) => held.push(f))
      .store(new File([new Uint8Array([37, 80, 68, 70])], 'brief.pdf'), 'attachment')
    const item = await submitInitiative({ repo, files }, await formOf('form-ai'), { ...filled, files: held })
    const sent = await db.outbox.orderBy('seq').toArray()
    const summary = await db.transaction('rw', syncScope(db), () =>
      applyResults(
        db,
        sent,
        sent.map((e, i) =>
          i === 0
            ? {
                mutationId: e.mutationId,
                status: 'rejected',
                code: 'daily_limit',
                message: 'You submitted 20 initiatives within the last 24 hours, the most there may be.',
              }
            : { mutationId: e.mutationId, status: 'rejected', code: 'parent_missing', message: 'No item.' },
        ) as never,
        [],
      ),
    )
    expect(summary.rejected).toEqual([
      expect.objectContaining({
        table: 'items',
        kept: true,
        title: 'Invoice recognition',
        message: 'You submitted 20 initiatives within the last 24 hours, the most there may be.',
      }),
    ])
    for (const table of ['items', 'item_shares', 'item_sections', 'field_values', 'assignments', 'files'])
      expect(await db.synced(table).count(), table).toBe(0)
    expect(await db.outbox.count()).toBe(0)
    const [kept] = await initiativeDrafts(db, 'form-ai')
    expect(kept?.key).toBe(initiativeDraftKey('form-ai', item.id))
    expect(kept?.draft).toMatchObject({
      id: item.id,
      formId: 'form-ai',
      title: 'Invoice recognition',
      description: 'Read the invoices for us.',
      refused: 'You submitted 20 initiatives within the last 24 hours, the most there may be.',
      values: { 'f-problem': 'We type every invoice.', 'f-expected_output': 'Booked invoices' },
    })
    expect(kept?.draft.files.map((f) => [f.id, f.purpose])).toEqual([[pdf!.id, 'attachment']])
    expect((await db.blobs.get(pdf!.id))?.held).toBe(kept?.key)
  })
})

describe('a submission through the sync (doc 20 §6.5)', () => {
  let server: FakeSyncServer
  let ana: TestClient

  beforeEach(() => {
    server = new FakeSyncServer()
    server.addUser({ id: ANA, name: 'Ana Muster', groupIds: [] })
    server.addGroup(G_TEAM, 'Innovation team')
    server.addGroup(G_BOARD, 'Review board')
    server.seed('persons', { id: PERSON, displayName: 'Ana Muster', userId: ANA, isActive: true, source: 'manual' })
    const seed = (table: string, rows: readonly object[]) => {
      for (const row of rows) server.seed(table, { ...(row as { id: string }) })
    }
    seed('statuses', initiativeStatuses)
    seed('sections', initiativeSections)
    seed('field_definitions', initiativeFields)
    seed('initiative_forms', initiativeForms)
    seed('initiative_form_fields', initiativeFormFields)
    seed('initiative_form_shares', initiativeFormShares)
    seed('initiative_form_groups', initiativeFormGroups)
    seed('assignment_roles', [submitterRole])
    ana = testClient(server, ANA, { live: false })
  })
  afterEach(async () => {
    await ana.engine.stop()
    await ana.db.delete()
  })

  it('goes out as one batch: the server numbers it, keeps the form’s status and shares, the rest as sent', async () => {
    await ana.engine.sync({ pull: true })
    const form = (await loadInitiativeForms(ana.db)).byId.get('form-ai')!
    expect(form.fields).toHaveLength(5)
    const item = await submitInitiative({ repo: ana.repo }, form, {
      title: 'Invoice recognition',
      description: 'Read the invoices for us.',
      values: { 'f-problem': 'We type every invoice.' },
      personId: PERSON,
    })
    await ana.engine.sync({ pull: true })
    await until(async () => (await ana.db.outbox.count()) === 0, 'the outbox sent')
    expect(server.requests.filter((r) => r.mutations.some((m) => m.id === item.id))).toHaveLength(1)
    expect(server.table('items').get(item.id)).toMatchObject({
      type: 'initiative',
      number: 1,
      initiativeFormId: 'form-ai',
      statusId: 's-initiative-submitted',
      ownerUserId: ANA,
    })
    // The form's shares once each: the batch's merged into the server's.
    const shares = [...server.table('item_shares').values()].filter((s) => s.itemId === item.id && !s.deleted)
    expect(shares.map((s) => `${String(s.groupId)} ${String(s.access)}`).sort()).toEqual(
      [`${G_TEAM} edit`, `${G_BOARD} read`].sort(),
    )
    const local = (await ana.db
      .synced('item_shares')
      .where('itemId')
      .equals(item.id)
      .toArray()) as unknown as ItemShareRow[]
    expect(local.filter((s) => !s.deleted)).toHaveLength(2)
    expect([...server.table('assignments').values()]).toMatchObject([{ itemId: item.id, roleId: 'role-submitter' }])
    expect(await ana.db.synced('items').get(item.id)).toMatchObject({ number: 1, _local: { pending: false } })
    // A share the form doesn't have is refused: a submitter can't route it elsewhere.
    const routed = await ana.repo.transaction((tx) =>
      createItem(tx, {
        type: 'initiative',
        title: 'Routed elsewhere',
        statusId: 's-initiative-review',
        shares: [{ groupId: G_BOARD, access: 'edit' }],
        values: { initiativeFormId: 'form-ai' },
      }),
    )
    await ana.engine.sync({ pull: true })
    expect(server.table('items').get(routed.id)).toMatchObject({ statusId: 's-initiative-submitted' })
    const routedShares = [...server.table('item_shares').values()].filter((s) => s.itemId === routed.id)
    expect(routedShares.map((s) => `${String(s.groupId)} ${String(s.access)}`).sort()).toEqual(
      [`${G_TEAM} edit`, `${G_BOARD} read`].sort(),
    )
    expect(ana.notices.length).toBeGreaterThan(0)
  })

  it('a submission the server refuses (its form archived meanwhile) comes back as a draft, with the reason', async () => {
    await ana.engine.sync({ pull: true })
    const form = (await loadInitiativeForms(ana.db)).byId.get('form-ai')!
    server.table('initiative_forms').get('form-ai')!.isArchived = true
    const item = await submitInitiative({ repo: ana.repo }, form, {
      title: 'Invoice recognition',
      description: 'Read the invoices for us.',
      values: { 'f-problem': 'We type every invoice.' },
      personId: PERSON,
    })
    await ana.engine.sync({ pull: true })
    await until(async () => (await ana.db.outbox.count()) === 0, 'the outbox answered')
    expect(server.table('items').get(item.id)).toBeUndefined()
    expect(await ana.db.synced('items').get(item.id)).toBeUndefined()
    const [kept] = await initiativeDrafts(ana.db, 'form-ai')
    expect(kept?.draft).toMatchObject({
      id: item.id,
      title: 'Invoice recognition',
      refused: 'No such form.',
      values: { 'f-problem': 'We type every invoice.' },
    })
    expect(ana.notices).toEqual([
      expect.objectContaining({
        severity: 'error',
        summary: 'Initiative not submitted',
        detail: 'Invoice recognition: No such form. It is kept as a draft on this device.',
      }),
    ])
  })
})
