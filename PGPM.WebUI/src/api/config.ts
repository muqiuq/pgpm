import type { InitiativeFieldMode, SectionItemType, StatusCategory } from '@/local/rows'
import { call, client, fetchApi, type Schemas } from './client'

/**
 * Configuration administration (docs/01 §5, §6, §10.2, §13; docs/03 §3.3, §17; *Configuration: Manage*, online): the
 * endpoints change the configuration, the result reaches every device through the sync (the rows are [S, ro]), so the
 * admin pages read the synced tables and call `engine.syncNow()` after each change. Everything uses the generated
 * client (openapi.json describes it).
 *
 * Statuses: errors 400 `validation_failed` with `errors` by field; 409 `duplicate_name`, `default_required`,
 * `status_archived` (on update: the default or *Set on conversion* on an archived status) and `default_status` (archiving
 * the default) with a `detail` for the person.
 */
export interface StatusInput {
  itemType: 'idea' | 'lead' | 'project' | 'initiative'
  name: string
  color: string
  /** A PrimeIcons name as stored: `pi-eye`. */
  icon: string | null
  category: StatusCategory
  isDefault: boolean
  maxDays: number | null
  /**
   * *Set on conversion* (doc 20 §6.7): a converted idea, lead or initiative moves to it – one per type (setting it takes it
   * from the other), none of projects. Left out on an update: unchanged.
   */
  onConvert?: boolean
}

export type StatusItem = Schemas['StatusItem']

export const statusesApi = {
  create: (body: StatusInput) => call<StatusItem>(client.POST('/api/v1/config/statuses', { body })),
  /** `itemType` may be sent, but never changes. */
  update: (id: string, body: Omit<StatusInput, 'itemType'> & { itemType?: StatusInput['itemType'] }) =>
    call<StatusItem>(client.PUT('/api/v1/config/statuses/{id}', { params: { path: { id } }, body })),
  archive: (id: string) =>
    call<StatusItem>(client.POST('/api/v1/config/statuses/{id}/archive', { params: { path: { id } } })),
  unarchive: (id: string) =>
    call<StatusItem>(client.POST('/api/v1/config/statuses/{id}/unarchive', { params: { path: { id } } })),
  /** Every id of the type in the new order (sort orders 10, 20, …): the type's statuses in that order. */
  order: (itemType: StatusInput['itemType'], ids: string[]) =>
    call<StatusItem[]>(client.PUT('/api/v1/config/statuses/order', { body: { itemType, ids } })),
}

export type SectionItem = Schemas['SectionItem']
export type SectionAccessItem = Schemas['SectionAccessItem']
export type FieldItem = Schemas['FieldItem']
export type FieldUsage = Schemas['FieldUsage']
export type TemplateDetail = Schemas['TemplateDetail']
export type RoleItem = Schemas['RoleItem']
export type PackageInfo = Schemas['PackageInfo']
export type PackageDiff = Schemas['PackageDiff']
export type PackageDiffEntry = Schemas['PackageDiffEntry']
export type PackageApplyResult = Schemas['PackageApplyResult']

export type SectionLevel = 'view' | 'edit'

/**
 * `POST`/`PUT /api/v1/config/sections`: `access` null on PUT leaves the groups unchanged; `level` is the confidentiality
 * level (docs/14 §2.1, 1–3).
 */
export interface SectionInput {
  name: string
  description: string | null
  appliesTo: SectionItemType[]
  defaultFor: SectionItemType[]
  collapsedByDefault: boolean
  access: { groupId: string; level: SectionLevel }[] | null
  level?: number
}

/** `POST`/`PUT /api/v1/config/fields`: `key` and `type` are taken on create only (immutable). */
export interface FieldInput {
  sectionId: string
  key?: string
  label: string
  helpText: string | null
  type?: Schemas['FieldType']
  config: Record<string, unknown>
  required: boolean
  defaultValue: unknown
}

