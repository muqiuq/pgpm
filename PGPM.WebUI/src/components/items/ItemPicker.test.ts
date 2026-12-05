import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { useDatabase } from '@/local/db'
import { memoryDb, until } from '@/test/memoryDb'
import { mountWithUi } from '@/test/mount'
import ItemPicker from './ItemPicker.vue'

const item = (id: string, type: string, number: number, title: string, extra: Record<string, unknown> = {}) => ({
  id,
  type,
  number,
  title,
  description: null,
  deleted: false,
  updatedAt: `2026-11-0${number}T00:00:00Z`,
  ...extra,
})

/**
 * The item picker (docs/01 §4.7): it sits hidden in every edit page, so it reads the items only while it is open
 * (docs/35 §5.3), and by the `type` index when the types are narrowed.
 */
describe('the item picker', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    await db
      .synced('items')
      .bulkPut([
        item('i1', 'idea', 1, 'Website chatbot'),
        item('p2', 'project', 2, 'Website relaunch'),
        item('n3', 'note', 3, 'Website notes', { deleted: true }),
      ])
  })
  afterEach(async () => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    useDatabase(null)
    await db.delete()
  })

  const mountPicker = (props: Record<string, unknown>) =>
    mountWithUi(ItemPicker, {
      attachTo: document.body,
      props,
      global: { plugins: [[PrimeVue, { unstyled: true }], createPinia()] },
    })
  const options = () =>
    [...document.body.querySelectorAll<HTMLElement>('li[role="option"]')].map((o) => o.id.replace('item-picker-', ''))

  it('reads nothing while closed, and the live items when opened', async () => {
    const reads = vi.spyOn(db, 'synced')
    const wrapper = mountPicker({ visible: false })
    await new Promise((r) => setTimeout(r, 50))
    expect(reads.mock.calls.filter(([table]) => table === 'items')).toEqual([])
    await wrapper.setProps({ visible: true })
    await until(() => options().length === 2, 'the items')
    expect(options()).toEqual(['p2', 'i1'])
  })

  it('reads only the types it offers, by index', async () => {
    mountPicker({ visible: true, types: ['project'] })
    await until(() => options().length > 0, 'the projects')
    await nextTick()
    expect(options()).toEqual(['p2'])
  })
})
