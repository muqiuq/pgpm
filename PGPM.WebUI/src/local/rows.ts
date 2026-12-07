/**
 * The synced rows as the client keeps them (data model §1.1, §3–§6, §13), in the wire format of the sync contract:
 * camelCase members, ISO-8601 UTC timestamps, lower-case uuid strings, jsonb as JSON. Type aliases (not interfaces), so
 * that every row is a `Row` of outbox.ts.
 */
import type { FieldConfig, FieldType } from '@/domain/score'

/**
 * An item's or map's computed access for the receiving user (data model §1.2). `report` (doc 15 §2.1): read, and submit
 * status reports and requested sections – items only, a map never has it.
 */
export type Access = 'read' | 'report' | 'edit' | 'manage'

/** Order of the access levels: read < report < edit < manage. Every check compares by it (`allowsAccess`). */
export const accessRank: Record<Access, number> = { read: 1, report: 2, edit: 3, manage: 4 }

/** Whether `held` includes `needed`. */
export function allowsAccess(held: Access | null | undefined, needed: Access): boolean {
  return !!held && accessRank[held] >= accessRank[needed]
}

/** The columns every synced row carries (data model §1.1). */
export type SyncedColumns = {
  id: string
  seq: number
  rev: number
  deleted: boolean
  deleteBatchId: string | null
  createdAt: string
  createdBy: string | null
  updatedAt: string
  updatedBy: string | null
}

/** What the device keeps beside a row (docs/03 §11.3): never part of the row, stripped before anything leaves. */
export type LocalMeta = {
  /** The server's `rev` of the row; null for a row the server hasn't accepted yet. */
  serverRev: number | null
  /** Outbox entries for the row are waiting. */
  pending: boolean
  /**
   * While entries are pending: the row as the server has it (after the accepted ones), so a result or a fresh server
   * row can be rebased. Null for a row the server doesn't have.
   */
  base?: Record<string, unknown> | null
}

/** The member a stored row keeps its {@link LocalMeta} in. */
export const localKey = '_local'

export type { ItemType } from '@/domain/itemTypeFacts'
import { itemTypeFacts, type ItemType } from '@/domain/itemTypeFacts'

/** `items` (data model §6): notes, ideas, leads, projects and initiatives (doc 20 §6.2) in one table. */
export type ItemRow = SyncedColumns & {
  type: ItemType
  /** Per-type running number from the server; null until the first sync (key shown as pending). */
  number: number | null
  title: string
  description: string | null
  color: string | null
  imageFileId: string | null
  ownerUserId: string
  statusId: string | null
  statusChangedAt: string | null
  tags: string[]
  originItemId: string | null
  convertedToItemId: string | null
  pinned: boolean
  leadOrganisation: string | null
  leadValue: number | null
  leadCurrency: string | null
  leadProbability: number | null
  leadDecisionDate: string | null
  leadNextAction: string | null
  leadNextActionDue: string | null
  leadSource: string | null
  projectTemplateId: string | null
  projectStartDate: string | null
  projectEndDate: string | null
  /** A project's status line (doc 10): one line on where it stands; null: none. */
  statusLine: string | null
  /** Who wrote the status line when: set by the server, null without a line. */
  statusLineChangedAt: string | null
  statusLineChangedBy: string | null
  /**
   * An initiative's form (doc 20 §6.4): set exactly for initiatives, at the insert, never changed. Missing on rows a
   * device got before.
   */
  initiativeFormId?: string | null
  /**
   * The traffic light (doc 32 §5): green, yellow, red; null not set. `healthOff`: switched off for this item. Who set it
   * when and how, the server stamps; `healthReportId` names the report that set it. Missing on rows a device got before.
   */
  health?: Health | null
  healthOff?: boolean
  healthChangedAt?: string | null
  healthChangedBy?: string | null
  healthSource?: 'manual' | 'milestones' | 'report' | null
  healthReportId?: string | null
  /**
   * The item this one sits below (doc 32 §6): a task below an item or a task, a meeting note below an item; null at the top.
   * `rootItemId`, the topmost ancestor, the server sets: whoever reads it reads the item below. Missing on rows a device got
   * before.
   */
  parentItemId?: string | null
  rootItemId?: string | null
  /**
   * Tasks (doc 32 §7): switched on for an item (off by default), its board's columns (JSON; null: the built-in three); a
   * task's tick (stamped by the server), column, due date and place. Missing on rows a device got before.
   */
  tasksEnabled?: boolean
  taskColumns?: string | null
  taskDone?: boolean
  taskDoneAt?: string | null
  taskDoneBy?: string | null
  taskColumn?: string | null
  taskDue?: string | null
  sortKey?: string | null
  /** A meeting note (doc 32 §9.2): when it began (required) and ended, where. Missing on rows a device got before. */
  meetingStart?: string | null
  meetingEnd?: string | null
  meetingPlace?: string | null
  /** Computed for the receiving user (data model §1.2). */
  access: Access
}

