import { liveQuery, type Subscription } from 'dexie'
import { itemPath, itemTypeList, itemTypes } from '@/domain/itemTypes'
import { evaluateScore, type FieldDef } from '@/domain/score'
import { buildCatalogue, type Catalogue } from './catalogue'
import type { PgpmDb } from './db'
import { reviewStateOf } from './reports'
import {
  itemKey,
  type AssignmentRoleRow,
  type AssignmentRow,
  type DodItemRow,
  type FieldDefinitionRow,
  type FieldValueRow,
  type FormRequestRow,
  type ItemLinkRow,
  type ItemRow,
  type ItemSectionRow,
  type MilestoneRow,
  type PersonRow,
  type ProjectTemplateRow,
  type ReportTypeRow,
  type SectionRow,
  type StatusReportRow,
  type StatusRow,
} from './rows'

/**
 * The datasets an app reads (docs/25-apps.md §5.5): what the viewer's device holds, so already within their access and
 * clearance, as plain rows an app's code can use – names, not ids; option labels, not option ids; scores computed. Each
 * dataset is built once per change of its tables, kept as its JSON text, and handed to a run as it is (sandbox/app.ts,
 * stdin): a run never serialises the data again.
 */

export const DATASET_NAMES = [
  'items',
  'milestones',
  'reports',
  'requests',
  'assignments',
  'links',
  'maps',
  'persons',
  'catalogue',
  'me',
  // docs/25 P37: the server's, online only, each with its page's right.
  'history',
  'audit',
  'mcpLog',
  'aiUsage',
  'directory',
  'system',
] as const

export type Dataset = (typeof DATASET_NAMES)[number]

/** The server's datasets (docs/25 P37): no device tables; read online, kept a minute. */
export const SERVER_DATASET_NAMES: readonly Dataset[] = ['history', 'audit', 'mcpLog', 'aiUsage', 'directory', 'system']

/**
 * How long a server dataset may take (doc 28 S3): a captive portal or a dying connection answers late or never, and a run
 * waits for its data before its own time limit starts.
 */
export const SERVER_DATASET_MS = 15_000

