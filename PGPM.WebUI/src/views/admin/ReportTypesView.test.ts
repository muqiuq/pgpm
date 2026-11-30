import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'
import { useDatabase } from '@/local/db'
import { memoryDb, until } from '@/test/memoryDb'
import ReportTypesView from './ReportTypesView.vue'

const { syncNow, status, reportTypesApi } = vi.hoisted(() => ({
  syncNow: vi.fn(),
  status: { connection: 'live', syncing: false },
  reportTypesApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    archive: vi.fn(),
    unarchive: vi.fn(),
    order: vi.fn(),
    remove: vi.fn(),
  },
}))
vi.mock('@/local/boot', async () => {
  const { reactive: r } = await import('vue')
  return { engine: { syncNow: () => syncNow(), status: r(status) } }
})
vi.mock('@/api/config', () => ({ reportTypesApi }))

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
const base = { description: null, icon: null, needsAttention: false, bodyTemplate: null, isArchived: false }
const rows = [
  {
    ...synced,
    ...base,
    id: 't2',
    name: 'Delay',
    description: 'A milestone or deliverable is late.',
    icon: 'pi-clock',
    color: '#dc2626',
    appliesTo: ['project'],
    needsAttention: true,
    sortOrder: 20,
  },
  {
    ...synced,
    ...base,
    id: 't1',
    name: 'Progress update',
    icon: 'pi-chart-line',
    color: '#0284c7',
    appliesTo: ['idea', 'lead', 'project'],
    sortOrder: 10,
  },
  {
    ...synced,
    ...base,
    id: 't3',
    name: 'Old type',
    color: '#64748b',
    appliesTo: ['lead'],
    sortOrder: 30,
    isArchived: true,
  },
]
/** What the server says: the types with how many reports each has. */
const listed = [
  { id: 't1', reports: 12 },
  { id: 't2', reports: 0 },
  { id: 't3', reports: 1 },
]