/** `item_shares` (data model §4): read-only after creation. */
export type ItemShareRow = SyncedColumns & {
  itemId: string
  groupId: string
  access: Access
}

/**
 * `groups` (data model §3): read-only, names for the share picker; `preselectForNewItems` and the computed
 * `managedByEntra` (an Entra app role sets the members) since docs/12 – missing on rows a device got before.
 */
export type GroupRow = SyncedColumns & {
  name: string
  description: string | null
  defaultShares?: Partial<Record<string, Access>>
  preselectForNewItems?: boolean
  managedByEntra?: boolean
}

/** `persons` (data model §5). */
export type PersonRow = SyncedColumns & {
  source: 'microsoft' | 'manual'
  entraTenantId: string | null
  entraObjectId: string | null
  displayName: string
  givenName: string | null
  surname: string | null
  email: string | null
  userPrincipalName: string | null
  userType: string | null
  jobTitle: string | null
  department: string | null
  companyName: string | null
  phone: string | null
  mobilePhone: string | null
  isActive: boolean
  directorySyncedAt: string | null
  notes: string | null
  userId: string | null
}

/** `user_settings` (data model §13): the own rows only. */
export type UserSettingRow = SyncedColumns & {
  userId: string
  key: string
  value: unknown
}

export type StatusCategory = 'open' | 'active' | 'closed'

/** `statuses` (data model §7.1): read-only configuration, one list per item type. `icon`: a PrimeIcons name (`pi-eye`). */
export type StatusRow = SyncedColumns & {
  itemType: Exclude<ItemType, 'note' | 'task' | 'meeting'>
  name: string
  color: string
  icon: string | null
  category: StatusCategory
  sortOrder: number
  isDefault: boolean
  maxDays: number | null
  isArchived: boolean
  /**
   * *Set on conversion* (doc 20 §6.7): a converted idea, lead or initiative moves to it, one per type. Missing on rows a
   * device got before (the migration sends the flagged ones again).
   */
  onConvert?: boolean
}

/** `assignments` (data model §6): a person on an item (or milestone), with an optional role. */
export type AssignmentRow = SyncedColumns & {
  itemId: string | null
  milestoneId: string | null
  personId: string
  /** The role as shown: a configured role's name, or free text (*Other: …*). */
  role: string | null
  /**
   * The configured role (`assignment_roles`), if any – only such a role grants access, and only on an item (doc 15
   * §2.2). Missing on rows a device got before.
   */
  roleId?: string | null
  /** Fractional index (data model §10). */
  sortOrder: string
}

export type LinkRelation = 'contributes_to' | 'learning_of' | 'depends_on' | 'related'

/** `item_links` (data model §6): belongs to its source item; the target may be unreadable (*restricted*). */
export type ItemLinkRow = SyncedColumns & {
  fromItemId: string
  toItemId: string
  relation: LinkRelation
}

export type FilePurpose = 'attachment' | 'cover' | 'map_image' | 'embedded' | 'map_video' | 'map_file'