/** A server dataset, online (docs/25 P37): 403 (no right) is an empty dataset; offline or any other failure says so. */
export async function readServerDataset(name: Dataset, timeoutMs = SERVER_DATASET_MS): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let response: Response
    try {
      response = await fetch(`/api/v1/apps/data/${encodeURIComponent(name)}`, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
    } catch {
      throw new Error(
        controller.signal.aborted
          ? `Needs a connection: ${name} (no answer within ${timeoutMs / 1000} s).`
          : `Needs a connection: ${name}.`,
      )
    }
    if (response.status === 403) return []
    if (!response.ok) throw new Error(`${name} could not be read (${response.status}).`)
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

/** Who the datasets are for: the session's user (stores/session.ts). */
export interface DatasetUser {
  userId: string | null
  personId: string | null
  name: string
  groupIds: readonly string[]
  rights: Readonly<Record<string, string>>
  isAdmin: boolean
  clearance: number
}

/** The tables each dataset reads: a change of one builds it again. */
export const DATASET_TABLES: Record<Dataset, readonly string[]> = {
  items: [
    'items',
    'statuses',
    'persons',
    'project_templates',
    'field_values',
    'item_sections',
    'sections',
    'field_definitions',
  ],
  milestones: ['milestones', 'dod_items', 'items'],
  reports: ['status_reports', 'report_types', 'items', 'persons'],
  requests: ['form_requests', 'items', 'sections', 'persons'],
  assignments: ['assignments', 'assignment_roles', 'items', 'milestones', 'persons'],
  links: ['item_links', 'items'],
  maps: ['maps', 'map_elements'],
  persons: ['persons'],
  catalogue: ['statuses', 'sections', 'field_definitions', 'project_templates', 'report_types', 'assignment_roles'],
  me: [],
  history: [],
  audit: [],
  mcpLog: [],
  aiUsage: [],
  directory: [],
  system: [],
}

/** How long a text may be in a dataset: descriptions and Markdown fields are cut there (§5.5). */
export const TEXT_CHARS = 2000

const cut = (text: string | null | undefined): string | null => {
  if (text === null || text === undefined) return null
  return text.length <= TEXT_CHARS ? text : `${text.slice(0, TEXT_CHARS - 1)}…`
}

const live = <T extends { deleted?: boolean }>(rows: readonly T[]) => rows.filter((r) => !r.deleted)

async function all<T extends { deleted?: boolean }>(db: PgpmDb, table: string): Promise<T[]> {
  return live((await db.synced(table).toArray()) as unknown as T[])
}

/** An item as other rows name it. */
export interface ItemRef {
  id: string
  key: string
  type: string
  title: string
}

const refOf = (item: ItemRow): ItemRef => ({ id: item.id, key: itemKey(item), type: item.type, title: item.title })

/** A person's name, by person and by user. */
interface Names {
  person: (id: string | null | undefined) => string | null
  user: (id: string | null | undefined) => string | null
}

function namesOf(persons: readonly PersonRow[]): Names {
  const byId = new Map(persons.map((p) => [p.id, p.displayName]))
  const byUser = new Map(persons.filter((p) => p.userId).map((p) => [p.userId!, p.displayName]))
  return {
    person: (id) => (id ? (byId.get(id) ?? null) : null),
    user: (id) => (id ? (byUser.get(id) ?? null) : null),
  }
}

/** A field's value as an app reads it (§5.5): as typed, option labels, person names; texts cut. */
export function fieldValue(field: FieldDefinitionRow, value: unknown, names: Names): unknown {
  if (value === null || value === undefined) return null
  const options = field.config?.options ?? []
  const label = (id: unknown) => options.find((o) => o.id === id)?.label ?? String(id)
  switch (field.type) {
    case 'number':
      return typeof value === 'number' ? value : null
    case 'rating':
      return value === 'na' ? 'na' : typeof value === 'number' ? value : null
    case 'bool':
      return value === true
    case 'select':
      return label(value)
    case 'multiselect':
      return (Array.isArray(value) ? value : [value]).map(label)
    case 'person':
      return Array.isArray(value) ? value.map((id) => names.person(String(id))) : names.person(String(value))
    case 'date':
      return typeof value === 'string' ? value.slice(0, 10) : null
    case 'text':
    case 'textarea':
    case 'markdown':
    case 'url':
    case 'email':
      return typeof value === 'string' ? cut(value) : null
    default:
      return value
  }
}

// --- the datasets ------------------------------------------------------------------------------------------------------

export async function readItems(db: PgpmDb): Promise<unknown[]> {
  const [items, statuses, persons, templates, values, itemSections, sections, fields] = await Promise.all([
    all<ItemRow>(db, 'items'),
    all<StatusRow>(db, 'statuses'),
    all<PersonRow>(db, 'persons'),
    all<ProjectTemplateRow>(db, 'project_templates'),
    all<FieldValueRow>(db, 'field_values'),
    all<ItemSectionRow>(db, 'item_sections'),
    all<SectionRow>(db, 'sections'),
    all<FieldDefinitionRow>(db, 'field_definitions'),
  ])
  const names = namesOf(persons)
  const statusById = new Map(statuses.map((s) => [s.id, s]))
  const templateById = new Map(templates.map((t) => [t.id, t]))
  const itemById = new Map(items.map((i) => [i.id, i]))
  const catalogue = buildCatalogue(sections, fields)
  const valuesByItem = new Map<string, FieldValueRow[]>()
  for (const v of values) {
    const list = valuesByItem.get(v.itemId)
    if (list) list.push(v)
    else valuesByItem.set(v.itemId, [v])
  }
  const sectionsByItem = new Map<string, Set<string>>()
  for (const s of itemSections) {
    const set = sectionsByItem.get(s.itemId)
    if (set) set.add(s.sectionId)
    else sectionsByItem.set(s.itemId, new Set([s.sectionId]))
  }
  const scores = catalogue.fields.filter((f) => f.type === 'score')
  return items.map((item) => {
    const status = item.statusId ? statusById.get(item.statusId) : undefined
    const template = item.projectTemplateId ? templateById.get(item.projectTemplateId) : undefined
    const origin = item.originItemId ? itemById.get(item.originItemId) : undefined
    const own = valuesByItem.get(item.id) ?? []
    const raw: Record<string, unknown> = {}
    const shown: Record<string, unknown> = {}
    for (const v of own) {
      const field = catalogue.fieldById.get(v.fieldId)
      if (!field) continue
      raw[field.key] = v.value
      shown[field.key] = fieldValue(field, v.value, names)
    }
    const visible = sectionsByItem.get(item.id)
    for (const score of scores) {
      if (!visible?.has(score.sectionId)) continue
      shown[score.key] = evaluateScore(score as FieldDef, catalogue.defsByKey, raw)
    }
    const row: Record<string, unknown> = {
      id: item.id,
      key: itemKey(item),
      type: item.type,
      title: item.title,
      url: itemPath(item),
      status: status ? { id: status.id, name: status.name, category: status.category } : null,
      statusLine: item.statusLine ?? null,
      owner: { id: item.ownerUserId, name: names.user(item.ownerUserId) },
      template: template ? { id: template.id, name: template.name } : null,
      access: item.access,
      tags: item.tags ?? [],
      description: cut(item.description),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      statusChangedAt: item.statusChangedAt,
      closedAt: status?.category === 'closed' ? (item.statusChangedAt ?? null) : null,
      origin: origin ? { id: origin.id, key: itemKey(origin) } : null,
      fields: shown,
    }
    if (item.type === 'project') {
      row.start = item.projectStartDate
      row.end = item.projectEndDate
    }
    if (item.type === 'lead') {
      row.lead = {
        organisation: item.leadOrganisation,
        value: item.leadValue,
        currency: item.leadCurrency,
        probability: item.leadProbability,
        decisionDate: item.leadDecisionDate,
        nextAction: item.leadNextAction,
        nextActionDue: item.leadNextActionDue,
        source: item.leadSource,
      }
    }
    return row
  })
}

export async function readMilestones(db: PgpmDb): Promise<unknown[]> {
  const [milestones, dod, items] = await Promise.all([
    all<MilestoneRow>(db, 'milestones'),
    all<DodItemRow>(db, 'dod_items'),
    all<ItemRow>(db, 'items'),
  ])
  const itemById = new Map(items.map((i) => [i.id, i]))
  const criteria = new Map<string, { done: number; total: number }>()
  for (const c of dod) {
    const count = criteria.get(c.milestoneId) ?? { done: 0, total: 0 }
    count.total += 1
    if (c.state !== 'open') count.done += 1
    criteria.set(c.milestoneId, count)
  }
  return milestones.flatMap((m) => {
    const item = itemById.get(m.itemId)
    if (!item) return []
    return [
      {
        id: m.id,
        item: refOf(item),
        title: m.title,
        kind: m.kind,
        isGate: m.kind === 'gate',
        due: m.dueDate,
        status: m.status,
        done: m.status === 'done',
        doneAt: m.completedAt,
        decision: m.decision,
        dod: criteria.get(m.id) ?? { done: 0, total: 0 },
        url: `${itemPath(item)}/milestones`,
      },
    ]
  })
}

export async function readReports(db: PgpmDb): Promise<unknown[]> {
  const [reports, types, items, persons] = await Promise.all([
    all<StatusReportRow>(db, 'status_reports'),
    all<ReportTypeRow>(db, 'report_types'),
    all<ItemRow>(db, 'items'),
    all<PersonRow>(db, 'persons'),
  ])
  const names = namesOf(persons)
  const typeById = new Map(types.map((t) => [t.id, t]))
  const itemById = new Map(items.map((i) => [i.id, i]))
  return reports.flatMap((r) => {
    const item = itemById.get(r.itemId)
    if (!item) return []
    const type = typeById.get(r.typeId)
    return [
      {
        id: r.id,
        item: refOf(item),
        type: type ? { id: type.id, name: type.name } : null,
        title: r.title,
        short: r.summary,
        date: r.occurredOn,
        needsAttention: type?.needsAttention ?? false,
        reviewed: reviewStateOf(r) === 'reviewed',
        reviewedAt: r.reviewedAt ?? null,
        author: { id: r.createdBy, name: names.user(r.createdBy) },
        level: r.level,
        createdAt: r.createdAt,
        url: `${itemPath(item)}/reports/${r.id}`,
      },
    ]
  })
}

export async function readRequests(db: PgpmDb): Promise<unknown[]> {
  const [requests, items, sections, persons] = await Promise.all([
    all<FormRequestRow>(db, 'form_requests'),
    all<ItemRow>(db, 'items'),
    all<SectionRow>(db, 'sections'),
    all<PersonRow>(db, 'persons'),
  ])
  const names = namesOf(persons)
  const itemById = new Map(items.map((i) => [i.id, i]))
  const sectionById = new Map(sections.map((s) => [s.id, s]))
  return requests.flatMap((r) => {
    const item = itemById.get(r.itemId)
    if (!item) return []
    const section = sectionById.get(r.sectionId)
    return [
      {
        id: r.id,
        item: refOf(item),
        section: section ? { id: section.id, name: section.name } : { id: r.sectionId, name: null },
        from: { id: r.createdBy, name: names.user(r.createdBy) },
        to: { id: r.personId, name: names.person(r.personId) },
        state: r.state,
        dueOn: r.dueOn,
        createdAt: r.createdAt,
        doneAt: r.submittedAt,
        url: itemPath(item),
      },
    ]
  })
}

export async function readAssignments(db: PgpmDb): Promise<unknown[]> {
  const [assignments, roles, items, milestones, persons] = await Promise.all([
    all<AssignmentRow>(db, 'assignments'),
    all<AssignmentRoleRow>(db, 'assignment_roles'),
    all<ItemRow>(db, 'items'),
    all<MilestoneRow>(db, 'milestones'),
    all<PersonRow>(db, 'persons'),
  ])
  const names = namesOf(persons)
  const roleById = new Map(roles.map((r) => [r.id, r]))
  const itemById = new Map(items.map((i) => [i.id, i]))
  const milestoneById = new Map(milestones.map((m) => [m.id, m]))
  return assignments.map((a) => {
    const item = a.itemId ? itemById.get(a.itemId) : undefined
    const milestone = a.milestoneId ? milestoneById.get(a.milestoneId) : undefined
    const role = a.roleId ? roleById.get(a.roleId) : undefined
    return {
      id: a.id,
      item: item ? refOf(item) : null,
      milestone: milestone ? { id: milestone.id, title: milestone.title } : null,
      person: { id: a.personId, name: names.person(a.personId) },
      role: role ? { id: role.id, name: role.name } : a.role ? { id: null, name: a.role } : null,
    }
  })
}

export async function readLinks(db: PgpmDb): Promise<unknown[]> {
  const [links, items] = await Promise.all([all<ItemLinkRow>(db, 'item_links'), all<ItemRow>(db, 'items')])
  const itemById = new Map(items.map((i) => [i.id, i]))
  // The target may be unreadable (*restricted*): its id, and nothing else.
  const end = (id: string) => {
    const item = itemById.get(id)
    return item ? refOf(item) : { id, key: null, type: null, title: null }
  }
  return links.map((l) => ({ id: l.id, from: end(l.fromItemId), to: end(l.toItemId), kind: l.relation }))
}

interface MapRowLite {
  id: string
  name: string
  kind: string
  isTemplate: boolean
  deleted?: boolean
}

interface MapElementLite {
  mapId: string
  kind: string
  itemId: string | null
  deleted?: boolean
}

export async function readMaps(db: PgpmDb): Promise<unknown[]> {
  const [maps, elements] = await Promise.all([all<MapRowLite>(db, 'maps'), all<MapElementLite>(db, 'map_elements')])
  const byMap = new Map<string, { count: number; items: Set<string> }>()
  for (const e of elements) {
    const entry = byMap.get(e.mapId) ?? { count: 0, items: new Set<string>() }
    entry.count += 1
    if (e.kind === 'item' && e.itemId) entry.items.add(e.itemId)
    byMap.set(e.mapId, entry)
  }
  return maps.map((m) => ({
    id: m.id,
    name: m.name,
    kind: m.kind,
    isTemplate: m.isTemplate,
    elements: byMap.get(m.id)?.count ?? 0,
    items: [...(byMap.get(m.id)?.items ?? [])],
    url: `/maps/${m.id}`,
  }))
}

export async function readPersons(db: PgpmDb): Promise<unknown[]> {
  const persons = await all<PersonRow>(db, 'persons')
  return persons.map((p) => ({
    id: p.id,
    name: p.displayName,
    email: p.email,
    department: p.department,
    jobTitle: p.jobTitle,
    isExternal: p.source === 'manual',
    isActive: p.isActive,
    userId: p.userId,
  }))
}

export async function readCatalogueDataset(db: PgpmDb): Promise<unknown> {
  const [statuses, sections, fields, templates, reportTypes, roles] = await Promise.all([
    all<StatusRow>(db, 'statuses'),
    all<SectionRow>(db, 'sections'),
    all<FieldDefinitionRow>(db, 'field_definitions'),
    all<ProjectTemplateRow>(db, 'project_templates'),
    all<ReportTypeRow>(db, 'report_types'),
    all<AssignmentRoleRow>(db, 'assignment_roles'),
  ])
  const catalogue: Catalogue = buildCatalogue(sections, fields)
  return {
    types: itemTypeList.map((t) => ({ key: t, label: itemTypes[t].title, plural: itemTypes[t].plural })),
    statuses: statuses
      .filter((s) => !s.isArchived)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s) => ({ id: s.id, type: s.itemType, name: s.name, category: s.category, color: s.color })),
    sections: catalogue.sections.map((s) => ({
      id: s.id,
      name: s.name,
      appliesTo: s.appliesTo,
      level: s.level ?? 1,
      archived: s.isArchived,
    })),
    fields: catalogue.fields.map((f) => ({
      key: f.key,
      label: f.label,
      type: f.type,
      section: catalogue.sectionById.get(f.sectionId)?.name ?? null,
      options: (f.config?.options ?? []).filter((o) => !o.archived).map((o) => o.label ?? o.id),
      archived: f.isArchived,
    })),
    templates: templates.filter((t) => !t.isArchived).map((t) => ({ id: t.id, name: t.name })),
    reportTypes: reportTypes
      .filter((t) => !t.isArchived)
      .map((t) => ({ id: t.id, name: t.name, needsAttention: t.needsAttention })),
    roles: roles.filter((r) => !r.isArchived).map((r) => ({ id: r.id, name: r.name })),
  }
}

