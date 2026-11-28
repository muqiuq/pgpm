import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { formatDayTime } from '@/format'
import { mountWithUi } from '@/test/mount'
import MapProperties from './chrome/MapProperties.vue'
import { SETTLE_MS } from './culling'
import MapCanvas from './MapCanvas.vue'
import { createMemorySource, type MemorySeed } from './memorySource'
import { userNameKey } from './names'
import type { View } from './panZoom'
import { IDEA, ITEMS, P1, PROJECT, seed, setup } from './testFixtures'
import type { ItemRow } from './types'

/** A project's status line on its cards (doc 10 §2.2): the card model, and how a card draws it. */

vi.stubGlobal('matchMedia', (query: string) => ({
  matches: false,
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
}))
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)

const LINE = 'Waiting for the vendor’s contract, PoC starts on 3 Dec'
const AT = '2026-11-27T13:32:00.000000Z'

/** The fixture's items, the project with a status line by Ben (and an idea with one, which only projects show). */
function items(extra: Partial<ItemRow> = {}): ItemRow[] {
  return ITEMS.map((i) =>
    i.id === PROJECT
      ? { ...i, status_line: LINE, status_line_changed_by: 'u-ben', status_line_changed_at: AT, ...extra }
      : i.id === IDEA
        ? { ...i, status_line: 'Not shown' }
        : i,
  )
}

describe('the card model', () => {
  it('has a project’s status line with who wrote it when, unless the map hides them', () => {
    const s = setup({ items: items() })
    expect(s.model.cards.value.get(PROJECT)!.statusLine).toEqual({ text: LINE, by: 'u-ben', at: AT })
    expect(s.model.cards.value.get(IDEA)!.statusLine).toBeNull()

    const hidden = setup({ items: items(), map: { ...seed().map!, settings: { cardStatusLine: false } } })
    expect(hidden.model.cards.value.get(PROJECT)!.statusLine).toBeNull()
    const none = setup({ items: items({ status_line: null }) })
    expect(none.model.cards.value.get(PROJECT)!.statusLine).toBeNull()
  })
})

describe('a card’s status line', () => {
  let wrapper: VueWrapper | null = null
  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    document.body.innerHTML = ''
  })

  const settled = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 20))

  async function mountCanvas(extra: Partial<MemorySeed> = {}) {
    const source = createMemorySource(seed({ items: items(), ...extra }))
    wrapper = mountWithUi(MapCanvas, {
      props: { source },
      attachTo: document.body,
      global: { provide: { [userNameKey as symbol]: (id: string) => (id === 'u-ben' ? 'Ben Beispiel' : undefined) } },
    })
    await flushPromises()
    const api = wrapper.vm as unknown as { setView: (view: View) => void }
    api.setView({ x: 0, y: 0, k: 1 })
    await settled()
    await nextTick()
    return { source, api, card: () => wrapper!.find(`[data-element-id="${P1}"]`) }
  }

  it('is the compact card’s second line, cut, with the whole text and who wrote it when in the tooltip', async () => {
    const { card } = await mountCanvas()
    const line = card().find('.status-line')
    expect(line.text()).toBe(LINE)
    expect(line.attributes('title')).toBe(`${LINE}\nBen Beispiel · ${formatDayTime(AT)}`)
    expect(card().find('.card').classes()).toContain('with-line')
    expect(card().attributes('aria-label')).toBe(`P-3 Website (overdue), status line: ${LINE}`)
  })

  it('takes room from the excerpt on an expanded card; a low card and the far zoom have none', async () => {
    const expanded = await mountCanvas({
      elements: seed().elements!.map((e) =>
        e.id === P1 ? { ...e, width: 260, height: 220, config: { size: 'expanded' as const } } : e,
      ),
    })
    expect(expanded.card().find('.status-line').text()).toBe(LINE)
    expect(expanded.card().find('.card').classes()).not.toContain('with-line')
    wrapper!.unmount()

    const low = await mountCanvas({
      elements: seed().elements!.map((e) => (e.id === P1 ? { ...e, height: 60 } : e)),
    })
    expect(low.card().find('.title').exists()).toBe(true)
    expect(low.card().find('.status-line').exists()).toBe(false)
    expect(low.card().attributes('aria-label')).toBe('P-3 Website (overdue)')
    low.api.setView({ x: 0, y: 0, k: 0.3 })
    await nextTick()
    expect(low.card().find('foreignObject').exists()).toBe(false)
    expect(low.card().text()).not.toContain(LINE)
  })

  it('is not drawn when the map’s properties switch it off', async () => {
    const { card } = await mountCanvas({ map: { ...seed().map!, settings: { cardStatusLine: false } } })
    expect(card().find('.title').text()).toBe('Website')
    expect(card().find('.status-line').exists()).toBe(false)
    expect(card().find('.card').classes()).not.toContain('with-line')
    expect(card().attributes('aria-label')).toBe('P-3 Website (overdue)')
  })
})

describe('the map’s properties', () => {
  it('switch the status lines on cards off and on again (on while unset)', async () => {
    const map = { ...seed().map!, settings: {} }
    const properties = mountWithUi(MapProperties, { props: { map, canEdit: true, badgeFields: [] } })
    const box = properties.find('#map-card-status-line')
    expect((box.element as HTMLInputElement).checked).toBe(true)
    expect(properties.text()).toContain('Show status lines on cards')
    await box.setValue(false)
    expect(properties.emitted('patch')).toEqual([[{ 'settings.cardStatusLine': false }]])
    await properties.setProps({ map: { ...map, settings: { cardStatusLine: false } } })
    expect((properties.find('#map-card-status-line').element as HTMLInputElement).checked).toBe(false)
    properties.unmount()
  })
})
