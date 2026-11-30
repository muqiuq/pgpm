import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'
import { useDatabase } from '@/local/db'
import { memoryDb, until } from '@/test/memoryDb'
import InitiativeFormsView from './InitiativeFormsView.vue'

const { syncNow, status, initiativeFormsApi, router } = vi.hoisted(() => ({
  syncNow: vi.fn(),
  status: { connection: 'live', syncing: false },
  initiativeFormsApi: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    archive: vi.fn(),
    unarchive: vi.fn(),
    duplicate: vi.fn(),
    order: vi.fn(),
    remove: vi.fn(),
  },
  router: { push: vi.fn(), replace: vi.fn() },
}))
vi.mock('@/local/boot', async () => {
  const { reactive: r } = await import('vue')
  return { engine: { syncNow: () => syncNow(), status: r(status) } }
})
vi.mock('@/api/config', () => ({ initiativeFormsApi }))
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
const form = (id: string, name: string, sortOrder: number, isArchived = false) => ({
  ...synced,
  id,
  name,
  intro: null,
  titleLabel: null,
  descriptionLabel: null,
  descriptionRequired: false,
  allowFiles: true,
  defaultStatusId: 's-submitted',
  sortOrder,
  isArchived,
})
const formField = (id: string, formId: string, fieldId: string, mode: string, sortOrder: number) => ({
  ...synced,
  id,
  formId,
  fieldId,
  mode,
  presetValue: mode === 'preset' ? 'initiative' : null,
  sortOrder,
})

