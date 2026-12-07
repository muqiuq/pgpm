import { compareMilestones } from '@/domain/milestones'
import type { PgpmDb, StoredRow } from './db'
import type { FilePipeline, HeldFile } from './files'
import type { OutboxEntry } from './outbox'
import type { Repo } from './repo'
import {
  allowsAccess,
  hasReports,
  type Access,
  type AssignmentRow,
  type DodItemRow,
  type FileRow,
  type ItemType,
  type MilestoneRow,
  type ReportItemType,
  type ReportTypeRow,
  type ReviewState,
  type StatusReportRow,
  type Stored,
  type Health,
} from './rows'

/**
 * Status reports on the device (doc 16 §2, §5): an item's reports and the last ones across items, newest first (by
 * *occurred on*, then by creation); who may write, change and delete one (the server's rules, so the buttons say what
 * the push would); the editor's form and its checks; the drafts – crash-safe on this device only, a new report's files
 * held with it (`files.ts` `heldSink`) – and the writes: the submit (the report, then its files, in one outbox batch),
 * the edit, the delete. A new report the server refused at the push (its author lost access meanwhile) becomes a draft
 * again ({@link keepRefusedReport}). *Report on* (doc 20 §4): the page it opens, the milestones a new report on a project
 * completes and the criteria it meets – which ones it offers, the type and title it suggests – and what a report did.
 */

/** How long after writing it its author may delete a report (doc 16 §2.5, decision #3); a manager may at any time. */
export const authorDeleteHours = 24

export const maxTitle = 200
export const maxSummary = 500
export const maxStatusLine = 200
/** The most milestones and criteria one report completes (doc 20 §4.5). */
export const maxCompletes = 50
export const maxMeets = 200

/** Types that need attention count in the lists' *Attention reports* over these days, and colour a card's badge. */
export const attentionDays = { list: 30, card: 14 } as const

// --- reading -------------------------------------------------------------------------------------------------------

/** Newest first: by *occurred on*, then by creation, then by id. */
export function newestFirst(a: StatusReportRow, b: StatusReportRow): number {
  return b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt) || (a.id < b.id ? 1 : -1)
}

/** The live reports, newest first. */
export function sortReports<T extends StatusReportRow>(rows: readonly T[]): T[] {
  return rows.filter((r) => r.deleted !== true).sort(newestFirst)
}

/** An item's reports on this device, newest first. */
export async function reportsOf(db: PgpmDb, itemId: string): Promise<StatusReportRow[]> {
  return sortReports(
    (await db.synced('status_reports').where('itemId').equals(itemId).toArray()) as unknown as StatusReportRow[],
  )
}

/** Every report type on the device (archived ones too: old reports keep theirs), in their order. */
export async function reportTypes(db: PgpmDb): Promise<ReportTypeRow[]> {
  return ((await db.synced('report_types').toArray()) as unknown as ReportTypeRow[])
    .filter((t) => t.deleted !== true)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
}

/** The types a new report on an item of this type may have: live, applying to it; `keep` too (an edited report's own). */
export function typesFor(
  types: readonly ReportTypeRow[],
  itemType: ItemType,
  keep: string | null = null,
): ReportTypeRow[] {
  return types.filter((t) => t.id === keep || (!t.isArchived && t.appliesTo.includes(itemType as ReportItemType)))
}

/** The newest report of each item (of `itemIds`, or of every item on the device). */
export async function lastReports(db: PgpmDb, itemIds?: readonly string[]): Promise<Map<string, StatusReportRow>> {
  const store = db.synced('status_reports')
  const rows = (itemIds
    ? await store
        .where('itemId')
        .anyOf([...itemIds])
        .toArray()
    : await store.toArray()) as unknown as StatusReportRow[]
  const last = new Map<string, StatusReportRow>()
  for (const report of sortReports(rows)) {
    if (!last.has(report.itemId)) last.set(report.itemId, report)
  }
  return last
}