/** `files` (data model §6): metadata; the bytes live on the server and, cached, in IndexedDB `blobs`. */
export type FileRow = SyncedColumns & {
  itemId: string | null
  mapId: string | null
  purpose: FilePurpose
  fileName: string
  contentType: string
  sizeBytes: number
  /** Hex, computed by the client, verified by the server. */
  sha256: string
  width: number | null
  height: number | null
  /** A WebP of ≤ 32 KB, base64, made by the client. */
  thumbnail: string | null
  /** `pending` until the server has the bytes (the commit). */
  status: 'pending' | 'available'
  /** An embedded image of a Markdown field: the field's section (docs/14 §2.6); the file is seen only with it. */
  sectionId?: string | null
  /**
   * A status report's attachment or embedded image (doc 16 §3): seen with the report, added by whoever may change it; the
   * item's attachments leave it out. Missing on rows a device got before.
   */
  reportId?: string | null
}

/** `saved_views` (data model §7.8): own views and the shared ones. */
export type SavedViewRow = SyncedColumns & {
  ownerUserId: string
  /** `gate`: the *Gate decisions* list. */
  itemType: ItemType | 'gate'
  name: string
  description?: string | null
  definition: Record<string, unknown>
  isShared: boolean
  sortOrder: number
}

/** What a role gives a person assigned to an item with it (doc 15 §2.2): an access level, or nothing. */
export type RoleGrants = Access | 'none'

/** `assignment_roles` (phase 4 fills it): the configured roles for `assignments.role`. */
export type AssignmentRoleRow = SyncedColumns & {
  name: string
  description?: string | null
  sortOrder: number
  isArchived: boolean
  /** The access an item assignment with the role gives (doc 15 §2.2); missing on rows a device got before: none. */
  grants?: RoleGrants
  /** A section's ⋯ menu offers *Request from …* the persons with the role (doc 17 §3); missing on older rows: no. */
  receivesRequests?: boolean
}

/** `project_templates` (data model §7.7); `defaultShares` are preselected in the create dialog. */
export type ProjectTemplateRow = SyncedColumns & {
  name: string
  description: string | null
  color: string | null
  icon: string | null
  defaultStatusId: string | null
  defaultShares: { groupId: string; access: Access }[]
  sortOrder: number
  isArchived: boolean
}

/** The item types sections apply to (data model §7.2): the types with sections – initiatives too (doc 20 §6.2). */
export type SectionItemType = 'idea' | 'project' | 'initiative'

/** The types with sections, in the admin's order. */
export const sectionItemTypes = (Object.keys(itemTypeFacts) as ItemType[]).filter(
  (t) => itemTypeFacts[t].sections,
) as readonly SectionItemType[]

/** Whether items of the type have sections and field values: ideas, projects, initiatives (leads and notes have none). */
export function hasSections(type: ItemType): type is SectionItemType {
  return (sectionItemTypes as readonly ItemType[]).includes(type)
}

/** `sections` (data model §7.2): read-only configuration; only the sections the user may view arrive. */
export type SectionRow = SyncedColumns & {
  name: string
  description: string | null
  appliesTo: SectionItemType[]
  /** Added automatically to new items of the type (projects: only without template). */
  defaultFor: SectionItemType[]
  sortOrder: number
  collapsedByDefault: boolean
  isArchived: boolean
  /** Computed for the receiving user (data model §1.2): the section's part of field access. */
  canEdit: boolean
  /** The confidentiality level (docs/14 §2.1): 1 Normal (also when missing), 2 Confidential, 3 Strictly confidential. */
  level?: number
}

/** `field_definitions` (data model §7.4): read-only configuration; `config` by type (domain/score.ts `FieldConfig`). */
export type FieldDefinitionRow = SyncedColumns & {
  sectionId: string
  /** Stable and immutable: `^[a-z][a-z0-9_]{1,62}$`. */
  key: string
  label: string
  helpText: string | null
  type: FieldType
  config: FieldConfig | null
  required: boolean
  defaultValue: unknown
  sortOrder: number
  isArchived: boolean
}

/** `field_values` (data model §7.5): a field's value on an idea, project or initiative (never a score's). */
export type FieldValueRow = SyncedColumns & {
  itemId: string
  fieldId: string
  value: unknown
  /** One line beside the value (docs/08), where the field's `config.allowComment` is on; null or absent: none. */
  comment?: string | null
}

