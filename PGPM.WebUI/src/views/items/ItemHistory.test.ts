import { flushPromises } from '@vue/test-utils'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HistoryOperation, HistoryOverview } from '@/api/sync'
import { useDatabase } from '@/local/db'
import { memoryDb, until } from '@/test/memoryDb'
import { button, mountPage } from '@/test/mountPage'
import ItemHistory from './ItemHistory.vue'

const { list, overview, replace, query } = vi.hoisted(() => ({
  list: vi.fn(),
  overview: vi.fn(),
  replace: vi.fn(),
  query: {} as Record<string, string>,
}))
vi.mock('@/api/sync', async (original) => ({
  ...(await original<typeof import('@/api/sync')>()),
  historyApi: { list, overview },
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query, params: {}, fullPath: '/projects/p1/history' }),
  useRouter: () => ({ push: vi.fn(), replace }),
}))

const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const create: HistoryOperation = {
  id: '0193a000-0000-7000-8000-000000000001',
  at: '2026-11-26T15:10:00Z',
  clientChangedAt: '2026-11-26T15:10:00Z',
  user: { id: '0193a000-0000-7000-8000-0000000000aa', name: 'Anna Muster' },
  source: 'ui',
  kind: 'create',
  headline: 'Created project P-0042 from template AI use case',
  summary: '5 sections · 7 milestones and gates · shared with Innovation team (edit)',
  entries: [
    {
      entity: 'items',
      entityId: '0193a000-0000-7000-8000-0000000000b1',
      action: 'create',
      subject: null,
      changes: [{ field: 'title', label: 'Title', type: 'text', old: null, new: 'Invoice capture' }],
    },
  ],
  refs: {},
}
const status: HistoryOperation = {
  ...create,
  id: '0193a000-0000-7000-8000-000000000002',
  at: '2026-11-28T09:05:00Z',
  clientChangedAt: '2026-11-28T08:40:00Z',
  user: { id: '0193a000-0000-7000-8000-0000000000bb', name: 'Ben Keller' },
  kind: 'change',
  headline: 'Status: Preparing test → Prototype / PoC (after 12 days)',
  summary: null,
  entries: [
    {
      entity: 'items',
      entityId: '0193a000-0000-7000-8000-0000000000b1',
      action: 'update',
      subject: null,
      changes: [
        {
          field: 'statusId',
          label: 'Status',
          type: 'status',
          old: '0193a000-0000-7000-8000-0000000000c1',
          new: '0193a000-0000-7000-8000-0000000000c2',
          afterDays: 12,
        },
      ],
    },
  ],
  refs: {
    '0193a000-0000-7000-8000-0000000000c1': { kind: 'status', name: 'Preparing test', archived: false, deleted: false },
    '0193a000-0000-7000-8000-0000000000c2': {
      kind: 'status',
      name: 'Prototype / PoC',
      archived: false,
      deleted: false,
    },
  },
}
const history: HistoryOverview = {
  start: '2026-11-14T10:00:00Z',
  users: [
    { id: '0193a000-0000-7000-8000-0000000000aa', name: 'Anna Muster' },
    { id: '0193a000-0000-7000-8000-0000000000bb', name: 'Ben Keller' },
  ],
  timeline: [{ at: status.at, kind: 'status', label: 'Prototype / PoC', operation: status.id }],
}

