import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { memoryDb } from '@/test/memoryDb'
import { applyResults } from './apply'
import type { PgpmDb } from './db'
import { FilePipeline } from './files'
import type { ImageTools } from './images'
import {
  attentionCounts,
  backPath,
  fileIdsIn,
  lastReports,
  liveSelection,
  mayChangeReport,
  mayDeleteReport,
  mayReopenReview,
  mayReview,
  mayWriteReports,
  milestoneChoices,
  milestoneType,
  newDraftKey,
  newDrafts,
  overrideWarning,
  parseDraft,
  reportChanges,
  reportedMilestones,
  reportOnRoute,
  reportOutcome,
  reportRow,
  reportsOf,
  reviewGroups,
  reviewPreset,
  reviewStateOf,
  saveReport,
  submitReport,
  typesFor,
  validateReport,
  withCompleted,
  withMet,
  withSuggestedType,
  withTemplate,
  type MilestoneChoice,
  type ReportDraft,
  type ReportForm,
} from './reports'
import { Repo } from './repo'
import type { DodItemRow, MilestoneRow, ReportTypeRow, StatusReportRow, Stored } from './rows'
import { uuidv7 } from './uuid'

const me = '01970000-0000-7000-8000-000000000101'
const other = '01970000-0000-7000-8000-000000000102'

const type = (id: string, more: Partial<ReportTypeRow> = {}): ReportTypeRow =>
  ({
    id,
    name: id,
    description: null,
    icon: 'pi-clock',
    color: '#d97706',
    appliesTo: ['idea', 'lead', 'project'],
    needsAttention: false,
    bodyTemplate: null,
    sortOrder: 10,
    isArchived: false,
    deleted: false,
    ...more,
  }) as ReportTypeRow

const report = (id: string, more: Partial<StatusReportRow> = {}): StatusReportRow =>
  ({
    id,
    itemId: 'p1',
    typeId: 'progress',
    title: id,
    summary: 'What happened.',
    body: null,
    occurredOn: '2026-11-20',
    level: 1,
    statusLine: null,
    createdAt: '2026-11-20T10:00:00.000Z',
    createdBy: me,
    deleted: false,
    rev: 1,
    reviewState: 'pending',
    ...more,
  }) as StatusReportRow

const form = (more: Partial<ReportForm> = {}): ReportForm => ({
  typeId: 'delay',
  title: 'Vendor contract signed two weeks late',
  summary: 'The PoC start moves.',
  body: '',
  occurredOn: '2026-11-27',
  level: 1,
  updateStatusLine: false,
  statusLine: '',
  completes: [],
  meets: [],
  ...more,
})

