import type { Row } from './outbox'

/**
 * The synced tables the device keeps (data model §14), one entry each: a later phase adds a table with one entry here
 * and a bump of {@link dbVersion} – the Dexie schema, the eviction cascade, the reset and the write checks all come from
 * this list.
 *
 * - `name`: the wire name (snake_case table name) and the Dexie store's name.
 * - `indexes`: Dexie indexes besides the primary key `id` – row members in camelCase (`itemId`), compound ones as
 *   `[a+b]`. Booleans are no IndexedDB keys: filter on them in memory.
 * - `parents`: the rows this table's rows hang below, by which member; evicting or purging a parent removes them.
 * - `writes`: what the client may push – every operation, inserts only (`item_shares`, with a new item), or nothing
 *   (read-only configuration and `groups`).
 * - `root`: the eviction kind whose root lives in this table (`item`, `map`; `report`: a status report whose level was
 *   raised above the user's clearance, doc 16).
 * - `serverOwned`: members only the server sets; never pushed in an insert.
 * - `defaults`: the members a new local row starts with before the server has seen it.
 * - `forgetWhenDeleted`: members a tombstone drops (a deleted comment's text).
 * - `blobs`: the row's id keys file bytes in `blobs` (`files`, phase 3), removed with the row.
 * - `since`: the Dexie version that added the table; `revised`: the version that last changed its indexes, `before`:
 *   the indexes until then (each version keeps the schema it had, so that an upgrade adds the new index).
 */
export interface TableDef {
  name: string
  indexes: readonly string[]
  parents: readonly { table: string; key: string }[]
  writes: 'all' | 'insert' | 'none'
  root?: 'item' | 'map' | 'report' | 'app' | 'comment'
  serverOwned?: readonly string[]
  /** Members a tombstone drops: what a deleted row mustn't keep on the device (a comment's text, doc 32 §4.5). */
  forgetWhenDeleted?: readonly string[]
  defaults?: (context: { userId: string | null }) => Row
  blobs?: boolean
  since: number
  revised?: number
  before?: readonly string[]
  /** Revisions before `revised`, oldest first: each the version it came with and the indexes until then. */
  earlier?: readonly { revised: number; before: readonly string[] }[]
}

/** The Dexie version of the schema; raise it with every change of {@link tables} or the local stores. */
export const dbVersion = 11

/** Members every synced row has that only the server sets (data model §1.1). */
export const syncedColumns = [
  'seq',
  'rev',
  'deleted',
  'deleteBatchId',
  'createdAt',
  'createdBy',
  'updatedAt',
  'updatedBy',
] as const

/** Rows below an item (by `itemId`): written with *edit* on the item, evicted with it. */
const belowItem = { table: 'items', key: 'itemId' } as const
const belowMap = { table: 'maps', key: 'mapId' } as const
const belowMilestone = { table: 'milestones', key: 'milestoneId' } as const
const belowTemplate = { table: 'project_templates', key: 'templateId' } as const
const belowReport = { table: 'status_reports', key: 'reportId' } as const
const belowForm = { table: 'initiative_forms', key: 'formId' } as const

/** Read-only configuration (data model §7), written online through admin endpoints: synced, never pushed. */
function config(name: string, indexes: readonly string[] = [], parents: TableDef['parents'] = [], since = 2): TableDef {
  return { name, indexes, parents, writes: 'none', since }
}