/** One dataset's value. */
export async function readDataset(db: PgpmDb, name: Dataset, user: DatasetUser): Promise<unknown> {
  switch (name) {
    case 'items':
      return readItems(db)
    case 'milestones':
      return readMilestones(db)
    case 'reports':
      return readReports(db)
    case 'requests':
      return readRequests(db)
    case 'assignments':
      return readAssignments(db)
    case 'links':
      return readLinks(db)
    case 'maps':
      return readMaps(db)
    case 'persons':
      return readPersons(db)
    case 'catalogue':
      return readCatalogueDataset(db)
    case 'history':
    case 'audit':
    case 'mcpLog':
    case 'aiUsage':
    case 'directory':
    case 'system':
      return readServerDataset(name)
    case 'me':
      return {
        userId: user.userId,
        personId: user.personId,
        name: user.name,
        groups: [...user.groupIds],
        rights: { ...user.rights },
        isAdmin: user.isAdmin,
        clearance: user.clearance,
      }
  }
}

// --- built once per change ---------------------------------------------------------------------------------------------

/**
 * The datasets of one device, each kept as its JSON text until a table it reads changes (§5.5: built once per change,
 * not per run). `watch` follows the tables of some datasets live (this tab and others) and says when they changed: the
 * runner then runs the app again (`data`, §5.2).
 */