describe('status reports on the device (doc 16)', () => {
  it('sorts newest first: by when it happened, then by creation, without deleted ones', () => {
    const rows = [
      report('older', { occurredOn: '2026-11-01' }),
      report('later-written', { occurredOn: '2026-11-20', createdAt: '2026-11-21T08:00:00.000Z' }),
      report('first-written', { occurredOn: '2026-11-20', createdAt: '2026-11-20T08:00:00.000Z' }),
      report('gone', { occurredOn: '2026-12-01', deleted: true }),
    ]
    const db = memoryDb()
    return (async () => {
      await db.synced('status_reports').bulkPut(rows as never[])
      expect((await reportsOf(db, 'p1')).map((r) => r.id)).toEqual(['later-written', 'first-written', 'older'])
      const last = await lastReports(db, ['p1', 'p2'])
      expect(last.get('p1')?.id).toBe('later-written')
      expect(last.has('p2')).toBe(false)
      await db.delete()
    })()
  })

  it('offers the live types that apply to the item type, and an edited report keeps its own', () => {
    const types = [
      type('progress'),
      type('delay', { appliesTo: ['project'] }),
      type('contact', { appliesTo: ['lead'] }),
      type('old', { isArchived: true }),
    ]
    expect(typesFor(types, 'project').map((t) => t.id)).toEqual(['progress', 'delay'])
    expect(typesFor(types, 'lead').map((t) => t.id)).toEqual(['progress', 'contact'])
    expect(typesFor(types, 'idea', 'old').map((t) => t.id)).toEqual(['progress', 'old'])
  })

  it('counts the reports of types that need attention within the days', () => {
    const types = [type('delay', { needsAttention: true }), type('progress')]
    const now = new Date(2026, 10, 28, 12).getTime()
    const counts = attentionCounts(
      [
        report('a', { typeId: 'delay', occurredOn: '2026-11-27' }),
        report('b', { typeId: 'delay', occurredOn: '2026-10-29' }),
        report('c', { typeId: 'delay', occurredOn: '2026-10-28' }),
        report('d', { typeId: 'progress', occurredOn: '2026-11-27' }),
        report('e', { typeId: 'delay', occurredOn: '2026-11-27', itemId: 'p2', deleted: true }),
      ],
      types,
      30,
      now,
    )
    expect([...counts]).toEqual([['p1', 2]])
  })

  it('lets report access write, the author or a manager change, the author delete within 24 hours', () => {
    expect(mayWriteReports({ type: 'project', access: 'report' })).toBe(true)
    expect(mayWriteReports({ type: 'idea', access: 'edit' })).toBe(true)
    expect(mayWriteReports({ type: 'project', access: 'read' })).toBe(false)
    expect(mayWriteReports({ type: 'note', access: 'manage' })).toBe(false)
    const mine = report('r', { createdBy: me, createdAt: '2026-11-27T10:00:00.000Z' })
    expect(mayChangeReport(mine, 'report', me)).toBe(true)
    expect(mayChangeReport(mine, 'read', me)).toBe(false)
    expect(mayChangeReport(mine, 'edit', other)).toBe(false)
    expect(mayChangeReport(mine, 'manage', other)).toBe(true)
    const soon = Date.parse('2026-11-28T09:59:00.000Z')
    const late = Date.parse('2026-11-28T10:01:00.000Z')
    expect(mayDeleteReport(mine, 'report', me, soon)).toBe(true)
    expect(mayDeleteReport(mine, 'report', me, late)).toBe(false)
    expect(mayDeleteReport(mine, 'manage', other, late)).toBe(true)
    expect(mayDeleteReport(mine, 'edit', other, soon)).toBe(false)
  })

  it('checks the form as the server does', () => {
    const types = [type('delay', { appliesTo: ['project'] }), type('old', { isArchived: true })]
    const check = (f: ReportForm, more: Partial<Parameters<typeof validateReport>[1]> = {}) =>
      validateReport(f, { itemType: 'project', clearance: 1, types, isNew: true, ...more })
    expect(check(form())).toEqual({})
    expect(check(form({ typeId: null })).typeId).toBe('Pick a type.')
    expect(check(form({ typeId: 'old' })).typeId).toContain('isn’t offered')
    expect(check(form(), { itemType: 'idea' }).typeId).toContain('ideas')
    expect(check(form({ typeId: 'old' }), { isNew: false }).typeId).toBeUndefined()
    expect(check(form({ title: '  ' })).title).toBe('A title is needed.')
    expect(check(form({ title: 'Two\nlines' })).title).toBe('One line only.')
    expect(check(form({ title: 'x'.repeat(201) })).title).toContain('200')
    expect(check(form({ summary: '' })).summary).toBeDefined()
    expect(check(form({ summary: 'First.\nSecond.' })).summary).toBeUndefined()
    expect(check(form({ summary: 'y'.repeat(501) })).summary).toContain('500')
    expect(check(form({ occurredOn: '' })).occurredOn).toBe('A date.')
    expect(check(form({ level: 2 })).level).toBe('At most your clearance.')
    expect(check(form({ level: 2 }), { clearance: 2 }).level).toBeUndefined()
    expect(check(form({ updateStatusLine: true, statusLine: ' ' })).statusLine).toBeDefined()
    expect(check(form({ updateStatusLine: true, statusLine: 'PoC on 3 Dec' }))).toEqual({})
    expect(
      check(form({ updateStatusLine: true, statusLine: 'All fine' }), { itemType: 'idea', types: [type('delay')] })
        .statusLine,
    ).toBe('Only projects have a status line.')
  })

  it('fills an empty long description with the type’s template, never a written one', () => {
    const delay = type('delay', { bodyTemplate: '## What is late\n\n## Why\n' })
    expect(withTemplate(form({ typeId: null }), delay)).toMatchObject({
      typeId: 'delay',
      body: '## What is late\n\n## Why\n',
    })
    expect(withTemplate(form({ body: 'Mine' }), delay).body).toBe('Mine')
    expect(withTemplate(form({ body: '' }), type('progress')).body).toBe('')
  })

  it('finds the files a text names', () => {
    const a = uuidv7()
    const b = uuidv7()
    expect([...fileIdsIn(`![x](/api/v1/files/${a}/x.png) and [minutes](/api/v1/files/${b}/m.pdf)`)]).toEqual([a, b])
    expect(fileIdsIn('no files').size).toBe(0)
  })

  it('makes an edit one patch of what changed, against what it started from', () => {
    const base = { typeId: 'delay', title: 'Old', summary: 'S.', body: null, occurredOn: '2026-11-27', level: 1 }
    expect(
      reportChanges(form({ typeId: 'delay', title: 'New', summary: 'S.', occurredOn: '2026-11-27' }), base),
    ).toEqual({
      title: 'New',
    })
    expect(
      reportChanges(
        form({ typeId: 'delay', title: 'Old', summary: 'S.', body: 'Body', occurredOn: '2026-11-27' }),
        base,
      ),
    ).toEqual({
      body: 'Body',
    })
  })
})