const buttonIn = (root: ParentNode, text: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined
const dialog = () => document.body.querySelector('[role="dialog"]') as HTMLElement | null
function choose(item: HTMLElement) {
  ;(item.querySelector('a, div') as HTMLElement | null)?.click()
  item.click()
}

describe('Administration → Initiative forms (doc 20 §6.4)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    for (const fn of [syncNow, ...Object.values(initiativeFormsApi), ...Object.values(router)]) fn.mockReset()
    initiativeFormsApi.list.mockResolvedValue([
      { id: 'f-ai', initiatives: 3 },
      { id: 'f-general', initiatives: 0 },
      { id: 'f-old', initiatives: 1 },
    ])
    status.connection = 'live'
    await db
      .synced('initiative_forms')
      .bulkPut([
        form('f-ai', 'AI use case proposal', 20),
        form('f-general', 'General initiative', 10),
        form('f-old', 'Old form', 30, true),
      ])
    await db
      .synced('initiative_form_fields')
      .bulkPut([
        formField('ff1', 'f-ai', 'problem', 'require', 10),
        formField('ff2', 'f-ai', 'source', 'preset', 20),
        formField('ff3', 'f-ai', 'output', 'ask', 30),
      ])
    await db.synced('initiative_form_shares').bulkPut([
      { ...synced, id: 'fs1', formId: 'f-ai', groupId: 'g-team', access: 'edit' },
      { ...synced, id: 'fs2', formId: 'f-ai', groupId: 'g-board', access: 'read' },
      { ...synced, id: 'fs3', formId: 'f-general', groupId: 'g-members', access: 'edit' },
    ])
    await db.synced('initiative_form_groups').bulkPut([{ ...synced, id: 'fg1', formId: 'f-ai', groupId: 'g-staff' }])
    await db.synced('groups').bulkPut([
      { ...synced, id: 'g-team', name: 'Innovation team', description: null },
      { ...synced, id: 'g-board', name: 'Review board', description: null },
      { ...synced, id: 'g-members', name: 'Members', description: null },
      { ...synced, id: 'g-staff', name: 'Staff', description: null },
    ])
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  })
  afterEach(async () => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    useDatabase(null)
    await db.delete()
  })

  function view() {
    return mount(InitiativeFormsView, {
      attachTo: document.body,
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, createPinia()] as never[],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { template: '<a><slot /></a>' } },
      },
    })
  }
  const rows = (wrapper: ReturnType<typeof view>) => wrapper.findAll('[data-testid^="initiative-form-"]')
  async function menuItems(wrapper: ReturnType<typeof view>, name: string) {
    await wrapper.get(`[aria-label="More actions for ${name}"]`).trigger('click')
    await until(() => !!document.body.querySelector('[role="menuitem"]'), 'the menu')
    return [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  }

  it('lists the forms in order with what they ask, where they go, for whom, and their initiatives', async () => {
    const wrapper = view()
    await until(() => rows(wrapper).length === 3 && wrapper.text().includes('3 initiatives'), 'the forms')
    expect(rows(wrapper).map((r) => r.find('.name').text())).toEqual([
      'General initiative',
      'AI use case proposal',
      'Old form',
    ])
    const ai = wrapper.get('[data-testid="initiative-form-f-ai"]')
    expect(ai.get('[data-testid="form-summary"]').text()).toBe(
      '3 fields · 1 required · 1 preset · goes to Innovation team (edit), Review board (read) · for Staff',
    )
    expect(ai.get('[data-testid="initiative-count"]').text()).toBe('3 initiatives')
    const general = wrapper.get('[data-testid="initiative-form-f-general"]')
    expect(general.get('[data-testid="form-summary"]').text()).toBe(
      'Title and description only · goes to Members (edit) · for everyone who may submit',
    )
    expect(general.get('[data-testid="initiative-count"]').text()).toBe('No initiatives')

    // Disabled ones too, tagged, with the switch off (doc 23 §5).
    expect(wrapper.get('[data-testid="initiative-form-f-old"]').text()).toContain('Disabled')
    expect(wrapper.get<HTMLInputElement>('[aria-label="Enabled: Old form"]').element.checked).toBe(false)
    expect(wrapper.get<HTMLInputElement>('[aria-label="Enabled: General initiative"]').element.checked).toBe(true)

    // A click opens the editor; New form the empty one.
    await ai.get('button.pick').trigger('click')
    expect(router.push).toHaveBeenCalledWith({ name: 'initiative-form', params: { id: 'f-ai' } })
    buttonIn(wrapper.element, 'New form')!.click()
    expect(router.push).toHaveBeenLastCalledWith({ name: 'initiative-form-new' })
    wrapper.unmount()
  })

  it('moves a form down with every form’s order, disables one in use and deletes only an unused one', async () => {
    initiativeFormsApi.order.mockResolvedValue([])
    initiativeFormsApi.archive.mockResolvedValue({})
    const wrapper = view()
    await until(() => rows(wrapper).length === 3 && wrapper.text().includes('3 initiatives'), 'the forms')
    await wrapper.get('[aria-label="Move General initiative down"]').trigger('click')
    await until(() => initiativeFormsApi.order.mock.calls.length === 1, 'the order')
    expect(initiativeFormsApi.order).toHaveBeenCalledWith(['f-ai', 'f-general', 'f-old'])

    // In use: no delete; the switch disables it.
    const used = await menuItems(wrapper, 'AI use case proposal')
    expect(used.map((m) => m.textContent?.trim())).toEqual(['Duplicate'])
    await wrapper.get('[aria-label="Enabled: AI use case proposal"]').setValue(false)
    await until(() => initiativeFormsApi.archive.mock.calls.length === 1, 'disabled')
    expect(initiativeFormsApi.archive).toHaveBeenCalledWith('f-ai')
    expect(syncNow).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('deletes an unused form after asking, and offers to disable it when initiatives came meanwhile', async () => {
    initiativeFormsApi.remove.mockRejectedValueOnce(
      new ApiError(409, { code: 'initiative_form_in_use', detail: 'Initiatives were submitted with it.' }),
    )
    initiativeFormsApi.archive.mockResolvedValue({})
    const wrapper = view()
    await until(() => rows(wrapper).length === 3 && wrapper.text().includes('No initiatives'), 'the forms')
    const unused = await menuItems(wrapper, 'General initiative')
    expect(unused.map((m) => m.textContent?.trim())).toEqual(['Duplicate', 'Delete…'])
    choose(unused[1]!)
    await until(() => !!dialog()?.textContent?.includes('gone for good'), 'the question')
    expect(dialog()!.textContent).toContain('Delete General initiative?')
    ;(dialog()!.querySelector('[data-testid="confirm-delete"]') as HTMLButtonElement).click()
    await until(() => !!dialog()?.querySelector('[data-testid="form-in-use"]'), 'the refusal')
    buttonIn(dialog()!, 'Disable')!.click()
    await until(() => initiativeFormsApi.archive.mock.calls.length === 1 && !dialog(), 'disabled instead')
    expect(initiativeFormsApi.archive).toHaveBeenCalledWith('f-general')
    wrapper.unmount()
  })

  it('enables a form, and puts the switch back when the server refuses (doc 23 §5)', async () => {
    initiativeFormsApi.unarchive.mockRejectedValueOnce(
      new ApiError(409, { code: 'duplicate_name', detail: 'Another initiative form has this name.' }),
    )
    const wrapper = view()
    await until(() => rows(wrapper).length === 3, 'the forms')
    await wrapper.get('[aria-label="Enabled: Old form"]').setValue(true)
    await until(() => initiativeFormsApi.unarchive.mock.calls.length === 1, 'the call')
    await until(
      () => !wrapper.get<HTMLInputElement>('[aria-label="Enabled: Old form"]').element.checked,
      'the switch back off',
    )
    wrapper.unmount()
  })

  it('duplicates a form and opens the copy (doc 23 §5)', async () => {
    initiativeFormsApi.duplicate.mockResolvedValue({ id: 'f-copy', name: 'Copy of AI use case proposal' })
    const wrapper = view()
    await until(() => rows(wrapper).length === 3, 'the forms')
    choose((await menuItems(wrapper, 'AI use case proposal'))[0]!)
    await until(() => router.push.mock.calls.length === 1, 'the copy')
    expect(initiativeFormsApi.duplicate).toHaveBeenCalledWith('f-ai')
    expect(syncNow).toHaveBeenCalled()
    expect(router.push).toHaveBeenCalledWith({ name: 'initiative-form', params: { id: 'f-copy' } })
    wrapper.unmount()
  })

  it('changes nothing offline: the reason, the actions disabled', async () => {
    status.connection = 'offline'
    const wrapper = view()
    await until(() => rows(wrapper).length === 3, 'the forms')
    expect(wrapper.find('[data-testid="offline-hint"]').exists()).toBe(true)
    expect(buttonIn(wrapper.element, 'New form')!.disabled).toBe(true)
    expect(initiativeFormsApi.list).not.toHaveBeenCalled()
    expect((wrapper.get('[aria-label="Move General initiative down"]').element as HTMLButtonElement).disabled).toBe(
      true,
    )
    wrapper.unmount()
  })
})