export const tables: readonly TableDef[] = [
  {
    name: 'items',
    // `originItemId`: the projects converted from an idea or lead (the source shows *Converted* before the server's
    // `convertedToItemId` arrives).
    // doc 32 §6: `parentItemId` – an item's children (its Tasks tab), evicted and purged with it; `rootItemId` – the items
    // below a root.
    indexes: ['type', 'statusId', 'ownerUserId', 'originItemId', 'parentItemId', 'rootItemId'],
    parents: [{ table: 'items', key: 'parentItemId' }],
    writes: 'all',
    root: 'item',
    // `access` is computed per user (data model §1.2); the server sets the origin's `convertedToItemId` when it accepts
    // a project with `originItemId` (docs/03 §12.8), and who wrote a project's status line when (doc 10).
    serverOwned: [
      'number',
      'statusChangedAt',
      'convertedToItemId',
      'statusLineChangedAt',
      'statusLineChangedBy',
      // doc 32 §5.2: who set the traffic light when, and a report's id.
      'healthChangedAt',
      'healthChangedBy',
      'healthReportId',
      // doc 32 §6.2: the topmost ancestor, from the parent; §7.1: who ticked a task when.
      'rootItemId',
      'taskDoneAt',
      'taskDoneBy',
      'access',
    ],
    defaults: ({ userId }) => ({
      number: null,
      description: null,
      color: null,
      imageFileId: null,
      ownerUserId: userId,
      statusId: null,
      statusChangedAt: null,
      tags: [],
      originItemId: null,
      convertedToItemId: null,
      pinned: false,
      statusLine: null,
      statusLineChangedAt: null,
      statusLineChangedBy: null,
      // doc 20 §6.4: an initiative's form, set with its insert.
      initiativeFormId: null,
      health: null,
      healthOff: false,
      healthChangedAt: null,
      healthChangedBy: null,
      healthSource: null,
      healthReportId: null,
      parentItemId: null,
      rootItemId: null,
      tasksEnabled: false,
      taskColumns: null,
      taskDone: false,
      taskDoneAt: null,
      taskDoneBy: null,
      taskColumn: null,
      taskDue: null,
      sortKey: null,
      meetingStart: null,
      meetingEnd: null,
      meetingPlace: null,
      access: 'manage',
    }),
    since: 1,
    revised: 11,
    before: ['type', 'statusId', 'ownerUserId', 'originItemId'],
    earlier: [{ revised: 2, before: ['type', 'statusId', 'ownerUserId'] }],
  },
  {
    name: 'item_shares',
    indexes: ['itemId', 'groupId'],
    parents: [belowItem],
    writes: 'insert',
    since: 1,
  },
  { name: 'groups', indexes: [], parents: [], writes: 'none', since: 1 },
  { name: 'persons', indexes: ['userId', 'email'], parents: [], writes: 'all', since: 1 },
  {
    name: 'user_settings',
    indexes: ['key'],
    parents: [],
    writes: 'all',
    defaults: ({ userId }) => ({ userId }),
    since: 1,
  },
  // --- phase 3: every other synced table of the data model, so that phases 4 and 5 need no version of their own ---
  config('statuses', ['itemType']),
  {
    name: 'assignments',
    indexes: ['itemId', 'milestoneId', 'personId'],
    parents: [belowItem, belowMilestone],
    writes: 'all',
    defaults: () => ({ itemId: null, milestoneId: null, role: null, roleId: null }),
    since: 2,
  },
  {
    name: 'item_links',
    indexes: ['fromItemId', 'toItemId'],
    // A link belongs to its source; the target is resolved locally (restricted when it isn't on the device).
    parents: [{ table: 'items', key: 'fromItemId' }],
    writes: 'all',
    since: 2,
  },
  {
    name: 'files',
    // `reportId` (doc 16 §3): a status report's files – the report's card, its eviction.
    indexes: ['itemId', 'mapId', 'reportId'],
    parents: [belowItem, belowMap, belowReport],
    writes: 'all',
    // `status` becomes `available` when the server has the bytes (the commit, docs/03 §10.2).
    serverOwned: ['status'],
    defaults: () => ({ itemId: null, mapId: null, width: null, height: null, thumbnail: null, status: 'pending' }),
    blobs: true,
    since: 2,
    revised: 5,
    before: ['itemId', 'mapId'],
  },
  config('sections'),
  config('field_definitions', ['sectionId'], [{ table: 'sections', key: 'sectionId' }]),
  { name: 'field_values', indexes: ['itemId', 'fieldId'], parents: [belowItem], writes: 'all', since: 2 },
  { name: 'item_sections', indexes: ['itemId', 'sectionId'], parents: [belowItem], writes: 'all', since: 2 },
  config('project_templates'),
  config('template_statuses', ['templateId'], [belowTemplate]),
  config('template_sections', ['templateId'], [belowTemplate]),
  config('template_field_defaults', ['templateId'], [belowTemplate]),
  config('template_milestones', ['templateId'], [belowTemplate]),
  {
    name: 'saved_views',
    indexes: ['itemType'],
    parents: [],
    writes: 'all',
    defaults: ({ userId }) => ({ ownerUserId: userId, isShared: false, sortOrder: 0 }),
    since: 2,
  },
  config('assignment_roles'),
  {
    name: 'milestones',
    indexes: ['itemId'],
    parents: [belowItem],
    writes: 'all',
    // Set by the server (docs/03 §15 #50): when the status becomes done, with a decision other than pending.
    serverOwned: ['completedAt', 'decidedAt', 'decidedBy'],
    defaults: () => ({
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
    }),
    since: 2,
  },
  {
    name: 'dod_items',
    indexes: ['milestoneId'],
    parents: [belowMilestone],
    writes: 'all',
    serverOwned: ['stateChangedBy', 'stateChangedAt'],
    defaults: () => ({ state: 'open', note: null, stateChangedBy: null, stateChangedAt: null }),
    since: 2,
  },
  {
    name: 'maps',
    indexes: ['ownerUserId'],
    parents: [],
    writes: 'all',
    root: 'map',
    serverOwned: ['access'],
    defaults: ({ userId }) => ({ ownerUserId: userId, description: null, isTemplate: false, access: 'manage' }),
    since: 2,
  },
  { name: 'map_shares', indexes: ['mapId', 'groupId'], parents: [belowMap], writes: 'insert', since: 2 },
  { name: 'map_layers', indexes: ['mapId'], parents: [belowMap], writes: 'all', since: 2 },
  {
    name: 'map_elements',
    // `personId` (doc 13 §3): a person's cards – the item panel's *Place on map*, a deleted person's cards.
    indexes: ['mapId', 'layerId', 'itemId', 'personId'],
    parents: [belowMap],
    writes: 'all',
    since: 2,
    revised: 3,
    before: ['mapId', 'layerId', 'itemId'],
  },
  {
    name: 'form_requests',
    // doc 17 §3: an item's requests (its sections' state), a person's (the *Dashboard*).
    indexes: ['itemId', 'personId'],
    parents: [belowItem],
    writes: 'all',
    // The client inserts a request open and patches its state; who submitted when, the revision and why it ended the
    // server sets.
    serverOwned: ['state', 'submittedAt', 'submittedBy', 'endedWhy', 'revision'],
    defaults: () => ({
      message: null,
      dueOn: null,
      state: 'open',
      submittedAt: null,
      submittedBy: null,
      endedWhy: null,
      revision: null,
    }),
    since: 4,
  },
  // --- 5 (doc 16): status reports and their types ---
  { name: 'report_types', indexes: [], parents: [], writes: 'none', since: 5 },
  {
    name: 'status_reports',
    // `reviewState` (doc 21 §4.7): the reports to review – the Dashboard's block and badge.
    indexes: ['itemId', 'typeId', 'reviewState'],
    parents: [belowItem],
    writes: 'all',
    // A report whose level was raised above the user's clearance is evicted, its files with it.
    root: 'report',
    // Who reviewed it when, the server sets (doc 21 §4.7).
    serverOwned: ['reviewedAt', 'reviewedBy'],
    defaults: () => ({
      body: null,
      level: 1,
      statusLine: null,
      completesMilestones: [],
      meetsCriteria: [],
      reviewState: 'pending',
      reviewNote: null,
      reviewedAt: null,
      reviewedBy: null,
      acceptedMilestones: [],
      acceptedCriteria: [],
    }),
    since: 5,
    revised: 8,
    before: ['itemId', 'typeId'],
  },
  // --- 6 (doc 20 §6.9): the initiative forms – their fields, where they go (shares), who may use them (groups) ---
  config('initiative_forms', [], [], 6),
  config('initiative_form_fields', ['formId'], [belowForm], 6),
  config('initiative_form_shares', ['formId'], [belowForm], 6),
  config('initiative_form_groups', ['formId'], [belowForm], 6),
  // --- 7 (doc 21 §2.8): the instance's settings – the Dashboard's boxes, the logo ---
  config('app_settings', [], [], 7),
  // --- 9 (docs/25 §7.1): apps and their shares with groups or single users ---
  {
    name: 'apps',
    indexes: ['ownerUserId'],
    parents: [],
    writes: 'all',
    root: 'app',
    // The owner, the version and who last changed the code how, the server sets.
    serverOwned: ['access', 'ownerUserId', 'version', 'codeChangedAt', 'codeChangedBy', 'codeChangedVia'],
    defaults: ({ userId }) => ({
      ownerUserId: userId,
      description: null,
      icon: null,
      datasets: ['items'],
      contexts: [],
      mode: 'run',
      settings: {},
      write: false,
      saveNew: false,
      delete: false,
      ai: false,
      version: 1,
      codeChangedAt: null,
      codeChangedBy: null,
      codeChangedVia: null,
      access: 'manage',
    }),
    since: 9,
  },
  {
    name: 'app_shares',
    indexes: ['appId', 'groupId', 'userId'],
    parents: [{ table: 'apps', key: 'appId' }],
    writes: 'insert',
    since: 9,
  },
  // --- 10 (docs/29-app-storage.md §4.1): an app's storage – shared entries (no user) and each user's own; evicted with
  // the app. By `appId` only: a shared entry's null `userId` is no IndexedDB key.
  {
    name: 'app_records',
    indexes: ['appId'],
    parents: [{ table: 'apps', key: 'appId' }],
    writes: 'all',
    serverOwned: ['appVersion'],
    defaults: () => ({ appVersion: null }),
    since: 10,
  },
  // --- 11 (doc 32 §4.3): comments on items, each with a level of its own. A raised level evicts one (`root`); a deleted
  // one keeps no text on the device.
  {
    name: 'comments',
    indexes: ['itemId'],
    parents: [belowItem],
    writes: 'all',
    root: 'comment',
    serverOwned: ['editedAt'],
    forgetWhenDeleted: ['body'],
    defaults: () => ({ level: 1, editedAt: null }),
    since: 11,
  },
]

