import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'
import { useDatabase } from '@/local/db'
import { memoryDb, until } from '@/test/memoryDb'
import { button, mountPage } from '@/test/mountPage'
import InitiativeFormEditView from './InitiativeFormEditView.vue'

const { syncNow, status, initiativeFormsApi, sectionsApi, router } = vi.hoisted(() => ({
  syncNow: vi.fn(),
  status: { connection: 'live', syncing: false },
  initiativeFormsApi: { get: vi.fn(), create: vi.fn(), update: vi.fn(), duplicate: vi.fn() },
  sectionsApi: { list: vi.fn() },
  router: { push: vi.fn(), replace: vi.fn() },
}))
vi.mock('@/local/boot', async () => {
  const { reactive: r } = await import('vue')
  return { engine: { syncNow: () => syncNow(), status: r(status) } }
})
vi.mock('@/api/config', () => ({ initiativeFormsApi, sectionsApi }))
vi.mock('vue-router', () => ({ useRouter: () => router, useRoute: () => ({ query: {} }) }))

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
const status_ = (id: string, name: string, sortOrder: number, isDefault = false) => ({
  ...synced,
  id,
  itemType: 'initiative',
  name,
  color: '#64748b',
  icon: null,
  category: 'open',
  sortOrder,
  isDefault,
  maxDays: null,
  isArchived: false,
})
const section = (id: string, name: string, sortOrder: number, appliesTo: string[], level = 1) => ({
  ...synced,
  id,
  name,
  description: null,
  appliesTo,
  defaultFor: [],
  sortOrder,
  collapsedByDefault: false,
  isArchived: false,
  canEdit: true,
  level,
})
const field = (id: string, sectionId: string, label: string, type: string, config: object = {}, sortOrder = 10) => ({
  ...synced,
  id,
  sectionId,
  key: id,
  label,
  helpText: null,
  type,
  config,
  required: false,
  defaultValue: null,
  sortOrder,
  isArchived: false,
})
const sourceOptions = {
  options: [
    { id: 'workshop', label: 'Workshop' },
    { id: 'initiative', label: 'Initiative form' },
  ],
}

const comboboxNamed = (name: string) => document.body.querySelector<HTMLElement>(`[aria-label="${name}"]`)
const option = (label: string) =>
  [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.getAttribute('aria-label') === label,
  )
/** Opens a Select by the element named so (or found by the selector) and picks the option. */
async function pick(name: string, label: string, selector?: string) {
  ;(selector ? document.body.querySelector<HTMLElement>(selector) : comboboxNamed(name))!.click()
  await until(() => !!option(label), `the option ${label} of ${name}`)
  option(label)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  await until(() => !option(label), `${name} closed`)
}
const groupOptions = () => [...document.body.querySelectorAll<HTMLElement>('li[role="option"]')]
async function addGroup(inputId: string, text: string, name: string) {
  const input = document.body.querySelector<HTMLInputElement>(`#${inputId}`)!
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input'))
  await until(() => groupOptions().some((o) => o.textContent?.includes(name)), `the group ${name}`)
  groupOptions()
    .find((o) => o.textContent?.includes(name))!
    .click()
}
function type(selector: string, value: string) {
  const input = document.body.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!
  input.value = value
  input.dispatchEvent(new Event('input'))
}