/** The ISO date `days` before `now` (the browser's day). */
export function daysBefore(days: number, now = Date.now()): string {
  const d = new Date(now)
  d.setDate(d.getDate() - days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Per item: its reports of types that need attention that happened in the last `days` days. */
export function attentionCounts(
  reports: readonly StatusReportRow[],
  types: ReadonlyMap<string, ReportTypeRow> | readonly ReportTypeRow[],
  days: number = attentionDays.list,
  now = Date.now(),
): Map<string, number> {
  const byId = types instanceof Map ? types : new Map((types as ReportTypeRow[]).map((t) => [t.id, t]))
  const since = daysBefore(days, now)
  const counts = new Map<string, number>()
  for (const r of reports) {
    if (r.deleted === true || r.occurredOn < since || !byId.get(r.typeId)?.needsAttention) continue
    counts.set(r.itemId, (counts.get(r.itemId) ?? 0) + 1)
  }
  return counts
}

/** A report's attachments (not its embedded images), oldest first. */
export async function reportFiles(db: PgpmDb, reportId: string): Promise<FileRow[]> {
  return ((await db.synced('files').where('reportId').equals(reportId).toArray()) as unknown as FileRow[])
    .filter((f) => f.deleted !== true)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a.id < b.id ? -1 : 1))
}

// --- who may -------------------------------------------------------------------------------------------------------

/**
 * Writes reports on the item: ideas, leads and projects (not notes, nor initiatives – doc 20 decision #11), with *report*
 * access or more (doc 15 §2.1).
 */
export function mayWriteReports(item: { type: ItemType; access?: Access | null } | null | undefined): boolean {
  return !!item && hasReports(item.type) && allowsAccess(item.access, 'report')
}

/**
 * Changes the report: its author while they have *report* access and it isn't reviewed yet – reviewed, it is done (doc 21
 * decision #15) –, or a manager of the item.
 */
export function mayChangeReport(
  report: Pick<StatusReportRow, 'createdBy' | 'reviewState'>,
  access: Access | null | undefined,
  userId: string | null,
): boolean {
  return (
    allowsAccess(access, 'manage') ||
    (allowsAccess(access, 'report') && !!userId && report.createdBy === userId && reviewStateOf(report) === 'pending')
  )
}

/** Deletes the report: its author within 24 hours of writing it and before its review, a manager at any time. */
export function mayDeleteReport(
  report: Pick<StatusReportRow, 'createdBy' | 'createdAt' | 'reviewState'>,
  access: Access | null | undefined,
  userId: string | null,
  now = Date.now(),
): boolean {
  if (allowsAccess(access, 'manage')) return true
  const age = now - Date.parse(report.createdAt)
  return mayChangeReport(report, access, userId) && !(age > authorDeleteHours * 3_600_000)
}

// --- the form ------------------------------------------------------------------------------------------------------

/**
 * What the editor edits (doc 16 §2.2). The status line goes with a new report on a project only, and so do the milestones
 * it completes and the criteria it meets (doc 20 §4.3).
 */
export interface ReportForm {
  typeId: string | null
  title: string
  summary: string
  body: string
  /** `yyyy-mm-dd`. */
  occurredOn: string
  level: number
  updateStatusLine: boolean
  statusLine: string
  /** The item's traffic light set with the report (doc 32 §5.1, decision #9); null: unchanged. */
  setsHealth?: Health | null
  /** Plain milestones' ids. */
  completes: string[]
  /** Criteria's ids. */
  meets: string[]
}

export type ReportErrors = Partial<Record<keyof ReportForm, string>>

/** A one-line text: no line breaks or other control characters. */
function oneLine(text: string): boolean {
  return !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(text)
}

