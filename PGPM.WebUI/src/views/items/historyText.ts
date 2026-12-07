import type { HistoryChange, HistoryEntry, HistoryOperation, HistoryRef } from '@/api/sync'
import { levelName } from '@/domain/confidentiality'
import { formatDate, renderValue } from '@/domain/fields/renderValue'
import { isEmptyValue, type FieldLike } from '@/domain/fields/fieldWidget'
import { presetColors } from '@/domain/itemTypes'
import { decisionLabels, dodStateLabels, kindLabels, statusLabels } from '@/domain/milestones'
import type { FieldConfig, FieldType } from '@/domain/score'
import type { OutboxEntry } from '@/local/outbox'

/**
 * The History in words (docs/11 §2.2–§2.3), pure: one line per change – a verb, the subject, old → new as the user
 * knows the values (field values through renderValue, ids through the operation's `refs`), a note (*after 12 days*,
 * *3 days late*, *3 changes*) –, consecutive edits of one field by one person collapsed, the offline note, and the
 * operations grouped by day in the browser's zone. The tab (ItemHistory.vue) only lays them out; the server's
 * HistoryText says the same for MCP.
 */

export type Refs = Record<string, HistoryRef>

/** The filters' *What* (docs/11 §2.4), as the server knows them: *Requests* (doc 17 §2.4), *Reports* (doc 16). */
export const whatOptions: readonly { value: string; label: string }[] = [
  { value: 'content', label: 'Content' },
  { value: 'status', label: 'Status' },
  { value: 'fields', label: 'Fields' },
  { value: 'persons', label: 'Persons' },
  { value: 'milestones', label: 'Milestones and gates' },
  { value: 'files', label: 'Files' },
  { value: 'links', label: 'Links' },
  { value: 'sharing', label: 'Sharing' },
  { value: 'conflicts', label: 'Conflicts' },
  { value: 'requests', label: 'Requests' },
  { value: 'reports', label: 'Reports' },
  // doc 32 §4: comments the viewer is cleared for.
  { value: 'comments', label: 'Comments' },
]

/** One line of an operation. */
export interface HistoryLine {
  /** What changed: `entity:entityId:field`, the same for the same field (collapsing). */
  key: string
  verb: string
  /** What it is about: *Feasibility › We have access to the data*, *Title*, a person, a file. */
  subject: string | null
  /** A key of the subject (*Role*, *Due*). */
  label: string | null
  from: string | null
  to: string | null
  /** Instead of from → to: *added to the description*, *kept mine*. */
  text: string | null
  note: string | null
  /** *Show changes*: the two texts. */
  diff: { old: string; new: string } | null
  /** A colour's swatch (the new one). */
  swatch: string | null
  /** A value entered for a form request: *for Anna Muster's request* (doc 17 §2.4). */
  request?: string | null
  /** A submission: its request and revision, for *Show revision* and *Compare with* the one before. */
  revision?: { requestId: string; revision: number } | null
  /** A field value's change: the field and the values, for *Restore this value* (the old one back). */
  restore?: { fieldId: string; old: unknown; new: unknown } | null
}

/** Texts longer than this are *changed*, with *Show changes*. */
const SHORT = 80

const accessLabels: Record<string, string> = { read: 'read', report: 'report', edit: 'edit', manage: 'manage' }

