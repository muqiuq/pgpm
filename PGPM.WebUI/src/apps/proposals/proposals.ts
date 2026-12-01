import { valueError } from '@/domain/fields/fieldWidget'
import { buildCatalogue } from '@/local/catalogue'
import type { PgpmDb, StoredRow } from '@/local/db'
import { setFieldValue, addSection } from '@/local/fields'
import { addLink, createItem, selectableStatuses, defaultStatus } from '@/local/items'
import { addMilestone, setDodState } from '@/local/milestones'
import { repo, type RepoTransaction } from '@/local/repo'
import type {
  Access,
  DodState,
  FieldDefinitionRow,
  ItemLinkRow,
  ItemRow,
  ItemType,
  LinkRelation,
  ReportTypeRow,
  SectionRow,
  StatusRow,
} from '@/local/rows'
import { itemKey } from '@/local/rows'
import type { ShareSpec } from '@/api/sync'
import type { Proposal } from '../sandbox/app'

/**
 * An app's proposals (docs/25-apps.md §8.3; PLM's proposals.js): what a press proposed, described field by field and
 * checked with PGPM's own rules and the viewer's access before anything is saved — refused ones say why —, then applied
 * after the user confirms, through the outbox in one batch whose entries say which app proposed them (`via`), so the server
 * checks the Write flag and the right, and the History names the app. A row changed since the run is refused, never
 * overwritten ("Changed since the run: run again"). *Save new without asking* saves only what one Undo takes back whole:
 * creates, changes of those new rows, links to them.
 */

export type ProposalGroup = 'new' | 'changed' | 'linked' | 'removed'

export interface PreparedProposal {
  index: number
  proposal: Proposal
  group: ProposalGroup
  /** `Note "Kick-off"`, `P-0012 AI chatbot`, `P-0012 → depends on → I-3`. */
  label: string
  /** `Status: Idea → Prototype`, a new object's fields. */
  details: string[]
  refusal: string | null
  /** Removals are unticked by default; refused ones can't be ticked. */
  ticked: boolean
  line: number | null
  /** The rows it changes, with the rev the run saw: changed since → refused on apply. */
  seen: { table: string; id: string; rev: number }[]
}

const ITEM_TYPES: readonly ItemType[] = ['note', 'idea', 'lead', 'project']
const RELATIONS: readonly LinkRelation[] = ['contributes_to', 'learning_of', 'depends_on', 'related']
const ITEM_KEYS = new Set(['title', 'description', 'statusLine', 'status', 'fields'])
const MILESTONE_KEYS = new Set(['title', 'due', 'done', 'status', 'description'])
const NEW_KEYS = new Set([
  'title',
  'description',
  'statusLine',
  'status',
  'fields',
  'item',
  'type',
  'short',
  'date',
  'due',
  'kind',
  'body',
])

const short = (value: unknown) => {
  const text = value === null || value === undefined ? '—' : typeof value === 'string' ? value : JSON.stringify(value)
  return text.length > 80 ? `${text.slice(0, 79)}…` : text
}

interface Lookup {
  db: PgpmDb
  items: Map<string, StoredRow & ItemRow>
  statuses: StatusRow[]
  catalogue: ReturnType<typeof buildCatalogue>
  sectionById: Map<string, SectionRow>
  reportTypes: ReportTypeRow[]
  /** Provisional ids of this press's creates. */
  created: Set<string>
}

async function lookup(db: PgpmDb, proposals: readonly Proposal[]): Promise<Lookup> {
  const [items, statuses, sections, fields, reportTypes] = await Promise.all([
    db.synced('items').toArray(),
    db.synced('statuses').toArray(),
    db.synced('sections').toArray(),
    db.synced('field_definitions').toArray(),
    db.synced('report_types').toArray(),
  ])
  const live = <T extends StoredRow>(rows: StoredRow[]) => rows.filter((r) => !r.deleted) as T[]
  const catalogue = buildCatalogue(
    live(sections) as unknown as SectionRow[],
    live(fields) as unknown as FieldDefinitionRow[],
  )
  return {
    db,
    items: new Map(live<StoredRow & ItemRow>(items).map((i) => [i.id, i])),
    statuses: live(statuses) as unknown as StatusRow[],
    catalogue,
    sectionById: new Map(catalogue.sections.map((s) => [s.id, s])),
    reportTypes: live(reportTypes) as unknown as ReportTypeRow[],
    created: new Set(proposals.flatMap((p) => (p.kind === 'create' ? [p.temp_id] : []))),
  }
}

