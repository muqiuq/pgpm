import type { AreaLevel } from '@/api/rights'
import type { ShareSpec } from '@/api/sync'
import type { FieldLike } from '@/domain/fields/fieldWidget'
import { renderValue } from '@/domain/fields/renderValue'
import { keyBetween } from '@/domain/fractional'
import { addDays, daysBetween } from '@/domain/milestones'
import { itemTypeFacts } from '@/domain/itemTypeFacts'
import { itemTypes, type ConversionTarget } from '@/domain/itemTypes'
import { loadCatalogue, loadTemplates } from './catalogue'
import { withoutLocal, type PgpmDb } from './db'
import { allowsComment, fieldValuesOf, itemSectionsOf } from './fields'
import { loadInitiativeForms } from './initiatives'
import { defaultTimes } from './meetings'
import { copyMilestoneTo, milestonesOf } from './milestones'
import { inTransaction, type Repo, type RepoTransaction } from './repo'
import { grantsLabel, grantsOf, loadRoles, mayAssign, neededToAssign, roleNamed } from './roles'
import {
  allowsAccess,
  hasSections,
  itemKey,
  type AssignmentRow,
  type FieldDefinitionRow,
  type FileRow,
  type ItemLinkRow,
  type ItemRow,
  type ItemShareRow,
  type ItemType,
  type LinkRelation,
  type PersonRow,
  type StatusRow,
  type Stored,
} from './rows'
import { setUpItem, templateStatus } from './templates'
import { uuidv7 } from './uuid'

/**
 * The item rules the views share (docs/01 §4–§10), on the local data: statuses and their aging, creating an item with
 * its shares in one batch, assignments and links (duplicates merged before the server has to), the bulk actions and
 * the conversions – idea/lead → project, initiative → idea, project or note. Everything goes through the repository –
 * offline, one outbox batch per action.
 */

const day = 24 * 60 * 60 * 1000

// --- statuses (docs/01 §5) -----------------------------------------------------------------------------------------

/** A type's statuses in their order (archived ones too: they are still displayed). */
export function statusesOf(all: readonly StatusRow[], type: ItemType): StatusRow[] {
  return all
    .filter((s) => s.itemType === type && !s.deleted)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
}

/** The status a new item of the type gets: the default, else the first that isn't archived. */
export function defaultStatus(all: readonly StatusRow[], type: ItemType): StatusRow | undefined {
  const list = statusesOf(all, type).filter((s) => !s.isArchived)
  return list.find((s) => s.isDefault) ?? list[0]
}

/** The statuses one may pick for an item: the type's not archived ones, and the item's current one. */
export function selectableStatuses(all: readonly StatusRow[], type: ItemType, current?: string | null): StatusRow[] {
  return statusesOf(all, type).filter((s) => !s.isArchived || s.id === current)
}

/** Whole days since the status was set (`status_changed_at`; an item not synced yet: since it was created). */
export function daysInStatus(item: Pick<ItemRow, 'type' | 'statusChangedAt' | 'createdAt'>, now = Date.now()) {
  if (item.type === 'note') return null
  const since = Date.parse(item.statusChangedAt ?? item.createdAt)
  if (Number.isNaN(since)) return null
  return Math.max(0, Math.floor((now - since) / day))
}

