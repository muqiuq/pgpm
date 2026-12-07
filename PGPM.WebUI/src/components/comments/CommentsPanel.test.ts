import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import ToastService from 'primevue/toastservice'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeResponse } from '@/api/auth'
import { useDatabase } from '@/local/db'
import { setRepoContext } from '@/local/repo'
import type { Access, CommentRow, ItemRow, Stored } from '@/local/rows'
import { useSession } from '@/stores/session'
import { memoryDb, until } from '@/test/memoryDb'
import CommentsPanel from './CommentsPanel.vue'

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }
const item = (access: Access): Stored<ItemRow> =>
  ({
    ...synced,
    id: 'p1',
    type: 'project',
    number: 1,
    title: 'Invoice capture',
    access,
    createdAt: '2026-11-20T10:00:00Z',
  }) as Stored<ItemRow>
const comment = (id: string, at: string, extra: Partial<CommentRow> = {}): Stored<CommentRow> =>
  ({
    ...synced,
    id,
    itemId: 'p1',
    body: `Comment ${id}`,
    level: 1,
    editedAt: null,
    createdAt: at,
    createdBy: 'u-ben',
    ...extra,
  }) as Stored<CommentRow>

/** The Overview's comments (doc 32 §4.1): the three newest, the composer by access, the level picker by clearance. */
describe('the comments panel (doc 32 §4.1)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(() => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: 'u-ana', changed: null })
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

  async function show(access: Access, clearance: number) {
    const pinia = createPinia()
    setActivePinia(pinia)
    useSession().set({
      user: { id: 'u-ana', displayName: 'Ana', groupIds: [], isAdmin: false, rights: {}, personId: null, clearance },
      flags: { mustChangePassword: false, totpSetupRequired: false },
      session: { totpDue: false },
    } as unknown as MeResponse)
    const wrapper = mount(CommentsPanel, {
      props: { item: item(access) },
      attachTo: document.body,
      global: {
        plugins: [
          [PrimeVue, { unstyled: true }],
          ToastService,
          ConfirmationService,
          pinia,
          [VueQueryPlugin, { queryClient: new QueryClient() }],
        ],
        stubs: {
          RouterLink: { props: ['to'], template: '<a><slot /></a>' },
          MarkdownView: { props: ['source'], template: '<p>{{ source }}</p>' },
        },
      },
    })
    mounted.push(wrapper)
    await flushPromises()
    return wrapper
  }

  it('shows the three newest of what the device holds, and how many there are', async () => {
    await db
      .synced('comments')
      .bulkPut([
        comment('c1', '2026-12-01T10:00:00Z'),
        comment('c2', '2026-12-02T10:00:00Z'),
        comment('c3', '2026-12-03T10:00:00Z'),
        comment('c4', '2026-12-04T10:00:00Z'),
        comment('gone', '2026-12-05T10:00:00Z', { deleted: true }),
      ])
    const panel = await show('read', 1)
    await until(async () => {
      await flushPromises()
      return panel.text().includes('Comments (4)')
    }, 'the count').catch((e) => {
      throw new Error(`${e}: ${panel.html()}`)
    })
    expect(panel.findAll('[data-comment]').map((c) => c.attributes('data-comment'))).toEqual(['c4', 'c3', 'c2'])
    expect(panel.find('[data-testid="comment-composer"]').exists()).toBe(false)
  })

  it('posts at the highest level the user is cleared for, offering the lower ones; none to choose at Normal', async () => {
    const cleared = await show('report', 3)
    expect(cleared.find('[data-testid="comment-level"]').exists()).toBe(true)
    await cleared.find('textarea').setValue('The board said yes.')
    await cleared.find('[data-testid="comment-post"]').trigger('click')
    await until(async () => {
      await flushPromises()
      return (await db.synced('comments').count()) > 0
    }, 'the comment')
    const rows = (await db.synced('comments').toArray()) as unknown as CommentRow[]
    expect(rows[0]).toMatchObject({ itemId: 'p1', body: 'The board said yes.', level: 3 })
    expect((await db.outbox.toArray()).map((e) => [e.table, e.op])).toEqual([['comments', 'insert']])
    cleared.unmount()
    mounted.splice(0)

    const normal = await show('report', 1)
    expect(normal.find('[data-testid="comment-level"]').exists()).toBe(false)
  })
})