/** `item_sections` (data model §7.6): the sections an idea, project or initiative shows, in order. */
export type ItemSectionRow = SyncedColumns & {
  itemId: string
  sectionId: string
  sortOrder: number
}

/** `template_statuses` (data model §7.7): none for a template → every project status is allowed. */
export type TemplateStatusRow = SyncedColumns & {
  templateId: string
  statusId: string
}

/** `template_sections` (data model §7.7): the template's sections, in order. */
export type TemplateSectionRow = SyncedColumns & {
  templateId: string
  sectionId: string
  sortOrder: number
}

/** `template_field_defaults` (data model §7.7). */
export type TemplateFieldDefaultRow = SyncedColumns & {
  templateId: string
  fieldId: string
  value: unknown
}

export type MilestoneKind = 'milestone' | 'gate'
export type MilestoneStatus = 'planned' | 'in_progress' | 'done' | 'cancelled'
export type GateDecisionValue = 'pending' | 'go' | 'no_go' | 'iterate' | 'pivot' | 'park'
export type DodState = 'open' | 'done' | 'na'

/** `template_milestones` (data model §7.7): due = project start + `offsetDays`; `dod` the criteria. */
export type TemplateMilestoneRow = SyncedColumns & {
  templateId: string
  kind: MilestoneKind
  title: string
  description: string | null
  offsetDays: number | null
  dod: string[]
  onGoStatusId: string | null
  onNoGoStatusId: string | null
  /** Fractional index (data model §10). */
  sortOrder: string
}

/** `milestones` (data model §8): a project's milestones and gates. */
export type MilestoneRow = SyncedColumns & {
  itemId: string
  kind: MilestoneKind
  title: string
  description: string | null
  dueDate: string | null
  status: MilestoneStatus
  /** Set by the server when the status becomes `done`. */
  completedAt: string | null
  /** Gates only. */
  decision: GateDecisionValue | null
  decisionNote: string | null
  /** Set by the server with a decision other than `pending`. */
  decidedAt: string | null
  decidedBy: string | null
  /** Copied from the template: the project statuses suggested on *go* and *no-go*. */
  onGoStatusId: string | null
  onNoGoStatusId: string | null
  /** Null: the project's colour. */
  color: string | null
  /** Fractional index (data model §10). */
  sortOrder: string
}

/** `dod_items` (data model §8): a criterion of a milestone's Definition of Done. */
export type DodItemRow = SyncedColumns & {
  milestoneId: string
  text: string
  state: DodState
  /** Evidence (a link or short text); required for `na`. */
  note: string | null
  /** Set by the server on every state change. */
  stateChangedBy: string | null
  stateChangedAt: string | null
  /** Fractional index (data model §10). */
  sortOrder: string
}

export type FormRequestState = 'open' | 'submitted' | 'cancelled'

/** Why a request was cancelled (doc 17 §2.5): by the requester or a manager, or by the system. */
export type FormRequestEnding = 'cancelled' | 'access_lost' | 'section_removed' | 'section_hidden'

/**
 * `form_requests` (doc 17 §3): a request to fill out one section of an idea, project or initiative, for one person on
 * it; `createdBy` is the requester. The server sets the state's stamps, the revision (1, 2, … per item and section) and
 * keeps the snapshot of the values for the History.
 */
export type FormRequestRow = SyncedColumns & {
  itemId: string
  sectionId: string
  personId: string
  /** Plain text, at most 1,000 characters; null: none. */
  message: string | null
  dueOn: string | null
  state: FormRequestState
  submittedAt: string | null
  submittedBy: string | null
  endedWhy: FormRequestEnding | null
  revision: number | null
}

/** The item types a report type applies to (doc 16 §3): notes and initiatives (doc 20 decision #11) have no reports. */
export type ReportItemType = Exclude<ItemType, 'note' | 'initiative' | 'task' | 'meeting'>