export class AppDatasets {
  private readonly texts = new Map<Dataset, Promise<string>>()

  constructor(
    private readonly db: PgpmDb,
    private readonly user: () => DatasetUser,
  ) {}

  /** A dataset's JSON text; `onBuild` is told when it has to be built (a run waits for it: *Preparing data…*). */
  text(name: Dataset, onBuild?: (name: Dataset) => void): Promise<string> {
    // A server dataset is kept a minute: it changes without the device's tables telling (docs/25 P37).
    if (SERVER_DATASET_NAMES.includes(name) && (this.fetchedAt.get(name) ?? 0) < Date.now() - 60_000)
      this.texts.delete(name)
    let text = this.texts.get(name)
    if (!text) {
      onBuild?.(name)
      if (SERVER_DATASET_NAMES.includes(name)) this.fetchedAt.set(name, Date.now())
      text = readDataset(this.db, name, this.user()).then((value) => JSON.stringify(value))
      text.catch(() => this.texts.delete(name))
      this.texts.set(name, text)
    }
    return text
  }

  private readonly fetchedAt = new Map<Dataset, number>()

  /**
   * The texts of several datasets, by name. `lenient` (an app's run, doc 28 M4): a server dataset that can't be had is
   * left out instead of failing them all – the run is told, and stops only if the app reads it.
   */
  async textsOf(
    names: readonly Dataset[],
    onBuild?: (name: Dataset) => void,
    { lenient = false }: { lenient?: boolean } = {},
  ): Promise<Partial<Record<Dataset, string>>> {
    const out: Partial<Record<Dataset, string>> = {}
    for (const name of names) {
      try {
        out[name] = await this.text(name, onBuild)
      } catch (e) {
        if (!lenient || !SERVER_DATASET_NAMES.includes(name)) throw e
      }
    }
    return out
  }