const byName = new Map(tables.map((t) => [t.name, t]))

/** A table's entry; undefined for a table this version doesn't know (a newer server: its rows are ignored). */
export function tableDef(name: string): TableDef | undefined {
  return byName.get(name)
}

/** The tables whose rows hang below rows of `parent`, with the member that names the parent. */
export function childrenOf(parent: string): { table: string; key: string }[] {
  return tables.flatMap((t) => t.parents.filter((p) => p.table === parent).map((p) => ({ table: t.name, key: p.key })))
}

/** The table holding the roots of an eviction kind (`item` → `items`). */
export function rootTable(kind: string): TableDef | undefined {
  return tables.find((t) => t.root === kind)
}

/** The stores the local database has besides the synced tables (data model §14), as version 1 declared them. */
export const localStores = {
  outbox: '++seq, [table+id], batch, mutationId',
  conflicts: 'id, [table+rowId], mapId',
  blobs: 'id, cachedAt',
  drafts: 'key',
  meta: 'key',
} as const

/**
 * Later versions' local stores. 3: `uploads`, the bookkeeping of map videos' uploads beside their bytes (doc 13 §2.3: a
 * chunk's progress or the video's state never reads or rewrites hundreds of megabytes), refused ones by `error`. 5:
 * `blobs` by `held`, the files of status reports not submitted yet (doc 16 §2.2).
 */
