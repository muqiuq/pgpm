import { describe, expect, it } from 'vitest'
import type { HistoryChange, HistoryEntry, HistoryOperation } from '@/api/sync'
import { formatDate } from '@/domain/fields/renderValue'
import type { OutboxEntry } from '@/local/outbox'
import {
  byDay,
  collapse,
  dayKey,
  dayLabel,
  entryLines,
  formatValue,
  offlineNote,
  operationLines,
  pendingOperation,
  timeOf,
  whatOptions,
  type Refs,
} from './historyText'

const refs: Refs = {
  's-poc': { kind: 'status', name: 'Prototype / PoC', archived: false, deleted: false },
  's-old': { kind: 'status', name: 'Preparing test', archived: true, deleted: false },
  'u-ben': { kind: 'user', name: 'Ben Keller', archived: false, deleted: false },
  't-ai': { kind: 'template', name: 'AI use case', archived: false, deleted: true },
  'i-12': { kind: 'item', name: 'P-0012 AI ambition', archived: false, deleted: false },
  'p-anna': { kind: 'person', name: 'Anna Muster', archived: false, deleted: false },
  'rt-delay': { kind: 'report_type', name: 'Delay', archived: false, deleted: false },
  'rt-risk': { kind: 'report_type', name: 'Risk identified', archived: true, deleted: false },
}

const change = (type: string, old: unknown, value: unknown, extra: Partial<HistoryChange> = {}): HistoryChange => ({
  field: 'x',
  label: 'X',
  type,
  old: old as HistoryChange['old'],
  new: value as HistoryChange['new'],
  ...extra,
})

const entry = (
  entity: string,
  action: string,
  subject: string | null,
  changes: HistoryChange[],
  detail?: string,
): HistoryEntry => ({ entity, entityId: `${entity}-1`, action, subject, changes, detail })

let id = 0
const operation = (at: string, entries: HistoryEntry[], extra: Partial<HistoryOperation> = {}): HistoryOperation => ({
  id: `op-${++id}`,
  at,
  clientChangedAt: at,
  user: { id: 'u-ana', name: 'Anna Muster' },
  source: 'ui',
  kind: 'change',
  headline: '',
  summary: null,
  entries,
  refs,
  ...extra,
})

const text = (l: ReturnType<typeof entryLines>[number]) =>
  [l.verb, l.subject, l.label, l.from !== null ? `${l.from} → ${l.to}` : l.to, l.text, l.note && `(${l.note})`]
    .filter(Boolean)
    .join(' ')

