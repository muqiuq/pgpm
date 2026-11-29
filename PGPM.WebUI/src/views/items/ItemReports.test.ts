import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDatabase } from '@/local/db'
import { newDraftKey } from '@/local/reports'
import { setRepoContext } from '@/local/repo'
import type { ItemRow } from '@/local/rows'
import { memoryDb, until } from '@/test/memoryDb'
import { mountPage } from '@/test/mountPage'
import ItemReports from './ItemReports.vue'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {}, params: {}, fullPath: '/' }),
  useRouter: () => ({ push, replace: vi.fn() }),
}))

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }
const at = '2026-11-20T10:00:00Z'
const project = {
  ...synced,
  id: 'p1',
  type: 'project',
  number: 42,
  title: 'Invoice capture',
  access: 'report',
  statusLine: null,
} as unknown as ItemRow
const type = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  ...synced,
  id,
  name,
  description: null,
  icon: 'pi-clock',
  color: '#d97706',
  appliesTo: ['idea', 'lead', 'project'],
  needsAttention: false,
  bodyTemplate: null,
  sortOrder: 10,
  isArchived: false,
  ...extra,
})
const report = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  ...synced,
  id,
  itemId: 'p1',
  typeId: 'progress',
  title,
  summary: `${title}, in short.`,
  body: null,
  occurredOn: '2026-11-20',
  level: 1,
  statusLine: null,
  createdAt: at,
  createdBy: 'u-ben',
  updatedAt: at,
  updatedBy: 'u-ben',
  reviewState: 'pending',
  ...extra,
})