export const localStoreRevisions: Readonly<Record<number, Readonly<Record<string, string>>>> = {
  3: { uploads: 'id, error' },
  5: { blobs: 'id, cachedAt, held' },
  // 9 (docs/25 §5.2): an app's last screen on this device, shown at once while the app runs again – never synced.
  9: { app_screens: 'appId' },
}

/** A table's Dexie schema string: the key, then the indexes. */
export function storeSpec(table: TableDef, version = dbVersion): string {
  const revisions = revisionsOf(table)
  const until = revisions.find((r) => version < r.revised)
  return ['id', ...(until ? until.before : table.indexes)].join(', ')
}

/** A table's revisions, oldest first: each the version that changed its indexes and the indexes before it. */
function revisionsOf(table: TableDef): { revised: number; before: readonly string[] }[] {
  const latest = table.revised !== undefined ? [{ revised: table.revised, before: table.before ?? table.indexes }] : []
  return [...(table.earlier ?? []), ...latest]
}

/**
 * The Dexie schema per version, from the registry: version 1 has the local stores and every table of version 1; each
 * later version declares the tables it adds or revises (Dexie keeps the others). Additive only (docs/03 §11.3).
 */
export function schemaVersions(): { version: number; stores: Record<string, string> }[] {
  const versions: { version: number; stores: Record<string, string> }[] = []
  for (let version = 1; version <= dbVersion; version++) {
    const stores: Record<string, string> = version === 1 ? { ...localStores } : { ...localStoreRevisions[version] }
    for (const table of tables) {
      if (table.since === version || revisionsOf(table).some((r) => r.revised === version))
        stores[table.name] = storeSpec(table, version)
    }
    versions.push({ version, stores })
  }
  return versions
}