describe('historyText: values as the user knows them (docs/11 §2.2)', () => {
  it('reads every type of the catalog', () => {
    expect(formatValue(change('text', null, 'Invoice capture'), 'Invoice capture', refs)).toBe('Invoice capture')
    expect(formatValue(change('text', null, 'x'.repeat(100)), 'x'.repeat(100), refs)).toHaveLength(80)
    expect(formatValue(change('markdown', 'a', 'b'), 'b', refs)).toBe('changed')
    expect(formatValue(change('changed', null, true), true, refs)).toBe('changed')
    expect(formatValue(change('date', null, '2026-11-26'), '2026-11-26', refs)).toBe(formatDate('2026-11-26'))
    expect(formatValue(change('number', null, 15000), 15000, refs)).toBe((15000).toLocaleString())
    expect(formatValue(change('percent', null, 40), 40, refs)).toBe('40 %')
    expect(formatValue(change('bool', true, false), false, refs)).toBe('No')
    expect(formatValue(change('bool', false, true), true, refs)).toBe('Yes')
    expect(formatValue(change('bool', null, null), null, refs)).toBe('No')
    expect(formatValue(change('tags', null, ['ai', 'ocr']), ['ai', 'ocr'], refs)).toBe('ai, ocr')
    expect(formatValue(change('color', null, '#16a34a'), '#16a34a', refs)).toBe('Green')
    expect(formatValue(change('color', null, '#123456'), '#123456', refs)).toBe('#123456')
    expect(formatValue(change('access', null, 'edit'), 'edit', refs)).toBe('edit')
    expect(formatValue(change('milestone_status', null, 'in_progress'), 'in_progress', refs)).toBe('In progress')
    expect(formatValue(change('gate_decision', null, 'no_go'), 'no_go', refs)).toBe('No-go')
    expect(formatValue(change('dod_state', null, 'na'), 'na', refs)).toBe('n/a')
    expect(formatValue(change('text', 'a', null), null, refs)).toBe('–')
  })

  it('names references, marked when archived or deleted, never as ids', () => {
    expect(formatValue(change('status', null, 's-poc'), 's-poc', refs)).toBe('Prototype / PoC')
    expect(formatValue(change('status', null, 's-old'), 's-old', refs)).toBe('Preparing test (archived)')
    expect(formatValue(change('template', null, 't-ai'), 't-ai', refs)).toBe('AI use case (deleted)')
    expect(formatValue(change('user', null, 'u-ben'), 'u-ben', refs)).toBe('Ben Keller')
    expect(formatValue(change('item', null, 'i-12'), 'i-12', refs)).toBe('P-0012 AI ambition')
    expect(formatValue(change('status', null, 'unknown-id'), 'unknown-id', refs)).toBe('–')
    expect(formatValue(change('report_type', null, 'rt-risk'), 'rt-risk', refs)).toBe('Risk identified (archived)')
  })

  it('names confidentiality levels (docs/14)', () => {
    expect(formatValue(change('level', null, 1), 1, refs)).toBe('Normal')
    expect(formatValue(change('level', null, 2), 2, refs)).toBe('Confidential')
    expect(formatValue(change('level', null, 3), 3, refs)).toBe('Strictly confidential')
    expect(formatValue(change('level', 2, null), null, refs)).toBe('–')
  })

  it('reads a field value by its field type and configuration', () => {
    const options = {
      options: [
        { id: 'o1', label: 'Low', points: 1 },
        { id: 'o2', label: 'High' },
      ],
    }
    const select = change('select', 'o1', 'o2', { config: options })
    expect(formatValue(select, 'o1', refs)).toBe('Low (+1)')
    expect(formatValue(select, 'o9', refs)).toBe('(removed option)')
    expect(formatValue(change('multiselect', null, ['o2', 'o1'], { config: options }), ['o2', 'o1'], refs)).toBe(
      'Low (+1), High',
    )
    const rating = change('rating', 2, 4, { config: { min: 0, max: 5, allowNa: true, labels: { '4': 'good' } } })
    expect(formatValue(rating, 4, refs)).toBe('4 / 5 (good)')
    expect(formatValue(rating, 'na', refs)).toBe('n/a')
    expect(formatValue(change('number', null, 1.5, { config: { unit: 'FTE', decimals: 1 } }), 1.5, refs)).toBe(
      `${(1.5).toLocaleString(undefined, { minimumFractionDigits: 1 })} FTE`,
    )
    expect(formatValue(change('person', null, ['p-anna'], { config: {} }), ['p-anna'], refs)).toBe('Anna Muster')
    expect(formatValue(change('person', null, ['p-gone'], { config: {} }), ['p-gone'], refs)).toBe('Unknown person')
    expect(formatValue(change('bool', null, true, { config: {} }), true, refs)).toBe('Yes')
    expect(formatValue(change('date', null, '2026-12-01', { config: {} }), '2026-12-01', refs)).toBe(
      formatDate('2026-12-01'),
    )
    expect(formatValue(change('markdown', null, '# Plan', { config: {} }), '# Plan', refs)).toBe('changed')
    expect(formatValue(change('text', null, null, { config: {} }), null, refs)).toBe('–')
  })
})