/** The types with status reports, in the admin's order. */
export const reportItemTypes = (Object.keys(itemTypeFacts) as ItemType[]).filter(
  (t) => itemTypeFacts[t].reports,
) as readonly ReportItemType[]

/** Whether items of the type have status reports: ideas, leads and projects. */
export function hasReports(type: ItemType): type is ReportItemType {
  return (reportItemTypes as readonly ItemType[]).includes(type)
}

/** `report_types` (doc 16 §3): read-only configuration, every user's. `icon`: a PrimeIcons name (`pi-clock`). */
/**
 * `app_settings` (doc 21 §2.8), the one row: the Dashboard's welcome box and initiative box (P14), the drawer's own logo –
 * base64 on the wire, as a file's thumbnail – and its second line (P15). Missing: the defaults.
 */
export type AppSettingsRow = SyncedColumns & {
  welcomeShown: boolean
  welcomeTitle: string | null
  welcomeBody: string | null
  initiativeTitle: string | null
  initiativeText: string | null
  logo: string | null
  logoSha256: string | null
  logoContentType: string | null
  logoWidth: number | null
  logoHeight: number | null
  logoText: string | null
  /** The item types with a traffic light (doc 32 §5.1); null (or missing): every type that may have one. */
  healthTypes?: string[] | null
}

export type ReportTypeRow = SyncedColumns & {
  name: string
  /** The help in the type picker. */
  description: string | null
  icon: string | null
  color: string
  appliesTo: ReportItemType[]
  /** Highlighted, counted and filterable. */
  needsAttention: boolean
  /** Markdown filled into an empty long description when the type is picked. */
  bodyTemplate: string | null
  sortOrder: number
  isArchived: boolean
  /**
   * *Suggested for milestone reports* (doc 20 §4.3): a new report on a project gets it when a milestone is ticked; one type
   * at most. Missing on rows a device got before.
   */
  forMilestones?: boolean
}

/**
 * `status_reports` (doc 16 §3): a report on an idea, lead or project; `createdBy` is its author. Seen with the item and
 * the level (docs/14): a device holds only those its user is cleared for.
 */
export type StatusReportRow = SyncedColumns & {
  itemId: string
  typeId: string
  /** One line, 1–200 characters. */
  title: string
  /** The short description: plain text, 1–500 characters. */
  summary: string
  /** The long description: Markdown. */
  body: string | null
  /** When it happened (`yyyy-mm-dd`), not when it was written. */
  occurredOn: string
  /** 1 Normal, 2 Confidential, 3 Strictly confidential. */
  level: number
  /** A project's status line set with the report: the server copies it to the project. */
  statusLine: string | null
  /** The item's traffic light set with the report (doc 32 §5.1): the server copies it to the item. */
  setsHealth?: Health | null
  /**
   * A project's plain milestones the author reports completed and the criteria they report met (doc 20 §4.3): their claim,
   * insert-only, applied by the review (doc 21 §4.5). Missing on rows a device got before.
   */
  completesMilestones?: string[]
  meetsCriteria?: string[]
  /**
   * The review (doc 21 §4.7): `pending` until someone who may edit the item marks it `reviewed`. Missing on rows a device got
   * before the reviews: those count as reviewed (local/reports.ts `reviewStateOf`).
   */
  reviewState?: ReviewState
  /** The reviewer's note to the author. */
  reviewNote?: string | null
  /** Set by the server with the review. */
  reviewedAt?: string | null
  reviewedBy?: string | null
  /** What the review accepted and applied: plain milestones done, criteria met. */
  acceptedMilestones?: string[]
  acceptedCriteria?: string[]
}

/** A status report's review (doc 21 §4.2). */
export type ReviewState = 'pending' | 'reviewed'

/**
 * `initiative_forms` (doc 20 §6.4, §6.9): read-only configuration, every user's – what a submitter fills in. The device
 * offers those available to its user (`initiative_form_groups`); the server forces the default status and the shares.
 */
