import type { PgpmDb, StoredRow } from './db'
import type { FilePipeline, HeldFile } from './files'
import type { OutboxEntry } from './outbox'
import type { Repo } from './repo'
import {
  allowsAccess,
  type Access,
  type FileRow,
  type ItemType,
  type ReportItemType,
  type ReportTypeRow,
  type StatusReportRow,
} from './rows'

/**
 * Status reports on the device (doc 16 §2, §5): an item's reports and the last ones across items, newest first (by
 * *occurred on*, then by creation); who may write, change and delete one (the server's rules, so the buttons say what
 * the push would); the editor's form and its checks; the drafts – crash-safe on this device only, a new report's files
 * held with it (`files.ts` `heldSink`) – and the writes: the submit (the report, then its files, in one outbox batch),
 * the edit, the delete. A new report the server refused at the push (its author lost access meanwhile) becomes a draft
 * again ({@link keepRefusedReport}).
 */

/** How long after writing it its author may delete a report (doc 16 §2.5, decision #3); a manager may at any time. */
export const authorDeleteHours = 24

export const maxTitle = 200
export const maxSummary = 500
export const maxStatusLine = 200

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

/** Writes reports on the item: ideas, leads and projects, with *report* access or more (doc 15 §2.1). */
export function mayWriteReports(item: { type: ItemType; access?: Access | null } | null | undefined): boolean {
  return !!item && item.type !== 'note' && allowsAccess(item.access, 'report')
}

/** Changes the report: its author while they have *report* access, or a manager of the item. */
export function mayChangeReport(
  report: Pick<StatusReportRow, 'createdBy'>,
  access: Access | null | undefined,
  userId: string | null,
): boolean {
  return allowsAccess(access, 'manage') || (allowsAccess(access, 'report') && !!userId && report.createdBy === userId)
}

/** Deletes the report: its author within 24 hours of writing it, a manager at any time. */
export function mayDeleteReport(
  report: Pick<StatusReportRow, 'createdBy' | 'createdAt'>,
  access: Access | null | undefined,
  userId: string | null,
  now = Date.now(),
): boolean {
  if (allowsAccess(access, 'manage')) return true
  const age = now - Date.parse(report.createdAt)
  return mayChangeReport(report, access, userId) && !(age > authorDeleteHours * 3_600_000)
}

// --- the form ------------------------------------------------------------------------------------------------------

/** What the editor edits (doc 16 §2.2). The status line goes with a new report on a project only. */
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
      ? { ...draft, files: draft.files ?? [] }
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

/** The row a new report is inserted with. */
export function reportRow(draft: ReportDraft, itemType: ItemType): Partial<StatusReportRow> {
  const f = draft.form
  return {
    id: draft.id,
    itemId: draft.itemId,
    typeId: f.typeId!,
    title: f.title.trim(),
    summary: f.summary.trim(),
    body: f.body.trim() ? f.body : null,
    occurredOn: f.occurredOn,
    level: f.level,
    statusLine: itemType === 'project' && f.updateStatusLine ? f.statusLine.trim() : null,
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
): Promise<void> {
  const named = fileIdsIn(draft.form.body)
  const kept = draft.files.filter((f) => named.has(f.id))
  await deps.repo.transaction(async (tx) => {
    await tx.create<StatusReportRow>('status_reports', reportRow(draft, itemType))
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
