import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HistoryEntry } from '@/api/sync'
import type { ConflictEntry } from '@/local/conflicts'
import { useDatabase, type PgpmDb } from '@/local/db'
import { fields, seedConfig } from '@/test/configFixture'
import { memoryDb, until } from '@/test/memoryDb'
import ItemHistory from '@/views/items/ItemHistory.vue'
import ConflictResolver from './ConflictResolver.vue'

const { list } = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/api/sync', async (original) => ({
  ...(await original<typeof import('@/api/sync')>()),
  historyApi: { list },
}))
vi.mock('@/local/boot', async () => {
  const { reactive } = await import('vue')
  return { conflicts: {}, engine: { syncNow: vi.fn(), status: reactive({ connection: 'live', syncing: false }) } }
})
vi.mock('@/composables/useActions', () => ({ useActions: () => ({ run: vi.fn(), busy: false, notify: {} }) }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

const ITEM = '01970000-0000-7000-8000-0000000000c1'
const VALUE = '01970000-0000-7000-8000-0000000000c2'
const statement = fields.find((f) => f.key === 'feas_data_access')!

describe('a comment’s name in the History and the conflict dialog (docs/08 §2.3)', () => {
  let db: PgpmDb
  const mounted: { unmount(): void }[] = []

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    setActivePinia(createPinia())
    await seedConfig(db)
    await db.synced('field_values').put({
      id: VALUE,
      itemId: ITEM,
      fieldId: statement.id,
      value: 4,
      comment: 'Second take',
      seq: 2,
      rev: 2,
      deleted: false,
      deleteBatchId: null,
      createdAt: '2026-11-28T09:00:00Z',
      createdBy: null,
      updatedAt: '2026-11-28T09:00:00Z',
      updatedBy: null,
      _local: { serverRev: 2, pending: false },
    } as never)
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  })
  afterEach(async () => {
    for (const w of mounted.splice(0)) w.unmount()
    await new Promise((resolve) => setTimeout(resolve, 5))
    vi.unstubAllGlobals()
    useDatabase(null)
    await db.delete()
  })

  const plugins = () => [
    [PrimeVue, { unstyled: true }],
    ToastService,
    [VueQueryPlugin, { queryClient: new QueryClient() }],
  ]

  it('History: a line of its own, named after the field, the texts quoted', async () => {
    const entry: HistoryEntry = {
      id: 7,
      at: '2026-11-28T10:00:00Z',
      userId: null,
      userName: 'Ana',
      source: 'ui',
      entity: 'field_values',
      entityId: VALUE,
      action: 'update',
      changes: [{ field: 'comment', old: 'First take', new: 'Second take' }],
      clientChangedAt: null,
    }
    list.mockResolvedValue({ items: [entry], page: 1, pageSize: 25, totalCount: 1 })
    const w = mount(ItemHistory, {
      props: { itemId: ITEM, type: 'idea' },
      global: { plugins: plugins() as never[], directives: { tooltip: Tooltip } },
    })
    mounted.push(w)
    await until(() => w.text().includes('Statement 1 comment'), 'the line')
    expect(w.find('.change').text()).toBe('Statement 1 comment: “First take” → “Second take”')
  })

  it('conflict dialog: the comment as "<field> – comment", apart from the value', async () => {
    const conflict: ConflictEntry = {
      id: 'c1',
      table: 'field_values',
      rowId: VALUE,
      mapId: null,
      kind: 'field',
      fields: { comment: { mine: 'B’s take', old: 'Second take', theirs: 'A’s take', by: 'Ana', at: null } },
      baseRev: 3,
      createdAt: '2026-11-28T10:00:00Z',
      title: 'Invoice bot · Statement 1',
      op: 'patch',
    }
    const w = mount(ConflictResolver, {
      props: { conflicts: [conflict] },
      global: { plugins: plugins() as never[], directives: { tooltip: Tooltip } },
    })
    mounted.push(w)
    await until(() => w.text().includes('Statement 1 – comment'), 'the label')
    expect(w.get('tbody th').text()).toBe('Statement 1 – comment')
  })
})