/** The form's checks, as the server's (doc 16 §2.2): the type, title, short description, date, level and status line. */
export function validateReport(
  form: ReportForm,
  context: { itemType: ItemType; clearance: number; types: readonly ReportTypeRow[]; isNew: boolean },
): ReportErrors {
  const errors: ReportErrors = {}
  const type = context.types.find((t) => t.id === form.typeId)
  if (!form.typeId || !type) errors.typeId = 'Pick a type.'
  else if (context.isNew && (type.isArchived || !type.appliesTo.includes(context.itemType as ReportItemType))) {
    errors.typeId = `${type.name} isn’t offered for ${context.itemType}s.`
  }
  const title = form.title.trim()
  if (!title) errors.title = 'A title is needed.'
  else if (title.length > maxTitle) errors.title = `At most ${maxTitle} characters.`
  else if (!oneLine(form.title)) errors.title = 'One line only.'
  const summary = form.summary.trim()
  if (!summary) errors.summary = 'A short description is needed.'
  else if (summary.length > maxSummary) errors.summary = `At most ${maxSummary} characters.`
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.occurredOn)) errors.occurredOn = 'A date.'
  if (form.level > context.clearance) errors.level = 'At most your clearance.'
  if (context.isNew && form.updateStatusLine) {
    const line = form.statusLine.trim()
    if (context.itemType !== 'project') errors.statusLine = 'Only projects have a status line.'
    else if (!line) errors.statusLine = 'Write the new status line, or don’t update it.'
    else if (line.length > maxStatusLine) errors.statusLine = `At most ${maxStatusLine} characters.`
    else if (!oneLine(line)) errors.statusLine = 'One line only.'
  }
  if (context.isNew && (form.completes.length || form.meets.length)) {
    if (context.itemType !== 'project') errors.completes = 'Only projects have milestones.'
    else if (form.completes.length > maxCompletes) errors.completes = `At most ${maxCompletes} milestones.`
    else if (form.meets.length > maxMeets) errors.completes = `At most ${maxMeets} criteria.`
  }
  return errors
}

/** Picking a type fills an empty long description with its template (doc 16 §2.2); a written one stays. */
export function withTemplate(form: ReportForm, type: ReportTypeRow | undefined): ReportForm {
  return {
    ...form,
    typeId: type?.id ?? null,
    body: form.body.trim() || !type?.bodyTemplate ? form.body : type.bodyTemplate,
  }
}

