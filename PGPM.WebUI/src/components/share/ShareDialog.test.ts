import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { useDatabase } from '@/local/db'
import { setRepoContext } from '@/local/repo'
import type { UserSettingRow } from '@/local/rows'
import { memoryDb, until } from '@/test/memoryDb'
import { button, mountPage } from '@/test/mountPage'
import ShareDialog from './ShareDialog.vue'

const { api } = vi.hoisted(() => ({
  api: { setShares: vi.fn(), transferOwner: vi.fn(), reach: vi.fn(), setMapShares: vi.fn(), mapReach: vi.fn() },
}))
vi.mock('@/api/sync', () => ({ sharingApi: api }))
const { directory } = vi.hoisted(() => ({ directory: { search: vi.fn() } }))
vi.mock('@/api/persons', async (original) => ({
  ...(await original<typeof import('@/api/persons')>()),
  personsApi: directory,
}))
vi.mock('@/local/boot', async () => {
  const { reactive } = await import('vue')
  return {
    engine: {
      isLive: true,
      syncNow: vi.fn(),
      status: reactive({ connection: 'live', syncing: false, pending: 0, conflicts: 0 }),
    },
  }
})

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

describe('the Share dialog with many groups (docs/12 §3.2)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: 'u-ana', changed: null })
    for (const fn of Object.values(api)) fn.mockReset()
    directory.search.mockReset()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    await db.synced('groups').bulkPut(
      Array.from({ length: 300 }, (_, i) => ({
        ...synced,
        id: `g-${i}`,
        name: `Group ${String(i).padStart(3, '0')}`,
        description: null,
      })),
    )
    await db.synced('item_shares').put({ ...synced, id: 's-1', itemId: 'i-1', groupId: 'g-7', access: 'edit' })
  })
  afterEach(async () => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    setRepoContext({ userId: null })
    useDatabase(null)
    await db.delete()
  })

  /** The dialog on an item page: mounted closed, then opened (as the Share button does). */
  async function open(access: 'read' | 'manage' = 'manage') {
    const visible = ref(false)
    const Host = defineComponent({
      render: () =>
        h(ShareDialog, {
          itemId: 'i-1',
          title: 'Roadmap',
          ownerUserId: 'u-ana',
          access,
          visible: visible.value,
          'onUpdate:visible': (v: boolean) => (visible.value = v),
        }),
    })
    const wrapper = mountPage(Host, {}, { id: 'u-ana', groupIds: ['g-7'] })
    // The shares come from a live query: open once they are there, as a user would.
    await new Promise((r) => setTimeout(r, 50))
    visible.value = true
    await nextTick()
    return wrapper
  }

  const dialog = () => document.body.querySelector<HTMLElement>('[data-testid="share-dialog"]')

  it('lists only the groups with access, says how many people have it, and remembers an added group', async () => {
    api.reach.mockResolvedValue({ users: 143 })
    api.setShares.mockResolvedValue([])
    const wrapper = await open()
    await until(() => !!dialog()?.querySelector('li[data-group="g-7"]'), 'the shared group')
    expect(dialog()!.querySelectorAll('li[data-group]')).toHaveLength(1)
    await until(() => !!dialog()!.textContent?.includes('About 140 people have access now.'), 'the reach')
    expect(api.reach).toHaveBeenCalledWith('i-1')

    const add = dialog()!.querySelector<HTMLInputElement>('#share-dialog-add')!
    add.focus()
    add.value = '123'
    add.dispatchEvent(new Event('input'))
    const option = () => document.body.querySelector<HTMLElement>('li[role="option"][aria-label="Group 123"]')
    await until(() => !!option(), 'the group found')
    option()!.click()
    await until(() => dialog()!.querySelectorAll('li[data-group]').length === 2, 'the group added')
    button('Save')!.click()
    await until(() => api.setShares.mock.calls.length === 1, 'the save')
    expect(api.setShares.mock.calls[0]).toEqual([
      'i-1',
      [
        { groupId: 'g-7', access: 'edit' },
        { groupId: 'g-123', access: 'edit' },
      ],
    ])
    await until(async () => (await db.synced('user_settings').count()) === 1, 'share:recent')
    const [recent] = (await db.synced('user_settings').toArray()) as unknown as UserSettingRow[]
    expect(recent).toMatchObject({ key: 'share:recent', value: { groupIds: ['g-123'] } })
    wrapper.unmount()
  })

  it('offers Report for item shares (doc 15)', async () => {
    api.reach.mockResolvedValue({ users: 3 })
    const wrapper = await open()
    await until(() => !!dialog()?.querySelector('li[data-group="g-7"]'), 'the shared group')
    dialog()!.querySelector<HTMLElement>('li[data-group="g-7"] [role="combobox"]')?.click()
    await until(() => !!document.body.querySelector('li[role="option"][aria-label="Report"]'), 'the Report level')
    wrapper.unmount()
  })

  it('shows the sharing read-only below manage, without the count', async () => {
    const wrapper = await open('read')
    await until(() => !!dialog()?.querySelector('li[data-group="g-7"]'), 'the shared group')
    expect(dialog()!.querySelector('#share-dialog-add')).toBeNull()
    expect(button('Remove Group 007')).toBeUndefined()
    expect(api.reach).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('lists the access through roles from the device below manage, read-only, with the level (doc 15, docs/28 M10)', async () => {
    await db.synced('assignment_roles').bulkPut([
      { ...synced, id: 'r-po', name: 'Project owner', sortOrder: 10, isArchived: false, grants: 'report' },
      { ...synced, id: 'r-sp', name: 'Sponsor', sortOrder: 20, isArchived: false },
    ])
    await db.synced('persons').bulkPut([
      { ...synced, id: 'anna', displayName: 'Anna Muster', isActive: true, userId: 'u-anna' },
      { ...synced, id: 'clara', displayName: 'Clara Roth', isActive: true, userId: null },
      { ...synced, id: 'ben', displayName: 'Ben Keller', isActive: true, userId: 'u-ben' },
    ])
    const assignment = (id: string, personId: string, role: string, roleId: string) => ({
      ...synced,
      id,
      itemId: 'i-1',
      milestoneId: null,
      personId,
      role,
      roleId,
      sortOrder: `a${id}`,
    })
    await db
      .synced('assignments')
      .bulkPut([
        assignment('1', 'anna', 'Project owner', 'r-po'),
        assignment('2', 'clara', 'Project owner', 'r-po'),
        assignment('3', 'ben', 'Sponsor', 'r-sp'),
      ])
    const reader = await open('read')
    const roles = () => dialog()?.querySelector<HTMLElement>('[data-testid="access-through-roles"]')
    await until(() => roles()?.querySelectorAll('li').length === 2, 'the persons with access through roles')
    const lines = [...roles()!.querySelectorAll('li')].map((li) => [...li.children].map((c) => c.textContent!.trim()))
    expect(lines).toEqual([
      ['Anna Muster', 'Project owner', 'report'],
      ['Clara Roth', 'Project owner', 'report', 'No account yet: access at first sign-in'],
    ])
    expect(roles()!.querySelector('button, input')).toBeNull()
    reader.unmount()
    document.body.innerHTML = ''

    // A manager online sees them among People with access instead: not twice.
    api.reach.mockResolvedValue({ users: 3 })
    const manager = await open('manage')
    await until(() => !!dialog()?.querySelector('li[data-group="g-7"]'), 'the shared group')
    await new Promise((r) => setTimeout(r, 50))
    expect(roles()).toBeFalsy()
    manager.unmount()
  })

  it('transfers the owner to a user found by the server’s search, not on this device – no right needed (docs/18 §3.2, doc 22)', async () => {
    api.reach.mockResolvedValue({ users: 3 })
    api.transferOwner.mockResolvedValue(undefined)
    directory.search.mockResolvedValue([
      {
        ...synced,
        id: 'p-zoe',
        displayName: 'Zoe Faraway',
        email: 'zoe@example.org',
        userId: 'u-zoe',
        isActive: true,
      },
    ])
    const wrapper = await open()
    await until(() => !!dialog()?.querySelector('#share-owner'), 'the owner field')
    const owner = dialog()!.querySelector<HTMLInputElement>('#share-owner')!
    owner.focus()
    // One character: no search yet (the server's search wants two).
    owner.value = 'z'
    owner.dispatchEvent(new Event('input'))
    await new Promise((r) => setTimeout(r, 400))
    expect(directory.search).not.toHaveBeenCalled()
    owner.value = 'zoe'
    owner.dispatchEvent(new Event('input'))
    const option = () => document.body.querySelector<HTMLElement>('li[role="option"][aria-label="Zoe Faraway"]')
    await until(() => !!option(), 'the user found', 2000)
    expect(directory.search).toHaveBeenCalledWith('zoe', { users: true })
    option()!.click()
    await until(() => !button('Save')!.disabled, 'the change')
    button('Save')!.click()
    await until(() => api.transferOwner.mock.calls.length === 1, 'the transfer')
    expect(api.transferOwner).toHaveBeenCalledWith('i-1', 'u-zoe')
    wrapper.unmount()
  })
})
