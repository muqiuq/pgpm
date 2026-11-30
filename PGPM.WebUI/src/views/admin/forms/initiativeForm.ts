import type { InitiativeFormInput, InitiativeFormItem } from '@/api/config'
import { levelOf } from '@/domain/confidentiality'
import { valueError, type FieldLike } from '@/domain/fields/fieldWidget'
import type { Catalogue } from '@/local/catalogue'
import type { FieldDefinitionRow, InitiativeFieldMode, SectionRow } from '@/local/rows'

/**
 * The initiative form editor's rules (doc 20 §6.4, *Configuration: Manage*), pure so that they are tested without a page:
 * the form from the server's item, the complete request (`InitiativeFormInput`: every list, the fields in order), which
 * fields a form may ask for – the server's `InitiativeForms.Fits`: of sections that apply to initiatives, at level Normal,
 * without groups, no scores (the device only holds what the editor may see) – and the checks the page can make before the
 * server.
 */

export type ShareAccess = InitiativeFormInput['goesTo'][number]['access']

export interface FormFieldEntry {
  fieldId: string
  mode: InitiativeFieldMode
  /** A preset's value in the shape of `field_values.value`; ignored for the other modes. */
  presetValue: unknown
}

export interface InitiativeFormForm {
  name: string
  intro: string
  titleLabel: string
  descriptionLabel: string
  descriptionRequired: boolean
  allowFiles: boolean
  defaultStatusId: string | null
  /** In order. */
  fields: FormFieldEntry[]
  /** *Goes to*, as GroupAccessList has it. */
  goesTo: { groupId: string; level: string }[]
  /** *Available to*; empty: everyone with *Initiatives: Create*. */
  availableTo: string[]
  /** Offered for new initiatives (doc 23 §5): stored as not archived. */
  enabled: boolean
}

export const MAX_INTRO = 2000

export const modes: readonly { value: InitiativeFieldMode; label: string }[] = [
  { value: 'ask', label: 'Asked' },
  { value: 'require', label: 'Required' },
  { value: 'preset', label: 'Preset' },
]

export const shareLevels: readonly { value: ShareAccess; label: string }[] = [
  { value: 'read', label: 'Read' },
  { value: 'report', label: 'Report' },
  { value: 'edit', label: 'Edit' },
  { value: 'manage', label: 'Manage' },
]

export function emptyInitiativeForm(defaultStatusId: string | null): InitiativeFormForm {
  return {
    name: '',
    intro: '',
    titleLabel: '',
    descriptionLabel: '',
    descriptionRequired: false,
    allowFiles: true,
    defaultStatusId,
    fields: [],
    goesTo: [],
    availableTo: [],
    enabled: true,
  }
}

export function formFromItem(item: InitiativeFormItem): InitiativeFormForm {
  return {
    name: item.name,
    intro: item.intro ?? '',
    titleLabel: item.titleLabel ?? '',
    descriptionLabel: item.descriptionLabel ?? '',
    descriptionRequired: item.descriptionRequired,
    allowFiles: item.allowFiles,
    defaultStatusId: item.defaultStatusId,
    fields: item.fields.map((f) => ({ fieldId: f.fieldId, mode: f.mode, presetValue: f.presetValue ?? null })),
    goesTo: item.goesTo.map((s) => ({ groupId: s.groupId, level: s.access })),
    availableTo: item.availableTo.map((g) => g.groupId),
    enabled: !item.isArchived,
  }
}

/** The request: trimmed texts, empty ones null, a value for presets only. */
export function initiativeFormInput(form: InitiativeFormForm): InitiativeFormInput {
  return {
    name: form.name.trim(),
    intro: form.intro.trim() ? form.intro : null,
    titleLabel: form.titleLabel.trim() || null,
    descriptionLabel: form.descriptionLabel.trim() || null,
    descriptionRequired: form.descriptionRequired,
    allowFiles: form.allowFiles,
    defaultStatusId: form.defaultStatusId ?? '',
    fields: form.fields.map((f) => ({
      fieldId: f.fieldId,
      mode: f.mode,
      presetValue: f.mode === 'preset' ? f.presetValue : null,
    })),
    goesTo: form.goesTo.map((s) => ({ groupId: s.groupId, access: s.level as ShareAccess })),
    availableTo: [...form.availableTo],
    enabled: form.enabled,
  }
}

/**
 * Why a form may not ask for the field (null: it may) – the server's rule (`InitiativeForms.Fits`). `restricted`: whether
 * groups restrict who sees or edits its section (`section_groups`, read from the server); unknown (null) passes here, the
 * server decides on saving.
 */