/** The ISO date of today in the browser's zone (`2026-11-27`). */
export function today(now = Date.now()): string {
  const d = new Date(now)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Why an item is overdue (docs/01 §5, §9): longer in its status than the status allows, or a lead's next action due. */
export function overdueReason(
  item: Pick<ItemRow, 'type' | 'statusChangedAt' | 'createdAt' | 'leadNextActionDue'>,
  status: StatusRow | undefined,
  now = Date.now(),
): string | null {
  if (item.type === 'note' || status?.category === 'closed') return null
  const days = daysInStatus(item, now)
  if (status?.maxDays != null && days !== null && days > status.maxDays) {
    return `${days} days in ${status.name} (at most ${status.maxDays})`
  }
  if (item.type === 'lead' && item.leadNextActionDue && item.leadNextActionDue < today(now)) {
    return `Next action was due ${item.leadNextActionDue}`
  }
  return null
}

export function isOverdue(
  item: Pick<ItemRow, 'type' | 'statusChangedAt' | 'createdAt' | 'leadNextActionDue'>,
  status: StatusRow | undefined,
  now = Date.now(),
): boolean {
  return overdueReason(item, status, now) !== null
}

// --- creating --------------------------------------------------------------------------------------------------------

export interface NewItem {
  type: ItemType
  title: string
  /** *Share with* of the create dialog (docs/01 §4.2): inserted with the item, in its batch. */
  shares: readonly ShareSpec[]
  /** Ideas, leads, projects: required (the default status of the type, unless chosen). */
  statusId?: string | null
  /** Further columns (lead and project fields, origin, colour, image). */
  values?: Partial<ItemRow>
}

/** The title rules of the server (1–300 characters); null if fine. */
export function titleError(title: string): string | null {
  const text = title.trim()
  return !text ? 'A title is needed.' : text.length > 300 ? 'At most 300 characters.' : null
}

/** Creates an item and its shares inside the caller's transaction (one batch). */
export function createItem(tx: RepoTransaction, input: NewItem): Promise<Stored<ItemRow>> {
  return inTransaction(create(tx, input))
}

async function create(tx: RepoTransaction, input: NewItem): Promise<Stored<ItemRow>> {
  const error = titleError(input.title)
  if (error) throw new Error(error)
  const hasStatus = itemTypeFacts[input.type].statuses
  if (hasStatus && !input.statusId) throw new Error('There is no status for this type yet.')
  const row: Partial<ItemRow> = {
    ...input.values,
    type: input.type,
    title: input.title.trim(),
    statusId: hasStatus ? (input.statusId ?? null) : null,
  }
  if (input.type === 'lead' && row.leadCurrency === undefined) row.leadCurrency = 'CHF'
  if (input.type === 'meeting' && row.meetingStart === undefined) {
    const { start, end } = defaultTimes()
    row.meetingStart = start
    row.meetingEnd ??= end
  }
  const item = await tx.create<ItemRow>('items', row)
  for (const share of input.shares) {
    await tx.create('item_shares', { itemId: item.id, groupId: share.groupId, access: share.access })
  }
  return item
}

// --- assignments (docs/01 §4.6) --------------------------------------------------------------------------------------

/** The live assignments of an item, in their order. */
export function assignmentsOf(db: PgpmDb, itemId: string): Promise<Stored<AssignmentRow>[]> {
  return inTransaction(assignments(db, itemId))
}

async function assignments(db: PgpmDb, itemId: string): Promise<Stored<AssignmentRow>[]> {
  const rows = (await db.synced('assignments').where('itemId').equals(itemId).toArray()) as unknown as Stored<
    AssignmentRow[]
  >
  return rows
    .filter((a) => !a.deleted)
    .sort((a, b) => (a.sortOrder < b.sortOrder ? -1 : a.sortOrder > b.sortOrder ? 1 : a.id < b.id ? -1 : 1))
}

/**
 * Assigns a person to an item (once per item: an existing assignment gets the role instead). Answers what it did.
 * `roleId` is the configured role (doc 15 §2.2): null for free text (*Other: …*); left out, a role of that name is the
 * one meant. A role that grants access needs its level to assign (and to replace it): {@link mayAssign} – refused here
 * with a message, as the server would refuse the push.
 */
export function assignPerson(
  tx: RepoTransaction,
  itemId: string,
  personId: string,
  role: string | null,
  roleId?: string | null,
): Promise<'added' | 'updated' | 'unchanged'> {
  return inTransaction(assign(tx, itemId, personId, role, roleId))
}

async function assign(
  tx: RepoTransaction,
  itemId: string,
  personId: string,
  role: string | null,
  roleId?: string | null,
): Promise<'added' | 'updated' | 'unchanged'> {
  const list = await assignmentsOf(tx.db, itemId)
  const existing = list.find((a) => a.personId === personId)
  const roles = await loadRoles(tx.db)
  const configured =
    roleId === undefined ? roleNamed(roles.values(), role) : roleId ? (roles.get(roleId) ?? null) : null
  const cleaned = configured?.name ?? (role?.trim() || null)
  const item = (await tx.db.synced('items').get(itemId)) as Stored<ItemRow> | undefined
  const refuse = (grants: ReturnType<typeof grantsOf>, name: string) => {
    if (!mayAssign(item?.access, grants))
      throw new Error(`${name} gives ${grantsLabel(grants)}: that takes ${neededToAssign(grants)} access to the item.`)
  }
  refuse(grantsOf(configured), cleaned ?? 'The role')
  if (existing) {
    if (
      cleaned === null ||
      ((existing.role ?? null) === cleaned && (existing.roleId ?? null) === (configured?.id ?? null))
    )
      return 'unchanged'
    if (existing.roleId) refuse(grantsOf(roles.get(existing.roleId)), existing.role ?? 'The current role')
    await tx.patch('assignments', existing.id, { role: cleaned, roleId: configured?.id ?? null })
    return 'updated'
  }
  const last = list.length ? list[list.length - 1]!.sortOrder : null
  await tx.create<AssignmentRow>('assignments', {
    itemId,
    milestoneId: null,
    personId,
    role: cleaned,
    roleId: configured?.id ?? null,
    sortOrder: keyBetween(last, null),
  })
  return 'added'
}

/**
 * An item assignment's role changed (null: none), offline: the user's access must allow both the role it had and the one
 * it gets (doc 15 §2.2). `roleId` as {@link assignPerson}'s.
 */
export function setAssignmentRole(
  tx: RepoTransaction,
  assignmentId: string,
  role: string | null,
  roleId?: string | null,
): Promise<void> {
  return inTransaction(
    (async () => {
      const a = (await tx.db.synced('assignments').get(assignmentId)) as Stored<AssignmentRow> | undefined
      if (!a || a.deleted) throw new Error('The assignment is not on this device (any more).')
      const roles = await loadRoles(tx.db)
      const configured =
        roleId === undefined ? roleNamed(roles.values(), role) : roleId ? (roles.get(roleId) ?? null) : null
      const cleaned = configured?.name ?? (role?.trim() || null)
      if ((a.role ?? null) === cleaned && (a.roleId ?? null) === (configured?.id ?? null)) return
      if (a.itemId) {
        const item = (await tx.db.synced('items').get(a.itemId)) as Stored<ItemRow> | undefined
        for (const [grants, name] of [
          [grantsOf(a.roleId ? roles.get(a.roleId) : null), a.role ?? 'The current role'],
          [grantsOf(configured), cleaned ?? 'The role'],
        ] as const) {
          if (!mayAssign(item?.access, grants))
            throw new Error(
              `${name} gives ${grantsLabel(grants)}: that takes ${neededToAssign(grants)} access to the item.`,
            )
        }
      }
      await tx.patch('assignments', assignmentId, { role: cleaned, roleId: configured?.id ?? null })
    })(),
  )
}

/** Removes an item assignment, offline: one whose role grants edit or manage takes manage (doc 15 §2.2). */
export function unassignPerson(tx: RepoTransaction, assignmentId: string): Promise<void> {
  return inTransaction(
    (async () => {
      const a = (await tx.db.synced('assignments').get(assignmentId)) as Stored<AssignmentRow> | undefined
      if (!a || a.deleted) return
      if (a.itemId && a.roleId) {
        const grants = grantsOf((await loadRoles(tx.db)).get(a.roleId))
        const item = (await tx.db.synced('items').get(a.itemId)) as Stored<ItemRow> | undefined
        if (!mayAssign(item?.access, grants))
          throw new Error(
            `${a.role ?? 'The role'} gives ${grantsLabel(grants)}: removing it takes ${neededToAssign(grants)} access.`,
          )
      }
      await tx.remove('assignments', assignmentId)
    })(),
  )
}

/** The roles suggested when none are configured (docs/01 §4.1). */
export const defaultRoles = [
  'Responsible',
  'Contact',
  'Contributor',
  'Innovation team',
  'Review board',
  'Domain expert',
  'Delivery team',
  'Sponsor',
  'Data owner',
  'AI champion',
]

// --- links (docs/01 §4.7) --------------------------------------------------------------------------------------------

export const relations: readonly { value: LinkRelation; label: string; inverse: string }[] = [
  { value: 'contributes_to', label: 'contributes to', inverse: 'contributed to by' },
  { value: 'learning_of', label: 'is learning of', inverse: 'has learning' },
  { value: 'depends_on', label: 'depends on', inverse: 'is needed by' },
  { value: 'related', label: 'related to', inverse: 'related to' },
]

/** A link from one item to another, unless the same one exists (the server would merge it anyway). */
export function addLink(
  tx: RepoTransaction,
  fromItemId: string,
  toItemId: string,
  relation: LinkRelation,
): Promise<boolean> {
  return inTransaction(link(tx, fromItemId, toItemId, relation))
}

async function link(
  tx: RepoTransaction,
  fromItemId: string,
  toItemId: string,
  relation: LinkRelation,
): Promise<boolean> {
  if (fromItemId === toItemId) throw new Error('An item can’t be linked to itself.')
  const existing = (
    (await tx.db.synced('item_links').where('fromItemId').equals(fromItemId).toArray()) as unknown as ItemLinkRow[]
  ).some((l) => !l.deleted && l.toItemId === toItemId && l.relation === relation)
  if (existing) return false
  await tx.create<ItemLinkRow>('item_links', { fromItemId, toItemId, relation })
  return true
}

// --- bulk actions (docs/01 §4.3) -------------------------------------------------------------------------------------

export interface BulkResult {
  changed: number
  /** Not changed: read-only, gone meanwhile, or nothing to change. */
  skipped: number
}

/**
 * The same change on several items, one batch; items without *edit* access are skipped, so are projects whose template
 * doesn't allow the status (the server would refuse it).
 */
export async function bulkPatch(repo: Repo, ids: readonly string[], values: Partial<ItemRow>): Promise<BulkResult> {
  return repo.transaction(async (tx) => {
    const result: BulkResult = { changed: 0, skipped: 0 }
    const templates = values.statusId ? await loadTemplates(tx.db) : null
    for (const id of ids) {
      const item = (await tx.db.synced('items').get(id)) as Stored<ItemRow> | undefined
      if (!item || item.deleted || !allowsAccess(item.access, 'edit')) {
        result.skipped++
        continue
      }
      // A status of another type (a mixed selection) doesn't fit.
      if (values.statusId !== undefined && item.type === 'note') {
        result.skipped++
        continue
      }
      const allowed = item.projectTemplateId ? templates?.byId.get(item.projectTemplateId)?.statusIds : undefined
      if (values.statusId && allowed?.length && !allowed.includes(values.statusId)) {
        result.skipped++
        continue
      }
      await tx.patch('items', id, values as Record<string, unknown>)
      result.changed++
    }
    return result
  })
}

/**
 * Assigns one person (with a role) to several items, one batch; items whose access doesn't allow it – edit, or what the
 * role's access takes (doc 15 §2.2) – are skipped.
 */
export async function bulkAssign(
  repo: Repo,
  ids: readonly string[],
  personId: string,
  role: string | null,
  roleId?: string | null,
): Promise<BulkResult> {
  return repo.transaction(async (tx) => {
    const result: BulkResult = { changed: 0, skipped: 0 }
    const roles = await loadRoles(tx.db)
    const grants = grantsOf(roleId === undefined ? roleNamed(roles.values(), role) : roleId ? roles.get(roleId) : null)
    for (const id of ids) {
      const item = (await tx.db.synced('items').get(id)) as Stored<ItemRow> | undefined
      if (!item || item.deleted || !allowsAccess(item.access, 'edit') || !mayAssign(item.access, grants)) {
        result.skipped++
        continue
      }
      const existing = (await assignmentsOf(tx.db, id)).find((a) => a.personId === personId)
      // An assignment whose role the user may not assign stays as it is.
      if (existing?.roleId && !mayAssign(item.access, grantsOf(roles.get(existing.roleId)))) {
        result.skipped++
        continue
      }
      if ((await assignPerson(tx, id, personId, role, roleId)) === 'unchanged') result.skipped++
      else result.changed++
    }
    return result
  })
}

/** Deletes several items (to the Trash), one batch; items without *manage* access are skipped. */
export async function bulkRemove(repo: Repo, ids: readonly string[]): Promise<BulkResult> {
  return repo.transaction(async (tx) => {
    const result: BulkResult = { changed: 0, skipped: 0 }
    for (const id of ids) {
      const item = (await tx.db.synced('items').get(id)) as Stored<ItemRow> | undefined
      if (!item || item.deleted || !allowsAccess(item.access, 'manage')) {
        result.skipped++
        continue
      }
      await tx.remove('items', id)
      result.changed++
    }
    return result
  })
}

// --- conversion (docs/01 §8, §9; docs/03 §12.8; doc 20 §6.7) -------------------------------------------------------

export type { ConversionTarget }

export interface ConversionOptions {
  /** The new item's title; default the source's. */
  title?: string
  /** The new item's status; default the template's (projects) or the type's default. Notes have none. */
  statusId?: string | null
  /** Projects: the template applied (its sections, field defaults, milestones); null: blank. */
  templateId?: string | null
  /** Projects: the start (anchors the template's milestones; default today with a template). */
  startDate?: string | null
  /**
   * The user's rights (the session's `allows`): when given, the target's *Create* is needed, and *Initiatives: Triage*
   * for an initiative – as the server refuses the push otherwise.
   */
  allows?: (right: AreaLevel) => boolean
}

export interface ItemConversion extends ConversionOptions {
  to: ConversionTarget
}

export interface Conversion {
  item: Stored<ItemRow>
  /** The source's new status (the one *set on conversion*), if there is one. */
  sourceStatus: StatusRow | null
  copied: {
    shares: number
    assignments: number
    links: number
    files: number
    sections: number
    values: number
    milestones: number
  }
}

/** {@link convertToProject}'s answer: the conversion, its item as `project`. */
export interface ProjectConversion extends Conversion {
  project: Stored<ItemRow>
}

/**
 * What the item was converted into (one conversion per item, doc 20 decision #13): the server's `convertedToItemId`, or a
 * local item of a type it becomes naming it as origin (before the server says so).
 */
export function convertedItem(db: PgpmDb, source: ItemRow): Promise<Stored<ItemRow> | undefined> {
  return inTransaction(converted(db, source))
}

async function converted(db: PgpmDb, source: ItemRow): Promise<Stored<ItemRow> | undefined> {
  const targets: readonly ItemType[] = itemTypes[source.type].convertsTo
  if (!targets.length) return undefined
  if (source.convertedToItemId) {
    const item = (await db.synced('items').get(source.convertedToItemId)) as Stored<ItemRow> | undefined
    if (item && !item.deleted) return item
  }
  const local = (await db.synced('items').where('originItemId').equals(source.id).toArray()) as unknown as Stored<
    ItemRow[]
  >
  return local.find((p) => !p.deleted && targets.includes(p.type))
}

/**
 * The status an item moves to when converted: its type's *Set on conversion* (doc 20 §6.7; seeded *Selected* for ideas,
 * *Won* for leads, *Accepted* for initiatives), unless archived.
 */
export function convertedStatus(all: readonly StatusRow[], type: ItemType): StatusRow | null {
  return statusesOf(all, type).find((s) => !s.isArchived && s.onConvert === true) ?? null
}

/**
 * Where an item came from, nearest first (doc 20 §6.7: a project *from idea I-43, from initiative IN-12*): its origin, the
 * origin's origin, … – null for one that is not on this device, where the chain ends. At most five steps.
 */
export function originChain(
  db: PgpmDb,
  item: Pick<ItemRow, 'id' | 'originItemId'>,
): Promise<(Stored<ItemRow> | null)[]> {
  return inTransaction(chain(db, item))
}

async function chain(db: PgpmDb, item: Pick<ItemRow, 'id' | 'originItemId'>): Promise<(Stored<ItemRow> | null)[]> {
  const out: (Stored<ItemRow> | null)[] = []
  const seen = new Set([item.id])
  let next = item.originItemId
  while (next && !seen.has(next) && out.length < 5) {
    seen.add(next)
    const origin = (await db.synced('items').get(next)) as Stored<ItemRow> | undefined
    if (!origin || origin.deleted) {
      out.push(null)
      break
    }
    out.push(origin)
    next = origin.originItemId
  }
  return out
}

/** A value as the pages show it, for a note's text: an option's label (no points), *Yes* / *No*, names, dates. */
export function valueText(field: FieldLike, value: unknown, personName?: (id: string) => string | undefined): string {
  const rendered = renderValue(field, value, { personName })
  if (rendered.empty) return ''
  return rendered.options ? rendered.options.map((o) => o.label).join(', ') : rendered.text
}

/**
 * A note's text from an initiative (doc 20 §6.7, notes have no sections): the description, then a heading *From initiative
 * IN-12* and the submitted values as a Markdown list, *Label: value* – a value of several lines indented under its item.
 */
export function noteContent(
  description: string | null,
  heading: string,
  values: readonly { label: string; text: string }[],
): string {
  const parts: string[] = []
  if (description?.trim()) parts.push(description.trimEnd())
  parts.push(`## ${heading}`)
  if (values.length)
    parts.push(
      values.map((v) => `- ${v.label.trim()}: ${v.text.replace(/\r\n/g, '\n').replace(/\n/g, '\n  ')}`).join('\n'),
    )
  return `${parts.join('\n\n')}\n`
}

/**
 * The values a note made of an initiative lists: those of its form's fields, in the form's order – of sections at
 * *Normal* that no group restricts (doc 20 §6.4), so the note, shared as the initiative, shows nothing its readers
 * couldn't see there. Markdown values among them name the files they show.
 */
async function submittedValues(db: PgpmDb, source: ItemRow): Promise<{ field: FieldDefinitionRow; value: unknown }[]> {
  const form = source.initiativeFormId ? (await loadInitiativeForms(db)).byId.get(source.initiativeFormId) : undefined
  if (!form) return []
  const values = new Map((await fieldValuesOf(db, source.id)).map((v) => [v.fieldId, v.value]))
  return form.fields
    .filter((f, i, list) => values.has(f.field.id) && list.findIndex((g) => g.field.id === f.field.id) === i)
    .map((f) => ({ field: f.field, value: values.get(f.field.id) }))
}

/** A link to a file of PGPM's store in a text (docs/03 §18.3): `/api/v1/files/{id}/…`, relative or absolute. */
const FILE_LINK = /(\/api\/v1\/files\/)([0-9A-Za-z-]+)(?=\/)/g

/** The ids of the files a Markdown text links to or shows. */
export function fileIdsIn(text: string | null | undefined): Set<string> {
  return new Set([...(text ?? '').matchAll(FILE_LINK)].map((m) => m[2]!))
}

/** The text with its links to the files in `ids` (old id → new id) pointing at the new ones; the names stay. */
export function rewriteFileLinks(text: string, ids: ReadonlyMap<string, string>): string {
  return text.replace(FILE_LINK, (all, prefix: string, id: string) => (ids.has(id) ? `${prefix}${ids.get(id)}` : all))
}

interface FileCopy {
  file: Stored<FileRow>
  /** The id the copy gets, known before the new item's texts are written. */
  copyId: string
}

interface PickedFiles {
  picked: FileCopy[]
  /** The files left out because their bytes are only on another device, not uploaded yet (still uploading there). */
  waiting: number
}

/**
 * The source's files the new item gets (docs/01 §8, docs/03 §12.8): its cover, its attachments and the embedded images
 * its texts show (`texts`: the description and the Markdown values carried over), each with its copy's id. A file whose
 * bytes are only on another device and not uploaded yet stays on the source (counted in `waiting`). Where the copy keeps
 * its images' sections, `editable` says which sections the user may edit: an image of another section stays on the
 * source too – the server refuses a file in a section the user can't edit (docs/14 §2.6) – and its text keeps pointing
 * at the original's.
 */
function filesToCopy(
  db: PgpmDb,
  source: ItemRow,
  texts: readonly unknown[],
  editable?: (sectionId: string) => boolean,
): Promise<PickedFiles> {
  return inTransaction(pickFiles(db, source, texts, editable))
}

async function pickFiles(
  db: PgpmDb,
  source: ItemRow,
  texts: readonly unknown[],
  editable?: (sectionId: string) => boolean,
): Promise<PickedFiles> {
  const shown = new Set(texts.flatMap((t) => (typeof t === 'string' ? [...fileIdsIn(t)] : [])))
  const rows = ((await db.synced('files').where('itemId').equals(source.id).toArray()) as unknown as Stored<FileRow>[])
    .filter(
      (f) =>
        !f.deleted &&
        (f.purpose === 'attachment' || f.id === source.imageFileId || (f.purpose === 'embedded' && shown.has(f.id))),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a.id < b.id ? -1 : 1))
  const picked: FileCopy[] = []
  let waiting = 0
  for (const file of rows) {
    if (file.sectionId && editable && !editable(file.sectionId)) continue
    if (file.status !== 'available' && !(await db.blobs.get(file.id))) {
      waiting++
      continue
    }
    picked.push({ file, copyId: uuidv7() })
  }
  return { picked, waiting }
}