/** The ids of PGPM's files a Markdown text names (`/api/v1/files/{id}/…`). */
export function fileIdsIn(markdown: string): Set<string> {
  return new Set(
    [...markdown.matchAll(/\/api\/v1\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\//gi)].map(
      (m) => m[1]!.toLowerCase(),
    ),
  )
}

// --- drafts --------------------------------------------------------------------------------------------------------

/**
 * A report's draft (the draft store's text, as JSON): the form, a new report's held files, and for an edit the values it
 * started from (the patch's `old`). `refused`: the server's answer when a submit was refused – the draft is what is left.
 */
export interface ReportDraft {
  /** The report's id: a new one's is chosen when writing starts. */
  id: string
  itemId: string
  form: ReportForm
  files: HeldFile[]
  base?: Partial<Pick<StatusReportRow, 'typeId' | 'title' | 'summary' | 'body' | 'occurredOn' | 'level'>> | null
  refused?: string | null
}

const newPrefix = 'new:status_reports:'

/** A new report's draft key: `new:status_reports:<item>:<report>` – kept (and swept after 30 days) without a row. */
export function newDraftKey(itemId: string, reportId: string): string {
  return `${newPrefix}${itemId}:${reportId}`
}

/** An edit's draft key: `status_reports:<id>:edit` – swept when the report is gone. */
export function editDraftKey(reportId: string): string {
  return `status_reports:${reportId}:edit`
}

export function parseDraft(text: string | null | undefined): ReportDraft | null {
  try {
    const draft = JSON.parse(text ?? '') as ReportDraft
    return draft && typeof draft.id === 'string' && typeof draft.itemId === 'string' && draft.form
      ? {
          ...draft,
          form: { ...draft.form, completes: draft.form.completes ?? [], meets: draft.form.meets ?? [] },
          files: draft.files ?? [],
        }
      : null
  } catch {
    return null
  }
}

/** The drafts of new reports on an item on this device, newest first. */
export async function newDrafts(
  db: PgpmDb,
  itemId: string,
): Promise<{ key: string; savedAt: string; draft: ReportDraft }[]> {
  const rows = await db.drafts.where('key').startsWith(`${newPrefix}${itemId}:`).toArray()
  return rows
    .map((r) => ({ key: r.key, savedAt: r.savedAt, draft: parseDraft(r.text) }))
    .filter((d): d is { key: string; savedAt: string; draft: ReportDraft } => d.draft !== null)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

// --- writing -------------------------------------------------------------------------------------------------------

/**
 * The row a new report is inserted with; `reviewed`: a reviewer submits it reviewed (doc 21 decision #14) – what it reports
 * of the milestones is accepted at once.
 */
export function reportRow(draft: ReportDraft, itemType: ItemType, reviewed = false): Partial<StatusReportRow> {
  const f = draft.form
  const completes = itemType === 'project' ? [...new Set(f.completes)] : []
  const meets = itemType === 'project' ? [...new Set(f.meets)] : []
  return {
    ...(reviewed ? { reviewState: 'reviewed' as const, acceptedMilestones: completes, acceptedCriteria: meets } : {}),
    id: draft.id,
    itemId: draft.itemId,
    typeId: f.typeId!,
    title: f.title.trim(),
    summary: f.summary.trim(),
    body: f.body.trim() ? f.body : null,
    occurredOn: f.occurredOn,
    level: f.level,
    statusLine: itemType === 'project' && f.updateStatusLine ? f.statusLine.trim() : null,
    setsHealth: f.setsHealth ?? null,
    completesMilestones: completes,
    meetsCriteria: meets,
  }
}

/**
 * Submits a new report (offline too): in one repository transaction the report and, after it, the held files its long
 * description still names (their rows, so they upload once the server has the report); the draft and the files it no
 * longer names go.
 */
export async function submitReport(
  deps: { repo: Repo; files: FilePipeline; drafts: { remove(key: string): unknown } },
  draft: ReportDraft,
  itemType: ItemType,
  reviewed = false,
): Promise<void> {
  const named = fileIdsIn(draft.form.body)
  const kept = draft.files.filter((f) => named.has(f.id))
  await deps.repo.transaction(async (tx) => {
    await tx.create<StatusReportRow>('status_reports', reportRow(draft, itemType, reviewed))
    await deps.files.releaseHeld(tx, { itemId: draft.itemId, reportId: draft.id }, kept)
  })
  const key = newDraftKey(draft.itemId, draft.id)
  await deps.drafts.remove(key)
  await deps.files.dropHeld(key)
}

/** The changes of an edited report: its keys whose values differ from what the edit started from. */
export function reportChanges(form: ReportForm, base: NonNullable<ReportDraft['base']>): Record<string, unknown> {
  const next: Record<string, unknown> = {
    typeId: form.typeId,
    title: form.title.trim(),
    summary: form.summary.trim(),
    body: form.body.trim() ? form.body : null,
    occurredOn: form.occurredOn,
    level: form.level,
  }
  return Object.fromEntries(Object.entries(next).filter(([k, v]) => (base as Record<string, unknown>)[k] !== v))
}

/** Saves an edit: one patch, its `old` the values the edit started from (a change meanwhile becomes a conflict). */
export async function saveReport(
  repo: Repo,
  id: string,
  form: ReportForm,
  base: NonNullable<ReportDraft['base']>,
): Promise<boolean> {
  const changes = reportChanges(form, base)
  if (!Object.keys(changes).length) return false
  const old = Object.fromEntries(Object.keys(changes).map((k) => [k, (base as Record<string, unknown>)[k] ?? null]))
  await repo.patch('status_reports', id, changes, { old })
  return true
}

export function deleteReport(repo: Repo, id: string): Promise<void> {
  return repo.remove('status_reports', id)
}

/**
 * A new report the server refused at the push (doc 16 §2.2: its author lost access meanwhile), inside the results'
 * transaction, before its local row goes: it becomes a draft of its item again, with the answer, and its files – about
 * to go with it – are held for that draft. Answers what puts their bytes back once the report's tree went (nothing for
 * any other entry).
 */
export async function keepRefusedReport(db: PgpmDb, entry: OutboxEntry, message: string): Promise<() => Promise<void>> {
  const row = (entry.row ?? {}) as Partial<StatusReportRow>
  if (entry.table !== 'status_reports' || entry.op !== 'insert' || typeof row.itemId !== 'string')
    return async () => undefined
  const files = (
    (await db.synced('files').where('reportId').equals(entry.id).toArray()) as unknown as (FileRow & StoredRow)[]
  ).filter((f) => f.deleted !== true)
  const blobs = (await db.blobs.bulkGet(files.map((f) => f.id))).filter((b) => !!b)
  const key = newDraftKey(row.itemId, entry.id)
  const draft: ReportDraft = {
    id: entry.id,
    itemId: row.itemId,
    form: {
      typeId: row.typeId ?? null,
      title: row.title ?? '',
      summary: row.summary ?? '',
      body: row.body ?? '',
      occurredOn: row.occurredOn ?? '',
      level: row.level ?? 1,
      updateStatusLine: !!row.statusLine,
      statusLine: row.statusLine ?? '',
      setsHealth: row.setsHealth ?? null,
      completes: [...(row.completesMilestones ?? [])],
      meets: [...(row.meetsCriteria ?? [])],
    },
    files: files
      .filter((f) => blobs.some((b) => b!.id === f.id))
      .map((f) => ({
        id: f.id,
        fileName: f.fileName,
        contentType: f.contentType,
        sizeBytes: f.sizeBytes,
        sha256: f.sha256,
        width: f.width,
        height: f.height,
        thumbnail: f.thumbnail,
        purpose: f.purpose,
      })),
    refused: message,
  }
  await db.drafts.put({ key, revision: null, text: JSON.stringify(draft), savedAt: new Date().toISOString() })
  // The bytes go with the report's tree: put back afterwards, held for the draft.
  return async () => {
    for (const blob of blobs) await db.blobs.put({ ...blob!, held: key, uploaded: false, nextChunk: 0, error: null })
  }
}

// --- report on (doc 20 §4) -----------------------------------------------------------------------------------------

/** The page *Back* returns to: a path of this app (`/projects/…`), never another site's. */
export function backPath(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : null
}

/**
 * *Report on …* (doc 20 §4.1, §4.2): a new report's page as a router location. `back`: the page it is opened from, where
 * *Back* returns; `milestones`: the block *Milestones* unfolded, with one milestone selected when it is an id.
 */
export function reportOnRoute(
  item: { type: ItemType; id: string },
  back: string | null | undefined,
  milestones?: string | true,
) {
  const query: Record<string, string> = {}
  if (backPath(back)) query.back = back!
  if (milestones === true) query.milestones = '1'
  else if (milestones) query.milestone = milestones
  return { name: `${item.type}-report-new`, params: { id: item.id }, query }
}

/** A milestone the block *Milestones* offers (doc 20 §4.3). */
export interface MilestoneChoice {
  milestone: Stored<MilestoneRow>
  /** Its open criteria, in their order (done and n/a ones are met already). */
  open: Stored<DodItemRow>[]
  /** How many criteria it has (n/a ones too). */
  total: number
  /** The user's person is responsible for it (a decider of a gate). */
  yours: boolean
}

/**
 * The milestones a report may complete or report progress on (doc 20 §4.3, decision #2): the project's milestones and
 * gates that are not done or cancelled, the user's own first (their person assigned to it), then by due date (none
 * last), then in their order.
 */
export function milestoneChoices(
  milestones: readonly Stored<MilestoneRow>[],
  dod: readonly Stored<DodItemRow>[],
  assignments: readonly Pick<AssignmentRow, 'milestoneId' | 'personId' | 'deleted'>[],
  personId: string | null | undefined,
): MilestoneChoice[] {
  const mine = new Set(
    assignments.filter((a) => !a.deleted && !!personId && a.personId === personId).map((a) => a.milestoneId),
  )
  return milestones
    .filter((m) => !m.deleted && m.status !== 'done' && m.status !== 'cancelled')
    .map((m) => {
      const criteria = dod
        .filter((d) => d.milestoneId === m.id && !d.deleted)
        .sort((a, b) => (a.sortOrder < b.sortOrder ? -1 : a.sortOrder > b.sortOrder ? 1 : a.id < b.id ? -1 : 1))
      return {
        milestone: m,
        open: criteria.filter((d) => d.state === 'open'),
        total: criteria.length,
        yours: mine.has(m.id),
      }
    })
    .sort(
      (a, b) =>
        Number(b.yours) - Number(a.yours) ||
        (a.milestone.dueDate ?? '9999').localeCompare(b.milestone.dueDate ?? '9999') ||
        compareMilestones(a.milestone, b.milestone),
    )
}

/** The type a milestone report gets (doc 20 §4.3): the live one *Suggested for milestone reports*, for projects. */
export function milestoneType(types: readonly ReportTypeRow[]): ReportTypeRow | undefined {
  return types.find((t) => t.forMilestones === true && !t.deleted && !t.isArchived && t.appliesTo.includes('project'))
}

/**
 * Ticking a plain milestone *completed* (doc 20 §4.3): an empty type becomes the one suggested for milestone reports
 * (its template filling an empty long description), an empty title *<milestone> reached*. Unticking takes the milestone
 * out; what was filled in stays.
 */
export function withCompleted(
  form: ReportForm,
  milestone: Pick<MilestoneRow, 'id' | 'title'>,
  on: boolean,
  types: readonly ReportTypeRow[],
): ReportForm {
  if (!on) return { ...form, completes: form.completes.filter((id) => id !== milestone.id) }
  const next: ReportForm = { ...form, completes: [...new Set([...form.completes, milestone.id])] }
  if (!next.title.trim()) next.title = `${milestone.title} reached`.slice(0, maxTitle)
  return next.typeId ? next : withSuggestedType(next, types)
}

/** An empty type becomes the one suggested for milestone reports (*Report on this milestone*, doc 20 §4.3). */
export function withSuggestedType(form: ReportForm, types: readonly ReportTypeRow[]): ReportForm {
  const type = milestoneType(types)
  return form.typeId || !type ? form : withTemplate(form, type)
}

/** Ticks or unticks a criterion. */
export function withMet(form: ReportForm, criterionId: string, on: boolean): ReportForm {
  return {
    ...form,
    meets: on ? [...new Set([...form.meets, criterionId])] : form.meets.filter((id) => id !== criterionId),
  }
}

/** The override warning of a milestone ticked *completed* with criteria left open (docs/01 §11), or null. */
export function overrideWarning(choice: MilestoneChoice, form: Pick<ReportForm, 'completes' | 'meets'>): string | null {
  if (choice.milestone.kind !== 'milestone' || !form.completes.includes(choice.milestone.id)) return null
  const left = choice.open.filter((d) => !form.meets.includes(d.id)).length
  if (!left) return null
  return `${left === 1 ? '1 criterion' : `${left} criteria`} still open – the milestone is marked done anyway; this is recorded.`
}

/**
 * The selection as it can still be applied (doc 20 §4.4): plain milestones still open, open criteria of open milestones
 * – what was done or deleted meanwhile goes before the report does (the server would skip it).
 */
export function liveSelection(
  form: Pick<ReportForm, 'completes' | 'meets'>,
  choices: readonly MilestoneChoice[],
): { completes: string[]; meets: string[] } {
  const plain = new Set(choices.filter((c) => c.milestone.kind === 'milestone').map((c) => c.milestone.id))
  const open = new Set(choices.flatMap((c) => c.open.map((d) => d.id)))
  return { completes: form.completes.filter((id) => plain.has(id)), meets: form.meets.filter((id) => open.has(id)) }
}

/**
 * A report's milestones (doc 20 §4.3, doc 21 §4.6), by name, as far as the device has them: before its review what it
 * reports (`awaiting`), after it what the review completed and met, and the milestones it reported that the review declined.
 */
export interface ReportOutcome {
  awaiting: boolean
  completed: { id: string; title: string }[]
  met: { id: string; text: string; milestoneId: string }[]
  declined: { id: string; title: string }[]
}

/** The milestones and criteria a report names, claimed or accepted: what the outcome needs from the device. */
export function outcomeIds(
  report: Pick<StatusReportRow, 'completesMilestones' | 'meetsCriteria' | 'acceptedMilestones' | 'acceptedCriteria'>,
): {
  milestones: string[]
  criteria: string[]
} {
  return {
    milestones: [...new Set([...(report.completesMilestones ?? []), ...(report.acceptedMilestones ?? [])])],
    criteria: [...new Set([...(report.meetsCriteria ?? []), ...(report.acceptedCriteria ?? [])])],
  }
}

export function reportOutcome(
  report: Pick<
    StatusReportRow,
    'reviewState' | 'completesMilestones' | 'meetsCriteria' | 'acceptedMilestones' | 'acceptedCriteria'
  >,
  milestones: ReadonlyMap<string, Pick<MilestoneRow, 'id' | 'title'>>,
  dod: ReadonlyMap<string, Pick<DodItemRow, 'id' | 'text' | 'milestoneId'>>,
): ReportOutcome {
  const awaiting = reviewStateOf(report) === 'pending'
  const accepted = acceptedOf(report)
  const titled = (ids: readonly string[]) =>
    ids.flatMap((id) => {
      const m = milestones.get(id)
      return m ? [{ id, title: m.title }] : []
    })
  return {
    awaiting,
    completed: titled(awaiting ? (report.completesMilestones ?? []) : accepted.milestones),
    met: (awaiting ? (report.meetsCriteria ?? []) : accepted.criteria).flatMap((id) => {
      const d = dod.get(id)
      return d ? [{ id, text: d.text, milestoneId: d.milestoneId }] : []
    }),
    declined:
      awaiting || report.reviewState === undefined
        ? []
        : titled((report.completesMilestones ?? []).filter((id) => !accepted.milestones.includes(id))),
  }
}

/** What a report says of one milestone (doc 20 §4.2, doc 21 §4.5). */
export interface ReportedMilestone {
  report: Stored<StatusReportRow>
  /** `unsynced`: still on this device only; `awaiting`: reported done, to review; `accepted`: its review completed it. */
  state: 'unsynced' | 'awaiting' | 'accepted'
  /** = state `unsynced` (*Reported done – not synced yet*). */
  pending: boolean
}

/**
 * What the item's reports say of its milestones, by milestone: the report whose review completed it (*by report*), or
 * one reporting it done that waits for its review (*Reported done – awaiting review*) or for the sync (*not synced yet*).
 * An accepted one wins over one awaiting, the newest of each.
 */
export function reportedMilestones(reports: readonly Stored<StatusReportRow>[]): Map<string, ReportedMilestone> {
  const rank = { accepted: 2, unsynced: 1, awaiting: 0 } as const
  const out = new Map<string, ReportedMilestone>()
  const put = (id: string, entry: ReportedMilestone) => {
    const was = out.get(id)
    if (!was || rank[entry.state] >= rank[was.state]) out.set(id, entry)
  }
  for (const report of sortReports(reports).reverse()) {
    const unsynced = !!report._local?.pending && report._local.serverRev === null
    if (reviewStateOf(report) === 'pending') {
      for (const id of report.completesMilestones ?? [])
        put(id, { report, state: unsynced ? 'unsynced' : 'awaiting', pending: unsynced })
    } else {
      for (const id of acceptedOf(report).milestones) put(id, { report, state: 'accepted', pending: false })
    }
  }
  return out
}

// --- the review (doc 21 §4) ------------------------------------------------------------------------------------------

/** A report's review: rows from before the reviews (no `reviewState`) count as reviewed (doc 21 decision #12). */
export function reviewStateOf(report: Pick<StatusReportRow, 'reviewState'>): ReviewState {
  return report.reviewState ?? 'reviewed'
}

/** What the review applied: the accepted lists; a report from before the reviews applied its claims itself. */
export function acceptedOf(
  report: Pick<
    StatusReportRow,
    'reviewState' | 'completesMilestones' | 'meetsCriteria' | 'acceptedMilestones' | 'acceptedCriteria'
  >,
): {
  milestones: string[]
  criteria: string[]
} {
  if (report.reviewState === undefined)
    return { milestones: report.completesMilestones ?? [], criteria: report.meetsCriteria ?? [] }
  return { milestones: report.acceptedMilestones ?? [], criteria: report.acceptedCriteria ?? [] }
}

/** Reviews the item's reports (doc 21 decision #11): who may edit it. */
export function mayReview(
  item: { type: ItemType; access?: Access | null; deleted?: boolean } | null | undefined,
): boolean {
  return !!item && !item.deleted && hasReports(item.type) && allowsAccess(item.access, 'edit')
}

/** Reopens a review: a manager of the item (doc 21 decision #16). */
export function mayReopenReview(access: Access | null | undefined): boolean {
  return allowsAccess(access, 'manage')
}

/** The reports in their two groups (doc 21 §4.3): to review first, then reviewed – each in the order given. */
export function reviewGroups<T extends Pick<StatusReportRow, 'reviewState'>>(
  reports: readonly T[],
): { toReview: T[]; reviewed: T[] } {
  return {
    toReview: reports.filter((r) => reviewStateOf(r) === 'pending'),
    reviewed: reports.filter((r) => reviewStateOf(r) === 'reviewed'),
  }
}

/** The review a reviewer makes (doc 21 §4.4). */
export interface ReviewChoice {
  note: string
  milestones: string[]
  criteria: string[]
}

export const maxReviewNote = 2000

/**
 * Marks the report reviewed (offline too): one patch of the review's keys – the server stamps it and applies what it accepts
 * (doc 21 §4.5), skipping what was done meanwhile.
 */
export function reviewReport(
  repo: Repo,
  report: Pick<StatusReportRow, 'id' | 'reviewNote'>,
  choice: ReviewChoice,
): Promise<void> {
  const note = choice.note.trim()
  return repo.patch(
    'status_reports',
    report.id,
    {
      reviewState: 'reviewed',
      reviewNote: note ? note : (report.reviewNote ?? null),
      acceptedMilestones: [...new Set(choice.milestones)],
      acceptedCriteria: [...new Set(choice.criteria)],
    },
    {
      old: {
        reviewState: 'pending',
        reviewNote: report.reviewNote ?? null,
        acceptedMilestones: [],
        acceptedCriteria: [],
      },
    },
  )
}

/** Reopens a review (a manager): what it applied stays (doc 21 decision #16). */
export function reopenReview(repo: Repo, report: Pick<StatusReportRow, 'id'>): Promise<void> {
  return repo.patch('status_reports', report.id, { reviewState: 'pending' }, { old: { reviewState: 'reviewed' } })
}

/**
 * A review's starting point (doc 21 §4.4): the claims still open, pre-ticked; a stale claim – done, cancelled or deleted
 * meanwhile, a gate – stays unticked and is said so.
 */
export function reviewPreset(
  report: Pick<StatusReportRow, 'completesMilestones' | 'meetsCriteria'>,
  choices: readonly MilestoneChoice[],
): { milestones: string[]; criteria: string[]; stale: string[] } {
  const live = liveSelection(
    { completes: report.completesMilestones ?? [], meets: report.meetsCriteria ?? [] },
    choices,
  )
  const stale = [
    ...(report.completesMilestones ?? []).filter((id) => !live.completes.includes(id)),
    ...(report.meetsCriteria ?? []).filter((id) => !live.meets.includes(id)),
  ]
  return { milestones: live.completes, criteria: live.meets, stale }
}
