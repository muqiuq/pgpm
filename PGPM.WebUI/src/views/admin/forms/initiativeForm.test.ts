import { describe, expect, it } from 'vitest'
import type { InitiativeFormItem } from '@/api/config'
import { buildCatalogue } from '@/local/catalogue'
import type { FieldDefinitionRow, SectionRow } from '@/local/rows'
import {
  emptyInitiativeForm,
  fieldChoices,
  fieldsSummary,
  formFromItem,
  formsRefusal,
  initiativeFormErrors,
  initiativeFormInput,
  startingPreset,
  unfitReason,
} from './initiativeForm'

const synced = {
  seq: 1,
  rev: 1,
  deleted: false,
  deleteBatchId: null,
  createdAt: '',
  createdBy: null,
  updatedAt: '',
  updatedBy: null,
}
const section = (id: string, name: string, sortOrder: number, extra: Partial<SectionRow> = {}): SectionRow => ({
  ...synced,
  id,
  name,
  description: null,
  appliesTo: ['idea', 'initiative'],
  defaultFor: [],
  sortOrder,
  collapsedByDefault: false,
  isArchived: false,
  canEdit: true,
  ...extra,
})
const field = (
  id: string,
  sectionId: string,
  label: string,
  extra: Partial<FieldDefinitionRow> = {},
): FieldDefinitionRow => ({
  ...synced,
  id,
  sectionId,
  key: id,
  label,
  helpText: null,
  type: 'textarea',
  config: {},
  required: false,
  defaultValue: null,
  sortOrder: 10,
  isArchived: false,
  ...extra,
})

const sections = [
  section('profile', 'Use case profile', 10),
  section('value', 'Value', 20),
  section('feasibility', 'Feasibility', 30, { appliesTo: ['idea', 'project'] }),
  section('secret', 'Secret', 40, { level: 2 }),
  section('triage', 'Triage', 50, { appliesTo: ['initiative'] }),
  section('old', 'Old', 60, { isArchived: true }),
]
const fields = [
  field('problem', 'profile', 'Addressed problem'),
  field('source', 'profile', 'Source of the idea', {
    type: 'select',
    config: {
      options: [
        { id: 'workshop', label: 'Workshop' },
        { id: 'initiative', label: 'Initiative form' },
      ],
    },
    sortOrder: 20,
  }),
  field('value_chf', 'value', 'Estimated business value', { type: 'number', config: { min: 0 } }),
  field('impact', 'value', 'Impact score', {
    type: 'score',
    config: { op: 'sum', inputs: ['value_chf'] },
    sortOrder: 20,
  }),
  field('gone', 'value', 'Gone', { isArchived: true, sortOrder: 30 }),
  field('access', 'feasibility', 'Data access', { type: 'rating' }),
  field('hidden', 'secret', 'Secret note'),
  field('feedback', 'triage', 'Triage feedback'),
  field('old_note', 'old', 'Old note'),
]
const catalogue = buildCatalogue(sections, fields)

