import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RecentChange } from '@/api/recentChanges'
import { useDatabase } from '@/local/db'
import { memoryDb, until } from '@/test/memoryDb'
import { button, mountPage } from '@/test/mountPage'
import DashboardTiles from './DashboardTiles.vue'
import RecentChangesBlock from './RecentChangesBlock.vue'
import { expanded, seenAt } from './recentChanges'

const { list } = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/api/recentChanges', async (original) => ({
  ...(await original<typeof import('@/api/recentChanges')>()),
  recentChangesApi: { list },
}))

const ben = { id: 'u-ben', name: 'Ben Keller' }
const carla = { id: 'u-carla', name: 'Carla Rossi' }
const start = Date.UTC(2026, 11, 4, 12, 0)

/** The i-th newest line: a project changed i minutes before noon. */
function change(i: number, extra: Partial<RecentChange> = {}): RecentChange {
  return {
    at: new Date(start - i * 60_000).toISOString(),
    kind: 'updated',
    object: { kind: 'item', id: `p${i}`, type: 'project', number: i, title: `Project ${i}`, mapKind: null },
    users: [ben],
    userCount: 1,
    operation: `op-${i}`,
    ...extra,
  }
}

const feed = (items: RecentChange[]) => ({ items, total: items.length, since: '2026-11-20T12:00:00Z' })
const right = { RecentChanges: 'View' }

describe('Recent changes on the Dashboard (doc 31 §3.1)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(() => {
    db = memoryDb()
    useDatabase(db)
    list.mockReset()
    seenAt.value = null
    expanded.value = false
  })
  afterEach(async () => {
    for (const w of mounted.splice(0)) w.unmount()
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    localStorage.clear()
    useDatabase(null)
    await db.delete()
  })

  function open(rights: Record<string, string> = right) {
    const wrapper = mountPage(RecentChangesBlock, {}, { rights })
    mounted.push(wrapper)
    return wrapper
  }
  const block = (wrapper: ReturnType<typeof open>) => wrapper.find('[data-testid="recent-changes"]')

  it('is not there without Recent changes: View, and asks nothing', async () => {
    list.mockResolvedValue(feed([change(1)]))
    const wrapper = open({ History: 'View' })
    await new Promise((r) => setTimeout(r, 20))
    expect(block(wrapper).exists()).toBe(false)
    expect(list).not.toHaveBeenCalled()
  })

  it('says one sentence per object, five of them, Show more up to twenty and back', async () => {
    list.mockResolvedValue(
      feed([
        change(1, { kind: 'created', users: [carla, ben], userCount: 2 }),
        change(2, {
          object: { kind: 'map', id: 'm2', type: null, number: null, title: 'Customer journey', mapKind: 'canvas' },
          operation: null,
        }),
        ...Array.from({ length: 10 }, (_, i) => change(i + 3)),
      ]),
    )
    const wrapper = open()
    await until(() => block(wrapper).findAll('li').length === 5, 'five lines')
    expect(list).toHaveBeenCalledWith(20)
    const [first, second] = block(wrapper).findAll('li')
    expect(first!.text().replace(/\s+/g, ' ')).toContain('Carla Rossi and Ben Keller created project P-0001 Project 1')
    expect(JSON.parse(first!.find('a.object').attributes('data-to')!)).toEqual({
      name: 'project',
      params: { id: 'p1' },
    })
    expect(first!.find('a.history').exists()).toBe(false)
    expect(second!.text().replace(/\s+/g, ' ')).toContain('Ben Keller updated map Customer journey')
    expect(JSON.parse(second!.find('a.object').attributes('data-to')!)).toEqual({ name: 'map', params: { id: 'm2' } })

    button('Show more (7)')!.click()
    await until(() => block(wrapper).findAll('li').length === 12, 'all lines')
    expect(localStorage.getItem('pgpm.dashboard.recent-expanded')).toBe('true')
    button('Show fewer')!.click()
    await until(() => block(wrapper).findAll('li').length === 5, 'five again')
  })

  it('links an item’s time to its History at the change with History: View – never a map’s', async () => {
    list.mockResolvedValue(
      feed([
        change(1),
        change(2, {
          object: { kind: 'map', id: 'm2', type: null, number: null, title: 'Map', mapKind: 'canvas' },
          operation: null,
        }),
      ]),
    )
    const wrapper = open({ ...right, History: 'View' })
    await until(() => block(wrapper).findAll('li').length === 2, 'the lines')
    const [item, map] = block(wrapper).findAll('li')
    expect(JSON.parse(item!.find('a.history').attributes('data-to')!)).toEqual({
      name: 'project',
      params: { id: 'p1', tab: 'history' },
      query: { operation: 'op-1' },
    })
    expect(map!.find('a.history').exists()).toBe(false)
  })

  it('marks what is new since the newest change seen here, and the tile counts it', async () => {
    seenAt.value = change(2).at
    list.mockResolvedValue(feed([change(0), change(1), change(2), change(3)]))
    const wrapper = open()
    const tiles = mountPage(DashboardTiles, {}, { rights: right })
    mounted.push(tiles)
    await until(() => block(wrapper).findAll('li').length === 4, 'the lines')
    expect(block(wrapper).findAll('.dot.on').length).toBe(2)
    const [newest, , oldest] = block(wrapper).findAll('li')
    expect(newest!.find('.sr-only').text()).toBe('New:')
    expect(oldest!.find('.dot .sr-only').exists()).toBe(false)
    await until(() => tiles.find('[data-testid="tile-recent-changes"]').exists(), 'the tile')
    expect(tiles.find('[data-testid="tile-recent-changes"]').text()).toContain('2')
    expect(tiles.find('[data-testid="tile-recent-changes"]').text()).toContain('New changes')
  })

  it('says so when nothing changed', async () => {
    list.mockResolvedValue(feed([]))
    const wrapper = open()
    await until(() => wrapper.find('[data-testid="recent-changes-empty"]').exists(), 'the empty line')
    expect(wrapper.text()).toContain('Nothing changed in the last 14 days on what you can see.')
    expect(button(/Show more/)).toBeUndefined()
  })

  it('offline: available online – with the last answer of this visit, greyed', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const cold = open()
    await until(() => cold.find('[data-testid="recent-changes-offline"]').exists(), 'the offline line')
    expect(cold.text()).toContain('Recent changes are available online')
    expect(list).not.toHaveBeenCalled()
    cold.unmount()
    mounted.splice(0)

    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    list.mockResolvedValue(feed([change(1)]))
    const warm = open()
    await until(() => block(warm).findAll('li').length === 1, 'the line')
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    window.dispatchEvent(new Event('offline'))
    await until(() => warm.find('[data-testid="recent-changes-offline"]').exists(), 'the offline line')
    expect(warm.find('[data-testid="recent-changes-offline"]').text()).toMatch(/As of .+ · available online/)
    expect(block(warm).classes()).toContain('stale')
    expect(block(warm).findAll('li').length).toBe(1)
  })
})