const itemLabel = (item: ItemRow) => `${itemKey(item)} ${item.title}`
const may = (access: Access | 'none' | null | undefined, needed: Access) => {
  const order: Access[] = ['read', 'report', 'edit', 'manage']
  return !!access && access !== 'none' && order.indexOf(access) >= order.indexOf(needed)
}

/** The table a row of the device lives in, by id: items, milestones, dod_items, status_reports, item_links. */
async function rowOf(db: PgpmDb, id: string): Promise<{ table: string; row: StoredRow } | null> {
  for (const table of ['items', 'milestones', 'dod_items', 'status_reports', 'item_links']) {
    const row = await db.synced(table).get(id)
    if (row && !row.deleted) return { table, row }
  }
  return null
}

/** Describes and checks the proposals of a press, in PLM's order of groups. */
export async function prepareProposals(db: PgpmDb, proposals: readonly Proposal[]): Promise<PreparedProposal[]> {
  const l = await lookup(db, proposals)
  const out: PreparedProposal[] = []
  for (const [index, p] of proposals.entries()) {
    out.push(await prepareOne(l, index, p))
  }
  const order: Record<ProposalGroup, number> = { new: 0, changed: 1, linked: 2, removed: 3 }
  return out.sort((a, b) => order[a.group] - order[b.group] || a.index - b.index)
}