  /** Forgets the datasets that read any of these tables; all of them without tables. */
  invalidate(tables?: readonly string[]): Dataset[] {
    const gone: Dataset[] = []
    for (const name of DATASET_NAMES) {
      if (!tables || DATASET_TABLES[name].some((t) => tables.includes(t))) {
        if (this.texts.delete(name)) gone.push(name)
      }
    }
    return gone
  }

  /**
   * Follows the tables of `names` live and calls `onChange` (after forgetting what they built) when one changes; the
   * first answer, which only says how things are, is not a change. Returns the unsubscribe.
   */
  watch(names: readonly Dataset[], onChange: () => void): () => void {
    const tables = [...new Set(names.flatMap((n) => DATASET_TABLES[n]))]
    if (!tables.length) return () => {}
    let first = true
    const subscription: Subscription = liveQuery(() =>
      Promise.all(tables.map((t) => this.db.synced(t).count())),
    ).subscribe({
      next: () => {
        if (first) {
          first = false
          return
        }
        this.invalidate(tables)
        onChange()
      },
      error: () => {},
    })
    return () => subscription.unsubscribe()
  }
}

// --- the object picker (registry.ts `object`) ----------------------------------------------------------------------------

export interface Choice {
  id: string
  title: string
  subtitle: string | null
}

