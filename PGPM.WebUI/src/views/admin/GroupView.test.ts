import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { until } from '@/test/memoryDb'
import { button, mountPage } from '@/test/mountPage'
import GroupView from './GroupView.vue'

const { adminApi, push } = vi.hoisted(() => ({
  adminApi: {
    groups: { get: vi.fn(), items: vi.fn(), remove: vi.fn(), update: vi.fn() },
    users: { list: vi.fn() },
  },
  push: vi.fn(),
}))
vi.mock('@/api/admin', async (original) => ({ ...(await original<typeof import('@/api/admin')>()), adminApi }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push, replace: vi.fn() }), useRoute: () => ({ query: {} }) }))

const page = <T>(items: T[]) => ({ items, page: 1, pageSize: 25, totalCount: items.length })
const project = (n: number, title: string, access: string) => ({
  itemId: `p${n}`,
  type: 'project',
  key: `P-${String(n).padStart(4, '0')}`,
  title,
  status: 'Running',
  access,
  updatedAt: '2026-11-30T10:00:00Z',
})

describe('a group’s page: what it is shared with (doc 24 §7)', () => {
  beforeEach(() => {
    for (const fn of [...Object.values(adminApi.groups), adminApi.users.list, push]) fn.mockReset()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    adminApi.groups.get.mockResolvedValue({
      id: 'g1',
      name: 'Innovation team',
      description: null,
      entraAppRole: null,
      preselectForNewItems: false,
      rights: {},
      members: 4,
      clearance: 1,
      shared: { project: 2, idea: 3 },
    })
    adminApi.users.list.mockResolvedValue(page([]))
    adminApi.groups.items.mockImplementation(async (_id: string, query: { type?: string }) =>
      query.type === 'project'
        ? page([project(12, 'Invoice capture', 'edit'), project(14, 'Chat bot', 'read')])
        : page([]),
    )
  })
  afterEach(() => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })

  const rows = () => [...document.body.querySelectorAll<HTMLElement>('[data-testid^="share-p"]')]

  it('lists the projects first, each linking to it with the group’s access; another type, its own', async () => {
    const wrapper = mountPage(GroupView, { id: 'g1' }, { isAdmin: true })
    await until(() => rows().length === 2, 'the projects')
    expect(adminApi.groups.items).toHaveBeenCalledWith('g1', expect.objectContaining({ type: 'project', sort: 'key' }))
    expect(rows()[0]!.textContent).toContain('P-0012 Invoice capture')
    expect(rows()[0]!.textContent).toContain('Running')
    expect(rows()[0]!.textContent).toContain('Edit')
    expect(rows()[1]!.textContent).toContain('Read')
    const link = rows()[0]!.querySelector('a')!
    expect(JSON.parse(link.getAttribute('data-to')!)).toMatchObject({ name: 'project', params: { id: 'p12' } })
    expect(document.body.querySelector('[data-testid="share-type"]')!.textContent).toContain('Projects (2)')

    // Leads: none, it says so.
    const select = wrapper
      .findAllComponents({ name: 'Select' })
      .find((c) => c.attributes('data-testid') === 'share-type')!
    select.vm.$emit('update:modelValue', 'lead')
    await until(() => adminApi.groups.items.mock.calls.some((c) => c[1].type === 'lead'), 'the leads')
    await until(() => document.body.textContent!.includes('Not shared with any lead.'), 'the empty text')
    wrapper.unmount()
  })

  it('says in the delete dialog what it is shared with', async () => {
    const wrapper = mountPage(GroupView, { id: 'g1' }, { isAdmin: true })
    await until(() => rows().length === 2, 'the page')
    button('More group actions')!.click()
    await until(() => !!document.body.querySelector('[role="menuitem"]'), 'the menu')
    const entry = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) =>
      m.textContent?.includes('Delete group'),
    )!
    ;(entry.querySelector('a, div') as HTMLElement | null)?.click()
    entry.click()
    await until(() => !!document.body.querySelector('[role="alertdialog"], [role="dialog"]'), 'the question')
    expect(document.body.textContent).toContain(
      'Its 4 members lose what it gave them. It is shared with 2 projects and 3 ideas; those shares end.',
    )
    wrapper.unmount()
  })
})