async function prepareOne(l: Lookup, index: number, p: Proposal): Promise<PreparedProposal> {
  const base = { index, proposal: p, line: p.line, seen: [] as PreparedProposal['seen'] }
  const refused = (group: ProposalGroup, label: string, refusal: string, details: string[] = []): PreparedProposal => ({
    ...base,
    group,
    label,
    details,
    refusal,
    ticked: false,
  })
  switch (p.kind) {
    case 'create': {
      const fields = p.fields
      const title = typeof fields.title === 'string' ? fields.title.trim() : ''
      const label = `${p.type[0]!.toUpperCase()}${p.type.slice(1)} “${title || '…'}”`
      const details = Object.entries(fields)
        .filter(([k]) => k !== 'title')
        .map(([k, v]) =>
          k === 'fields' && v && typeof v === 'object'
            ? Object.entries(v)
                .map(([f, x]) => `${f}: ${short(x)}`)
                .join(', ')
            : `${k}: ${short(v)}`,
        )
      const unknown = Object.keys(fields).filter((k) => !NEW_KEYS.has(k))
      if (unknown.length) return refused('new', label, `An app can’t set ${unknown.join(', ')}.`, details)
      if (ITEM_TYPES.includes(p.type as ItemType)) {
        if (!title) return refused('new', label, 'A title is needed.', details)
        const status = typeof fields.status === 'string' ? fields.status : null
        if (status && !selectableStatuses(l.statuses, p.type as ItemType).some((s) => s.name === status)) {
          return refused('new', label, `“${status}” is no status of a ${p.type}.`, details)
        }
        const bad = fieldProblem(l, fields.fields, p.type as ItemType)
        if (bad) return refused('new', label, bad, details)
        return { ...base, group: 'new', label, details, refusal: null, ticked: true }
      }
      if (p.type === 'report' || p.type === 'milestone') {
        const itemId = typeof fields.item === 'string' ? fields.item : ''
        const item = l.items.get(itemId)
        if (!item) return refused('new', label, 'The item isn’t on this device (or you can’t see it).', details)
        if (p.type === 'report' && !may(item.access, 'report'))
          return refused('new', label, 'You can’t write reports on this item.', details)
        if (p.type === 'milestone' && !may(item.access, 'edit'))
          return refused('new', label, 'You can’t change this item.', details)
        if (!title) return refused('new', label, 'A title is needed.', details)
        if (p.type === 'report') {
          const type = typeof fields.type === 'string' ? fields.type : null
          if (!type || !l.reportTypes.some((t) => t.name === type && t.appliesTo.includes(item.type as never))) {
            return refused(
              'new',
              label,
              `A report type of a ${item.type}: ${l.reportTypes
                .filter((t) => t.appliesTo.includes(item.type as never))
                .map((t) => t.name)
                .join(', ')}.`,
              details,
            )
          }
        }
        return { ...base, group: 'new', label: `${label} on ${itemLabel(item)}`, details, refusal: null, ticked: true }
      }
      return refused(
        'new',
        label,
        `An app creates notes, ideas, leads, projects, reports and milestones, not ${p.type}.`,
        details,
      )
    }
    case 'update': {
      if (l.created.has(p.id)) {
        return {
          ...base,
          group: 'new',
          label: `The new ${p.id}`,
          details: Object.entries(p.patch).map(([k, v]) => `${k}: ${short(v)}`),
          refusal: null,
          ticked: true,
        }
      }
      const found = await rowOf(l.db, p.id)
      if (!found) return refused('changed', p.id, 'Not on this device (deleted, or you can’t see it).')
      const seen = [{ table: found.table, id: p.id, rev: found.row.rev as number }]
      if (found.table === 'items') {
        const item = found.row as StoredRow & ItemRow
        const label = itemLabel(item)
        const details: string[] = []
        for (const [key, value] of Object.entries(p.patch)) {
          if (!ITEM_KEYS.has(key)) return { ...refused('changed', label, `An app can’t change ${key}.`), seen }
          if (key === 'status') {
            const before = l.statuses.find((s) => s.id === item.statusId)?.name ?? '—'
            if (!selectableStatuses(l.statuses, item.type, item.statusId).some((s) => s.name === value)) {
              return { ...refused('changed', label, `“${short(value)}” is no status of this ${item.type}.`), seen }
            }
            details.push(`Status: ${before} → ${short(value)}`)
          } else if (key === 'fields') {
            const bad = fieldProblem(l, value, item.type)
            if (bad) return { ...refused('changed', label, bad), seen }
            for (const [f, v] of Object.entries((value ?? {}) as Record<string, unknown>))
              details.push(`${l.catalogue.fieldByKey.get(f)?.label ?? f}: → ${short(v)}`)
          } else {
            details.push(`${key}: ${short((item as Record<string, unknown>)[key])} → ${short(value)}`)
          }
        }
        if (!may(item.access, 'edit'))
          return { ...refused('changed', label, 'You can’t change this item.', details), seen }
        return { ...base, group: 'changed', label, details, refusal: null, ticked: true, seen }
      }
      if (found.table === 'milestones') {
        const item = l.items.get(found.row.itemId as string)
        const label = `Milestone “${found.row.title as string}”${item ? ` of ${itemKey(item)}` : ''}`
        const unknown = Object.keys(p.patch).filter((k) => !MILESTONE_KEYS.has(k))
        if (unknown.length) return { ...refused('changed', label, `An app can’t change ${unknown.join(', ')}.`), seen }
        if (!item || !may(item.access, 'edit'))
          return { ...refused('changed', label, 'You can’t change this project.'), seen }
        return {
          ...base,
          group: 'changed',
          label,
          details: Object.entries(p.patch).map(([k, v]) => `${k}: → ${short(v)}`),
          refusal: null,
          ticked: true,
          seen,
        }
      }
      if (found.table === 'dod_items') {
        const label = `Criterion “${found.row.text as string}”`
        if (Object.keys(p.patch).some((k) => k !== 'state' && k !== 'note'))
          return { ...refused('changed', label, 'A criterion’s state and note only.'), seen }
        return {
          ...base,
          group: 'changed',
          label,
          details: Object.entries(p.patch).map(([k, v]) => `${k}: → ${short(v)}`),
          refusal: null,
          ticked: true,
          seen,
        }
      }
      if (found.table === 'status_reports') {
        const label = `Report “${found.row.title as string}”`
        if (Object.keys(p.patch).some((k) => k !== 'reviewed' && k !== 'reviewNote'))
          return { ...refused('changed', label, 'A report’s review only.'), seen }
        return {
          ...base,
          group: 'changed',
          label,
          details: Object.entries(p.patch).map(([k, v]) => `${k}: → ${short(v)}`),
          refusal: null,
          ticked: true,
          seen,
        }
      }
      return refused('changed', p.id, 'An app can’t change this.')
    }
    case 'delete': {
      const found = await rowOf(l.db, p.id)
      if (!found) return refused('removed', p.id, 'Already deleted, or not on this device.')
      const label =
        found.table === 'items'
          ? itemLabel(found.row as StoredRow & ItemRow)
          : `${found.table.replace('_', ' ')} “${(found.row.title ?? found.row.text ?? p.id) as string}”`
      if (!['items', 'milestones', 'status_reports'].includes(found.table))
        return refused('removed', label, 'An app deletes items, milestones and reports.')
      if (found.table === 'items' && !may((found.row as StoredRow & ItemRow).access, 'manage'))
        return refused('removed', label, 'Deleting needs manage access.')
      return {
        ...base,
        group: 'removed',
        label,
        details: ['To the Trash'],
        refusal: null,
        ticked: false,
        seen: [{ table: found.table, id: p.id, rev: found.row.rev as number }],
      }
    }
    case 'link':
    case 'unlink': {
      const relation = (p.relation ?? 'related') as LinkRelation
      const a = l.items.get(p.a)
      const b = l.items.get(p.b)
      const label = `${a ? itemKey(a) : l.created.has(p.a) ? 'the new one' : p.a} → ${relation.replace('_', ' ')} → ${b ? itemKey(b) : l.created.has(p.b) ? 'the new one' : p.b}`
      const group: ProposalGroup = p.kind === 'link' ? 'linked' : 'removed'
      if (!RELATIONS.includes(relation)) return refused(group, label, `The kind is ${RELATIONS.join(', ')}.`)
      if ((!a && !l.created.has(p.a)) || (!b && !l.created.has(p.b)))
        return refused(group, label, 'Both items must be on this device.')
      if (a && !may(a.access, 'edit')) return refused(group, label, 'You can’t change the first item.')
      return { ...base, group, label, details: [], refusal: null, ticked: p.kind === 'link' }
    }
  }
}