/** The rows of a type on the device that match a search, for `pgpm.object()`: at most `limit`. */
export async function choicesFor(db: PgpmDb, type: string, query = '', limit = 50): Promise<Choice[]> {
  const q = query.trim().toLowerCase()
  const match = (...texts: (string | null | undefined)[]) => !q || texts.some((t) => t?.toLowerCase().includes(q))
  const out: Choice[] = []
  const push = (choice: Choice) => {
    if (out.length < limit) out.push(choice)
  }
  if ((itemTypeList as readonly string[]).includes(type) || type === 'item') {
    const items = (await all<ItemRow>(db, 'items')).sort((a, b) => a.title.localeCompare(b.title))
    for (const item of items) {
      if (type !== 'item' && item.type !== type) continue
      const key = itemKey(item)
      if (match(item.title, key)) push({ id: item.id, title: item.title || 'Untitled', subtitle: key })
    }
  } else if (type === 'milestone') {
    const [milestones, items] = await Promise.all([all<MilestoneRow>(db, 'milestones'), all<ItemRow>(db, 'items')])
    const itemById = new Map(items.map((i) => [i.id, i]))
    for (const m of milestones) {
      const item = itemById.get(m.itemId)
      if (match(m.title, item?.title)) push({ id: m.id, title: m.title, subtitle: item ? itemKey(item) : null })
    }
  } else if (type === 'report') {
    const reports = await all<StatusReportRow>(db, 'status_reports')
    for (const r of reports.sort((a, b) => b.occurredOn.localeCompare(a.occurredOn))) {
      if (match(r.title)) push({ id: r.id, title: r.title, subtitle: r.occurredOn })
    }
  } else if (type === 'person') {
    const persons = (await all<PersonRow>(db, 'persons')).sort((a, b) => a.displayName.localeCompare(b.displayName))
    for (const p of persons)
      if (match(p.displayName, p.email)) push({ id: p.id, title: p.displayName, subtitle: p.email })
  } else if (type === 'map') {
    const maps = await all<MapRowLite>(db, 'maps')
    for (const m of maps.sort((a, b) => a.name.localeCompare(b.name))) {
      if (match(m.name)) push({ id: m.id, title: m.name, subtitle: m.kind })
    }
  }
  return out
}