/**
 * The picked files as files of the new item: new `files` rows with the same name, type, size and SHA-256 – the server
 * shares the stored bytes of an available file the user can read, so nothing is uploaded again (docs/03 §10.3) – and
 * the bytes on this device copied along (an upload still waiting goes up for the copy too). A section's image stays the
 * section's where the new item has sections (`sections`). Answers the cover's copy, if any.
 */
function copyFiles(
  tx: RepoTransaction,
  source: ItemRow,
  itemId: string,
  picked: readonly FileCopy[],
  sections: boolean,
) {
  return inTransaction(copyEach(tx, source, itemId, picked, sections))
}

async function copyEach(
  tx: RepoTransaction,
  source: ItemRow,
  itemId: string,
  picked: readonly FileCopy[],
  sections: boolean,
): Promise<string | null> {
  let cover: string | null = null
  for (const { file, copyId } of picked) {
    const bytes = await tx.db.blobs.get(file.id)
    await tx.create<FileRow>(
      'files',
      {
        itemId,
        mapId: null,
        // A section's image stays the section's (docs/14 §2.6); a note has none.
        ...(file.sectionId && sections ? { sectionId: file.sectionId } : {}),
        purpose: file.purpose,
        fileName: file.fileName,
        contentType: file.contentType,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
        width: file.width,
        height: file.height,
        thumbnail: file.thumbnail,
      },
      { id: copyId },
    )
    if (bytes) {
      // The server has the source's bytes: the copy shares them at its insert, nothing to upload.
      const uploaded = file.status === 'available'
      await tx.db.blobs.put({
        ...bytes,
        id: copyId,
        uploaded,
        nextChunk: 0,
        error: null,
        cachedAt: new Date().toISOString(),
      })
    }
    if (file.id === source.imageFileId) cover = copyId
  }
  return cover
}