describe('the initiative form editor’s rules (doc 20 §6.4)', () => {
  it('offers only the fields every submitter may fill in, by section, and not those chosen', () => {
    // Triage: the innovation team edits it (its groups, read from the server).
    const groups = fieldChoices(catalogue, new Set(['triage']), ['problem'])
    expect(groups).toEqual([
      { label: 'Use case profile', items: [{ value: 'source', label: 'Source of the idea' }] },
      { label: 'Value', items: [{ value: 'value_chf', label: 'Estimated business value' }] },
    ])
    // Not knowing the groups, the server decides on saving.
    expect(fieldChoices(catalogue, null, []).map((g) => g.label)).toEqual(['Use case profile', 'Value', 'Triage'])
  })

  it('says why a field doesn’t fit, as the server would', () => {
    const reason = (fieldId: string, restricted: boolean | null = false) => {
      const f = catalogue.fieldById.get(fieldId)!
      return unfitReason(f, catalogue.sectionById.get(f.sectionId)!, restricted)
    }
    expect(reason('problem')).toBeNull()
    expect(reason('impact')).toBe('Scores are computed, never asked.')
    expect(reason('gone')).toBe('The field is archived.')
    expect(reason('access')).toBe('Its section Feasibility doesn’t apply to initiatives.')
    expect(reason('hidden')).toBe('Its section Secret isn’t at level Normal.')
    expect(reason('feedback', true)).toBe('Groups restrict who sees or edits its section Triage.')
    expect(reason('feedback', null)).toBeNull()
    expect(reason('old_note')).toBe('Its section Old is archived.')
  })

  it('turns a stored form into the editor’s and back into the complete request', () => {
    const item: InitiativeFormItem = {
      id: 'f1',
      name: 'AI use case proposal',
      intro: 'Describe a task where **AI** could help.',
      titleLabel: 'Name of the use case',
      descriptionLabel: null,
      descriptionRequired: false,
      allowFiles: true,
      defaultStatusId: 's-submitted',
      fields: [
        { fieldId: 'problem', mode: 'require', presetValue: null },
        { fieldId: 'source', mode: 'preset', presetValue: 'initiative' },
      ],
      goesTo: [{ groupId: 'g-team', groupName: 'Innovation team', access: 'edit' }],
      availableTo: [{ groupId: 'g-staff', groupName: 'Staff' }],
      sortOrder: 20,
      isArchived: false,
      rev: 3,
      initiatives: 4,
    }
    const form = formFromItem(item)
    expect(form).toMatchObject({ descriptionLabel: '', goesTo: [{ groupId: 'g-team', level: 'edit' }] })
    form.name = '  AI use case proposal '
    form.titleLabel = ' '
    form.fields[0]!.presetValue = 'left over'
    expect(initiativeFormInput(form)).toEqual({
      name: 'AI use case proposal',
      intro: 'Describe a task where **AI** could help.',
      titleLabel: null,
      descriptionLabel: null,
      descriptionRequired: false,
      allowFiles: true,
      defaultStatusId: 's-submitted',
      fields: [
        { fieldId: 'problem', mode: 'require', presetValue: null },
        { fieldId: 'source', mode: 'preset', presetValue: 'initiative' },
      ],
      goesTo: [{ groupId: 'g-team', access: 'edit' }],
      availableTo: ['g-staff'],
      enabled: true,
    })
    expect(initiativeFormInput({ ...form, intro: '  \n' }).intro).toBeNull()
    // Disabled is archived (doc 23 §5).
    expect(formFromItem({ ...item, isArchived: true }).enabled).toBe(false)
  })

  it('checks before the server: a name, the intro’s length, a status, someone to triage, presets with a value', () => {
    const ctx = { fieldById: catalogue.fieldById }
    const form = emptyInitiativeForm(null)
    expect(initiativeFormErrors(form, ctx)).toEqual({
      name: 'A name is needed.',
      defaultStatusId: 'Choose the status its initiatives start with.',
      goesTo: 'At least one group with Edit or Manage: someone triages.',
    })
    form.name = 'Proposal'
    form.defaultStatusId = 's-submitted'
    form.intro = 'x'.repeat(2001)
    form.goesTo = [{ groupId: 'g-board', level: 'read' }]
    form.fields = [
      { fieldId: 'source', mode: 'preset', presetValue: null },
      { fieldId: 'value_chf', mode: 'preset', presetValue: -5 },
      { fieldId: 'problem', mode: 'ask', presetValue: null },
      { fieldId: 'nope', mode: 'ask', presetValue: null },
    ]
    expect(initiativeFormErrors(form, ctx)).toEqual({
      intro: 'At most 2,000 characters.',
      goesTo: 'At least one group with Edit or Manage: someone triages.',
      'fields.source': 'A preset needs a value.',
      'fields.value_chf': 'Outside the field’s min/max.',
      'fields.nope': 'The field is gone.',
    })
    form.intro = 'Tell us.'
    form.goesTo.push({ groupId: 'g-team', level: 'manage' })
    form.fields = [
      { fieldId: 'source', mode: 'preset', presetValue: 'initiative' },
      { fieldId: 'value_chf', mode: 'preset', presetValue: 5000 },
    ]
    expect(initiativeFormErrors(form, ctx)).toEqual({})
  })

  it('starts a preset at the field’s default, a yes/no field at yes', () => {
    expect(startingPreset({ type: 'select', defaultValue: 'workshop' })).toBe('workshop')
    expect(startingPreset({ type: 'bool', defaultValue: null })).toBe(true)
    expect(startingPreset({ type: 'text', defaultValue: null })).toBeNull()
  })

  it('sums up a form’s fields for the list', () => {
    expect(fieldsSummary([])).toBe('Title and description only')
    expect(fieldsSummary([{ mode: 'ask' }])).toBe('1 field')
    expect(fieldsSummary([{ mode: 'require' }, { mode: 'preset' }, { mode: 'ask' }])).toBe(
      '3 fields · 1 required · 1 preset',
    )
  })

  it('names the forms of a refused section change, and nothing for other errors', () => {
    expect(formsRefusal({ code: 'used_by_initiative_form', body: { forms: ['AI use case proposal'] } })).toBe(
      'Initiative forms ask for its fields: AI use case proposal. A form’s fields are of sections that apply to ' +
        'initiatives, at level Normal, without groups – take them out of these forms first.',
    )
    expect(formsRefusal({ code: 'used_by_matrix', body: { maps: ['M'] } })).toBeNull()
  })
})
