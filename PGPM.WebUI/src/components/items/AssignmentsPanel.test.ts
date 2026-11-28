import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import AutoComplete from 'primevue/autocomplete'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDatabase } from '@/local/db'
import { setRepoContext } from '@/local/repo'
import type { Access } from '@/local/rows'
import { memoryDb, until } from '@/test/memoryDb'
import AssignmentsPanel from './AssignmentsPanel.vue'
import RoleInput, { type RoleOption } from './RoleInput.vue'

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }
const at = '2026-11-28T09:00:00Z'
const item = (access: Access) => ({
  ...synced,
  id: 'p1',
  type: 'project',
  number: 1,
  title: 'Invoice capture',
  ownerUserId: 'u-owner',
  statusId: null,
  tags: [],
  access,
  createdAt: at,
  updatedAt: at,
})

describe('the persons panel with roles that grant access (doc 15 §2.2, §5)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: 'u-ana', changed: null })
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    await db.synced('assignment_roles').bulkPut([
      { ...synced, id: 'r-po', name: 'Project owner', sortOrder: 10, isArchived: false, grants: 'report' },
      { ...synced, id: 'r-co', name: 'Co-manager', sortOrder: 20, isArchived: false, grants: 'manage' },
      { ...synced, id: 'r-sp', name: 'Sponsor', sortOrder: 30, isArchived: false },
      { ...synced, id: 'r-old', name: 'Old role', sortOrder: 40, isArchived: true, grants: 'read' },
    ])
    await db.synced('persons').bulkPut([
      { ...synced, id: 'anna', displayName: 'Anna Muster', isActive: true, userId: 'u-anna' },
      { ...synced, id: 'clara', displayName: 'Clara Roth', isActive: true, userId: null },
      { ...synced, id: 'ben', displayName: 'Ben Keller', isActive: true, userId: 'u-ben' },
      { ...synced, id: 'dora', displayName: 'Dora Frei', isActive: true, userId: 'u-dora' },
    ])
    const assignment = (
      id: string,
      personId: string,
      role: string | null,
      roleId: string | null,
      sortOrder: string,
    ) => ({
      ...synced,
      id,
      itemId: 'p1',
      milestoneId: null,
      personId,
      role,
      roleId,
      sortOrder,
    })
    await db
      .synced('assignments')
      .bulkPut([
        assignment('a1', 'anna', 'Project owner', 'r-po', 'a0'),
        assignment('a2', 'clara', 'Project owner', 'r-po', 'a1'),
        assignment('a3', 'ben', 'Sponsor', 'r-sp', 'a2'),
        assignment('a4', 'dora', 'Co-manager', 'r-co', 'a3'),
      ])
  })
  afterEach(async () => {
    for (const w of mounted.splice(0)) w.unmount()
    vi.unstubAllGlobals()
    setRepoContext({ userId: null })
    useDatabase(null)
    await db.delete()
  })

  async function show(access: Access) {
    await db.synced('items').put(item(access))
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(AssignmentsPanel, {
      props: { itemId: 'p1', canEdit: access !== 'read' && access !== 'report' },
      attachTo: document.body,
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, pinia],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { props: ['to'], template: '<a><slot /></a>' } },
      },
    })
    mounted.push(wrapper)
    await until(() => wrapper.findAll('li').length === 4, 'the persons')
    await until(() => wrapper.findAll('[data-testid="role-access"]').length === 3, 'the levels')
    return wrapper
  }

  const row = (wrapper: Awaited<ReturnType<typeof show>>, name: string) =>
    wrapper.findAll('li').find((li) => li.text().includes(name))!

  it('shows the level after a granting role, and for a person without an account when the access comes', async () => {
    const panel = await show('edit')
    expect(row(panel, 'Anna Muster').text()).toContain('Project owner→ report access')
    expect(row(panel, 'Anna Muster').text()).not.toContain('No account yet')
    expect(row(panel, 'Clara Roth').text()).toContain('No account yet: access at first sign-in')
    expect(row(panel, 'Ben Keller').find('[data-testid="role-access"]').exists()).toBe(false)
    expect(row(panel, 'Dora Frei').text()).toContain('→ manage access')
  })

  it('changes and removes only what the access allows: a manage role needs manage (decision #2)', async () => {
    const edit = await show('edit')
    const buttons = (name: string) =>
      row(edit, name)
        .findAll('button')
        .map((b) => b.attributes('aria-label'))
    expect(buttons('Anna Muster')).toEqual(['Edit role of Anna Muster', 'Remove Anna Muster'])
    expect(buttons('Dora Frei')).toEqual([])
    edit.unmount()
    mounted.pop()
    const manage = await show('manage')
    expect(row(manage, 'Dora Frei').findAll('button')).toHaveLength(2)
    manage.unmount()
    mounted.pop()
    const report = await show('report')
    expect(report.find('button').exists()).toBe(false)
  })

  it('removes a report role with edit, on the device', async () => {
    const panel = await show('edit')
    await row(panel, 'Anna Muster').find('[aria-label="Remove Anna Muster"]').trigger('click')
    await until(async () => (await db.outbox.count()) === 1, 'the removal')
    expect(await db.outbox.toArray()).toMatchObject([{ table: 'assignments', id: 'a1', op: 'delete' }])
  })
})