export interface TemplateMilestoneInput {
  /** An existing template milestone's id: updated; none: created. Missing ones are tombstoned. */
  id?: string | null
  kind: 'milestone' | 'gate'
  title: string
  description: string | null
  offsetDays: number | null
  dod: string[]
  onGoStatusId: string | null
  onNoGoStatusId: string | null
}

/** `POST`/`PUT /api/v1/config/templates`: every list complete, in order. */
export interface TemplateInput {
  name: string
  description: string | null
  color: string | null
  icon: string | null
  defaultStatusId: string | null
  statusIds: string[]
  sectionIds: string[]
  fieldDefaults: { fieldId: string; value: unknown }[]
  defaultShares: { groupId: string; access: 'read' | 'report' | 'edit' | 'manage' }[]
  milestones: TemplateMilestoneInput[]
  /** Offered for new projects (doc 23 §4.1); left out: enabled when created, unchanged when updated. */
  enabled?: boolean
}

export interface RoleInput {
  name: string
  description: string | null
  sortOrder?: number | null
  /** The access an item assignment with the role gives (doc 15 §2.2); left out on an update: unchanged. */
  grants?: 'none' | 'read' | 'report' | 'edit' | 'manage'
  /** A section's ⋯ menu offers *Request from …* the persons with the role (doc 17 §3); left out on an update: unchanged. */
  receivesRequests?: boolean
}

/** A package request (docs/03 §15 #46): an uploaded package or a built-in one, and the conflicts to overwrite. */
export type PackageSource = { package: Record<string, unknown> } | { builtIn: string }

const id = (value: string) => ({ params: { path: { id: value } } })
type Json = Schemas['JsonObject']

export const sectionsApi = {
  create: (body: SectionInput) => call(client.POST('/api/v1/config/sections', { body })),
  update: (sectionId: string, body: SectionInput) =>
    call(client.PUT('/api/v1/config/sections/{id}', { ...id(sectionId), body })),
  archive: (sectionId: string) => call(client.POST('/api/v1/config/sections/{id}/archive', id(sectionId))),
  unarchive: (sectionId: string) => call(client.POST('/api/v1/config/sections/{id}/unarchive', id(sectionId))),
  order: (ids: string[]) => call(client.PUT('/api/v1/config/sections/order', { body: { ids } })),
  /** The sections with their groups (`section_groups` is server-only: the synced rows don't say who may see them). */
  list: () => call(client.GET('/api/v1/config/sections')),
  get: (sectionId: string) => call(client.GET('/api/v1/config/sections/{id}', id(sectionId))),
}

export const fieldsApi = {
  create: (body: FieldInput) =>
    call(client.POST('/api/v1/config/fields', { body: body as unknown as Schemas['FieldRequest'] })),
  update: (fieldId: string, body: FieldInput) =>
    call(
      client.PUT('/api/v1/config/fields/{id}', { ...id(fieldId), body: body as unknown as Schemas['FieldRequest'] }),
    ),
  archive: (fieldId: string) => call(client.POST('/api/v1/config/fields/{id}/archive', id(fieldId))),
  unarchive: (fieldId: string) => call(client.POST('/api/v1/config/fields/{id}/unarchive', id(fieldId))),
  usage: (fieldId: string) => call(client.GET('/api/v1/config/fields/{id}/usage', id(fieldId))),
  /** `confirm`: the number of values the usage reported (409 `confirmation_required` otherwise). */
  remove: (fieldId: string, confirm: number) =>
    call(client.DELETE('/api/v1/config/fields/{id}', { params: { path: { id: fieldId }, query: { confirm } } })),
  order: (sectionId: string, ids: string[]) =>
    call(client.PUT('/api/v1/config/fields/order', { body: { sectionId, ids } })),
}