describe('historyText: one line per change', () => {
  it('says a status change with its age, a rating with its scale', () => {
    const status = entry('items', 'update', null, [
      change('status', 's-old', 's-poc', { field: 'statusId', label: 'Status', afterDays: 12 }),
    ])
    expect(entryLines(status, refs).map(text)).toEqual([
      'Status Preparing test (archived) → Prototype / PoC (after 12 days)',
    ])
    const rating = entry('field_values', 'update', 'Feasibility › We have access to the data', [
      change('rating', 2, 4, { field: 'value', label: 'We have access to the data', config: { max: 5 } }),
    ])
    expect(entryLines(rating, refs).map(text)).toEqual(['Rated Feasibility › We have access to the data 2 / 5 → 4 / 5'])
    const comment = entry('field_values', 'update', 'Feasibility › Data', [
      change('text', 'old', 'new', { field: 'comment', label: 'Comment' }),
    ])
    expect(entryLines(comment, refs).map(text)).toEqual(['Changed Feasibility › Data – comment old → new'])
  })

  it('folds long texts into *changed* with the two versions for *Show changes*', () => {
    const description = entry('items', 'update', null, [
      change('markdown', 'Old text', 'New text', { field: 'description', label: 'Description' }),
    ])
    const [l] = entryLines(description, refs)
    expect(text(l!)).toBe('Changed Description changed')
    expect(l!.diff).toEqual({ old: 'Old text', new: 'New text' })
    const note = entry('dod_items', 'update', 'G1 › Proof', [
      change('longtext', null, 'short', { field: 'note', label: 'Note' }),
    ])
    expect(entryLines(note, refs)[0]!.diff).toBeNull()
  })

  it('marks a milestone completed and a criterion met by the report of the operation (doc 20 §4.4)', () => {
    const done = {
      ...entry(
        'milestones',
        'update',
        'Prototype built',
        [change('milestone_status', 'in_progress', 'done', { field: 'status', label: 'Status' })],
        'milestone',
      ),
      byReport: true,
    }
    const met = {
      ...entry('dod_items', 'update', 'Prototype built › Test data', [
        change('dod_state', 'open', 'done', { field: 'state', label: 'State' }),
      ]),
      byReport: true,
    }
    expect(entryLines(done, refs).map((l) => l.note)).toEqual(['by report'])
    expect(entryLines(met, refs).map((l) => [l.verb, l.subject, l.note])).toEqual([
      ['Done', 'Prototype built › Test data', 'by report'],
    ])
    expect(entryLines({ ...done, byReport: null }, refs)[0]!.note).toBeNull()
  })

  it('says what was added and removed below the item, by table', () => {
    const lines = [
      entry('item_sections', 'create', 'Feasibility', []),
      entry('item_sections', 'delete', 'Feasibility', []),
      entry('assignments', 'create', 'Anna Muster', [
        change('text', null, 'Project owner', { field: 'role', label: 'Role' }),
      ]),
      entry('assignments', 'update', 'Anna Muster', [
        change('text', 'Contact', 'Sponsor', { field: 'role', label: 'Role' }),
      ]),
      entry('assignments', 'delete', 'Anna Muster', []),
      entry(
        'milestones',
        'create',
        'G1',
        [change('date', null, '2026-12-12', { field: 'dueDate', label: 'Due' })],
        'gate',
      ),
      entry(
        'milestones',
        'update',
        'G1',
        [change('gate_decision', 'pending', 'go', { field: 'decision', label: 'Decision', lateDays: 3 })],
        'gate',
      ),
      entry(
        'milestones',
        'update',
        'Kick-off',
        [change('milestone_status', 'in_progress', 'done', { field: 'status', label: 'Status' })],
        'milestone',
      ),
      entry('dod_items', 'update', 'G1 › Proof', [
        change('dod_state', 'open', 'done', { field: 'state', label: 'State' }),
      ]),
      entry('dod_items', 'update', 'G1 › Proof', [
        change('dod_state', 'done', 'open', { field: 'state', label: 'State' }),
      ]),
      entry('files', 'create', 'plan.pdf', [], 'attachment'),
      entry('files', 'create', 'chart.png', [], 'embedded'),
      entry('files', 'update', 'plan-v2.pdf', [
        change('text', 'plan.pdf', 'plan-v2.pdf', { field: 'fileName', label: 'File name' }),
      ]),
      entry('files', 'delete', 'plan-v2.pdf', []),
      entry('item_links', 'create', 'contributes to P-0012 AI ambition', []),
      entry('items', 'share', null, [
        change('access', 'read', 'edit', { field: 'share', label: 'Innovation team' }),
        change('access', 'edit', null, { field: 'share', label: 'Board' }),
      ]),
      entry('items', 'conflict', null, [
        change('text', 'Theirs', 'Mine', { field: 'title', label: 'Title', by: 'Ben Keller' }),
      ]),
      entry('items', 'conflict_resolved', null, [
        change('text', null, null, { field: 'title', label: 'Title', resolution: 'mine' }),
      ]),
      entry('field_comments', 'update', 'Field comments', [change('raw', 'a', 'b', { field: 'body', label: 'Body' })]),
    ].flatMap((e) => entryLines(e, refs).map(text))
    expect(lines).toEqual([
      'Added Section Feasibility',
      'Removed Section Feasibility',
      'Assigned Anna Muster as Project owner',
      'Changed Anna Muster Role Contact → Sponsor',
      'Removed Anna Muster',
      `Added Gate G1 due ${formatDate('2026-12-12')}`,
      'Decided Gate G1 Go (3 days late)',
      'Changed Milestone Kick-off Status In progress → Done',
      'Done G1 › Proof',
      'Reopened G1 › Proof',
      'Attached plan.pdf',
      'Image chart.png added to the description',
      'Renamed plan.pdf to plan-v2.pdf',
      'Deleted plan-v2.pdf',
      'Linked contributes to P-0012 AI ambition',
      'Sharing Innovation team read → edit',
      'Sharing Board edit → no access',
      'Conflict Title yours Mine · theirs Theirs (Ben Keller changed it first)',
      'Resolved Title kept mine',
      'Changed Field comments Body a → b',
    ])
  })

  it('says what access a role grants: on the assignment and when the role changes (doc 15)', () => {
    const lines = [
      entry('assignments', 'create', 'Anna Muster', [
        change('text', null, 'Project owner', { field: 'role', label: 'Role' }),
        change('access', null, 'report', { field: 'roleId', label: 'Access' }),
      ]),
      entry('assignments', 'update', 'Anna Muster', [
        change('text', 'Project owner', 'Contact', { field: 'role', label: 'Role' }),
        change('access', 'report', null, { field: 'roleId', label: 'Access' }),
      ]),
      entry('assignments', 'update', 'Ben Keller', [
        change('access', null, 'edit', { field: 'roleId', label: 'Access' }),
      ]),
    ].flatMap((e) => entryLines(e, refs).map(text))
    expect(lines).toEqual([
      'Assigned Anna Muster as Project owner → report access',
      'Changed Anna Muster Role Project owner → Contact',
      'Changed Anna Muster Access report → no access',
      'Changed Ben Keller Access no access → edit',
    ])
  })

  it('says a status report’s write, edits and delete (doc 16 §2.6)', () => {
    const subject = 'Delay – "Vendor contract signed two weeks late"'
    const lines = [
      entry('status_reports', 'create', subject, [
        change('report_type', null, 'rt-delay', { field: 'typeId', label: 'Type' }),
        change('text', null, 'Vendor contract signed two weeks late', { field: 'title', label: 'Title' }),
      ]),
      entry('status_reports', 'update', subject, [
        change('text', 'Vendor contract late', 'Vendor contract signed two weeks late', {
          field: 'title',
          label: 'Title',
        }),
        change('level', 1, 2, { field: 'level', label: 'Confidentiality' }),
      ]),
      entry('status_reports', 'update', 'Risk identified – "Vendor contract signed two weeks late"', [
        change('report_type', 'rt-delay', 'rt-risk', { field: 'typeId', label: 'Type' }),
      ]),
      entry('status_reports', 'update', subject, [
        change('markdown', '## What is late', '## What is late\nThe contract', {
          field: 'body',
          label: 'Long description',
        }),
      ]),
      entry('status_reports', 'delete', subject, []),
      entry('status_reports', 'restore', subject, []),
    ].flatMap((e) => entryLines(e, refs).map(text))
    expect(lines).toEqual([
      `Report ${subject}`,
      `Changed Report ${subject} Title Vendor contract late → Vendor contract signed two weeks late`,
      `Changed Report ${subject} Confidentiality Normal → Confidential`,
      'Changed Report Risk identified – "Vendor contract signed two weeks late" Type Delay → Risk identified (archived)',
      `Changed Report ${subject} Long description changed`,
      `Deleted Report ${subject}`,
      `Restored ${subject}`,
    ])
  })

  it('filters by *Requests*, *Reports* and *Comments* (doc 32), last as on the server', () => {
    expect(whatOptions.map((o) => o.value)).toEqual([
      'content',
      'status',
      'fields',
      'persons',
      'milestones',
      'files',
      'links',
      'sharing',
      'conflicts',
      'requests',
      'reports',
      'comments',
    ])
    expect(whatOptions.at(-1)!.label).toBe('Comments')
  })

  it('lists a create of the item key by key, for *Show details*', () => {
    const op = operation('2026-11-26T15:10:00Z', [
      entry('items', 'create', null, [
        change('text', null, 'Invoice capture', { field: 'title', label: 'Title' }),
        change('template', null, 't-ai', { field: 'projectTemplateId', label: 'Template' }),
      ]),
      entry('item_sections', 'create', 'Feasibility', []),
    ])
    expect(operationLines(op).map(text)).toEqual([
      'Title Invoice capture',
      'Template AI use case (deleted)',
      'Added Section Feasibility',
    ])
  })
})