/** One row of a type as the picker shows it, by its id; null when the device has none. */
export async function choiceOf(db: PgpmDb, type: string, id: string): Promise<Choice | null> {
  if ((itemTypeList as readonly string[]).includes(type) || type === 'item') {
    const item = (await db.synced('items').get(id)) as unknown as ItemRow | undefined
    return item && !item.deleted ? { id: item.id, title: item.title || 'Untitled', subtitle: itemKey(item) } : null
  }
  const table = { milestone: 'milestones', report: 'status_reports', person: 'persons', map: 'maps' }[type]
  if (!table) return null
  const row = (await db.synced(table).get(id)) as unknown as Record<string, unknown> | undefined
  if (!row || row.deleted) return null
  const title = String(row.title ?? row.displayName ?? row.name ?? '')
  return { id, title, subtitle: null }
}

/** The session's user as the datasets take it (stores/session.ts `user`). */
export function datasetUserOf(
  user: {
    id: string
    displayName: string
    personId: string | null
    groupIds: readonly string[]
    rights: Readonly<Record<string, string | undefined>>
    isAdmin: boolean
    clearance?: number | null
  } | null,
): DatasetUser {
  return {
    userId: user?.id ?? null,
    personId: user?.personId ?? null,
    name: user?.displayName ?? '',
    groupIds: user?.groupIds ?? [],
    rights: Object.fromEntries(Object.entries(user?.rights ?? {}).filter(([, level]) => !!level)) as Record<
      string,
      string
    >,
    isAdmin: user?.isAdmin ?? false,
    clearance: user?.clearance ?? 1,
  }
}