export const templatesApi = {
  create: (body: TemplateInput) =>
    call(client.POST('/api/v1/config/templates', { body: body as unknown as Schemas['TemplateRequest'] })),
  update: (templateId: string, body: TemplateInput) =>
    call(
      client.PUT('/api/v1/config/templates/{id}', {
        ...id(templateId),
        body: body as unknown as Schemas['TemplateRequest'],
      }),
    ),
  archive: (templateId: string) => call(client.POST('/api/v1/config/templates/{id}/archive', id(templateId))),
  unarchive: (templateId: string) => call(client.POST('/api/v1/config/templates/{id}/unarchive', id(templateId))),
  /** A copy with everything below it, made on the server (doc 23 §4.2): *Copy of …*, disabled. Answers the copy. */
  duplicate: (templateId: string) => call(client.POST('/api/v1/config/templates/{id}/duplicate', id(templateId))),
  order: (ids: string[]) => call(client.PUT('/api/v1/config/templates/order', { body: { ids } })),
}

export const rolesApi = {
  create: (body: RoleInput) => call(client.POST('/api/v1/config/roles', { body })),
  update: (roleId: string, body: RoleInput) => call(client.PUT('/api/v1/config/roles/{id}', { ...id(roleId), body })),
  remove: (roleId: string) => call(client.DELETE('/api/v1/config/roles/{id}', id(roleId))),
}

/**
 * Report types (doc 16 §2.3, *Administration → Statuses → Report types*): the list with how many reports each has, and
 * the changes; 409 `duplicate_name`, `report_type_in_use` (delete: archive it instead).
 */
export type ReportTypeItem = Schemas['ReportTypeItem']

export interface ReportTypeInput {
  name: string
  description: string | null
  /** A PrimeIcons name as stored: `pi-clock`. */
  icon: string | null
  color: string
  appliesTo: ('idea' | 'lead' | 'project')[]
  needsAttention: boolean
  bodyTemplate: string | null
  /** *Suggested for milestone reports* (doc 20 §4.3): one type at most – setting it takes it from the other. */
  forMilestones: boolean
}

export const reportTypesApi = {
  list: () => call<ReportTypeItem[]>(client.GET('/api/v1/config/report-types')),
  create: (body: ReportTypeInput) => call<ReportTypeItem>(client.POST('/api/v1/config/report-types', { body })),
  update: (typeId: string, body: ReportTypeInput) =>
    call<ReportTypeItem>(client.PUT('/api/v1/config/report-types/{id}', { ...id(typeId), body })),
  archive: (typeId: string) =>
    call<ReportTypeItem>(client.POST('/api/v1/config/report-types/{id}/archive', id(typeId))),
  unarchive: (typeId: string) =>
    call<ReportTypeItem>(client.POST('/api/v1/config/report-types/{id}/unarchive', id(typeId))),
  order: (ids: string[]) => call<ReportTypeItem[]>(client.PUT('/api/v1/config/report-types/order', { body: { ids } })),
  remove: (typeId: string) => call(client.DELETE('/api/v1/config/report-types/{id}', id(typeId))),
}

/**
 * Initiative forms (doc 20 §6.4, *Administration → Initiative forms*): the list with how many initiatives each has, and the
 * changes. 400 `validation_failed` by member – `fields` names the fields and why (`problem: its section … isn't at level
 * Normal.`); 409 `duplicate_name`, `initiative_form_in_use` (delete: archive it instead) and `initiative_form_unfit`
 * (unarchive: its fields or its status no longer fit).
 */
export type InitiativeFormItem = Schemas['InitiativeFormItem']

/** `POST`/`PUT /api/v1/config/initiative-forms`: the whole form, every list complete, the fields in order. */
export interface InitiativeFormInput {
  name: string
  /** Short Markdown (at most 2,000 characters); null: none. */
  intro: string | null
  /** Null: *Title*. */
  titleLabel: string | null
  /** Null: *Description*. */
  descriptionLabel: string | null
  descriptionRequired: boolean
  allowFiles: boolean
  defaultStatusId: string
  /** A preset's value in the shape of `field_values.value`; null for the other modes. */
  fields: { fieldId: string; mode: InitiativeFieldMode; presetValue: unknown }[]
  /** *Goes to*: at least one group with edit or manage. */
  goesTo: { groupId: string; access: 'read' | 'report' | 'edit' | 'manage' }[]
  /** *Available to*; empty: everyone with *Initiatives: Create*. */
  availableTo: string[]
  /** Offered for new initiatives (doc 23 §5); left out: enabled when created, unchanged when updated. */
  enabled?: boolean
}

