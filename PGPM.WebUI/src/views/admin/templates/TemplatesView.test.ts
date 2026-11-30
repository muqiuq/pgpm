import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'
import { useDatabase } from '@/local/db'
import { memoryDb, until } from '@/test/memoryDb'
import TemplatesView from './TemplatesView.vue'

const { syncNow, status, templatesApi, router } = vi.hoisted(() => ({
  syncNow: vi.fn(),
  status: { connection: 'live', syncing: false },
  templatesApi: { archive: vi.fn(), unarchive: vi.fn(), duplicate: vi.fn(), order: vi.fn() },
  router: { push: vi.fn(), replace: vi.fn() },
}))
vi.mock('@/local/boot', async () => {
  const { reactive: r } = await import('vue')
  return { engine: { syncNow: () => syncNow(), status: r(status) } }
})
vi.mock('@/api/config', () => ({ templatesApi }))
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
const template = (id: string, name: string, sortOrder: number, isArchived = false) => ({
  ...synced,
  id,
  name,
  description: null,
  color: '#8b5cf6',
  icon: null,
  defaultStatusId: null,
  defaultShares: [],
  sortOrder,
  isArchived,
})

function choose(item: HTMLElement) {
  ;(item.querySelector('a, div') as HTMLElement | null)?.click()
  item.click()
}

describe('Administration → Project Templates (docs/01 §10.2, doc 23 §4)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    for (const fn of [syncNow, ...Object.values(templatesApi), ...Object.values(router)]) fn.mockReset()
    status.connection = 'live'
    await db
      .synced('project_templates')
      .bulkPut([
        template('t-ai', 'AI use case', 10),
        template('t-general', 'General project', 20),
        template('t-old', 'Old template', 30, true),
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
    return mount(TemplatesView, {
      attachTo: document.body,
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, createPinia()] as never[],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { template: '<a><slot /></a>' } },
      },
    })
  }
  const rows = (wrapper: ReturnType<typeof view>) => wrapper.findAll('[data-testid^="template-"]')
  const enabled = (wrapper: ReturnType<typeof view>, name: string) =>
    wrapper.get<HTMLInputElement>(`[aria-label="Enabled: ${name}"]`)

  it('lists every template, a disabled one tagged and switched off', async () => {
    const wrapper = view()
    await until(() => rows(wrapper).length === 3, 'the templates')
    expect(rows(wrapper).map((r) => r.find('.name').text())).toEqual(['AI use case', 'General project', 'Old template'])
    expect(wrapper.get('[data-testid="template-t-old"]').text()).toContain('Disabled')
    expect(wrapper.get('[data-testid="template-t-ai"]').text()).not.toContain('Disabled')
    expect(enabled(wrapper, 'Old template').element.checked).toBe(false)
    expect(enabled(wrapper, 'AI use case').element.checked).toBe(true)
    wrapper.unmount()
  })

  it('switches a template off and on through the endpoints, and back when it isn’t saved', async () => {
    templatesApi.archive.mockResolvedValue({})
    templatesApi.unarchive.mockRejectedValueOnce(new ApiError(500, { detail: 'Down.' }))
    const wrapper = view()
    await until(() => rows(wrapper).length === 3, 'the templates')
    await enabled(wrapper, 'AI use case').setValue(false)
    await until(() => templatesApi.archive.mock.calls.length === 1, 'disabled')
    expect(templatesApi.archive).toHaveBeenCalledWith('t-ai')
    expect(syncNow).toHaveBeenCalled()

    await enabled(wrapper, 'Old template').setValue(true)
    await until(() => templatesApi.unarchive.mock.calls.length === 1, 'the call')
    await until(() => !enabled(wrapper, 'Old template').element.checked, 'the switch back off')
    wrapper.unmount()
  })

  it('duplicates a template and opens the copy', async () => {
    templatesApi.duplicate.mockResolvedValue({ id: 't-copy', name: 'Copy of AI use case' })
    const wrapper = view()
    await until(() => rows(wrapper).length === 3, 'the templates')
    await wrapper.get('[aria-label="More actions for AI use case"]').trigger('click')
    await until(() => !!document.body.querySelector('[role="menuitem"]'), 'the menu')
    const items = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    expect(items.map((m) => m.textContent?.trim())).toEqual(['Duplicate'])
    choose(items[0]!)
    await until(() => router.push.mock.calls.length === 1, 'the copy')
    expect(templatesApi.duplicate).toHaveBeenCalledWith('t-ai')
    expect(syncNow).toHaveBeenCalled()
    expect(router.push).toHaveBeenCalledWith({ name: 'template', params: { id: 't-copy' } })
    wrapper.unmount()
  })

  it('changes nothing offline', async () => {
    status.connection = 'offline'
    const wrapper = view()
    await until(() => rows(wrapper).length === 3, 'the templates')
    expect(wrapper.find('[data-testid="offline-hint"]').exists()).toBe(true)
    expect(enabled(wrapper, 'AI use case').element.disabled).toBe(true)
    wrapper.unmount()
  })
})