/** "a project", "an idea", "an initiative". */
const withArticle = (label: string) => `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`

/**
 * Converts an item on the device (offline too), in one batch (docs/01 §8, §9; doc 20 §6.7): an idea or a lead into a
 * project, an initiative into an idea, a project or a note. The new item gets the source's title, description and
 * colour, its cover image and attachments (copies sharing the stored bytes, {@link copyFiles}), its shares, its
 * assignments (an initiative's *Submitter* too, decision #10) and its outgoing links, `originItemId` = the source (the
 * server sets the source's `convertedToItemId`), a `related` link to the source, and the source moves to its type's status
 * *set on conversion* where there is one. An idea or a project gets the source's sections that apply to it and the values
 * of every field that applies to it (same field = same value, docs/01 §6.2) – except in sections the user may not edit
 * (the server would refuse those values; it carries the ones the user can't see itself) –, plus its default sections or,
 * for a project, the template's sections, defaults and milestones (local/templates.ts). A note has no sections: its text
 * is the description followed by *From initiative IN-12* and the submitted values as a list ({@link noteContent}). Needs
 * *edit* on the source (its status changes), and – checked with `allows` – the target's *Create* right and, for an
 * initiative, *Initiatives: Triage*. The cover is set by a patch after the copy's insert: the server takes only an image
 * file of the item itself as its `imageFileId`. Images embedded in the texts are copied too, and the texts'
 * `/api/v1/files/{id}/…` links point at the copies (attachment chips as well) – the new item doesn't depend on the
 * source's files.
 */