const formRequest = (body: InitiativeFormInput) => body as unknown as Schemas['InitiativeFormRequest']

export const initiativeFormsApi = {
  list: () => call<InitiativeFormItem[]>(client.GET('/api/v1/config/initiative-forms')),
  get: (formId: string) => call<InitiativeFormItem>(client.GET('/api/v1/config/initiative-forms/{id}', id(formId))),
  create: (body: InitiativeFormInput) =>
    call<InitiativeFormItem>(client.POST('/api/v1/config/initiative-forms', { body: formRequest(body) })),
  update: (formId: string, body: InitiativeFormInput) =>
    call<InitiativeFormItem>(
      client.PUT('/api/v1/config/initiative-forms/{id}', { ...id(formId), body: formRequest(body) }),
    ),
  archive: (formId: string) =>
    call<InitiativeFormItem>(client.POST('/api/v1/config/initiative-forms/{id}/archive', id(formId))),
  unarchive: (formId: string) =>
    call<InitiativeFormItem>(client.POST('/api/v1/config/initiative-forms/{id}/unarchive', id(formId))),
  /** A copy of the form with its fields and groups (doc 23 §5): *Copy of …*, disabled. Answers the copy. */
  duplicate: (formId: string) =>
    call<InitiativeFormItem>(client.POST('/api/v1/config/initiative-forms/{id}/duplicate', id(formId))),
  /** Every form's id in the new order (archived ones too): sort orders 10, 20, … */
  order: (ids: string[]) =>
    call<InitiativeFormItem[]>(client.PUT('/api/v1/config/initiative-forms/order', { body: { ids } })),
  remove: (formId: string) => call(client.DELETE('/api/v1/config/initiative-forms/{id}', id(formId))),
}

export const packagesApi = {
  list: () => call(client.GET('/api/v1/config/packages')),
  dryRun: (source: PackageSource, overwrite: string[] = []) =>
    call(
      client.POST('/api/v1/config/packages/dry-run', {
        body: { ...(source as Record<string, unknown>), overwrite } as Schemas['PackageRequest'],
      }),
    ),
  apply: (source: PackageSource, overwrite: string[] = []) =>
    call(
      client.POST('/api/v1/config/packages/apply', {
        body: { ...(source as Record<string, unknown>), overwrite } as Schemas['PackageRequest'],
      }),
    ),
  /** The package document (all configuration, or what `name` brought) as a file's text. */
  async export(name?: string): Promise<{ json: Json; text: string }> {
    const response = await fetchApi(
      `/api/v1/config/packages/export${name ? `?package=${encodeURIComponent(name)}` : ''}`,
    )
    const text = await response.text()
    return { json: JSON.parse(text) as Json, text }
  },
}

/**
 * *Administration → Settings* (doc 21 §2.7, §3.2): the Dashboard's boxes and the drawer's second line at once, the own logo
 * (base64, as the browser prepared it: 415 `not_an_image`, 413 `too_large`). Every user reads them from the sync.
 */
export type AppSettingsItem = Schemas['AppSettingsItem']
export type AppSettingsInput = Schemas['AppSettingsRequest']

export const settingsApi = {
  get: () => call<AppSettingsItem>(client.GET('/api/v1/config/settings')),
  update: (body: AppSettingsInput) => call<AppSettingsItem>(client.PUT('/api/v1/config/settings', { body })),
  setLogo: (data: string) => call<AppSettingsItem>(client.PUT('/api/v1/config/settings/logo', { body: { data } })),
  clearLogo: () => call<AppSettingsItem>(client.DELETE('/api/v1/config/settings/logo')),
}