function short(text: string): string {
  return text.length > SHORT ? `${text.slice(0, SHORT - 1)}…` : text
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

/** A reference's name as the viewer may see it, marked when archived or deleted. */
export function refName(refs: Refs, id: unknown): string {
  const ref = typeof id === 'string' ? refs[id] : undefined
  if (!ref) return '–'
  return ref.deleted ? `${ref.name} (deleted)` : ref.archived ? `${ref.name} (archived)` : ref.name
}

/** Whether a change is a field value's (its field type and configuration came with it). */
function fieldOf(change: HistoryChange): FieldLike | null {
  return change.config === undefined || change.config === null
    ? null
    : {
        key: change.field ?? 'value',
        label: change.label,
        type: change.type as FieldType,
        config: change.config as FieldConfig,
      }
}

/** Shown as *changed* with *Show changes* rather than the values. */
function isLong(change: HistoryChange): boolean {
  if (change.type === 'markdown') return true
  if (change.type !== 'longtext' && change.type !== 'textarea') return false
  return [change.old, change.new].some((v) => typeof v === 'string' && (v.length > SHORT || v.includes('\n')))
}

/** A value as the user knows it; "–" for none. */
export function formatValue(change: HistoryChange, value: unknown, refs: Refs): string {
  const field = fieldOf(change)
  if (field) {
    if (field.type === 'markdown') return isEmptyValue(value) ? '–' : 'changed'
    const rendered = renderValue(field, value, { personName: (id) => (refs[id] ? refName(refs, id) : undefined) })
    return rendered.text || '–'
  }
  if (value === null || value === undefined || value === '') return change.type === 'bool' ? 'No' : '–'
  switch (change.type) {
    case 'markdown':
    case 'changed':
      return 'changed'
    case 'date':
      return typeof value === 'string' ? formatDate(value) : asText(value)
    case 'number':
      return typeof value === 'number' ? value.toLocaleString() : asText(value)
    case 'percent':
      return `${asText(value)} %`
    case 'bool':
      return value === true ? 'Yes' : 'No'
    case 'tags':
      return Array.isArray(value) ? value.map(String).join(', ') : asText(value)
    case 'color': {
      const hex = asText(value)
      return presetColors.find((c) => c.value.toLowerCase() === hex.toLowerCase())?.name ?? hex
    }
    case 'access':
      return accessLabels[asText(value)] ?? asText(value)
    case 'milestone_status':
      return statusLabels[value as keyof typeof statusLabels] ?? asText(value)
    case 'gate_decision':
      return decisionLabels[value as keyof typeof decisionLabels] ?? asText(value)
    case 'dod_state':
      return dodStateLabels[value as keyof typeof dodStateLabels] ?? asText(value)
    case 'level':
      return typeof value === 'number' ? levelName(value) : asText(value)
    case 'status':
    case 'user':
    case 'template':
    case 'item':
    case 'report_type':
      return refName(refs, value)
    default:
      return short(asText(value))
  }
}

function days(n: number): string {
  return `${n} day${n === 1 ? '' : 's'}`
}

function line(
  entry: HistoryEntry,
  change: HistoryChange | null,
  parts: Partial<HistoryLine> & { verb: string },
): HistoryLine {
  return {
    key: `${entry.entity}:${entry.entityId}:${change?.field ?? entry.action}`,
    subject: null,
    label: null,
    from: null,
    to: null,
    text: null,
    note: null,
    diff: null,
    swatch: null,
    ...parts,
  }
}

/** old → new, or *changed* with the diff for long texts, or *added* / *removed* for what only shows that it changed. */
function values(change: HistoryChange, refs: Refs): Partial<HistoryLine> {
  if (isLong(change)) {
    const text = change.old === null ? 'added' : change.new === null ? 'removed' : 'changed'
    return {
      text,
      diff: {
        old: typeof change.old === 'string' ? change.old : '',
        new: typeof change.new === 'string' ? change.new : '',
      },
    }
  }
  if (change.type === 'changed')
    return { text: change.old === null ? 'added' : change.new === null ? 'removed' : 'changed' }
  return {
    from: formatValue(change, change.old, refs),
    to: formatValue(change, change.new, refs),
    swatch: change.type === 'color' && typeof change.new === 'string' ? change.new : null,
  }
}

function kindOf(entry: HistoryEntry): string {
  return kindLabels[(entry.detail ?? 'milestone') as keyof typeof kindLabels] ?? 'Milestone'
}

function notes(change: HistoryChange): string | null {
  if (typeof change.afterDays === 'number') return `after ${days(change.afterDays)}`
  if (typeof change.lateDays === 'number') return `${days(change.lateDays)} late`
  return null
}

/** *for Anna Muster's request*: a value entered for a form request. */
function forRequest(entry: HistoryEntry): Partial<HistoryLine> {
  return entry.entity === 'field_values' && entry.request ? { request: `for ${entry.request.requester}'s request` } : {}
}

/** The field and the values of a field value's change, for *Restore this value*. */
function restoreOf(entry: HistoryEntry, change: HistoryChange | null | undefined): Partial<HistoryLine> {
  return entry.entity === 'field_values' && entry.fieldId && change?.field === 'value'
    ? { restore: { fieldId: entry.fieldId, old: change.old ?? null, new: change.new ?? null } }
    : {}
}

const endings: Record<string, (person: string) => string> = {
  access_lost: (person) => `${person} lost access to the item`,
  section_removed: () => 'the section was removed',
  section_hidden: (person) => `${person} can no longer see the section`,
}

/**
 * A form request's lines (doc 17 §2.4): *Requested Value from Clara Roth (due 5 Dec)*, *Submitted Value · revision 2
 * for Anna Muster's request* (with *Show revision*, *Compare with 1*), *Cancelled the request …* or why the system ended
 * it, else one line per change of the message or the due date.
 */
function requestLines(entry: HistoryEntry, refs: Refs): HistoryLine[] {
  const section = entry.request?.section ?? 'a section'
  const person = entry.request?.person ?? 'a person'
  const of = `${section} from ${person}`
  const state = entry.changes.find((c) => c.field === 'state')?.new
  if (entry.action === 'create') {
    const due = entry.changes.find((c) => c.field === 'dueOn')
    return [
      line(entry, null, {
        verb: 'Requested',
        subject: of,
        note: due && due.new ? `due ${formatValue(due, due.new, refs)}` : null,
      }),
    ]
  }
  if (entry.action === 'delete') return [line(entry, null, { verb: 'Removed', subject: `the request for ${of}` })]
  if (entry.action === 'restore') return [line(entry, null, { verb: 'Restored', subject: `the request for ${of}` })]
  if (state === 'submitted') {
    const revision = entry.request?.revision ?? null
    return [
      line(entry, null, {
        verb: 'Submitted',
        subject: section,
        text: `${revision ? `revision ${revision} ` : ''}for ${entry.request?.requester ?? 'someone'}'s request`,
        revision: revision && entry.request ? { requestId: entry.request.id, revision } : null,
      }),
    ]
  }
  if (state === 'cancelled') {
    const why = entry.changes.find((c) => c.field === 'endedWhy')?.new
    const ending = typeof why === 'string' ? endings[why] : undefined
    return [
      ending
        ? line(entry, null, { verb: 'Ended', subject: `the request for ${of}`, text: `– ${ending(person)}` })
        : line(entry, null, { verb: 'Cancelled', subject: `the request for ${of}` }),
    ]
  }
  return entry.changes
    .filter((c) => c.field === 'message' || c.field === 'dueOn')
    .map((c) =>
      line(entry, c, { verb: 'Changed', subject: `the request for ${of}`, label: c.label, ...values(c, refs) }),
    )
}

/** An entry without changes, or a create of something below the item, as one line. */
function wholeLine(entry: HistoryEntry, refs: Refs): HistoryLine {
  const s = entry.subject ?? ''
  const first = entry.changes[0] ?? null
  if (entry.action === 'create') {
    switch (entry.entity) {
      case 'item_sections':
        return line(entry, null, { verb: 'Added', subject: `Section ${s}` })
      case 'field_values': {
        const value = entry.changes.find((c) => c.field === 'value')
        return line(entry, value ?? first, {
          verb: value?.type === 'rating' ? 'Rated' : 'Set',
          subject: s,
          ...(value ? (isLong(value) ? values(value, refs) : { to: formatValue(value, value.new, refs) }) : {}),
          ...forRequest(entry),
          ...restoreOf(entry, value),
        })
      }
      case 'assignments': {
        // doc 15: a role that grants access says which – *as Project owner → report access*.
        const role = entry.changes.find((c) => c.field === 'role')
        const access = entry.changes.find((c) => c.field === 'roleId' && c.new !== null)
        const grants = access ? ` → ${formatValue(access, access.new, refs)} access` : ''
        return line(entry, null, {
          verb: 'Assigned',
          subject: s,
          text: role ? `as ${formatValue(role, role.new, refs)}${grants}` : grants ? grants.slice(1) : null,
        })
      }
      case 'milestones': {
        const due = entry.changes.find((c) => c.field === 'dueDate')
        return line(entry, null, {
          verb: 'Added',
          subject: `${kindOf(entry)} ${s}`,
          text: due ? `due ${formatValue(due, due.new, refs)}` : null,
        })
      }
      case 'dod_items':
        return line(entry, null, { verb: 'Added', subject: `Criterion ${s}` })
      case 'files':
        return entry.detail === 'cover'
          ? line(entry, null, { verb: 'Cover image', subject: s, text: 'added' })
          : entry.detail === 'embedded'
            ? line(entry, null, { verb: 'Image', subject: s, text: 'added to the description' })
            : line(entry, null, { verb: 'Attached', subject: s })
      case 'item_links':
        return line(entry, null, { verb: 'Linked', subject: s })
      // doc 16 §2.6: *Report: Delay – "Vendor contract signed two weeks late"*.
      case 'status_reports':
        return line(entry, null, { verb: 'Report', subject: s })
      // doc 32 §4.1: the comment's text is the line's change.
      case 'comments':
        return line(entry, null, { verb: 'Commented', subject: null })
      default:
        return line(entry, null, { verb: 'Added', subject: s })
    }
  }
  if (entry.action === 'delete') {
    switch (entry.entity) {
      case 'items':
        return line(entry, null, { verb: 'Deleted', subject: null })
      case 'item_sections':
        return line(entry, null, { verb: 'Removed', subject: `Section ${s}` })
      case 'field_values':
        return line(entry, null, { verb: 'Cleared', subject: s, ...forRequest(entry) })
      case 'milestones':
        return line(entry, null, { verb: 'Removed', subject: `${kindOf(entry)} ${s}` })
      case 'dod_items':
        return line(entry, null, { verb: 'Removed', subject: `Criterion ${s}` })
      case 'item_links':
        return line(entry, null, { verb: 'Unlinked', subject: s })
      case 'assignments':
        return line(entry, null, { verb: 'Removed', subject: s })
      case 'status_reports':
        return line(entry, null, { verb: 'Deleted', subject: `Report ${s}` })
      case 'comments':
        return line(entry, null, { verb: 'Deleted', subject: 'a comment' })
      default:
        return line(entry, null, { verb: 'Deleted', subject: s })
    }
  }
  if (entry.action === 'restore') return line(entry, null, { verb: 'Restored', subject: entry.subject })
  return line(entry, null, { verb: 'Changed', subject: entry.subject })
}

/** One change of an update (or a share, a conflict) as a line. */
function changeLine(entry: HistoryEntry, change: HistoryChange, refs: Refs): HistoryLine {
  const s = entry.subject
  const field = change.field
  if (entry.action === 'conflict') {
    return line(entry, change, {
      verb: 'Conflict',
      subject: s ? `${s} › ${change.label}` : change.label,
      text: `yours ${formatValue(change, change.new, refs)} · theirs ${formatValue(change, change.old, refs)}`,
      note: change.by ? `${change.by} changed it first` : null,
    })
  }
  if (entry.action === 'conflict_resolved') {
    const kept = { mine: 'kept mine', theirs: 'kept theirs', edited: 'edited' }[change.resolution ?? ''] ?? 'resolved'
    return line(entry, change, { verb: 'Resolved', subject: s ? `${s} › ${change.label}` : change.label, text: kept })
  }
  if (entry.action === 'share') {
    return line(entry, change, {
      verb: 'Sharing',
      subject: change.label,
      from: change.old === null ? 'no access' : formatValue(change, change.old, refs),
      to: change.new === null ? 'no access' : formatValue(change, change.new, refs),
    })
  }
  if (entry.action === 'create') {
    // The item's own create, in the details: each key with its value.
    return line(entry, change, { verb: '', label: change.label, ...values(change, refs), from: null })
  }
  switch (entry.entity) {
    case 'items':
      return field === 'statusId'
        ? line(entry, change, { verb: 'Status', ...values(change, refs), note: notes(change) })
        : line(entry, change, { verb: 'Changed', subject: change.label, ...values(change, refs) })
    case 'field_values':
      return field === 'value'
        ? line(entry, change, {
            verb: change.type === 'rating' ? 'Rated' : 'Changed',
            subject: s,
            ...values(change, refs),
            ...forRequest(entry),
            ...restoreOf(entry, change),
          })
        : line(entry, change, {
            verb: 'Changed',
            subject: `${s} – ${change.label.toLowerCase()}`,
            ...values(change, refs),
            ...forRequest(entry),
          })
    case 'milestones':
      return field === 'decision'
        ? line(entry, change, {
            verb: 'Decided',
            subject: `${kindOf(entry)} ${s}`,
            to: formatValue(change, change.new, refs),
            note: notes(change),
          })
        : line(entry, change, {
            verb: 'Changed',
            subject: `${kindOf(entry)} ${s}`,
            label: change.label,
            ...values(change, refs),
          })
    case 'dod_items':
      if (field === 'state') {
        const verb = change.new === 'done' ? 'Done' : change.new === 'na' ? 'Not applicable' : 'Reopened'
        return line(entry, change, { verb, subject: s })
      }
      return line(entry, change, { verb: 'Changed', subject: s, label: change.label, ...values(change, refs) })
    case 'assignments':
      // doc 15: what the new role grants, in the sharing's words.
      return field === 'roleId'
        ? line(entry, change, {
            verb: 'Changed',
            subject: s,
            label: change.label,
            from: change.old === null ? 'no access' : formatValue(change, change.old, refs),
            to: change.new === null ? 'no access' : formatValue(change, change.new, refs),
          })
        : line(entry, change, { verb: 'Changed', subject: s, label: change.label, ...values(change, refs) })
    case 'files':
      return field === 'fileName'
        ? line(entry, change, {
            verb: 'Renamed',
            subject: formatValue(change, change.old, refs),
            text: `to ${formatValue(change, change.new, refs)}`,
          })
        : line(entry, change, { verb: 'Changed', subject: s, label: change.label, ...values(change, refs) })
    case 'status_reports':
      return line(entry, change, {
        verb: 'Changed',
        subject: s ? `Report ${s}` : 'Report',
        label: change.label,
        ...values(change, refs),
      })
    case 'comments':
      return field === 'body'
        ? line(entry, change, { verb: 'Edited', subject: 'a comment', ...values(change, refs) })
        : line(entry, change, { verb: 'Changed', subject: 'a comment', label: change.label, ...values(change, refs) })
    default:
      return line(entry, change, { verb: 'Changed', subject: s, label: change.label, ...values(change, refs) })
  }
}

/**
 * An entry's lines: one per change, one for an entry without (an added section, a deleted file). A milestone completed,
 * a criterion met by the report of the operation says so: *by report* (doc 20 §4.4).
 */
export function entryLines(entry: HistoryEntry, refs: Refs): HistoryLine[] {
  if (entry.entity === 'form_requests' && entry.action !== 'conflict' && entry.action !== 'conflict_resolved')
    return requestLines(entry, refs)
  if ((entry.action === 'create' && entry.entity !== 'items') || entry.changes.length === 0)
    return [wholeLine(entry, refs)]
  const lines = entry.changes.map((c) => changeLine(entry, c, refs))
  return entry.byReport ? lines.map((l) => ({ ...l, note: l.note ? `${l.note} · by report` : 'by report' })) : lines
}

/** An operation's lines, in the order of its rows. */
export function operationLines(op: Pick<HistoryOperation, 'entries' | 'refs'>): HistoryLine[] {
  return op.entries.flatMap((e) => entryLines(e, op.refs))
}

/** Operations that show their headline and fold their lines into *Show details*. */
export function hasHeadline(op: Pick<HistoryOperation, 'kind'>): boolean {
  return op.kind === 'create' || op.kind === 'convert' || op.kind === 'delete' || op.kind === 'restore'
}

// --- collapsing (docs/11 §2.1, decision #2) --------------------------------------------------------------------------

/** One row of the list: an operation, or consecutive edits of one field by one person collapsed into one. */
export interface DisplayOperation {
  key: string
  op: HistoryOperation
  /** Collapsed: the operations, newest first. */
  ops: HistoryOperation[]
  lines: HistoryLine[]
}

const COLLAPSE_MS = 10 * 60_000

function single(op: HistoryOperation, lines: HistoryLine[]): string | null {
  return op.kind === 'change' && op.entries.length === 1 && op.entries[0]!.action === 'update' && lines.length === 1
    ? `${op.user?.id ?? ''}|${lines[0]!.key}`
    : null
}

/**
 * The operations (newest first) as the list's rows: consecutive single edits of the same field by the same person
 * within 10 minutes are one row – the first old value, the last new one, *3 changes*. The log keeps every row.
 */
export function collapse(ops: readonly HistoryOperation[]): DisplayOperation[] {
  const rows: (DisplayOperation & { same: string | null })[] = []
  for (const op of ops) {
    const lines = operationLines(op)
    const same = single(op, lines)
    const last = rows[rows.length - 1]
    const withDiff = (l: HistoryLine) => l.diff !== null
    if (
      same &&
      last?.same === same &&
      Date.parse(last.ops[0]!.at) - Date.parse(op.at) <= COLLAPSE_MS &&
      withDiff(last.lines[0]!) === withDiff(lines[0]!)
    ) {
      last.ops.push(op)
      const newest = last.lines[0]!
      const oldest = lines[0]!
      last.lines = [
        {
          ...newest,
          from: oldest.from,
          diff: newest.diff && oldest.diff ? { old: oldest.diff.old, new: newest.diff.new } : null,
          note: `${last.ops.length} changes`,
          // Restoring the collapsed row brings back the value before the first of them.
          restore: newest.restore && oldest.restore ? { ...newest.restore, old: oldest.restore.old } : newest.restore,
        },
      ]
      continue
    }
    rows.push({ key: op.id, op, ops: [op], lines, same })
  }
  return rows.map(({ same: _, ...row }) => row)
}

// --- time (docs/11 §2.3) ---------------------------------------------------------------------------------------------

function parts(at: Date, timeZone?: string): { y: number; m: number; d: number } {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at)
  const n = (type: string) => Number(p.find((x) => x.type === type)?.value)
  return { y: n('year'), m: n('month'), d: n('day') }
}