describe('writing a report (doc 16 §2.2)', () => {
  let db: PgpmDb
  let repo: Repo
  let files: FilePipeline
  const images: ImageTools = { describe: async () => ({ width: 4, height: 3, thumbnail: null }) }
  const drafts = { remove: (key: string) => db.drafts.delete(key) }

  beforeEach(async () => {
    db = memoryDb()
    repo = new Repo({ db: () => db, userId: () => me })
    files = new FilePipeline({
      db: () => db,
      repo,
      online: () => false,
      images,
      objectUrls: { create: () => 'blob:x', revoke: () => {} },
    })
    await db.synced('items').put({ id: 'p1', type: 'project', title: 'P', access: 'report' } as never)
  })
  afterEach(async () => {
    await db.delete()
  })

  /** A new report's draft with a held PDF and a held image, of which the text names `named`. */
  async function written(named: 'both' | 'pdf') {
    const id = uuidv7()
    const key = newDraftKey('p1', id)
    const held: ReportDraft['files'] = []
    const sink = files.heldSink(key, (f) => held.push(f))
    const pdf = await sink.store(
      new File([new Uint8Array([37, 80, 68, 70])], 'minutes.pdf', { type: 'application/pdf' }),
      'attachment',
    )
    const png = await sink.store(new File([new Uint8Array([1, 2, 3])], 'old.png', { type: 'image/png' }), 'attachment')
    const body = named === 'both' ? `[minutes](${pdf!.url}) [old](${png!.url})` : `[minutes](${pdf!.url})`
    const draft: ReportDraft = {
      id,
      itemId: 'p1',
      form: form({ body, updateStatusLine: true, statusLine: 'PoC starts on 3 Dec' }),
      files: held,
    }
    await db.drafts.put({ key, revision: null, text: JSON.stringify(draft), savedAt: new Date().toISOString() })
    return { draft, key, pdf: pdf!, png: png! }
  }

  it('holds a new report’s files without a row, keeps them through the sweep, and lists the draft', async () => {
    const { draft, key, pdf } = await written('both')
    expect(await db.synced('files').count()).toBe(0)
    expect((await db.blobs.get(pdf.id))?.held).toBe(key)
    expect(await files.sweep()).toBe(0)
    expect(await db.blobs.count()).toBe(2)
    expect((await newDrafts(db, 'p1')).map((d) => d.draft.id)).toEqual([draft.id])
    expect(parseDraft('not json')).toBeNull()
    // A draft gone (swept, discarded): its held bytes go too.
    await db.drafts.delete(key)
    expect(await files.sweep()).toBe(2)
  })

  it('submits offline: the report first, then the files its text names, in one batch; the draft goes', async () => {
    const { draft, key, pdf, png } = await written('pdf')
    await submitReport({ repo, files, drafts }, draft, 'project')
    const outbox = await db.outbox.orderBy('seq').toArray()
    expect(outbox.map((e) => [e.table, e.op])).toEqual([
      ['status_reports', 'insert'],
      ['files', 'insert'],
    ])
    expect(new Set(outbox.map((e) => e.batch)).size).toBe(1)
    expect(outbox[0]!.row).toMatchObject({
      id: draft.id,
      itemId: 'p1',
      typeId: 'delay',
      statusLine: 'PoC starts on 3 Dec',
      level: 1,
    })
    expect(outbox[1]!.row).toMatchObject({ id: pdf.id, itemId: 'p1', reportId: draft.id, purpose: 'attachment' })
    expect((await db.blobs.get(pdf.id))?.held).toBeUndefined()
    expect(await db.blobs.get(png.id), 'a file the text no longer names').toBeUndefined()
    expect(await db.drafts.get(key)).toBeUndefined()
    expect((await reportsOf(db, 'p1')).map((r) => r.id)).toEqual([draft.id])
  })

  it('keeps a report the server refused as a draft, its files held again (doc 16 §2.2)', async () => {
    const { draft: written_, pdf } = await written('pdf')
    const draft = { ...written_, form: { ...written_.form, completes: ['m1'], meets: ['d1', 'd2'] } }
    await submitReport({ repo, files, drafts }, draft, 'project')
    const sent = await db.outbox.orderBy('seq').toArray()
    expect(sent[0]!.row).toMatchObject({ completesMilestones: ['m1'], meetsCriteria: ['d1', 'd2'] })
    const summary = await db.transaction(
      'rw',
      [...db.syncedTables(), db.outbox, db.conflicts, db.drafts, db.blobs, db.uploads, db.meta],
      () =>
        applyResults(
          db,
          sent,
          [
            {
              mutationId: sent[0]!.mutationId,
              status: 'rejected',
              code: 'missing_access',
              message: 'You need report access to the item.',
            },
            {
              mutationId: sent[1]!.mutationId,
              status: 'rejected',
              code: 'parent_missing',
              message: 'The report doesn’t exist.',
            },
          ] as never,
          [],
        ),
    )
    expect(summary.rejected).toEqual([expect.objectContaining({ table: 'status_reports', kept: true })])
    expect(await db.synced('status_reports').count()).toBe(0)
    expect(await db.synced('files').count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
    const [kept] = await newDrafts(db, 'p1')
    expect(kept?.draft).toMatchObject({ id: draft.id, refused: 'You need report access to the item.' })
    expect(kept?.draft.form).toMatchObject({
      title: draft.form.title,
      updateStatusLine: true,
      statusLine: 'PoC starts on 3 Dec',
      completes: ['m1'],
      meets: ['d1', 'd2'],
    })
    expect(kept?.draft.files.map((f) => f.id)).toEqual([pdf.id])
    expect((await db.blobs.get(pdf.id))?.held).toBe(kept?.key)
  })

  it('saves an edit as one patch with the old values', async () => {
    await db.synced('status_reports').put({ ...report('r1'), _local: { serverRev: 1, pending: false } } as never)
    const base = {
      typeId: 'progress',
      title: 'r1',
      summary: 'What happened.',
      body: null,
      occurredOn: '2026-11-20',
      level: 1,
    }
    expect(
      await saveReport(
        repo,
        'r1',
        form({ typeId: 'progress', title: 'r1 (edited)', summary: 'What happened.', occurredOn: '2026-11-20' }),
        base,
      ),
    ).toBe(true)
    const [entry] = await db.outbox.toArray()
    expect(entry).toMatchObject({
      table: 'status_reports',
      op: 'patch',
      changes: { title: { old: 'r1', new: 'r1 (edited)' } },
    })
    expect(
      await saveReport(
        repo,
        'r1',
        form({ typeId: 'progress', title: 'r1', summary: 'What happened.', occurredOn: '2026-11-20' }),
        base,
      ),
    ).toBe(false)
  })
})

describe('report on milestones (doc 20 §4)', () => {
  const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }
  const milestone = (id: string, more: Partial<MilestoneRow> = {}): Stored<MilestoneRow> =>
    ({
      ...synced,
      id,
      itemId: 'p1',
      kind: 'milestone',
      title: id,
      description: null,
      dueDate: null,
      status: 'planned',
      completedAt: null,
      decision: null,
      decisionNote: null,
      decidedAt: null,
      decidedBy: null,
      onGoStatusId: null,
      onNoGoStatusId: null,
      color: null,
      sortOrder: 'a0',
      ...more,
    }) as Stored<MilestoneRow>
  const criterion = (id: string, milestoneId: string, more: Partial<DodItemRow> = {}): Stored<DodItemRow> =>
    ({
      ...synced,
      id,
      milestoneId,
      text: id,
      state: 'open',
      note: null,
      stateChangedBy: null,
      stateChangedAt: null,
      sortOrder: 'a0',
      ...more,
    }) as Stored<DodItemRow>
  const plan = () =>
    milestoneChoices(
      [
        milestone('mvp', { title: 'MVP live', dueDate: '2027-02-01', sortOrder: 'a1' }),
        milestone('gate', {
          kind: 'gate',
          title: 'PoC decision',
          dueDate: '2026-12-17',
          decision: 'pending',
          sortOrder: 'a2',
        }),
        milestone('proto', { title: 'Prototype built', dueDate: '2026-12-03', status: 'in_progress', sortOrder: 'a3' }),
        milestone('later', { title: 'No date', sortOrder: 'a4' }),
        milestone('done', { status: 'done' }),
        milestone('cancelled', { status: 'cancelled' }),
        milestone('gone', { deleted: true }),
      ],
      [
        criterion('concept', 'proto', { sortOrder: 'a0' }),
        criterion('runs', 'proto', { sortOrder: 'a2' }),
        criterion('data', 'proto', { sortOrder: 'a1' }),
        criterion('met', 'proto', { state: 'done', sortOrder: 'a3' }),
        criterion('goals', 'gate'),
      ],
      [
        { milestoneId: 'proto', personId: 'olga', deleted: false },
        { milestoneId: 'mvp', personId: 'ana', deleted: false },
        { milestoneId: 'later', personId: 'olga', deleted: true },
      ],
      'olga',
    )

  it('offers the open milestones and gates, the user’s own first, then by due date', () => {
    const choices = plan()
    expect(choices.map((c) => [c.milestone.id, c.yours])).toEqual([
      ['proto', true],
      ['gate', false],
      ['mvp', false],
      ['later', false],
    ])
    expect(choices[0]!.open.map((d) => d.id)).toEqual(['concept', 'data', 'runs'])
    expect(choices[0]!.total).toBe(4)
    expect(milestoneChoices([milestone('a')], [], [], null)[0]!.yours).toBe(false)
  })

  it('picks the type suggested for milestone reports and the title when a milestone is ticked completed', () => {
    const types = [
      type('progress'),
      type('old', { forMilestones: true, isArchived: true }),
      type('reached', { forMilestones: true, appliesTo: ['project'], bodyTemplate: '## What was reached\n' }),
    ]
    expect(milestoneType(types)?.id).toBe('reached')
    expect(milestoneType([type('ideas', { forMilestones: true, appliesTo: ['idea'] })])).toBeUndefined()
    const empty = form({ typeId: null, title: '' })
    const ticked = withCompleted(empty, { id: 'proto', title: 'Prototype built' }, true, types)
    expect(ticked).toMatchObject({
      typeId: 'reached',
      title: 'Prototype built reached',
      body: '## What was reached\n',
      completes: ['proto'],
    })
    // What was filled in stays; a type chosen, a title written are the user's.
    expect(withCompleted(ticked, { id: 'proto', title: 'Prototype built' }, false, types)).toMatchObject({
      typeId: 'reached',
      title: 'Prototype built reached',
      completes: [],
    })
    expect(
      withCompleted(
        form({ typeId: 'progress', title: 'Mine' }),
        { id: 'proto', title: 'Prototype built' },
        true,
        types,
      ),
    ).toMatchObject({ typeId: 'progress', title: 'Mine' })
    expect(withSuggestedType(empty, types).typeId).toBe('reached')
    expect(withSuggestedType(empty, [type('progress')]).typeId).toBeNull()
    expect(withMet(withMet(empty, 'data', true), 'runs', true).meets).toEqual(['data', 'runs'])
    expect(withMet(form({ meets: ['data', 'runs'] }), 'data', false).meets).toEqual(['runs'])
  })

  it('warns when criteria stay open, drops what was done meanwhile, and sends the selection with a project’s report', () => {
    const [proto, gate] = plan()
    expect(overrideWarning(proto!, { completes: [], meets: [] })).toBeNull()
    expect(overrideWarning(proto!, { completes: ['proto'], meets: ['concept'] })).toBe(
      '2 criteria still open – the milestone is marked done anyway; this is recorded.',
    )
    expect(overrideWarning(proto!, { completes: ['proto'], meets: ['concept', 'data'] })).toContain(
      '1 criterion still open',
    )
    expect(overrideWarning(proto!, { completes: ['proto'], meets: ['concept', 'data', 'runs'] })).toBeNull()
    expect(overrideWarning(gate!, { completes: ['gate'], meets: [] })).toBeNull()
    expect(
      liveSelection({ completes: ['proto', 'gate', 'done', 'unknown'], meets: ['data', 'met', 'goals', 'x'] }, plan()),
    ).toEqual({ completes: ['proto'], meets: ['data', 'goals'] })
    const draft = { id: 'r1', itemId: 'p1', form: form({ completes: ['proto', 'proto'], meets: ['data'] }), files: [] }
    expect(reportRow(draft, 'project')).toMatchObject({ completesMilestones: ['proto'], meetsCriteria: ['data'] })
    expect(reportRow(draft, 'idea')).toMatchObject({ completesMilestones: [], meetsCriteria: [] })
    const check = (f: ReportForm, itemType: 'project' | 'idea' = 'project') =>
      validateReport(f, { itemType, clearance: 1, types: [type('delay')], isNew: true })
    expect(check(form({ completes: ['proto'] }))).toEqual({})
    expect(check(form({ completes: ['proto'] }), 'idea').completes).toBe('Only projects have milestones.')
    expect(check(form({ meets: Array.from({ length: 201 }, (_, i) => `d${i}`) })).completes).toContain('200')
    // A draft of before keeps working.
    const old = { id: 'r2', itemId: 'p1', form: { ...form(), completes: undefined, meets: undefined }, files: [] }
    expect(parseDraft(JSON.stringify(old))?.form).toMatchObject({ completes: [], meets: [] })
  })

  it('says what a report reports, what its review did, and which reports completed a milestone or wait (doc 21 §4.6)', () => {
    const milestones = new Map([
      ['proto', { id: 'proto', title: 'Prototype built' }],
      ['mvp', { id: 'mvp', title: 'MVP live' }],
    ])
    const dod = new Map([['data', { id: 'data', text: 'Test data', milestoneId: 'proto' }]])
    // To review: what it reports.
    expect(
      reportOutcome(
        { reviewState: 'pending', completesMilestones: ['proto', 'gone'], meetsCriteria: ['data'] },
        milestones,
        dod,
      ),
    ).toEqual({
      awaiting: true,
      completed: [{ id: 'proto', title: 'Prototype built' }],
      met: [{ id: 'data', text: 'Test data', milestoneId: 'proto' }],
      declined: [],
    })
    // Reviewed: what the review applied, and what it declined.
    expect(
      reportOutcome(
        {
          reviewState: 'reviewed',
          completesMilestones: ['proto', 'mvp'],
          acceptedMilestones: ['mvp'],
          acceptedCriteria: [],
        },
        milestones,
        dod,
      ),
    ).toEqual({
      awaiting: false,
      completed: [{ id: 'mvp', title: 'MVP live' }],
      met: [],
      declined: [{ id: 'proto', title: 'Prototype built' }],
    })
    // From before the reviews (no review state): what it completed itself.
    expect(reportOutcome({ completesMilestones: ['proto'] }, milestones, dod)).toMatchObject({
      awaiting: false,
      completed: [{ id: 'proto', title: 'Prototype built' }],
      declined: [],
    })

    const accepted = report('accepted', {
      reviewState: 'reviewed',
      completesMilestones: ['proto'],
      acceptedMilestones: ['proto'],
    }) as Stored<StatusReportRow>
    const old = report('old', { reviewState: undefined, completesMilestones: ['old'] }) as Stored<StatusReportRow>
    const unsynced = {
      ...report('unsynced', { completesMilestones: ['mvp'], occurredOn: '2026-11-25' }),
      _local: { serverRev: null, pending: true },
    } as Stored<StatusReportRow>
    const awaiting = report('awaiting', { completesMilestones: ['gate', 'proto'] }) as Stored<StatusReportRow>
    const declined = report('declined', {
      reviewState: 'reviewed',
      completesMilestones: ['other'],
      acceptedMilestones: [],
    }) as Stored<StatusReportRow>
    const by = reportedMilestones([
      accepted,
      old,
      unsynced,
      awaiting,
      declined,
      report('none') as Stored<StatusReportRow>,
    ])
    expect([...by.entries()].map(([id, r]) => [id, r.report.id, r.state]).sort()).toEqual([
      ['gate', 'awaiting', 'awaiting'],
      ['mvp', 'unsynced', 'unsynced'],
      ['old', 'old', 'accepted'],
      ['proto', 'accepted', 'accepted'],
    ])
  })

  it('reviews: to review first, by who may edit; a reviewed report is done for its author (doc 21 §4.2)', () => {
    const toReview = report('a')
    const reviewed = report('b', { reviewState: 'reviewed' })
    const old = report('c', { reviewState: undefined })
    expect(reviewGroups([reviewed, toReview, old])).toEqual({ toReview: [toReview], reviewed: [reviewed, old] })
    expect(reviewStateOf(old)).toBe('reviewed')
    expect(mayReview({ type: 'project', access: 'edit' })).toBe(true)
    expect(mayReview({ type: 'project', access: 'report' })).toBe(false)
    expect(mayReview({ type: 'note', access: 'manage' })).toBe(false)
    expect(mayReview({ type: 'project', access: 'manage', deleted: true })).toBe(false)
    expect(mayReopenReview('edit')).toBe(false)
    expect(mayReopenReview('manage')).toBe(true)
    expect(mayChangeReport(reviewed, 'report', me)).toBe(false)
    expect(mayChangeReport(reviewed, 'manage', 'someone')).toBe(true)
    expect(mayDeleteReport(reviewed, 'report', me, Date.parse('2026-11-20T11:00:00Z'))).toBe(false)
    // The review's starting point: the claims still open, the stale ones said.
    const choice = (id: string, kind: 'milestone' | 'gate', open: string[] = []) =>
      ({
        milestone: { id, kind } as Stored<MilestoneRow>,
        open: open.map((d) => ({ id: d }) as Stored<DodItemRow>),
        total: open.length,
        yours: false,
      }) as MilestoneChoice
    expect(
      reviewPreset({ completesMilestones: ['proto', 'gone'], meetsCriteria: ['d1', 'done'] }, [
        choice('proto', 'milestone', ['d1']),
        choice('gate', 'gate'),
      ]),
    ).toEqual({ milestones: ['proto'], criteria: ['d1'], stale: ['gone', 'done'] })
  })

  it('opens the new report from where it was asked for, and goes back there only within the app', () => {
    expect(reportOnRoute({ type: 'project', id: 'p1' }, '/projects/p1')).toEqual({
      name: 'project-report-new',
      params: { id: 'p1' },
      query: { back: '/projects/p1' },
    })
    expect(reportOnRoute({ type: 'project', id: 'p1' }, '/projects/p1/milestones', true).query).toEqual({
      back: '/projects/p1/milestones',
      milestones: '1',
    })
    expect(reportOnRoute({ type: 'idea', id: 'i1' }, undefined, 'm1')).toEqual({
      name: 'idea-report-new',
      params: { id: 'i1' },
      query: { milestone: 'm1' },
    })
    expect(backPath('/maps/m1?x=1')).toBe('/maps/m1?x=1')
    expect(backPath('//evil.example.com')).toBeNull()
    expect(backPath('https://evil.example.com')).toBeNull()
    expect(backPath(['/a'])).toBeNull()
  })
})
