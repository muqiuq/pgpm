import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addDays } from '@/domain/milestones'
import { today } from '@/local/items'
import { useDatabase } from '@/local/db'
import { setRepoContext } from '@/local/repo'
import type { ItemRow, Stored } from '@/local/rows'
import { memoryDb, until } from '@/test/memoryDb'
import HealthBadge from './HealthBadge.vue'

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }
const project = (extra: Partial<ItemRow> = {}): Stored<ItemRow> =>
  ({
    ...synced,
    id: 'p1',
    type: 'project',
    number: 1,
    title: 'Invoice capture',
    access: 'edit',
    health: null,
    ...extra,
  }) as Stored<ItemRow>

/** The traffic light's badge (doc 32 §5.1): words beside the colour, one click to set, the milestones' suggestion. */
describe('the traffic light badge (doc 32 §5.1)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(() => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: 'u-ana', changed: null })
  })
  afterEach(async () => {
    document.body.innerHTML = ''
    setRepoContext({ userId: null })
    useDatabase(null)
    await db.delete()
  })

  async function show(row: Stored<ItemRow>, canEdit = true) {
    await db.synced('items').put(row)
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(HealthBadge, {
      props: { item: row, canEdit },
      attachTo: document.body,
      global: { plugins: [[PrimeVue, { unstyled: true }], ToastService, pinia] },
    })
    await flushPromises()
    return wrapper
  }

  const patches = async () =>
    (await db.outbox.toArray()).map((e) =>
      Object.fromEntries(Object.entries(e.changes ?? {}).map(([k, v]) => [k, v.new])),
    )

  it('names its state in words, and is read-only without edit access', async () => {
    const red = await show(project({ health: 'red' }), false)
    const dot = red.find('[data-testid="health"]')
    expect(dot.attributes('aria-label')).toBe('Traffic light: Red – At risk')
    expect(dot.text()).toBe('✕')
    expect(dot.attributes('disabled')).toBeDefined()
    red.unmount()
    const unset = await show(project({ id: 'p2' }))
    expect(unset.find('[data-testid="health"]').attributes('aria-label')).toBe('Traffic light: Not set')
  })

  it('sets a state in one click, as a patch of the item', async () => {
    const badge = await show(project())
    await badge.find('[data-testid="health"]').trigger('click')
    await flushPromises()
    ;(document.querySelector('[data-testid="health-yellow"]') as HTMLButtonElement).click()
    await until(async () => (await db.outbox.count()) > 0, 'the patch')
    expect(await patches()).toEqual([{ health: 'yellow' }])
  })

  it('suggests from the milestones with its reason, and applies it only on Apply', async () => {
    await db.synced('milestones').bulkPut([
      {
        ...synced,
        id: 'm1',
        itemId: 'p1',
        kind: 'milestone',
        title: 'Pilot',
        status: 'planned',
        dueDate: addDays(today(), -5),
      },
      {
        ...synced,
        id: 'm2',
        itemId: 'p1',
        kind: 'milestone',
        title: 'Rollout',
        status: 'planned',
        dueDate: addDays(today(), 60),
      },
    ] as never[])
    const badge = await show(project())
    await badge.find('[data-testid="health"]').trigger('click')
    await flushPromises()
    ;(document.querySelector('[data-testid="health-evaluate"]') as HTMLButtonElement).click()
    await until(async () => {
      await flushPromises()
      return !!document.querySelector('[data-testid="health-suggestion"]')
    }, 'the suggestion').catch((e) => {
      throw new Error(`${e}: ${document.body.innerHTML}`)
    })
    expect(document.querySelector('[data-testid="health-suggestion"]')!.textContent!.replace(/\s+/g, ' ')).toContain(
      'Yellow – Needs attention – "Pilot" is 5 days overdue',
    )
    expect(await db.outbox.count()).toBe(0)
    ;(document.querySelector('[data-testid="health-apply"]') as HTMLButtonElement).click()
    await until(async () => (await db.outbox.count()) > 0, 'the patch')
    expect(await patches()).toEqual([{ health: 'yellow', healthSource: 'milestones' }])
  })
})