export async function convertItem(
  repo: Repo,
  sourceId: string,
  statuses: readonly StatusRow[],
  conversion: ItemConversion,
): Promise<Conversion> {
  return repo.transaction(async (tx) => {
    const db = tx.db
    const { to, allows } = conversion
    const target = itemTypes[to]
    const source = (await db.synced('items').get(sourceId)) as Stored<ItemRow> | undefined
    if (!source || source.deleted) throw new Error('The item is not on this device (any more).')
    const info = itemTypes[source.type]
    if (!info.convertsTo.length) throw new Error('Only ideas, leads and initiatives are converted.')
    if (!info.convertsTo.includes(to))
      throw new Error(`${withArticle(info.label).replace(/^a/, 'A')} doesn’t become ${withArticle(target.label)}.`)
    if (!allowsAccess(source.access, 'edit')) throw new Error('You can read this item, not convert it.')
    if (allows && !allows(target.create))
      throw new Error(`Converting into ${withArticle(target.label)} takes ${target.create.join(': ')}.`)
    if (allows && info.statusRight && !allows(info.statusRight))
      throw new Error(`Converting ${withArticle(info.label)} takes ${info.statusRight.join(': ')}.`)
    if (await convertedItem(db, source)) throw new Error('It was converted already.')
    const catalogue = await loadCatalogue(db)
    const templates = to === 'project' ? await loadTemplates(db) : null
    const template =
      to === 'project' && conversion.templateId ? (templates?.byId.get(conversion.templateId) ?? null) : null
    if (to === 'project' && conversion.templateId && !template)
      throw new Error('The template is not on this device (any more).')
    const statusId =
      to === 'note'
        ? null
        : (conversion.statusId ??
          (to === 'project' ? templateStatus(statuses, template)?.id : undefined) ??
          defaultStatus(statuses, to)?.id)
    if (to !== 'note' && !statusId) throw new Error(`There is no ${target.label} status yet.`)
    const startDate = to === 'project' ? conversion.startDate || (template ? today() : null) : null

    const shares = (
      (await db.synced('item_shares').where('itemId').equals(sourceId).toArray()) as unknown as ItemShareRow[]
    ).filter((s) => !s.deleted)

    // The sections and values that apply to the new item (ideas and initiatives have them; leads and notes none).
    const sectioned = hasSections(to)
    const applies = (sectionId: string | undefined) =>
      sectioned && !!sectionId && !!catalogue.sectionById.get(sectionId)?.appliesTo.includes(to)
    const sectionIds = (await itemSectionsOf(db, sourceId)).map((s) => s.sectionId).filter(applies)
    // Values only of sections the user may edit: the server refuses the others, their images too (docs/14 §2.6).
    const editable = (sectionId: string) => !!catalogue.sectionById.get(sectionId)?.canEdit
    const values = new Map<string, unknown>()
    const comments = new Map<string, string>()
    const markdown = new Set<string>()
    for (const v of sectioned ? await fieldValuesOf(db, sourceId) : []) {
      const field = catalogue.fieldById.get(v.fieldId)
      if (!field || field.type === 'score' || !applies(field.sectionId) || !editable(field.sectionId)) continue
      values.set(v.fieldId, v.value)
      if (typeof v.comment === 'string' && v.comment && allowsComment(field)) comments.set(v.fieldId, v.comment)
      if (field.type === 'markdown') markdown.add(v.fieldId)
    }
    // A note: the submitted values, as text.
    const listed = to === 'note' ? await submittedValues(db, source) : []
    const persons = new Map<string, string>()
    for (const id of listed.flatMap((l) => (l.field.type === 'person' ? [l.value].flat() : []))) {
      const person =
        typeof id === 'string' ? ((await db.synced('persons').get(id)) as PersonRow | undefined) : undefined
      if (person && !person.deleted) persons.set(person.id, person.displayName)
    }

    // The files, and the texts showing them pointed at the copies: the source's images stay the source's.
    const texts = [
      source.description,
      ...[...markdown].map((id) => values.get(id)),
      ...listed.filter((l) => l.field.type === 'markdown').map((l) => l.value),
    ]
    const { picked } = await filesToCopy(db, source, texts, sectioned ? editable : undefined)
    const copyIds = new Map(picked.map((p) => [p.file.id, p.copyId]))
    const relink = <T>(text: T): T => (typeof text === 'string' ? (rewriteFileLinks(text, copyIds) as T) : text)
    for (const id of markdown) values.set(id, relink(values.get(id)))
    const description =
      to === 'note'
        ? noteContent(
            relink(source.description),
            `From ${info.label} ${itemKey(source)}`,
            listed
              .map((l) => ({
                label: l.field.label,
                text: relink(valueText(l.field, l.value, (id) => persons.get(id))),
              }))
              .filter((l) => l.text.trim()),
          )
        : relink(source.description)

    const item = await createItem(tx, {
      type: to,
      title: conversion.title?.trim() || source.title,
      statusId,
      shares: shares.map((s) => ({ groupId: s.groupId, access: s.access })),
      values: {
        description,
        color: source.color,
        originItemId: source.id,
        ...(to === 'project'
          ? { projectTemplateId: template?.template.id ?? null, ...(startDate ? { projectStartDate: startDate } : {}) }
          : {}),
      },
    })
    const cover = await copyFiles(tx, source, item.id, picked, sectioned)
    if (cover) await tx.patch('items', item.id, { imageFileId: cover })

    const setup = sectioned
      ? await setUpItem(tx, item, catalogue, { template, startDate, carried: { sectionIds, values, comments } })
      : { sections: 0, values: 0, milestones: 0 }

    let assignments = 0
    for (const a of await assignmentsOf(db, sourceId)) {
      if ((await assignPerson(tx, item.id, a.personId, a.role, a.roleId ?? null)) === 'added') assignments++
    }

    let links = 0
    const outgoing = (
      (await db.synced('item_links').where('fromItemId').equals(sourceId).toArray()) as unknown as ItemLinkRow[]
    ).filter((l) => !l.deleted)
    for (const link of outgoing) {
      if (link.toItemId !== item.id && (await addLink(tx, item.id, link.toItemId, link.relation))) links++
    }
    await addLink(tx, item.id, sourceId, 'related')

    const next = convertedStatus(statuses, source.type)
    if (next && next.id !== source.statusId) await tx.patch('items', sourceId, { statusId: next.id })
    const stored = (await db.synced('items').get(item.id)) ?? item
    return {
      item: withoutLocal(stored) as Stored<ItemRow>,
      sourceStatus: next,
      copied: {
        shares: shares.length,
        assignments,
        links,
        files: picked.length,
        sections: setup.sections,
        values: setup.values,
        milestones: setup.milestones,
      },
    }
  })
}