describe('the role picker (doc 15 §5)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    await db.synced('assignment_roles').bulkPut([
      { ...synced, id: 'r-po', name: 'Project owner', sortOrder: 10, isArchived: false, grants: 'report' },
      { ...synced, id: 'r-co', name: 'Co-manager', sortOrder: 20, isArchived: false, grants: 'manage' },
      { ...synced, id: 'r-sp', name: 'Sponsor', sortOrder: 30, isArchived: false },
      { ...synced, id: 'r-old', name: 'Old role', sortOrder: 40, isArchived: true },
    ])
  })
  afterEach(async () => {
    useDatabase(null)
    await db.delete()
  })

  async function picker(props: Record<string, unknown>) {
    const wrapper = mount(RoleInput, {
      props: { modelValue: null, roleId: null, ...props },
      global: { plugins: [[PrimeVue, { unstyled: true }]] },
    })
    await flushPromises()
    await until(() => {
      wrapper.findComponent(AutoComplete).vm.$emit('complete', { query: '' })
      return (wrapper.findComponent(AutoComplete).props('suggestions') as RoleOption[]).length > 0
    }, 'the roles')
    const search = async (query: string) => {
      wrapper.findComponent(AutoComplete).vm.$emit('complete', { query })
      await flushPromises()
      return (wrapper.findComponent(AutoComplete).props('suggestions') as RoleOption[]).map((o) => o.label)
    }
    return { wrapper, search }
  }

  it('offers the configured roles with their level, those the access allows, and the typed text as Other', async () => {
    const { search } = await picker({ access: 'edit' })
    expect(await search('')).toEqual(['Project owner · report access', 'Sponsor'])
    expect(await search('spo')).toEqual(['Sponsor', 'Other: spo'])
    expect(await search('Sponsor')).toEqual(['Sponsor'])
    const manage = await picker({ access: 'manage' })
    expect(await manage.search('')).toEqual(['Project owner · report access', 'Co-manager · manage access', 'Sponsor'])
  })

  it('shows no levels where roles grant nothing (a milestone), and sets the role and its id', async () => {
    const { wrapper, search } = await picker({ grants: false })
    expect(await search('')).toEqual(['Project owner', 'Co-manager', 'Sponsor'])
    const auto = wrapper.findComponent(AutoComplete)
    auto.vm.$emit('update:modelValue', { label: 'Project owner', name: 'Project owner', roleId: 'r-po' })
    expect(wrapper.emitted('update:modelValue')!.at(-1)).toEqual(['Project owner'])
    expect(wrapper.emitted('update:roleId')!.at(-1)).toEqual(['r-po'])
    // Typed text is free text – unless it is a configured role's name.
    auto.vm.$emit('update:modelValue', 'Advisor')
    expect(wrapper.emitted('update:roleId')!.at(-1)).toEqual([null])
    auto.vm.$emit('update:modelValue', 'sponsor')
    expect(wrapper.emitted('update:roleId')!.at(-1)).toEqual(['r-sp'])
    auto.vm.$emit('update:modelValue', { label: 'Other: Sponsor', name: 'Sponsor', roleId: null })
    expect(wrapper.emitted('update:roleId')!.at(-1)).toEqual([null])
    wrapper.unmount()
  })
})