describe('historyText: collapsing (decision #2)', () => {
  const title = (at: string, old: string, value: string, user = 'u-ana') =>
    operation(at, [entry('items', 'update', null, [change('text', old, value, { field: 'title', label: 'Title' })])], {
      user: { id: user, name: user },
    })

  it('makes one line of one person’s edits of one field within 10 minutes: first old, last new', () => {
    const rows = collapse([
      title('2026-11-28T10:09:00Z', 'Draft 3', 'Final'),
      title('2026-11-28T10:05:00Z', 'Draft 2', 'Draft 3'),
      title('2026-11-28T10:01:00Z', 'Draft', 'Draft 2'),
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0]!.ops).toHaveLength(3)
    expect(text(rows[0]!.lines[0]!)).toBe('Changed Title Draft → Final (3 changes)')
  })

  it('keeps apart other persons, other fields and edits further apart', () => {
    const rows = collapse([
      title('2026-11-28T10:30:00Z', 'D', 'E'),
      title('2026-11-28T10:09:00Z', 'C', 'D'),
      title('2026-11-28T10:08:00Z', 'B', 'C', 'u-ben'),
      operation('2026-11-28T10:07:00Z', [
        entry('items', 'update', null, [change('bool', false, true, { field: 'pinned', label: 'Pinned' })]),
      ]),
      title('2026-11-28T10:06:00Z', 'A', 'B'),
    ])
    expect(rows.map((r) => r.ops.length)).toEqual([1, 1, 1, 1, 1])
  })

  it('carries the first and the last text of a description', () => {
    const description = (at: string, old: string, value: string) =>
      operation(at, [
        entry('items', 'update', null, [
          change('markdown', old, value, { field: 'description', label: 'Description' }),
        ]),
      ])
    const rows = collapse([
      description('2026-11-28T10:02:00Z', 'v2', 'v3'),
      description('2026-11-28T10:01:00Z', 'v1', 'v2'),
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0]!.lines[0]!.diff).toEqual({ old: 'v1', new: 'v3' })
  })
})