/** An idea, a lead or an initiative into a project ({@link convertItem} with `to: 'project'`). */
export async function convertToProject(
  repo: Repo,
  sourceId: string,
  statuses: readonly StatusRow[],
  options: ConversionOptions = {},
): Promise<ProjectConversion> {
  const result = await convertItem(repo, sourceId, statuses, { ...options, to: 'project' })
  return { ...result, project: result.item }
}

// --- duplicating (doc 23 §6) -----------------------------------------------------------------------------------------

/** The types with *Duplicate…*: not initiatives – a submission is its submitter's (doc 23 §3). */
export const duplicable: readonly ItemType[] = ['note', 'idea', 'lead', 'project']

/** The columns a copy takes along by type, besides title, description and colour. */
const copiedColumns: Partial<Record<ItemType, readonly (keyof ItemRow)[]>> = {
  note: ['pinned'],
  lead: [
    'leadOrganisation',
    'leadValue',
    'leadCurrency',
    'leadProbability',
    'leadDecisionDate',
    'leadNextAction',
    'leadNextActionDue',
    'leadSource',
  ],
  project: ['projectTemplateId'],
}

export interface DuplicateOptions {
  title: string
  /** *Share with*: the dialog preselects the original's. */
  shares: readonly ShareSpec[]
  /**
   * Projects: the copy's start – not given, the original's; `null` (cleared in the dialog), none. Another start moves the
   * end date and every milestone's due date by as many days; without a start on either nothing moves.
   */
  startDate?: string | null
  /** Projects: the milestones and gates, starting over (default yes). */
  milestones?: boolean
  /** The persons and their roles, on the item and – with the milestones – on them (default no: roles may grant access). */
  persons?: boolean
  /** The outgoing links (default yes). */
  links?: boolean
  /** The user's rights (the session's `allows`): when given, the type's *Create* is needed. */
  allows?: (right: AreaLevel) => boolean
}