export function unfitReason(
  field: Pick<FieldDefinitionRow, 'type' | 'isArchived'>,
  section: Pick<SectionRow, 'name' | 'appliesTo' | 'isArchived' | 'level'>,
  restricted: boolean | null,
): string | null {
  if (field.type === 'score') return 'Scores are computed, never asked.'
  if (field.isArchived) return 'The field is archived.'
  if (section.isArchived) return `Its section ${section.name} is archived.`
  if (!section.appliesTo.includes('initiative')) return `Its section ${section.name} doesn’t apply to initiatives.`
  if (levelOf(section) !== 1) return `Its section ${section.name} isn’t at level Normal.`
  if (restricted) return `Groups restrict who sees or edits its section ${section.name}.`
  return null
}

export interface FieldChoiceGroup {
  label: string
  items: { value: string; label: string }[]
}

/**
 * The fields a form may still ask for, by section in the catalogue's order (the Select's groups): those that fit and
 * aren't chosen yet. `restricted`: the ids of the sections groups restrict; null when the server couldn't say.
 */
export function fieldChoices(
  catalogue: Pick<Catalogue, 'sections' | 'fieldsBySection'>,
  restricted: ReadonlySet<string> | null,
  chosen: readonly string[],
): FieldChoiceGroup[] {
  const taken = new Set(chosen)
  return catalogue.sections
    .map((section) => ({
      label: section.name,
      items: (catalogue.fieldsBySection.get(section.id) ?? [])
        .filter((f) => !taken.has(f.id) && !unfitReason(f, section, restricted ? restricted.has(section.id) : null))
        .map((f) => ({ value: f.id, label: f.label })),
    }))
    .filter((g) => g.items.length > 0)
}

/** The value a field starts with when it becomes a preset: its own default, yes for a yes/no field. */
export function startingPreset(field: Pick<FieldDefinitionRow, 'type' | 'defaultValue'>): unknown {
  if (field.defaultValue !== null && field.defaultValue !== undefined) return field.defaultValue
  return field.type === 'bool' ? true : null
}

export interface InitiativeFormContext {
  fieldById: ReadonlyMap<string, FieldLike & { sectionId: string }>
}

/** What the page can tell before the server: by member (`name`, `intro`, `goesTo`, `fields.<fieldId>`, …). */
export function initiativeFormErrors(form: InitiativeFormForm, ctx: InitiativeFormContext): Record<string, string> {
  const errors: Record<string, string> = {}
  const name = form.name.trim()
  if (!name) errors.name = 'A name is needed.'
  else if (name.length > 100) errors.name = 'At most 100 characters.'
  if (form.intro.length > MAX_INTRO) errors.intro = 'At most 2,000 characters.'
  if (form.titleLabel.trim().length > 100) errors.titleLabel = 'At most 100 characters.'
  if (form.descriptionLabel.trim().length > 100) errors.descriptionLabel = 'At most 100 characters.'
  if (!form.defaultStatusId) errors.defaultStatusId = 'Choose the status its initiatives start with.'
  if (!form.goesTo.some((s) => s.level === 'edit' || s.level === 'manage'))
    errors.goesTo = 'At least one group with Edit or Manage: someone triages.'
  for (const entry of form.fields) {
    const field = ctx.fieldById.get(entry.fieldId)
    if (!field) {
      errors[`fields.${entry.fieldId}`] = 'The field is gone.'
      continue
    }
    if (entry.mode !== 'preset') continue
    if (field.type === 'person') {
      errors[`fields.${entry.fieldId}`] = 'Person fields aren’t preset.'
      continue
    }
    const problem = valueError({ ...field, required: true }, entry.presetValue)
    if (problem)
      errors[`fields.${entry.fieldId}`] = problem === 'The field is required.' ? 'A preset needs a value.' : problem
  }
  return errors
}

/** A form's line in the list: its fields and where it goes ("3 fields · 1 required · 1 preset"). */
export function fieldsSummary(fields: readonly { mode: InitiativeFieldMode }[]): string {
  if (!fields.length) return 'Title and description only'
  const required = fields.filter((f) => f.mode === 'require').length
  const preset = fields.filter((f) => f.mode === 'preset').length
  return [
    `${fields.length} ${fields.length === 1 ? 'field' : 'fields'}`,
    required ? `${required} required` : '',
    preset ? `${preset} preset` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * The server's refusal of a section or field change the initiative forms asking for its fields can't follow (409
 * `used_by_initiative_form`, doc 20 §6.4), with the forms it names; null for any other error.
 */
export function formsRefusal(e: { code: string; body: Record<string, unknown> }, what = 'its fields'): string | null {
  if (e.code !== 'used_by_initiative_form') return null
  const forms = Array.isArray(e.body.forms) ? (e.body.forms as unknown[]).map(String).join(', ') : ''
  return (
    `Initiative forms ask for ${what}: ${forms}. A form’s fields are of sections that apply to initiatives, at level ` +
    'Normal, without groups – take them out of these forms first.'
  )
}