export type InitiativeFormRow = SyncedColumns & {
  name: string
  /** Short Markdown at the top of the form (at most 2,000 characters); null: none. */
  intro: string | null
  /** The title's label (*Name of the use case*); null: *Title*. */
  titleLabel: string | null
  /** The description's label (*What should AI do?*); null: *Description*. */
  descriptionLabel: string | null
  descriptionRequired: boolean
  /** Attachments may come with a submission. */
  allowFiles: boolean
  /** An initiative status: every initiative of the form starts with it. */
  defaultStatusId: string
  sortOrder: number
  isArchived: boolean
}

/** How a form uses a field (doc 20 §6.4): asked, required, or set to a value without asking. */
export type InitiativeFieldMode = 'ask' | 'require' | 'preset'

/**
 * `initiative_form_fields`: a form's fields in order – fields of Normal, unrestricted sections that apply to initiatives,
 * never a score. `presetValue` is in the shape of `field_values.value`, set exactly for presets.
 */
export type InitiativeFormFieldRow = SyncedColumns & {
  formId: string
  fieldId: string
  mode: InitiativeFieldMode
  presetValue: unknown
  sortOrder: number
}

/** `initiative_form_shares`: where a form's initiatives go (*Goes to*) – each initiative gets exactly these shares. */
export type InitiativeFormShareRow = SyncedColumns & {
  formId: string
  groupId: string
  access: Access
}

/** `initiative_form_groups`: who may submit with a form (*Available to*); none: everyone with *Initiatives: Create*. */
export type InitiativeFormGroupRow = SyncedColumns & {
  formId: string
  groupId: string
}

/** A row as stored locally: the row and its bookkeeping. */
/**
 * `comments` (doc 32 §4.3): a comment on an item; `createdBy` is its author. Seen with the item and its level: a device holds
 * only those its user is cleared for.
 */
export type CommentRow = SyncedColumns & {
  itemId: string
  /** Markdown, 1–10,000 characters. */
  body: string
  /** 1 Normal, 2 Confidential, 3 Strictly confidential: at most the author's clearance. */
  level: number
  /** When its text last changed after posting (*edited*); set by the server. */
  editedAt: string | null
}

/** A traffic light's colour (doc 32 §5). */
export type Health = 'green' | 'yellow' | 'red'

export type Stored<T> = T & { _local?: LocalMeta }

/**
 * The display key of an item (`N-12`; initiatives `IN-12`, doc 20 decision #12), or the prefix with an ellipsis while
 * the server hasn't numbered it.
 */
export function itemKey(item: Pick<ItemRow, 'type' | 'number'>): string {
  const prefix = itemTypeFacts[item.type].prefix
  if (item.number === null || item.number === undefined) return `${prefix}-…`
  return item.type === 'project' ? `${prefix}-${String(item.number).padStart(4, '0')}` : `${prefix}-${item.number}`
}

/** How an app's code last changed (docs/25 §7.1). */
export type AppChangeVia = 'ui' | 'ai' | 'restore' | 'package' | 'mcp'

/** An app's access: `read` is shown as *Use* (docs/25 §7.1). */
export type AppAccess = 'read' | 'edit' | 'manage'

/** An app (docs/25 §7.1): its code, what it reads, its flags; personal until shared. */
export type AppRow = SyncedColumns & {
  id: string
  name: string
  description: string | null
  icon: string | null
  code: string
  datasets: string[]
  contexts: ItemType[]
  /** `run`: a run per event; `live`: a session while it is shown (docs/30-live-apps.md §4). */
  mode?: 'run' | 'live'
  /** `background`: a live app's timers go on while it isn't shown (docs/30 §6.10). */
  settings: { timeLimit?: number; background?: boolean } & Record<string, unknown>
  write: boolean
  saveNew: boolean
  delete: boolean
  ai: boolean
  ownerUserId: string
  version: number
  codeChangedAt: string | null
  codeChangedBy: string | null
  codeChangedVia: AppChangeVia | null
  access?: AppAccess | 'none'
}

/** An app shared with a group or with one user (docs/25 §7.1, D-N3). */
export type AppShareRow = SyncedColumns & {
  id: string
  appId: string
  groupId: string | null
  userId: string | null
  access: AppAccess
}