describe('the Reports tab (doc 16 §2.1)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(async () => {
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
    // The review's note grows with its text.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    await db.synced('items').put(project as never)
    await db
      .synced('report_types')
      .bulkPut([
        type('progress', 'Progress update'),
        type('delay', 'Delay', { needsAttention: true, appliesTo: ['project'] }),
      ] as never[])
    await db.synced('persons').bulkPut([
      { ...synced, id: 'ps-ben', displayName: 'Ben Keller', userId: 'u-ben' },
      { ...synced, id: 'ps-ana', displayName: 'Ana Muster', userId: 'u-ana' },
    ] as never[])
    await db.synced('status_reports').bulkPut([
      report('r-old', 'Data access approved', { occurredOn: '2026-11-12' }),
      report('r-delay', 'Vendor contract signed two weeks late', {
        typeId: 'delay',
        occurredOn: '2026-11-27',
        level: 2,
        createdBy: 'u-ana',
        createdAt: new Date().toISOString(),
        body: '## Why\n\nThe vendor.',
      }),
      report('r-gone', 'Deleted', { deleted: true }),
    ] as never[])
    await db.synced('files').put({
      ...synced,
      id: 'f1',
      itemId: 'p1',
      mapId: null,
      reportId: 'r-delay',
      purpose: 'attachment',
      fileName: 'minutes.pdf',
      contentType: 'application/pdf',
      sizeBytes: 10,
      sha256: 'a'.repeat(64),
      status: 'available',
      createdAt: at,
      createdBy: 'u-ana',
    } as never)
  })
  afterEach(async () => {
    for (const m of mounted.splice(0)) m.unmount()
    setRepoContext({ userId: null })
    useDatabase(null)
    vi.unstubAllGlobals()
    await db.delete()
  })

  async function view(props: Record<string, unknown> = {}, item: ItemRow = project) {
    const wrapper = mountPage(ItemReports, { item, ...props }, { id: 'u-ana' })
    mounted.push(wrapper)
    await until(async () => {
      await flushPromises()
      return wrapper.findAll('[data-testid^="report-r-"]').length > 0
    }, 'the reports')
    return wrapper
  }

  it('lists the reports newest first, with type, date, author, level, attachments and attention', async () => {
    const wrapper = await view()
    await until(async () => {
      await flushPromises()
      return wrapper.find('[data-testid="report-r-delay"]').classes().includes('attention')
    }, 'the types')
    const cards = wrapper.findAll('[data-testid^="report-r-"]')
    expect(cards.map((c) => c.attributes('data-testid'))).toEqual(['report-r-delay', 'report-r-old'])
    const delay = cards[0]!
    expect(delay.classes()).toContain('attention')
    expect(delay.text()).toContain('Delay')
    expect(delay.text()).toContain('(needs attention)')
    expect(delay.text()).toContain('Ana Muster')
    expect(delay.text()).toContain('Confidential')
    expect(delay.find('[aria-label="1 attachment"]').exists()).toBe(true)
    expect(cards[1]!.text()).toContain('Ben Keller')
    expect(cards[1]!.text()).not.toContain('Confidential')
  })

  it('filters by type and by needs attention', async () => {
    const wrapper = await view()
    await wrapper.find('#reports-attention').setValue(true)
    await flushPromises()
    expect(wrapper.findAll('[data-testid^="report-r-"]').map((c) => c.attributes('data-testid'))).toEqual([
      'report-r-delay',
    ])
  })

  it('opens a deep-linked report with its long description and attachments; the author may edit and delete', async () => {
    const wrapper = await view({ reportId: 'r-delay' })
    await until(async () => {
      await flushPromises()
      return wrapper.find('[data-testid="report-r-delay"] [data-testid="attachments"]').exists()
    }, 'the opened report')
    const card = wrapper.find('[data-testid="report-r-delay"]')
    expect(card.text()).toContain('minutes.pdf')
    expect(card.find('button[aria-expanded="true"]').exists()).toBe(true)
    const buttons = card.findAll('button').map((b) => b.text())
    expect(buttons).toContain('Edit')
    expect(buttons).toContain('Delete')
    await card
      .findAll('button')
      .find((b) => b.text() === 'Edit')!
      .trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'project-report-edit', params: { id: 'p1', rid: 'r-delay' } })
  })

  it('offers New report from report access, not to a reader; another author’s report is not theirs to change', async () => {
    const wrapper = await view()
    const add = wrapper.findAll('button').find((b) => b.text() === 'New report')
    expect(add).toBeDefined()
    await add!.trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'project-report-new', params: { id: 'p1' }, query: {} })
    await wrapper.find('[data-testid="report-r-old"] button[aria-expanded]').trigger('click')
    await flushPromises()
    const old = wrapper.find('[data-testid="report-r-old"]')
    expect(old.findAll('button').map((b) => b.text())).not.toContain('Edit')
    wrapper.unmount()
    const reader = await view({}, { ...project, access: 'read' } as ItemRow)
    expect(reader.findAll('button').map((b) => b.text())).not.toContain('New report')
  })

  it('lists the drafts on this device, a refused one with the server’s answer', async () => {
    const draft = {
      id: 'r-new',
      itemId: 'p1',
      form: { title: 'Blocked by IT' },
      files: [],
      refused: 'You need report access.',
    }
    await db.drafts.put({ key: newDraftKey('p1', 'r-new'), revision: null, text: JSON.stringify(draft), savedAt: at })
    const wrapper = await view()
    await until(async () => {
      await flushPromises()
      return wrapper.find('[data-testid="report-draft-r-new"]').exists()
    }, 'the draft')
    const line = wrapper.find('[data-testid="report-draft-r-new"]')
    expect(line.text()).toContain('Blocked by IT')
    expect(line.text()).toContain('Not submitted: You need report access.')
    await line
      .findAll('button')
      .find((b) => b.text() === 'Continue')!
      .trigger('click')
    expect(push).toHaveBeenCalledWith({ name: 'project-report-new', params: { id: 'p1' }, query: { draft: 'r-new' } })
  })

  it('shows the reports to review first, then the reviewed ones; an editor reviews one with a note (doc 21 §4.3)', async () => {
    await db.synced('status_reports').put(
      report('r-done', 'Sprint 3 done', {
        occurredOn: '2026-11-28',
        reviewState: 'reviewed',
        reviewedBy: 'u-ana',
        reviewedAt: '2026-11-28T09:00:00Z',
        reviewNote: 'Thanks.',
      }) as never,
    )
    const editor = { ...project, access: 'edit' } as ItemRow
    const wrapper = await view({}, editor)
    const ids = (group: string) =>
      wrapper
        .find(`[data-testid="reports-${group}"]`)
        .findAll('[data-testid^="report-r-"]')
        .map((c) => c.attributes('data-testid'))
    await until(() => wrapper.find('[data-testid="reports-reviewed"]').exists(), 'the groups')
    // The newest is reviewed: it comes after those to review.
    expect(ids('pending')).toEqual(['report-r-delay', 'report-r-old'])
    expect(ids('reviewed')).toEqual(['report-r-done'])
    expect(wrapper.find('[data-testid="reports-pending"] h2').text()).toBe('To review (2)')
    const done = wrapper.find('[data-testid="report-r-done"]')
    expect(done.find('[data-testid="report-reviewed"]').text()).toContain('Reviewed by Ana Muster')
    expect(done.find('[data-testid="report-to-review"]').exists()).toBe(false)

    // Review the old one: no milestones (an idea's, a project's without claims), a note.
    const old = () => wrapper.find('[data-testid="report-r-old"]')
    expect(old().find('[data-testid="report-to-review"]').text()).toContain('To review')
    await old().find('[data-testid="report-review-button"]').trigger('click')
    await until(() => old().find('[data-testid="report-review"]').exists(), 'the panel')
    await old().find('[data-testid="review-note"]').setValue('Good progress.')
    expect(old().find('[data-testid="review-submit"]').text()).toBe('Mark reviewed')
    await old().find('form').trigger('submit')
    await until(async () => (await db.outbox.count()) > 0, 'the review')
    const [entry] = await db.outbox.toArray()
    expect(entry).toMatchObject({ table: 'status_reports', id: 'r-old', op: 'patch' })
    // Nothing accepted: the lists stay as they are, only the review's state and note go.
    expect(entry!.changes).toEqual({
      reviewState: { old: 'pending', new: 'reviewed' },
      reviewNote: { old: null, new: 'Good progress.' },
    })
    await until(() => ids('reviewed').includes('report-r-old'), 'reviewed')
  })

  it('lets a report-only user see what waits for review, without reviewing', async () => {
    const wrapper = await view()
    await until(() => wrapper.find('[data-testid="reports-pending"]').exists(), 'the group')
    expect(wrapper.find('[data-testid="report-review-button"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="report-r-old"]').text()).toContain('Waiting for review')
  })
})