describe('Administration → Report types (doc 16 §2.3)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    for (const fn of [syncNow, ...Object.values(reportTypesApi)]) fn.mockReset()
    reportTypesApi.list.mockResolvedValue(listed)
    status.connection = 'live'
    await db.synced('report_types').bulkPut(rows)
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

  function view() {
    return mount(ReportTypesView, {
      attachTo: document.body,
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, createPinia()] as never[],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { template: '<a><slot /></a>' } },
      },
    })
  }
  const row = (wrapper: ReturnType<typeof view>, id: string) => wrapper.get(`[data-testid="report-type-${id}"]`)
  const dialog = () => document.body.querySelector('[role="dialog"]') as HTMLElement | null
  const buttonIn = (root: HTMLElement, label: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
  function type(selector: string, value: string) {
    const input = dialog()!.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!
    input.value = value
    input.dispatchEvent(new Event('input'))
  }
  async function menuItems(wrapper: ReturnType<typeof view>, name: string) {
    await wrapper.get(`[aria-label="More actions for ${name}"]`).trigger('click')
    await until(() => !!document.body.querySelector('[role="menuitem"]'), 'the menu')
    return [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  }
  function choose(item: HTMLElement) {
    ;(item.querySelector('a, div') as HTMLElement | null)?.click()
    item.click()
  }

  it('lists the types in order: icon in its colour, applies to, needs attention, archived, the reports', async () => {
    const wrapper = view()
    await until(() => wrapper.findAll('[data-testid^="report-type-"]').length === 3, 'the types')
    expect(wrapper.findAll('[data-testid^="report-type-"] .strong').map((n) => n.text())).toEqual([
      'Progress update',
      'Delay',
      'Old type',
    ])
    await until(() => row(wrapper, 't1').text().includes('12 reports'), 'the counts')
    const delay = row(wrapper, 't2')
    expect(delay.find('i.pi-clock').attributes('style')).toContain('color: rgb(220, 38, 38)')
    expect(delay.text()).toContain('A milestone or deliverable is late.')
    expect(delay.get('[data-testid="applies-to"]').text()).toBe('Projects')
    expect(delay.text()).toContain('Needs attention')
    expect(delay.get('[data-testid="report-count"]').text()).toBe('No reports')
    expect(row(wrapper, 't1').get('[data-testid="applies-to"]').text()).toBe('Ideas, Leads, Projects')
    expect(row(wrapper, 't1').text()).not.toContain('Needs attention')
    expect(row(wrapper, 't3').text()).toContain('Archived')
    expect(row(wrapper, 't3').get('[data-testid="report-count"]').text()).toBe('1 report')
    wrapper.unmount()
  })

  it('validates a new type, shows a taken name under the field, then creates it', async () => {
    reportTypesApi.create
      .mockRejectedValueOnce(
        new ApiError(409, { code: 'duplicate_name', detail: 'Another report type has this name.' }),
      )
      .mockResolvedValueOnce({})
    const wrapper = view()
    await until(() => wrapper.findAll('[data-testid^="report-type-"]').length === 3, 'the types')
    await until(() => reportTypesApi.list.mock.calls.length === 1, 'the counts')
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'New type')!
      .trigger('click')
    await until(() => !!dialog(), 'the dialog')
    const submit = () => buttonIn(dialog()!, 'Create type')!

    // No name, no item type, a wrong icon and colour: said before the server is asked.
    for (const t of ['idea', 'lead', 'project']) dialog()!.querySelector<HTMLInputElement>(`#rt-applies-${t}`)!.click()
    type('#rt-icon', 'pi pi-Not an icon')
    type('#rt-color', '#12345')
    submit().click()
    await until(() => dialog()!.textContent!.includes('A name is needed.'), 'the validation')
    expect(dialog()!.textContent).toContain('Ideas, leads or projects – at least one.')
    expect(dialog()!.textContent).toContain('A PrimeIcons name such as pi-clock.')
    expect(dialog()!.textContent).toContain('A colour #rrggbb.')
    expect(reportTypesApi.create).not.toHaveBeenCalled()

    type('#rt-name', 'delay')
    type('#rt-icon', 'flag')
    type('#rt-color', '#D97706')
    dialog()!.querySelector<HTMLInputElement>('#rt-applies-project')!.click()
    submit().click()
    await until(() => dialog()!.textContent!.includes('Another report type has this name.'), 'the server’s message')

    type('#rt-name', '  Decision needed ')
    type('#rt-description', 'A decision is needed from above.')
    dialog()!.querySelector<HTMLInputElement>('#rt-applies-idea')!.click()
    dialog()!.querySelector<HTMLInputElement>('#rt-attention')!.click()
    type('#rt-template', '## Question\n\n## Options\n')
    submit().click()
    await until(() => reportTypesApi.create.mock.calls.length === 2, 'the second call')
    expect(reportTypesApi.create.mock.calls[1]![0]).toEqual({
      name: 'Decision needed',
      description: 'A decision is needed from above.',
      icon: 'pi-flag',
      color: '#d97706',
      appliesTo: ['idea', 'project'],
      needsAttention: true,
      bodyTemplate: '## Question\n\n## Options\n',
      forMilestones: false,
    })
    await until(() => syncNow.mock.calls.length === 1, 'the sync')
    await until(() => reportTypesApi.list.mock.calls.length === 2, 'the counts again')
    await until(() => !dialog(), 'the dialog closed')
    wrapper.unmount()
  })

  it('suggests one type for milestone reports, for projects, and says which it takes it from (doc 20 §4.3)', async () => {
    await db.synced('report_types').put({ ...rows[0]!, forMilestones: true })
    reportTypesApi.update.mockResolvedValueOnce({})
    const wrapper = view()
    await until(() => wrapper.findAll('[data-testid^="report-type-"]').length === 3, 'the types')
    await until(() => row(wrapper, 't2').text().includes('For milestone reports'), 'the flag')
    expect(row(wrapper, 't1').text()).not.toContain('For milestone reports')
    await wrapper.get('[aria-label="Edit Progress update"]').trigger('click')
    await until(() => !!dialog(), 'the dialog')
    expect(dialog()!.querySelector<HTMLInputElement>('#rt-milestones')!.checked).toBe(false)
    dialog()!.querySelector<HTMLInputElement>('#rt-milestones')!.click()
    await until(() => dialog()!.textContent!.includes('Delay is suggested now; this type takes it over.'), 'the hint')
    // Not without projects: milestones are theirs.
    dialog()!.querySelector<HTMLInputElement>('#rt-applies-project')!.click()
    buttonIn(dialog()!, 'Save')!.click()
    await until(() => dialog()!.textContent!.includes('Only a type for projects'), 'the validation')
    expect(reportTypesApi.update).not.toHaveBeenCalled()
    dialog()!.querySelector<HTMLInputElement>('#rt-applies-project')!.click()
    buttonIn(dialog()!, 'Save')!.click()
    await until(() => reportTypesApi.update.mock.calls.length === 1, 'the save')
    expect(reportTypesApi.update.mock.calls[0]![0]).toBe('t1')
    expect(reportTypesApi.update.mock.calls[0]![1]).toMatchObject({
      forMilestones: true,
      appliesTo: ['idea', 'lead', 'project'],
    })
    wrapper.unmount()
  })

  it('offers delete only for types without reports; the server’s refusal says to archive it', async () => {
    reportTypesApi.remove.mockRejectedValueOnce(
      new ApiError(409, { code: 'report_type_in_use', detail: 'Delay has reports: archive it instead.' }),
    )
    reportTypesApi.archive.mockResolvedValueOnce({})
    const wrapper = view()
    await until(() => wrapper.findAll('[data-testid^="report-type-"]').length === 3, 'the types')
    await until(() => row(wrapper, 't1').text().includes('12 reports'), 'the counts')

    const used = await menuItems(wrapper, 'Progress update')
    expect(used.map((m) => m.textContent?.trim())).toEqual(['Archive', 'Duplicate…'])
    await wrapper.get('[aria-label="More actions for Progress update"]').trigger('click')
    await until(() => !document.body.querySelector('[role="menuitem"]'), 'the menu closed')

    const unused = await menuItems(wrapper, 'Delay')
    expect(unused.map((m) => m.textContent?.trim())).toEqual(['Archive', 'Duplicate…', 'Delete…'])
    choose(unused.find((m) => m.textContent?.includes('Delete'))!)
    await until(() => !!dialog()?.textContent?.includes('Delete Delay?'), 'the confirmation')
    buttonIn(dialog()!, 'Delete')!.click()
    await until(() => !!dialog()!.querySelector('[data-testid="type-in-use"]'), 'the refusal')
    expect(reportTypesApi.remove).toHaveBeenCalledWith('t2')
    expect(dialog()!.textContent).toContain('Delay has reports, so it can only be archived')
    buttonIn(dialog()!, 'Archive')!.click()
    await until(() => reportTypesApi.archive.mock.calls.length === 1, 'the archive')
    expect(reportTypesApi.archive).toHaveBeenCalledWith('t2')
    await until(() => !dialog(), 'the dialog closed')
    wrapper.unmount()
  })

  it('duplicates a type: *Copy of …* with everything but the milestone suggestion (doc 23 §8)', async () => {
    await db.synced('report_types').put({ ...rows[0]!, forMilestones: true, bodyTemplate: '## Why\n' })
    reportTypesApi.create.mockResolvedValueOnce({})
    const wrapper = view()
    await until(() => wrapper.findAll('[data-testid^="report-type-"]').length === 3, 'the types')
    await until(() => row(wrapper, 't2').text().includes('For milestone reports'), 'the flag')
    choose((await menuItems(wrapper, 'Delay')).find((m) => m.textContent?.trim() === 'Duplicate…')!)
    await until(() => !!dialog()?.textContent?.includes('Duplicate report type Delay'), 'the dialog')
    expect(dialog()!.querySelector<HTMLInputElement>('#rt-name')!.value).toBe('Copy of Delay')
    buttonIn(dialog()!, 'Create type')!.click()
    await until(() => reportTypesApi.create.mock.calls.length === 1, 'the call')
    expect(reportTypesApi.create.mock.calls[0]![0]).toEqual({
      name: 'Copy of Delay',
      description: 'A milestone or deliverable is late.',
      icon: 'pi-clock',
      color: '#dc2626',
      appliesTo: ['project'],
      needsAttention: true,
      bodyTemplate: '## Why\n',
      forMilestones: false,
    })
    wrapper.unmount()
  })

  it('moves a type and sends the order of every type', async () => {
    reportTypesApi.order.mockResolvedValueOnce([])
    const wrapper = view()
    await until(() => wrapper.findAll('[data-testid^="report-type-"]').length === 3, 'the types')
    expect(wrapper.get('[aria-label="Move Progress update up"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[aria-label="Move Old type down"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[aria-label="Move Delay down"]').trigger('click')
    await until(() => reportTypesApi.order.mock.calls.length === 1, 'the order')
    expect(reportTypesApi.order.mock.calls[0]![0]).toEqual(['t1', 't3', 't2'])
    await until(() => syncNow.mock.calls.length === 1, 'the sync')
    wrapper.unmount()
  })

  it('is read-only offline: no counts, the actions disabled, and says why', async () => {
    status.connection = 'offline'
    const wrapper = view()
    await until(() => wrapper.findAll('[data-testid^="report-type-"]').length === 3, 'the types')
    expect(wrapper.get('[data-testid="offline-hint"]').text()).toContain('Available online only')
    expect(
      wrapper
        .findAll('button')
        .find((b) => b.text() === 'New type')!
        .attributes('disabled'),
    ).toBeDefined()
    expect(wrapper.get('[aria-label="Move Delay up"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[aria-label="Edit Delay"]').attributes('disabled')).toBeDefined()
    expect(reportTypesApi.list).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