describe('the History tab (docs/11 §5)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(() => {
    db = memoryDb()
    useDatabase(db)
    for (const fn of [list, overview, replace]) fn.mockReset()
    for (const key of Object.keys(query)) delete query[key]
    list.mockImplementation(async (q: { page?: number }) => ({
      items: q.page && q.page > 1 ? [create] : [status, create],
      page: q.page ?? 1,
      pageSize: 25,
      totalCount: 2,
    }))
    overview.mockResolvedValue(history)
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: false,
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  })
  afterEach(async () => {
    for (const w of mounted.splice(0)) w.unmount()
    vi.unstubAllGlobals()
    useDatabase(null)
    await db.delete()
  })

  function open() {
    const wrapper = mountPage(ItemHistory, { itemId: 'p1', type: 'project' })
    mounted.push(wrapper)
    return wrapper
  }

  it('shows the operations by day with their time, who and the lines in words – no id on the page', async () => {
    const wrapper = open()
    await until(() => wrapper.text().includes('Created project P-0042'), 'the history')
    const text = wrapper.text()
    expect(text).toContain('Prototype / PoC')
    expect(text).toContain('Status')
    expect(text).toContain('Preparing test → Prototype / PoC')
    expect(text).toContain('(after 12 days)')
    expect(text).toMatch(/made offline at .+, synced at .+/)
    expect(text).toContain('5 sections · 7 milestones and gates')
    expect(text).toContain('Ben Keller')
    expect(wrapper.findAll('h3').length).toBe(2)
    expect(text).not.toContain('Invoice capture')
    button('Show details')!.click()
    await until(() => wrapper.text().includes('Invoice capture'), 'the details')
    expect(wrapper.text()).not.toMatch(uuid)
    expect(wrapper.find('[data-testid="history-timeline"]').exists()).toBe(true)
  })

  it('takes its filters from the URL and puts them back there, the filtering is the server’s', async () => {
    query.what = 'status'
    query.user = '0193a000-0000-7000-8000-0000000000bb'
    const wrapper = open()
    await until(() => list.mock.calls.length > 0, 'the first page')
    expect(list.mock.calls[0]![0]).toMatchObject({
      itemId: 'p1',
      what: 'status',
      userId: '0193a000-0000-7000-8000-0000000000bb',
      page: 1,
    })
    const [whatSelect] = wrapper.findAllComponents(Select)
    whatSelect!.vm.$emit('update:modelValue', 'fields')
    const fromInput = wrapper.findAllComponents(InputText).find((c) => c.attributes('aria-label') === 'From')!
    fromInput.vm.$emit('update:modelValue', '2026-11-20')
    await flushPromises()
    await until(() => list.mock.calls.some((c) => c[0].what === 'fields' && c[0].from), 'the filtered page')
    const call = list.mock.calls.find((c) => c[0].what === 'fields' && c[0].from)![0]
    expect(call.from).toBe(new Date(2026, 10, 20).toISOString())
    await until(() => replace.mock.calls.some((c) => c[0].query.what === 'fields'), 'the deep link')
    expect(replace.mock.calls.at(-1)![0].query).toMatchObject({ what: 'fields', from: '2026-11-20' })
  })

  it('jumps from the timeline to the operation, on its page', async () => {
    list.mockImplementation(async (q: { page?: number; operation?: string }) =>
      q.operation
        ? { items: [status], page: 2, pageSize: 25, totalCount: 30 }
        : { items: q.page === 2 ? [status] : [create], page: q.page ?? 1, pageSize: 25, totalCount: 30 },
    )
    const wrapper = open()
    await until(() => wrapper.find('[data-testid="history-timeline"] [role="button"]').exists(), 'the timeline')
    expect(wrapper.text()).not.toContain('Prototype / PoC (')
    await wrapper.find('[data-testid="history-timeline"] [role="button"]').trigger('click')
    await until(() => list.mock.calls.some((c) => c[0].operation === status.id), 'the page of the operation')
    await until(() => wrapper.text().includes('Preparing test → Prototype / PoC'), 'the operation')
    expect(wrapper.find('.operation.selected').exists()).toBe(true)
  })

  it('opens at the operation a Recent changes line links to (doc 31, ?operation=)', async () => {
    list.mockImplementation(async (q: { page?: number; operation?: string }) =>
      q.operation
        ? { items: [status], page: 2, pageSize: 25, totalCount: 30 }
        : { items: q.page === 2 ? [status] : [create], page: q.page ?? 1, pageSize: 25, totalCount: 30 },
    )
    query.operation = status.id
    const wrapper = open()
    await until(() => list.mock.calls.some((c) => c[0].operation === status.id), 'the page of the operation')
    await until(() => wrapper.text().includes('Preparing test → Prototype / PoC'), 'the operation')
    expect(wrapper.find('.operation.selected').exists()).toBe(true)
  })
})