describe('historyText: time (docs/11 §2.3)', () => {
  it('notes offline work made more than a minute before it reached the server', () => {
    expect(offlineNote({ at: '2026-11-28T09:05:00Z', clientChangedAt: '2026-11-28T09:04:30Z' })).toBeNull()
    expect(offlineNote({ at: '2026-11-28T09:05:00Z', clientChangedAt: null })).toBeNull()
    const [made, synced] = [timeOf('2026-11-28T08:40:00Z', 'UTC'), timeOf('2026-11-28T09:05:00Z', 'UTC')]
    expect(made).toMatch(/08:40/)
    expect(offlineNote({ at: '2026-11-28T09:05:00Z', clientChangedAt: '2026-11-28T08:40:00Z' }, 'UTC')).toBe(
      `made offline at ${made}, synced at ${synced}`,
    )
    expect(offlineNote({ at: '2026-11-28T09:05:00Z', clientChangedAt: '2026-11-26T08:40:00Z' }, 'UTC')).toBe(
      `made offline on ${formatDate('2026-11-26')} at ${made}, synced at ${synced}`,
    )
  })

  it('groups by the local day: the server’s UTC instants in the browser’s zone', () => {
    const late = '2026-11-26T23:30:00Z'
    expect(dayKey(late, 'Europe/Zurich')).toBe('2026-11-27')
    expect(dayKey(late, 'America/New_York')).toBe('2026-11-26')
    const now = Date.parse('2026-11-28T12:00:00Z')
    expect(dayLabel('2026-11-28', now, 'Europe/Zurich')).toBe('Today')
    expect(dayLabel('2026-11-27', now, 'Europe/Zurich')).toBe('Yesterday')
    expect(dayLabel('2026-11-26', now, 'Europe/Zurich')).toBe(
      new Date(Date.UTC(2026, 10, 26, 12)).toLocaleDateString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }),
    )
    const rows = collapse([
      operation('2026-11-28T08:00:00Z', [entry('item_sections', 'create', 'A', [])]),
      operation(late, [entry('item_sections', 'create', 'B', [])]),
      operation('2026-11-26T22:00:00Z', [entry('item_sections', 'create', 'C', [])]),
    ])
    expect(byDay(rows, now, 'Europe/Zurich').map((d) => [d.label, d.rows.length])).toEqual([
      ['Today', 1],
      ['Yesterday', 1],
      [dayLabel('2026-11-26', now, 'Europe/Zurich'), 1],
    ])
    expect(byDay(rows, now, 'America/New_York').map((d) => d.rows.length)).toEqual([1, 2])
  })
})

describe('historyText: not synced yet', () => {
  it('shows the device’s pending change in the same words, without keys it doesn’t know', () => {
    const patch: OutboxEntry = {
      mutationId: 'm1',
      batch: 'b1',
      table: 'items',
      id: 'n1',
      op: 'patch',
      baseRev: 1,
      changes: {
        statusId: { old: 's-old', new: 's-poc' },
        description: { old: 'a', new: 'b' },
        convertedToItemId: { old: null, new: 'i-12' },
      },
      row: null,
      clientChangedAt: '2026-11-28T10:00:00Z',
    }
    const op = pendingOperation(patch, refs, 'note')
    expect(op.headline).toBeNull()
    expect(operationLines(op).map(text)).toEqual([
      'Status Preparing test (archived) → Prototype / PoC',
      'Changed Content changed',
    ])
    expect(pendingOperation({ ...patch, op: 'insert', changes: null }, refs).headline).toBe('Created on this device')
  })
})