/** Why a set of field values doesn't fit (unknown keys, a section one can't edit), or null. */
function fieldProblem(l: Lookup, values: unknown, type: ItemType): string | null {
  if (values === undefined || values === null) return null
  if (typeof values !== 'object') return 'fields is an object: { key: value }.'
  for (const key of Object.keys(values)) {
    const field = l.catalogue.fieldByKey.get(key)
    if (!field) return `${key} is no field you can see.`
    if (field.type === 'score') return `${key} is a score: it is computed.`
    const section = l.sectionById.get(field.sectionId)
    if (!section || !section.appliesTo.includes(type as never)) return `${key} doesn’t apply to ${type}s.`
    if (section.canEdit === false) return `You can’t edit ${section.name}.`
    const problem = valueError(field, fieldValueOf(field, (values as Record<string, unknown>)[key]))
    if (problem) return `${field.label} (${key}): ${problem}${optionHint(field)}`
  }
  return null
}

type Option = { id: string; label?: string; archived?: boolean }
const optionsOf = (field: FieldDefinitionRow): Option[] =>
  Array.isArray(field.config?.options) ? (field.config!.options as Option[]) : []

/**
 * A field's value as the app wrote it, as PGPM stores it: apps read a choice by its label (the datasets give labels),
 * so a label of a select or multi-select becomes its option's id; ids and everything else stay.
 */
export function fieldValueOf(field: FieldDefinitionRow, value: unknown): unknown {
  if (field.type !== 'select' && field.type !== 'multiselect') return value
  const options = optionsOf(field)
  const idOf = (v: unknown) =>
    typeof v === 'string' && !options.some((o) => o.id === v) ? (options.find((o) => o.label === v)?.id ?? v) : v
  return Array.isArray(value) ? value.map(idOf) : idOf(value)
}

/** For a refused choice: the labels it takes. */
function optionHint(field: FieldDefinitionRow): string {
  const options = optionsOf(field).filter((o) => !o.archived)
  return options.length ? ` It takes: ${options.map((o) => o.label ?? o.id).join(', ')}.` : ''
}