export interface Duplicate {
  item: Stored<ItemRow>
  copied: { sections: number; values: number; files: number; milestones: number; assignments: number; links: number }
  /** Files left out: their bytes are still uploading from another device (the dialog says so). */
  leftOut: { files: number }
}

/**
 * *Duplicate…* (doc 23 §6) on the device, offline too, in one batch: a new item of the same type with the given title and
 * shares, the original's description and colour, its type's columns (a project's template and dates, a lead's figures, a
 * note's pin), its sections in their order with the values and comments the user sees and may edit (empty stays empty: no
 * field defaults), its cover, attachments and embedded images (copies sharing the stored bytes, the texts pointed at them, as
 * a conversion's), and as chosen its milestones and gates (starting over: planned, pending, criteria open), its persons and
 * its outgoing links. It starts with the type's – or the template's – default status, without a status line, owned by the
 * user; reports, requests, the History and map cards stay with the original. Needs *edit* on the original and the type's
 * *Create* right.
 */
export async function duplicateItem(
  repo: Repo,
  sourceId: string,
  statuses: readonly StatusRow[],
  options: DuplicateOptions,
): Promise<Duplicate> {
  return repo.transaction(async (tx) => {
    const db = tx.db
    const source = (await db.synced('items').get(sourceId)) as Stored<ItemRow> | undefined
    if (!source || source.deleted) throw new Error('The item is not on this device (any more).')
    const type = source.type
    const info = itemTypes[type]
    if (!duplicable.includes(type)) throw new Error(`${info.plural} aren’t duplicated.`)
    if (!allowsAccess(source.access, 'edit')) throw new Error('You can read this item, not duplicate it.')
    if (options.allows && !options.allows(info.create))
      throw new Error(`Duplicating ${withArticle(info.label)} takes ${info.create.join(': ')}.`)
    const catalogue = await loadCatalogue(db)
    const template =
      type === 'project' && source.projectTemplateId
        ? ((await loadTemplates(db)).byId.get(source.projectTemplateId) ?? null)
        : null
    const statusId =
      type === 'note'
        ? null
        : ((type === 'project' ? templateStatus(statuses, template)?.id : undefined) ??
          defaultStatus(statuses, type)?.id)
    if (type !== 'note' && !statusId) throw new Error(`There is no ${info.label} status yet.`)

    // Projects: the start, and how far everything dated moves with it.
    // Not given: the original's; cleared (null): none, and nothing moves.
    const start =
      type === 'project'
        ? options.startDate === undefined
          ? (source.projectStartDate ?? null)
          : options.startDate || null
        : null
    const shift =
      type === 'project' && start && source.projectStartDate ? daysBetween(source.projectStartDate, start) : 0
    const moved = (date: string | null | undefined) => (date ? (shift ? addDays(date, shift) : date) : null)

    // The sections in their order, the values and comments; the empty fields of its sections stay empty.
    const sectioned = hasSections(type)
    const fits = (sectionId: string | undefined) =>
      sectioned && !!sectionId && !!catalogue.sectionById.get(sectionId)?.appliesTo.includes(type)
    const sectionIds = sectioned ? (await itemSectionsOf(db, sourceId)).map((s) => s.sectionId).filter(fits) : []
    // Values only of sections the user may edit: the server refuses the others, their images too (docs/14 §2.6).
    const editable = (sectionId: string) => !!catalogue.sectionById.get(sectionId)?.canEdit
    const values = new Map<string, unknown>()
    const comments = new Map<string, string>()
    const markdown = new Set<string>()
    for (const v of sectioned ? await fieldValuesOf(db, sourceId) : []) {
      const field = catalogue.fieldById.get(v.fieldId)
      if (!field || field.type === 'score' || !fits(field.sectionId) || !editable(field.sectionId)) continue
      values.set(v.fieldId, v.value)
      if (typeof v.comment === 'string' && v.comment && allowsComment(field)) comments.set(v.fieldId, v.comment)
      if (field.type === 'markdown') markdown.add(v.fieldId)
    }
    for (const id of sectionIds)
      for (const field of catalogue.fieldsBySection.get(id) ?? []) if (!values.has(field.id)) values.set(field.id, null)

    const { picked, waiting } = await filesToCopy(
      db,
      source,
      [source.description, ...[...markdown].map((id) => values.get(id))],
      sectioned ? editable : undefined,
    )
    const copyIds = new Map(picked.map((p) => [p.file.id, p.copyId]))
    const relink = <T>(text: T): T => (typeof text === 'string' ? (rewriteFileLinks(text, copyIds) as T) : text)
    for (const id of markdown) values.set(id, relink(values.get(id)))

    const columns: Partial<ItemRow> = {}
    for (const key of copiedColumns[type] ?? []) (columns as Record<string, unknown>)[key] = source[key]
    const item = await createItem(tx, {
      type,
      title: options.title,
      statusId,
      shares: options.shares,
      values: {
        ...columns,
        description: relink(source.description),
        color: source.color,
        ...(type === 'project' ? { projectStartDate: start, projectEndDate: moved(source.projectEndDate) } : {}),
      },
    })
    const cover = await copyFiles(tx, source, item.id, picked, sectioned)
    if (cover) await tx.patch('items', item.id, { imageFileId: cover })
    const setup = sectioned
      ? await setUpItem(tx, item, catalogue, { onlyCarried: true, carried: { sectionIds, values, comments } })
      : { sections: 0, values: 0, milestones: 0 }

    let milestones = 0
    if (type === 'project' && options.milestones !== false) {
      for (const m of await milestonesOf(db, sourceId)) {
        await copyMilestoneTo(tx, m, item.id, { shiftDays: shift, persons: options.persons === true })
        milestones++
      }
    }
    let assignments = 0
    if (options.persons) {
      for (const a of await assignmentsOf(db, sourceId)) {
        if ((await assignPerson(tx, item.id, a.personId, a.role, a.roleId ?? null)) === 'added') assignments++
      }
    }
    let links = 0
    if (options.links !== false) {
      const outgoing = (
        (await db.synced('item_links').where('fromItemId').equals(sourceId).toArray()) as unknown as ItemLinkRow[]
      ).filter((l) => !l.deleted)
      for (const link of outgoing) if (await addLink(tx, item.id, link.toItemId, link.relation)) links++
    }
    const stored = (await db.synced('items').get(item.id)) ?? item
    return {
      item: withoutLocal(stored) as Stored<ItemRow>,
      copied: { sections: setup.sections, values: setup.values, files: picked.length, milestones, assignments, links },
      leftOut: { files: waiting },
    }
  })
}