/** The local day of an instant: `2026-11-26`. */
export function dayKey(at: string | Date, timeZone?: string): string {
  const { y, m, d } = parts(typeof at === 'string' ? new Date(at) : at, timeZone)
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** *Today*, *Yesterday*, else *Thursday, 26 November 2026* (in the browser's language). */
export function dayLabel(key: string, now: number, timeZone?: string): string {
  const today = dayKey(new Date(now), timeZone)
  if (key === today) return 'Today'
  const [y, m, d] = today.split('-').map(Number)
  const yesterday = new Date(Date.UTC(y!, m! - 1, d! - 1)).toISOString().slice(0, 10)
  if (key === yesterday) return 'Yesterday'
  const [ky, km, kd] = key.split('-').map(Number)
  return new Date(Date.UTC(ky!, km! - 1, kd!, 12)).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** The rows grouped by their local day, newest first. */
export function byDay<T extends { op: Pick<HistoryOperation, 'at'> }>(
  rows: readonly T[],
  now: number,
  timeZone?: string,
): { key: string; label: string; rows: T[] }[] {
  const days: { key: string; label: string; rows: T[] }[] = []
  for (const row of rows) {
    const key = dayKey(row.op.at, timeZone)
    const last = days[days.length - 1]
    if (last?.key === key) last.rows.push(row)
    else days.push({ key, label: dayLabel(key, now, timeZone), rows: [row] })
  }
  return days
}

/** *14:32* in the browser's zone. */
export function timeOf(at: string, timeZone?: string): string {
  return new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', timeZone })
}

/** *made offline at 08:40, synced at 09:05*: when the device's time is more than a minute before the server's. */
export function offlineNote(op: Pick<HistoryOperation, 'at' | 'clientChangedAt'>, timeZone?: string): string | null {
  if (!op.clientChangedAt || Date.parse(op.at) - Date.parse(op.clientChangedAt) <= 60_000) return null
  const made =
    dayKey(op.clientChangedAt, timeZone) === dayKey(op.at, timeZone)
      ? ''
      : ` on ${formatDate(dayKey(op.clientChangedAt, timeZone))}`
  return `made offline${made} at ${timeOf(op.clientChangedAt, timeZone)}, synced at ${timeOf(op.at, timeZone)}`
}

// --- not synced yet ------------------------------------------------------------------------------------------------

/** How the item's own keys read on the device (the server's HistoryCatalog for `items`). */
const itemKeys: Record<string, { label: string; type: string }> = {
  title: { label: 'Title', type: 'text' },
  description: { label: 'Description', type: 'markdown' },
  statusLine: { label: 'Status line', type: 'text' },
  statusId: { label: 'Status', type: 'status' },
  color: { label: 'Colour', type: 'color' },
  imageFileId: { label: 'Cover image', type: 'changed' },
  tags: { label: 'Tags', type: 'tags' },
  pinned: { label: 'Pinned', type: 'bool' },
  leadOrganisation: { label: 'Organisation', type: 'text' },
  leadValue: { label: 'Estimated value', type: 'number' },
  leadCurrency: { label: 'Currency', type: 'text' },
  leadProbability: { label: 'Probability', type: 'percent' },
  leadDecisionDate: { label: 'Expected decision date', type: 'date' },
  leadNextAction: { label: 'Next action', type: 'text' },
  leadNextActionDue: { label: 'Next action due', type: 'date' },
  leadSource: { label: 'Source', type: 'text' },
  projectTemplateId: { label: 'Template', type: 'template' },
  projectStartDate: { label: 'Start date', type: 'date' },
  projectEndDate: { label: 'End date', type: 'date' },
}

/**
 * The device's pending changes of the item as an operation the same renderer shows: `names` names the statuses and
 * templates it holds. Keys it doesn't know are left out (never an id).
 */
export function pendingOperation(
  entry: OutboxEntry,
  names: Refs,
  itemType?: string,
): Pick<HistoryOperation, 'entries' | 'refs'> & { headline: string | null } {
  if (entry.op === 'insert') return { headline: 'Created on this device', entries: [], refs: names }
  if (entry.op === 'delete') return { headline: 'Deleted on this device', entries: [], refs: names }
  const changes = Object.entries(entry.changes ?? {})
    .filter(([key]) => itemKeys[key])
    .map(([key, c]) => ({
      field: key,
      label: key === 'description' && itemType === 'note' ? 'Content' : itemKeys[key]!.label,
      type: itemKeys[key]!.type,
      old: (c.old ?? null) as HistoryChange['old'],
      new: (c.new ?? null) as HistoryChange['new'],
    }))
  return {
    headline: null,
    entries: [{ entity: 'items', entityId: entry.id, action: 'update', subject: null, changes }],
    refs: names,
  }
}