export interface ApplyResult {
  applied: number
  refused: { label: string; reason: string; line: number | null }[]
  /** The rows made, by the proposal's provisional id (for Undo). */
  created: Map<string, { table: string; id: string }>
}

/**
 * Applies the ticked, unrefused proposals (docs/25-apps.md §8.3): creates, updates, unlinks, links, deletes — PLM's order —,
 * each checked again against the row the run saw; one outbox batch with `via`. One failure doesn't stop the rest.
 */
export async function applyProposals(
  db: PgpmDb,
  prepared: readonly PreparedProposal[],
  app: { id: string; version: number },
  shares: readonly ShareSpec[],
): Promise<ApplyResult> {
  const result: ApplyResult = { applied: 0, refused: [], created: new Map() }
  const l = await lookup(
    db,
    prepared.map((p) => p.proposal),
  )
  const rank = { create: 0, update: 1, unlink: 2, link: 3, delete: 4 } as const
  const todo = prepared
    .filter((p) => p.ticked && !p.refusal)
    .sort((a, b) => rank[a.proposal.kind] - rank[b.proposal.kind] || a.index - b.index)
  const via = { app: app.id, version: app.version }
  const real = (id: string) => result.created.get(id)?.id ?? id
  for (const one of todo) {
    try {
      for (const seen of one.seen) {
        const now = await db.synced(seen.table).get(seen.id)
        if (!now || now.deleted || (now.rev as number) !== seen.rev)
          throw new Error('Changed since the run: run again.')
      }
      await repo.transaction((tx) => applyOne(tx, l, one.proposal, real, result, shares), { via })
      result.applied++
    } catch (e) {
      result.refused.push({ label: one.label, reason: e instanceof Error ? e.message : String(e), line: one.line })
    }
  }
  return result
}

async function applyOne(
  tx: RepoTransaction,
  l: Lookup,
  p: Proposal,
  real: (id: string) => string,
  result: ApplyResult,
  shares: readonly ShareSpec[],
): Promise<void> {
  switch (p.kind) {
    case 'create': {
      const f = p.fields
      if (ITEM_TYPES.includes(p.type as ItemType)) {
        const type = p.type as ItemType
        const status =
          typeof f.status === 'string'
            ? selectableStatuses(l.statuses, type).find((s) => s.name === f.status)
            : defaultStatus(l.statuses, type)
        const item = await createItem(tx, {
          type,
          title: String(f.title),
          shares,
          statusId: status?.id ?? null,
          values: {
            ...(typeof f.description === 'string' ? { description: f.description } : {}),
            ...(typeof f.statusLine === 'string' ? { statusLine: f.statusLine } : {}),
          },
        })
        result.created.set(p.temp_id, { table: 'items', id: item.id })
        await setFields(tx, l, item.id, f.fields)
        return
      }
      const itemId = real(String(f.item))
      if (p.type === 'milestone') {
        const m = await addMilestone(tx, itemId, {
          kind: f.kind === 'gate' ? 'gate' : 'milestone',
          title: String(f.title),
          dueDate: typeof f.due === 'string' ? f.due : null,
          description: typeof f.description === 'string' ? f.description : null,
        })
        result.created.set(p.temp_id, { table: 'milestones', id: m.id })
        return
      }
      const item = l.items.get(itemId)
      const type = l.reportTypes.find((t) => t.name === f.type)
      const report = await tx.create('status_reports', {
        itemId,
        typeId: type?.id,
        title: String(f.title),
        summary: typeof f.short === 'string' ? f.short : String(f.title),
        body: typeof f.body === 'string' ? f.body : null,
        occurredOn: typeof f.date === 'string' ? f.date : new Date().toISOString().slice(0, 10),
        level: 1,
        statusLine: null,
      })
      void item
      result.created.set(p.temp_id, { table: 'status_reports', id: report.id })
      return
    }
    case 'update': {
      const id = real(p.id)
      const found = await rowOf(tx.db, id)
      if (!found) throw new Error('Not on this device any more.')
      if (found.table === 'items') {
        const item = found.row as StoredRow & ItemRow
        const values: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(p.patch)) {
          if (key === 'status')
            values.statusId = selectableStatuses(l.statuses, item.type, item.statusId).find((s) => s.name === value)?.id
          else if (key !== 'fields') values[key] = value
        }
        if (Object.keys(values).length) await tx.patch('items', id, values)
        await setFields(tx, l, id, p.patch.fields)
      } else if (found.table === 'milestones') {
        const values: Record<string, unknown> = {}
        for (const [key, value] of Object.entries(p.patch)) {
          if (key === 'due') values.dueDate = value
          else if (key === 'done') values.status = value ? 'done' : 'planned'
          else values[key] = value
        }
        await tx.patch('milestones', id, values)
      } else if (found.table === 'dod_items') {
        await setDodStateTx(tx, id, p.patch.state as DodState, p.patch.note as string | undefined)
      } else if (found.table === 'status_reports') {
        const values: Record<string, unknown> = {}
        if ('reviewed' in p.patch) values.reviewState = p.patch.reviewed ? 'reviewed' : 'pending'
        if ('reviewNote' in p.patch) values.reviewNote = p.patch.reviewNote
        await tx.patch('status_reports', id, values)
      }
      return
    }
    case 'delete': {
      const found = await rowOf(tx.db, real(p.id))
      if (!found) throw new Error('Already deleted.')
      await tx.remove(found.table, found.row.id)
      return
    }
    case 'link': {
      await addLink(tx, real(p.a), real(p.b), (p.relation ?? 'related') as LinkRelation)
      return
    }
    case 'unlink': {
      const a = real(p.a)
      const b = real(p.b)
      const links = (await tx.db
        .synced('item_links')
        .where('fromItemId')
        .equals(a)
        .toArray()) as unknown as (StoredRow & ItemLinkRow)[]
      const link = links.find((x) => !x.deleted && x.toItemId === b && (!p.relation || x.relation === p.relation))
      if (!link) throw new Error('Not linked.')
      await tx.remove('item_links', link.id)
      return
    }
  }
}

