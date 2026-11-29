import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeResponse } from '@/api/auth'
import { useDatabase } from '@/local/db'
import { setRepoContext } from '@/local/repo'
import type { ItemType } from '@/local/rows'
import { useSession } from '@/stores/session'
import { memoryDb, until } from '@/test/memoryDb'
import { createRequested } from './createRequest'
import ItemsView from './ItemsView.vue'

const { route, replace } = vi.hoisted(() => ({
  route: { query: {} as Record<string, string>, fullPath: '/notes' },
  replace: vi.fn(),
}))
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ push: vi.fn(), replace }) }))

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }
const at = '2026-11-20T10:00:00Z'
const note = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  ...synced,
  id,
  type: 'note',
  number: Number(id.slice(1)),
  title,
  description: null,
  ownerUserId: 'u-ana',
  statusId: null,
  pinned: false,
  access: 'manage',
  createdAt: at,
  updatedAt: at,
  ...extra,
})

describe('the item list page (docs/01 §4.3)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []
  const warnings: string[] = []

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: 'u-ana', changed: null })
    route.query = {}
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    vi.spyOn(console, 'warn').mockImplementation((...args) => void warnings.push(args.join(' ')))
    await db
      .synced('items')
      .bulkPut([
        note('n1', 'Lessons from the pilot'),
        note('n2', 'Shopping list', { pinned: true, updatedAt: '2026-11-01T00:00:00Z' }),
        { ...note('p3', 'Pilot project'), type: 'project', number: 3, statusId: 's' },
      ])
    await db
      .synced('item_links')
      .put({ ...synced, id: 'l1', fromItemId: 'n1', toItemId: 'p3', relation: 'learning_of' })
    await db.synced('saved_views').put({
      ...synced,
      id: 'v-learnings',
      ownerUserId: 'u-boss',
      itemType: 'note',
      name: 'Learnings',
      isShared: true,
      sortOrder: 10,
      definition: {
        search: '',
        filters: { hasLink: { relation: 'learning_of', direction: 'outgoing', targetTypes: ['project', 'idea'] } },
        sort: ['-updated_at'],
        columns: ['key', 'title', 'links', 'owner', 'updated_at'],
      },
    })
  })
  afterEach(async () => {
    for (const w of mounted.splice(0)) w.unmount()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    setRepoContext({ userId: null })
    useDatabase(null)
    await db.delete()
  })

  function open(rights: Record<string, string> = { Notes: 'Create' }, type: ItemType = 'note') {
    const pinia = createPinia()
    setActivePinia(pinia)
    useSession().set({
      user: {
        id: 'u-ana',
        displayName: 'Ana',
        groupIds: [],
        isAdmin: false,
        rights,
        personId: null,
      },
      flags: { mustChangePassword: false, totpSetupRequired: false },
      session: { totpDue: false },
    } as unknown as MeResponse)
    const wrapper = mount(ItemsView, {
      props: { type },
      attachTo: document.body,
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, ConfirmationService, pinia],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { props: ['to'], template: '<a><slot /></a>' } },
      },
    })
    mounted.push(wrapper)
    return wrapper
  }

  const rows = () => [...document.body.querySelectorAll('tbody tr')].map((r) => r.textContent ?? '')
  const headers = () => [...document.body.querySelectorAll('thead th')].map((h) => h.textContent?.trim())

  it('lists the notes of the device, pinned first, with New note and the default columns', async () => {
    const wrapper = open()
    await until(() => rows().length === 2, 'the notes')
    expect(rows()[0]).toContain('Shopping list')
    expect(rows()[1]).toContain('Lessons from the pilot')
    expect(wrapper.text()).toContain('New note')
    // The selection column first: the notes may be changed (doc 20 §5.2).
    await until(() => headers().length === 5, 'the selection column')
    // The sorted column carries its position in the multi-column sort ("Modified1").
    expect(headers()).toEqual(['', 'Key', 'Title', 'Owner', 'Modified1'])
    expect(warnings.filter((w) => w.includes('[Vue warn]'))).toEqual([])
  })

  it('has no selection column and no bulk actions when one may change none of the items (doc 20 §5.2)', async () => {
    await db.synced('items').bulkPut([
      note('n1', 'Lessons from the pilot', { access: 'read' }),
      note('n2', 'Shopping list', { access: 'report' }),
      // An item one may edit, but deleted: it isn't listed.
      note('n4', 'Gone', { access: 'edit', deleted: true }),
    ])
    open({})
    await until(() => rows().length === 2, 'the notes')
    await new Promise((r) => setTimeout(r, 50))
    expect(headers()).toEqual(['Key', 'Title', 'Owner', 'Modified1'])
    expect(document.body.querySelector('[data-testid="bulk-actions"]')).toBeNull()
    expect(document.body.querySelector('input[type="checkbox"]')).toBeNull()
  })

  it('says nothing of the kind is shared with a user who has none and may create none (doc 20 §5.1)', async () => {
    await db.synced('items').bulkDelete(['n1', 'n2'])
    const reader = open({})
    await until(() => reader.text().includes('Nothing of this kind is shared with you.'), 'the empty list')
    reader.unmount()
    // Who may create one keeps the list's own empty state.
    const creator = open()
    await until(() => creator.text().includes('No notes.'), 'the creator’s empty list')
    expect(creator.text()).not.toContain('Nothing of this kind')
  })

  it('opens its create dialog when a link asked for it (`?new=1`, the installed app’s New note)', async () => {
    createRequested.value = 'note'
    open()
    await until(() => !!document.body.querySelector('[role="dialog"]'), 'the dialog')
    expect(document.body.querySelector('[role="dialog"]')!.textContent).toContain('New note')
    expect(createRequested.value).toBeNull()
  })

  it('opens a linked saved view: the seeded Learnings shows the notes that are a learning of a project', async () => {
    route.query = { view: 'v-learnings' }
    open()
    await until(() => rows().length === 1 && rows()[0]!.includes('Lessons from the pilot'), 'the learnings')
    expect(rows()[0]).toContain('is learning of')
    const headers = [...document.body.querySelectorAll('thead th')].map((h) => h.textContent?.trim())
    expect(headers).toContain('Links')
    expect(document.body.querySelector('[data-testid="saved-views"]')!.textContent).toContain('Learnings')
  })

  it('lists initiatives with their form and who submitted them, Submit an initiative, filtered Submitted by me and Open', async () => {
    const status = (id: string, name: string, category: string) => ({
      ...synced,
      id,
      itemType: 'initiative',
      name,
      color: '#64748b',
      icon: null,
      category,
      sortOrder: 10,
      isDefault: false,
      maxDays: null,
      isArchived: false,
    })
    await db.synced('statuses').bulkPut([status('s-sub', 'Submitted', 'open'), status('s-dec', 'Declined', 'closed')])
    await db
      .synced('initiative_forms')
      .put({ ...synced, id: 'form-ai', name: 'AI use case proposal', isArchived: false })
    const initiative = (id: string, title: string, extra: Record<string, unknown>) => ({
      ...note(id, title),
      type: 'initiative',
      initiativeFormId: 'form-ai',
      ...extra,
    })
    await db
      .synced('items')
      .bulkPut([
        initiative('i4', 'Invoice recognition', { statusId: 's-sub' }),
        initiative('i5', 'Meeting minutes', { statusId: 's-dec' }),
        initiative('i6', 'Translation bot', { statusId: 's-sub', ownerUserId: 'u-ben' }),
      ])
    const wrapper = open({ Initiatives: 'Create' }, 'initiative')
    await until(() => rows().length === 3, 'the initiatives')
    expect(wrapper.text()).not.toContain('New initiative')
    // Its New is Submit an initiative (doc 20 §6.3): a form is available to the user.
    await until(() => wrapper.text().includes('Submit an initiative'), 'the button')
    const headers = [...document.body.querySelectorAll('thead th')].map((h) => h.textContent?.trim())
    expect(headers).toEqual([
      '',
      'Key',
      'Title',
      'Status',
      'Form',
      'Submitted by',
      'Submitted on',
      'Days in status',
      'Converted to',
    ])
    expect(rows()[0]).toContain('AI use case proposal')
    expect(rows().join(' ')).toContain('IN-4')
    const toggle = (label: string) =>
      [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!
    toggle('Open').click()
    await until(() => rows().length === 2, 'the open ones')
    expect(rows().join(' ')).not.toContain('Meeting minutes')
    toggle('Submitted by me').click()
    await until(() => rows().length === 1, 'mine, open')
    expect(rows()[0]).toContain('Invoice recognition')
    expect(replace).toHaveBeenLastCalledWith(expect.objectContaining({ query: expect.objectContaining({ open: '1' }) }))
  })
})
