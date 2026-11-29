import Select from 'primevue/select'
import ToggleButton from 'primevue/togglebutton'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDatabase } from '@/local/db'
import { daysBefore } from '@/local/reports'
import { memoryDb, until } from '@/test/memoryDb'
import { button, mountPage } from '@/test/mountPage'
import { formatDay } from '@/views/items/itemList'
import ReportsView from './ReportsView.vue'

const { route, replace, push } = vi.hoisted(() => ({
  route: { query: {} as Record<string, string>, fullPath: '/reports' },
  replace: vi.fn(),
  push: vi.fn(),
}))
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({ push, replace }) }))

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }
const at = '2026-11-20T10:00:00Z'
const item = (id: string, type: string, number: number, title: string, extra: Record<string, unknown> = {}) => ({
  ...synced,
  id,
  type,
  number,
  title,
  description: null,
  ownerUserId: 'u-ana',
  statusId: null,
  access: 'read',
  createdAt: at,
  createdBy: 'u-ana',
  updatedAt: at,
  updatedBy: 'u-ana',
  ...extra,
})
const type = (id: string, name: string, icon: string, needsAttention = false, sortOrder = 10) => ({
  ...synced,
  id,
  name,
  description: null,
  icon,
  color: '#d97706',
  appliesTo: ['idea', 'lead', 'project'],
  needsAttention,
  bodyTemplate: null,
  sortOrder,
  isArchived: false,
  createdAt: at,
  createdBy: null,
  updatedAt: at,
  updatedBy: null,
})
const report = (
  id: string,
  itemId: string,
  typeId: string,
  title: string,
  ago: number,
  extra: Record<string, unknown> = {},
) => ({
  ...synced,
  id,
  itemId,
  typeId,
  title,
  summary: `${title}: what happened`,
  body: null,
  occurredOn: daysBefore(ago),
  level: 1,
  statusLine: null,
  createdAt: at,
  createdBy: 'u-ana',
  updatedAt: at,
  updatedBy: 'u-ana',
  ...extra,
})