describe('the initiative form editor (doc 20 §6.4)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    for (const fn of [
      syncNow,
      ...Object.values(initiativeFormsApi),
      ...Object.values(sectionsApi),
      ...Object.values(router),
    ])
      fn.mockReset()
    status.connection = 'live'
    // Triage is the innovation team's to edit: its groups say so, the server's (section_groups).
    sectionsApi.list.mockResolvedValue([
      { id: 'sec-profile', access: [] },
      { id: 'sec-value', access: [] },
      { id: 'sec-triage', access: [{ groupId: 'g-team', groupName: 'Innovation team', level: 'edit' }] },
    ])
    await db
      .synced('statuses')
      .bulkPut([status_('s-review', 'In review', 20), status_('s-submitted', 'Submitted', 10, true)])
    await db
      .synced('sections')
      .bulkPut([
        section('sec-profile', 'Use case profile', 10, ['idea', 'initiative']),
        section('sec-value', 'Value', 20, ['idea', 'initiative']),
        section('sec-feasibility', 'Feasibility', 30, ['idea']),
        section('sec-secret', 'Secret', 40, ['initiative'], 2),
        section('sec-triage', 'Triage', 50, ['initiative']),
      ])
    await db
      .synced('field_definitions')
      .bulkPut([
        field('problem', 'sec-profile', 'Addressed problem', 'textarea'),
        field('source', 'sec-profile', 'Source of the idea', 'select', sourceOptions, 20),
        field('impact', 'sec-value', 'Impact score', 'score', { op: 'sum', inputs: ['value_chf'] }),
        field('value_chf', 'sec-value', 'Estimated business value', 'number', {}, 20),
        field('access', 'sec-feasibility', 'Data access', 'rating'),
        field('hidden', 'sec-secret', 'Secret note', 'text'),
        field('feedback', 'sec-triage', 'Triage feedback', 'textarea'),
      ])
    await db.synced('groups').bulkPut([
      { ...synced, id: 'g-team', name: 'Innovation team', description: null },
      { ...synced, id: 'g-board', name: 'Review board', description: null },
      { ...synced, id: 'g-staff', name: 'Staff', description: null },
    ])
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
  })
  afterEach(async () => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    useDatabase(null)
    await db.delete()
  })

  const view = (props: Record<string, unknown> = {}) =>
    mountPage(InitiativeFormEditView, props, { isAdmin: true, rights: { Configuration: 'Manage' } })
  const fieldRows = () => [...document.body.querySelectorAll<HTMLElement>('[data-testid^="if-field-"]')]

  it('makes a form: only the fields any submitter may fill in, one required, one preset, where it goes', async () => {
    initiativeFormsApi.create.mockResolvedValue({ id: 'f-new' })
    const wrapper = view()
    await until(() => !!document.body.querySelector('#if-name') && sectionsApi.list.mock.calls.length > 0, 'the editor')
    await until(() => document.body.textContent!.includes('Submitted'), 'the default status')

    // The catalogue as a submitter may fill it: no score, no other item type, nothing above Normal, nothing restricted.
    comboboxNamed('Add a field')!.click()
    await until(() => !!option('Addressed problem'), 'the fields')
    const offered = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].map(
      (o) => o.getAttribute('aria-label') ?? `[${o.textContent?.trim()}]`,
    )
    // By section: its name, then its fields.
    expect(offered).toEqual([
      '[Use case profile]',
      'Addressed problem',
      'Source of the idea',
      '[Value]',
      'Estimated business value',
    ])
    option('Addressed problem')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await until(() => fieldRows().length === 1, 'the field added')
    await pick('Add a field', 'Source of the idea')
    await until(() => fieldRows().length === 2, 'the second field')

    await pick('How the form uses Addressed problem', 'Required')
    await pick('How the form uses Source of the idea', 'Preset')
    await until(() => !!document.body.querySelector('#if-preset-source'), 'the preset value')
    // Labelled by its label: Preset value of Source of the idea.
    expect(document.body.querySelector('#if-preset-source-label')!.textContent!.trim()).toBe(
      'Preset value of Source of the idea',
    )
    await pick('the preset', 'Initiative form', '#if-preset-source')
    // Order: the preset first.
    button('Move Source of the idea up')!.click()
    await until(() => fieldRows()[0]!.dataset.testid === 'if-field-source', 'moved')

    type('#if-name', 'AI use case proposal')
    type('#if-intro', 'Describe a task where **AI** could help.')
    await until(() => !!document.body.querySelector('[data-testid="intro-preview"] strong'), 'the preview')
    type('#if-title-label', 'Name of the use case')

    // Nobody triages yet: refused before the server.
    button('Create form')!.click()
    await until(() => document.body.textContent!.includes('At least one group with Edit or Manage'), 'the check')
    expect(initiativeFormsApi.create).not.toHaveBeenCalled()

    await addGroup('if-goes-add', 'innov', 'Innovation team')
    await until(() => !!document.body.querySelector('[data-testid="goes-to"] li[data-group="g-team"]'), 'goes to')
    await addGroup('if-available', 'staff', 'Staff')
    await until(() => document.body.textContent!.includes('Only members of these groups'), 'available to')

    button('Create form')!.click()
    await until(() => initiativeFormsApi.create.mock.calls.length === 1, 'the request')
    expect(initiativeFormsApi.create.mock.calls[0]![0]).toEqual({
      name: 'AI use case proposal',
      intro: 'Describe a task where **AI** could help.',
      titleLabel: 'Name of the use case',
      descriptionLabel: null,
      descriptionRequired: false,
      allowFiles: true,
      defaultStatusId: 's-submitted',
      fields: [
        { fieldId: 'source', mode: 'preset', presetValue: 'initiative' },
        { fieldId: 'problem', mode: 'require', presetValue: null },
      ],
      goesTo: [{ groupId: 'g-team', access: 'edit' }],
      availableTo: ['g-staff'],
      enabled: true,
    })
    await until(() => router.replace.mock.calls.length === 1, 'the form’s page')
    expect(router.replace).toHaveBeenCalledWith({ name: 'initiative-form', params: { id: 'f-new' } })
    expect(syncNow).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('edits a stored form: a field that no longer fits says why, the server’s refusals are shown', async () => {
    initiativeFormsApi.get.mockResolvedValue({
      id: 'f-ai',
      name: 'AI use case proposal',
      intro: null,
      titleLabel: null,
      descriptionLabel: 'What should AI do?',
      descriptionRequired: true,
      allowFiles: false,
      defaultStatusId: 's-submitted',
      fields: [
        { fieldId: 'problem', mode: 'require', presetValue: null },
        { fieldId: 'feedback', mode: 'ask', presetValue: null },
      ],
      goesTo: [{ groupId: 'g-team', groupName: 'Innovation team', access: 'edit' }],
      availableTo: [],
      sortOrder: 20,
      isArchived: false,
      rev: 2,
      initiatives: 3,
    })
    initiativeFormsApi.update.mockRejectedValueOnce(
      new ApiError(400, {
        code: 'validation_failed',
        errors: { fields: ['feedback: groups restrict who sees or edits its section Triage.'] },
      }),
    )
    initiativeFormsApi.update.mockRejectedValueOnce(
      new ApiError(409, { code: 'duplicate_name', detail: 'Another initiative form has this name.' }),
    )
    const wrapper = view({ id: 'f-ai' })
    await until(() => fieldRows().length === 2, 'the stored form')
    expect(initiativeFormsApi.get).toHaveBeenCalledWith('f-ai')
    expect(document.body.querySelector<HTMLInputElement>('#if-description-label')!.value).toBe('What should AI do?')
    expect(document.body.querySelector<HTMLInputElement>('#if-description-required')!.checked).toBe(true)
    expect(document.body.textContent).toContain('3 initiatives were submitted with this form')
    await until(
      () => fieldRows()[1]!.textContent!.includes('Groups restrict who sees or edits its section Triage.'),
      'why',
    )

    button('Save')!.click()
    await until(() => !!document.body.querySelector('[data-testid="fields-error"]'), 'the refusal')
    expect(document.body.querySelector('[data-testid="fields-error"]')!.textContent).toContain(
      'feedback: groups restrict who sees or edits its section Triage.',
    )
    button('Remove Triage feedback')!.click()
    await until(() => fieldRows().length === 1, 'removed')
    button('Save')!.click()
    await until(() => document.body.textContent!.includes('Another initiative form has this name.'), 'the name taken')
    expect(initiativeFormsApi.update.mock.calls[1]![1].fields).toEqual([
      { fieldId: 'problem', mode: 'require', presetValue: null },
    ])
    wrapper.unmount()
  })

  it('enables a disabled form with the rest, and duplicates it after saving the changes when asked (doc 23 §5)', async () => {
    const stored = {
      id: 'f-ai',
      name: 'AI use case proposal',
      intro: null,
      titleLabel: null,
      descriptionLabel: null,
      descriptionRequired: false,
      allowFiles: true,
      defaultStatusId: 's-submitted',
      fields: [{ fieldId: 'problem', mode: 'require', presetValue: null }],
      goesTo: [{ groupId: 'g-team', groupName: 'Innovation team', access: 'edit' }],
      availableTo: [],
      sortOrder: 20,
      isArchived: true,
      rev: 2,
      initiatives: 0,
    }
    initiativeFormsApi.get.mockResolvedValue(stored)
    initiativeFormsApi.update.mockResolvedValue({ ...stored, isArchived: false, rev: 3 })
    initiativeFormsApi.duplicate.mockResolvedValue({ ...stored, id: 'f-copy', name: 'Copy of AI use case proposal' })
    const wrapper = view({ id: 'f-ai' })
    await until(() => fieldRows().length === 1, 'the stored form')
    const enabled = document.body.querySelector<HTMLInputElement>('#if-enabled')!
    expect(enabled.checked).toBe(false)
    enabled.click()
    await until(() => enabled.checked, 'switched on')

    button('Duplicate')!.click()
    await until(() => !!button('Save and duplicate'), 'the question')
    button('Save and duplicate')!.click()
    await until(() => router.push.mock.calls.length === 1, 'the copy')
    expect(initiativeFormsApi.update.mock.calls[0]![1].enabled).toBe(true)
    expect(initiativeFormsApi.duplicate).toHaveBeenCalledWith('f-ai')
    expect(router.push).toHaveBeenCalledWith({ name: 'initiative-form', params: { id: 'f-copy' } })
    wrapper.unmount()
  })

  it('reads nothing offline and says so', async () => {
    status.connection = 'offline'
    const wrapper = view({ id: 'f-ai' })
    await until(() => !!document.body.querySelector('[data-testid="offline-hint"]'), 'the hint')
    expect(initiativeFormsApi.get).not.toHaveBeenCalled()
    expect(button('Save')!.disabled).toBe(true)
    wrapper.unmount()
  })
})
