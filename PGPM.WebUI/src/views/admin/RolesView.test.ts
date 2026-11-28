import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'
import { useDatabase } from '@/local/db'
import { memoryDb, until } from '@/test/memoryDb'
import RolesView from './RolesView.vue'

const { syncNow, status, rolesApi } = vi.hoisted(() => ({
  syncNow: vi.fn(),
  status: { connection: 'live', syncing: false },
  rolesApi: { create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}))
vi.mock('@/local/boot', async () => {
  const { reactive: r } = await import('vue')
  return { engine: { syncNow: () => syncNow(), status: r(status) } }
})
vi.mock('@/api/config', () => ({ rolesApi }))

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

describe('Administration → Assignment roles (docs/03 §17)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    for (const fn of [syncNow, ...Object.values(rolesApi)]) fn.mockReset()
    await db.synced('assignment_roles').bulkPut([
      { ...synced, id: 'r2', name: 'Sponsor', description: null, sortOrder: 20, isArchived: false },
      {
        ...synced,
        id: 'r1',
        name: 'Review board',
        description: 'Decides at the gates',
        sortOrder: 10,
        isArchived: false,
      },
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

  it('lists the roles in order; a taken name shows under the field, then the role is created', async () => {
    const wrapper = mount(RolesView, {
      attachTo: document.body,
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, createPinia()] as never[],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { template: '<a><slot /></a>' } },
      },
    })
    await until(() => wrapper.findAll('[data-testid^="role-"]').length === 2, 'the roles')
    expect(wrapper.findAll('[data-testid^="role-"] .strong').map((n) => n.text())).toEqual(['Review board', 'Sponsor'])

    rolesApi.create
      .mockRejectedValueOnce(new ApiError(409, { code: 'duplicate_name', errors: { name: ['This name is taken.'] } }))
      .mockResolvedValueOnce({})
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'New role')!
      .trigger('click')
    const dialog = () => document.body.querySelector('[role="dialog"]') as HTMLElement
    await until(() => !!dialog(), 'the dialog')
    const name = dialog().querySelector<HTMLInputElement>('#rl-name')!
    name.value = 'sponsor'
    name.dispatchEvent(new Event('input'))
    const submit = () => [...dialog().querySelectorAll('button')].find((b) => b.textContent?.includes('Create role'))!
    submit().click()
    await until(() => dialog().textContent!.includes('This name is taken.'), 'the server’s message')
    name.value = 'Data owner'
    name.dispatchEvent(new Event('input'))
    submit().click()
    await until(() => rolesApi.create.mock.calls.length === 2, 'the second call')
    expect(rolesApi.create.mock.calls[1]![0]).toEqual({
      name: 'Data owner',
      description: null,
      sortOrder: 30,
      grants: 'none',
      receivesRequests: false,
    })
    await until(() => syncNow.mock.calls.length === 1, 'the sync')
    wrapper.unmount()
  })

  it('shows and changes what a role grants (doc 15 §2.2)', async () => {
    await db
      .synced('assignment_roles')
      .put({ ...synced, id: 'r3', name: 'Project owner', sortOrder: 30, isArchived: false, grants: 'report' })
    const wrapper = mount(RolesView, {
      attachTo: document.body,
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, createPinia()] as never[],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { template: '<a><slot /></a>' } },
      },
    })
    await until(() => wrapper.findAll('[data-testid^="role-"]').length === 3, 'the roles')
    // Rows synced before grants existed grant nothing.
    expect(wrapper.findAll('[data-testid="grants-access"]').map((n) => n.text())).toEqual([
      'No access',
      'No access',
      'Report access',
    ])
    rolesApi.update.mockResolvedValueOnce({})
    await wrapper.find('[aria-label="Edit Project owner"]').trigger('click')
    const dialog = () => document.body.querySelector('[role="dialog"]') as HTMLElement
    await until(() => !!dialog(), 'the dialog')
    expect(dialog().textContent).toContain('Grants access')
    // The select shows the level; PrimeVue's unstyled Select opens on click of its trigger.
    expect(dialog().querySelector('#rl-grants')?.textContent ?? dialog().textContent).toContain('Report')
    const submit = [...dialog().querySelectorAll('button')].find((b) => b.textContent?.includes('Save'))!
    submit.click()
    await until(() => rolesApi.update.mock.calls.length === 1, 'the update')
    expect(rolesApi.update.mock.calls[0]).toEqual([
      'r3',
      { name: 'Project owner', description: null, sortOrder: 30, grants: 'report', receivesRequests: false },
    ])
    wrapper.unmount()
  })

  it('shows and changes whether a role receives requests (doc 17 §3)', async () => {
    await db.synced('assignment_roles').put({
      ...synced,
      id: 'r3',
      name: 'Project owner',
      sortOrder: 30,
      isArchived: false,
      grants: 'report',
      receivesRequests: true,
    })
    const wrapper = mount(RolesView, {
      attachTo: document.body,
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, createPinia()] as never[],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { template: '<a><slot /></a>' } },
      },
    })
    await until(() => wrapper.findAll('[data-testid^="role-"]').length === 3, 'the roles')
    expect(wrapper.findAll('[data-testid="receives-requests"]').map((n) => n.text())).toEqual(['Receives requests'])
    rolesApi.update.mockResolvedValueOnce({})
    await wrapper.find('[aria-label="Edit Project owner"]').trigger('click')
    const dialog = () => document.body.querySelector('[role="dialog"]') as HTMLElement
    await until(() => !!dialog(), 'the dialog')
    const box = dialog().querySelector<HTMLInputElement>('#rl-requests')!
    expect(box.checked).toBe(true)
    box.click()
    const submit = [...dialog().querySelectorAll('button')].find((b) => b.textContent?.includes('Save'))!
    submit.click()
    await until(() => rolesApi.update.mock.calls.length === 1, 'the update')
    expect(rolesApi.update.mock.calls[0]![1]).toMatchObject({ grants: 'report', receivesRequests: false })
    wrapper.unmount()
  })
})