/** A criterion's state inside the transaction (milestones.ts's helper takes the repository). */
async function setDodStateTx(tx: RepoTransaction, id: string, state: DodState, note?: string) {
  if (!['open', 'done', 'na'].includes(state)) throw new Error('A criterion is open, done or na.')
  await tx.patch('dod_items', id, note === undefined ? { state } : { state, note })
}
void setDodState

/** The field values, their sections added first where the item doesn't have them yet. */
async function setFields(tx: RepoTransaction, l: Lookup, itemId: string, values: unknown) {
  if (!values || typeof values !== 'object') return
  for (const [key, value] of Object.entries(values as Record<string, unknown>)) {
    const field = l.catalogue.fieldByKey.get(key)
    if (!field) throw new Error(`${key} is no field you can see.`)
    const section = l.sectionById.get(field.sectionId)
    if (section) await addSection(tx, itemId, section, l.catalogue)
    await setFieldValue(tx, itemId, field, fieldValueOf(field, value), { section })
  }
}

/** What *Save new without asking* saves at once (PLM's unaskedKind): creates, changes of new rows, links to new rows. */
export function isUnasked(p: Proposal, created: ReadonlySet<string>): boolean {
  if (p.kind === 'create') return true
  if (p.kind === 'update') return created.has(p.id)
  if (p.kind === 'link') return created.has(p.a) || created.has(p.b)
  return false
}

/** Undo of what was saved without asking (PLM's undoSaved): to the Trash, those changed since kept. */
export async function undoSaved(
  db: PgpmDb,
  saved: readonly { table: string; id: string; rev: number }[],
): Promise<{ removed: number; kept: string[]; gone: number }> {
  let removed = 0
  let gone = 0
  const kept: string[] = []
  for (const s of saved) {
    const row = await db.synced(s.table).get(s.id)
    if (!row || row.deleted) {
      gone++
      continue
    }
    if ((row.rev as number) > s.rev) {
      kept.push((row.title as string) ?? s.id)
      continue
    }
    await repo.remove(s.table, s.id)
    removed++
  }
  return { removed, kept, gone }
}
