import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeResponse } from '@/api/auth'
import { useDatabase } from '@/local/db'
import { setRepoContext } from '@/local/repo'
import type { Access, ItemRow, Stored } from '@/local/rows'
import { useSession } from '@/stores/session'
import { memoryDb, until } from '@/test/memoryDb'
import ItemOverview from './ItemOverview.vue'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {}, params: {}, fullPath: '/projects/p1' }),
  useRouter: () => ({ push, replace: vi.fn() }),
}))

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }
const at = '2026-11-20T10:00:00Z'
const item = (type: ItemRow['type'], access: Access, extra: Partial<ItemRow> = {}): Stored<ItemRow> =>
  ({
    ...synced,
    id: 'p1',
    type,
    number: 1,
    title: 'Invoice capture',
    description: null,
    color: null,
    imageFileId: null,
    ownerUserId: 'u-ben',
    statusId: null,
    statusChangedAt: at,
    tags: [],
    originItemId: null,
    convertedToItemId: null,
    pinned: false,
    statusLine: null,
    statusLineChangedAt: null,
    statusLineChangedBy: null,
    access,
    createdAt: at,
    createdBy: 'u-ben',
    updatedAt: at,
    updatedBy: 'u-ben',
    ...extra,
  }) as Stored<ItemRow>

/** *Report on this …* on the Overview (doc 20 §4.1): who sees it, how, and where it goes. */
describe('the Overview’s Report on (doc 20 §4.1)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(() => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: 'u-ana', changed: null })
    push.mockReset()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  })
  afterEach(async () => {
    for (const w of mounted.splice(0)) w.unmount()
    vi.unstubAllGlobals()
    setRepoContext({ userId: null })
    useDatabase(null)
    await db.delete()
  })

  async function show(row: Stored<ItemRow>) {
    await db.synced('items').put(row)
    const pinia = createPinia()
    setActivePinia(pinia)
    useSession().set({
      user: { id: 'u-ana', displayName: 'Ana', groupIds: [], isAdmin: false, rights: {}, personId: null },
      flags: { mustChangePassword: false, totpSetupRequired: false },
      session: { totpDue: false },
    } as unknown as MeResponse)
    const canEdit = row.access === 'edit' || row.access === 'manage'
    const wrapper = mount(ItemOverview, {
      props: { item: row, canEdit, shares: [] },
      attachTo: document.body,
      global: {
        plugins: [
          [PrimeVue, { unstyled: true }],
          ToastService,
          ConfirmationService,
          pinia,
          [VueQueryPlugin, { queryClient: new QueryClient() }],
        ],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { props: ['to'], template: '<a><slot /></a>' }, MarkdownView: true },
      },
    })
    mounted.push(wrapper)
    await until(async () => {
      await flushPromises()
      return wrapper.find('.overview').exists()
    }, 'the overview')
    return wrapper
  }

  const buttons = (wrapper: Awaited<ReturnType<typeof show>>) => wrapper.findAll('[data-testid="report-on"]')

  it('is the primary button with report access only; the status line box offers it while there is no line', async () => {
    const owner = await show(item('project', 'report'))
    expect(buttons(owner)).toHaveLength(1)
    const box = owner.find('[data-testid="status-line"]')
    expect(box.text()).toContain('No status line yet')
    expect(box.find('[data-testid="report-on"]').text()).toBe('Report on this project')
    await box.find('[data-testid="report-on"]').trigger('click')
    expect(push).toHaveBeenCalledWith({
      name: 'project-report-new',
      params: { id: 'p1' },
      query: { back: '/projects/p1' },
    })
    owner.unmount()
    mounted.splice(0)

    // With a line, the button sits beside the latest report.
    const withLine = await show(item('project', 'report', { statusLine: 'Pilot in two branches' }))
    const [beside] = buttons(withLine)
    expect(beside!.element.closest('.report-row')).not.toBeNull()
    expect(beside!.attributes('data-p')).not.toContain('text')
    expect(beside!.text()).toBe('Report on this project')
  })

  it('is a text button for editors, names the item type, and is not there for readers or on notes', async () => {
    const editor = await show(item('idea', 'edit'))
    const [button] = buttons(editor)
    expect(button!.text()).toBe('Report on this idea')
    expect(button!.attributes('data-p')).toContain('text')
    editor.unmount()
    mounted.splice(0)

    const lead = await show(item('lead', 'manage'))
    expect(buttons(lead).map((b) => b.text())).toEqual(['Report on this lead'])
    lead.unmount()
    mounted.splice(0)

    const reader = await show(item('project', 'read', { statusLine: 'On hold' }))
    expect(buttons(reader)).toHaveLength(0)
    reader.unmount()
    mounted.splice(0)

    const note = await show(item('note', 'manage'))
    expect(buttons(note)).toHaveLength(0)
  })
})

/** *Shared with* (doc 26, docs/28 M11): access the device can't explain by shares says where it comes from. */
describe('the Overview’s Shared with', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(() => {
    db = memoryDb()
    useDatabase(db)
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  })
  afterEach(async () => {
    vi.unstubAllGlobals()
    useDatabase(null)
    await db.delete()
  })

  async function shown(row: Stored<ItemRow>, rights: Record<string, string> = {}) {
    await db.synced('items').put(row)
    const pinia = createPinia()
    setActivePinia(pinia)
    useSession().set({
      user: { id: 'u-ana', displayName: 'Ana', groupIds: [], isAdmin: false, rights, personId: null },
      flags: { mustChangePassword: false, totpSetupRequired: false },
      session: { totpDue: false },
    } as unknown as MeResponse)
    const wrapper = mount(ItemOverview, {
      props: { item: row, canEdit: true, shares: [] },
      global: {
        plugins: [
          [PrimeVue, { unstyled: true }],
          ToastService,
          ConfirmationService,
          pinia,
          [VueQueryPlugin, { queryClient: new QueryClient() }],
        ],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { props: ['to'], template: '<a><slot /></a>' }, MarkdownView: true },
      },
    })
    await until(async () => {
      await flushPromises()
      return wrapper.find('.overview').exists()
    }, 'the overview')
    return wrapper
  }

  it('says no group shares without implying no access: a direct share, or Manage All', async () => {
    const direct = await shown(item('note', 'edit'))
    expect(direct.text()).toContain('No group shares')
    expect(direct.get('[data-testid="access-source"]').text()).toBe('You have edit access through a direct share.')
    direct.unmount()

    const managed = await shown(item('project', 'manage'), { Projects: 'ManageAll' })
    expect(managed.get('[data-testid="access-source"]').text()).toBe('You manage every project (Manage All).')
    managed.unmount()

    const owned = await shown(item('note', 'manage', { ownerUserId: 'u-ana' }))
    expect(owned.find('[data-testid="access-source"]').exists()).toBe(false)
    owned.unmount()
  })
})