describe('Work → Reports (doc 16 §2.6)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    route.query = {}
    push.mockReset()
    replace.mockReset()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    await db
      .synced('items')
      .bulkPut([
        item('p1', 'project', 8, 'Invoice capture'),
        item('i1', 'idea', 42, 'Chat bot'),
        item('l1', 'lead', 5, 'Müller AG'),
        item('p9', 'project', 9, 'Gone', { deleted: true }),
      ])
    await db
      .synced('report_types')
      .bulkPut([
        type('t-progress', 'Progress update', 'pi-chart-line', false, 10),
        type('t-delay', 'Delay', 'pi-clock', true, 30),
        type('t-contact', 'Customer contact', 'pi-phone', false, 130),
      ])
    await db.synced('persons').bulkPut([
      { ...synced, id: 'pe-ana', userId: 'u-ana', displayName: 'Ana Muster', isActive: true },
      { ...synced, id: 'pe-ben', userId: 'u-ben', displayName: 'Ben Keller', isActive: true },
    ])
    await db.synced('status_reports').bulkPut([
      report('r1', 'p1', 't-delay', 'Vendor contract signed late', 1, {
        level: 2,
        createdAt: '2026-11-21T10:00:00Z',
      }),
      report('r4', 'p1', 't-progress', 'Kick-off held', 1),
      report('r2', 'i1', 't-progress', 'Prototype shown', 10, { createdBy: 'u-ben' }),
      report('r3', 'l1', 't-contact', 'Call with the buyer', 45, { level: 3 }),
      report('r5', 'p1', 't-delay', 'Deleted report', 2, { deleted: true }),
      report('r6', 'p9', 't-delay', 'On a deleted item', 2),
      report('r7', 'x1', 't-delay', 'On an item not on this device', 2),
    ])
  })
  afterEach(async () => {
    for (const w of mounted.splice(0)) w.unmount()
    vi.unstubAllGlobals()
    useDatabase(null)
    await db.delete()
  })

  function open() {
    const wrapper = mountPage(ReportsView)
    mounted.push(wrapper)
    return wrapper
  }

  const rows = () => [...document.body.querySelectorAll('tbody tr')]
  const titles = () => [...document.body.querySelectorAll('tbody tr a.strong')].map((a) => a.textContent?.trim())
  const rowOf = (title: string) => rows().find((r) => r.textContent?.includes(title))!
  /** The reports with their types and authors: each comes from a query of its own. */
  const loaded = () =>
    titles().length === 4 &&
    !!rowOf('Vendor contract signed late')?.querySelector('[aria-label="Needs attention"]') &&
    !!rowOf('Prototype shown')?.textContent?.includes('Ben Keller')
  const select = (wrapper: ReturnType<typeof open>, label: string) =>
    wrapper.findAllComponents(Select).find((s) => s.props('ariaLabel') === label)!

  it('lists the reports on the items on the device, newest first: by occurred on, then by creation', async () => {
    open()
    await until(loaded, 'the reports, their types and authors')
    expect(titles()).toEqual(['Vendor contract signed late', 'Kick-off held', 'Prototype shown', 'Call with the buyer'])
    const delay = rowOf('Vendor contract signed late')
    expect(delay.textContent).toContain('P-0008')
    expect(delay.textContent).toContain('Invoice capture')
    expect(delay.textContent).toContain('Vendor contract signed late: what happened')
    expect(delay.textContent).toContain(formatDay(daysBefore(1)))
    expect(delay.textContent).toContain('Ana Muster')
    expect(delay.textContent).toContain('Confidential')
    // A type that needs attention is marked; its icon in its colour.
    expect(delay.querySelector('[aria-label="Needs attention"]')).not.toBeNull()
    expect(delay.querySelector<HTMLElement>('i.pi-clock')!.style.color).toBe('rgb(217, 119, 6)')
    expect(rowOf('Prototype shown').querySelector('[aria-label="Needs attention"]')).toBeNull()
    expect(rowOf('Prototype shown').textContent).toContain('Ben Keller')
    expect(rowOf('Prototype shown').textContent).not.toContain('Confidential')
    expect(rowOf('Call with the buyer').textContent).toContain('Strictly confidential')
  })

  it('links the item and the report, and a row opens the report', async () => {
    open()
    await until(loaded, 'the reports, their types and authors')
    const delay = rowOf('Vendor contract signed late')
    const links = [...delay.querySelectorAll('a')].map((a) => JSON.parse(a.getAttribute('data-to')!))
    expect(links).toEqual([
      { name: 'project', params: { id: 'p1' } },
      { name: 'project-report', params: { id: 'p1', rid: 'r1' } },
    ])
    ;(rowOf('Prototype shown').querySelectorAll('td')[3] as HTMLElement).click()
    expect(push).toHaveBeenCalledWith({ name: 'idea-report', params: { id: 'i1', rid: 'r2' } })
  })

  it('sorts by a column from the URL', async () => {
    route.query = { sort: 'title' }
    open()
    await until(() => titles().length === 4 && titles()[0] === 'Call with the buyer', 'sorted by title')
    expect(titles()).toEqual(['Call with the buyer', 'Kick-off held', 'Prototype shown', 'Vendor contract signed late'])
  })

  it('sorts by item and by author', async () => {
    route.query = { sort: 'item' }
    open()
    await until(() => titles().length === 4 && titles()[0] === 'Prototype shown', 'sorted by item')
    expect(titles().slice(0, 2)).toEqual(['Prototype shown', 'Call with the buyer'])
    mounted.splice(0).forEach((w) => w.unmount())
    route.query = { sort: '-author' }
    open()
    await until(() => titles().length === 4 && titles()[0] === 'Prototype shown', 'sorted by author')
  })

  it('filters by type and needs attention from the URL, and by the toggle', async () => {
    route.query = { type: 't-progress' }
    const wrapper = open()
    await until(() => titles().length === 2, 'the progress updates')
    expect(titles()).toEqual(['Kick-off held', 'Prototype shown'])
    // The type filter offers every type in its order.
    await until(() => (select(wrapper, 'Type').props('options') as unknown[]).length === 3, 'the types')
    expect((select(wrapper, 'Type').props('options') as { label: string }[]).map((o) => o.label)).toEqual([
      'Progress update',
      'Delay',
      'Customer contact',
    ])
    button('Clear')!.click()
    await until(() => titles().length === 4, 'all again')
    wrapper.findComponent(ToggleButton).vm.$emit('update:modelValue', true)
    await until(() => titles().length === 1, 'the reports needing attention')
    expect(titles()).toEqual(['Vendor contract signed late'])
    await until(() => replace.mock.calls.some((c) => c[0].query.attention === '1'), 'the deep link')
  })

  it('filters by item type, period (by occurred on) and author', async () => {
    const wrapper = open()
    await until(loaded, 'the reports, their types and authors')
    select(wrapper, 'Item type').vm.$emit('update:modelValue', 'lead')
    await until(() => titles().length === 1, 'the lead’s report')
    expect(titles()).toEqual(['Call with the buyer'])
    await until(() => replace.mock.calls.some((c) => c[0].query.item === 'lead'), 'the deep link')
    select(wrapper, 'Item type').vm.$emit('update:modelValue', null)
    select(wrapper, 'Period').vm.$emit('update:modelValue', 30)
    await until(() => titles().length === 3, 'the last 30 days')
    expect(titles()).not.toContain('Call with the buyer')
    select(wrapper, 'Period').vm.$emit('update:modelValue', 7)
    await until(() => titles().length === 2, 'the last 7 days')
    select(wrapper, 'Period').vm.$emit('update:modelValue', null)
    // The authors of the reports on the device, by name.
    expect(select(wrapper, 'Author').props('options')).toEqual([
      { label: 'Ana Muster', value: 'u-ana' },
      { label: 'Ben Keller', value: 'u-ben' },
    ])
    select(wrapper, 'Author').vm.$emit('update:modelValue', 'u-ben')
    await until(() => titles().length === 1, 'Ben’s report')
    expect(titles()).toEqual(['Prototype shown'])
  })

  it('takes item type, period and author from the URL', async () => {
    route.query = { item: 'project', period: '7', author: 'u-ana' }
    open()
    await until(() => titles().length === 2, 'the filtered reports')
    expect(titles()).toEqual(['Vendor contract signed late', 'Kick-off held'])
  })

  it('says when none match, and when there are none', async () => {
    route.query = { item: 'idea', type: 't-delay' }
    const wrapper = open()
    await until(() => wrapper.text().includes('No reports match.'), 'the empty state')
    mounted.splice(0).forEach((w) => w.unmount())
    route.query = {}
    await db.synced('status_reports').clear()
    const empty = open()
    await until(() => empty.text().includes('No reports yet.'), 'no reports')
    mounted.splice(0).forEach((w) => w.unmount())
    // No idea, lead or project on the device: nothing of the kind is shared (doc 20 §5.1).
    await db.synced('items').clear()
    const nothing = open()
    await until(() => nothing.text().includes('Nothing of this kind is shared with you.'), 'nothing shared')
  })
})
