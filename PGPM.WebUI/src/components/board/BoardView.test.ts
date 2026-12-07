import { flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BoardView from './BoardView.vue'

const columns = [
  { key: 'a', name: 'To do' },
  { key: 'b', name: 'Doing' },
  { key: 'c', name: 'Blocked' },
]
const cards = [
  { id: '1', column: 'a', title: 'First' },
  { id: '2', column: 'a', title: 'Second' },
  { id: '3', column: 'b', title: 'Third' },
]

/** The board (doc 32 §8.1): moved by the keyboard, refused with a reason, shown moved at once. */
describe('the board (doc 32 §8)', () => {
  beforeEach(() =>
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: false,
      media: q,
      addEventListener() {},
      removeEventListener() {},
    })),
  )
  afterEach(() => vi.unstubAllGlobals())

  function show(canDrop: (c: unknown, column: string) => true | string = () => true) {
    return mount(BoardView, {
      props: { columns, cards, label: 'Board', canDrag: () => true, canDrop },
      slots: { card: '<span>{{ params.card.title }}</span>' },
      attachTo: document.body,
      global: { plugins: [[PrimeVue, { unstyled: true }]] },
    })
  }

  it('moves a card by the keyboard: Space, an arrow, Space – and shows it moved at once', async () => {
    const board = show()
    const first = board.find('[data-board-card="1"]')
    await first.trigger('keydown', { key: ' ' })
    await first.trigger('keydown', { key: 'ArrowRight' })
    await first.trigger('keydown', { key: ' ' })
    await flushPromises()
    expect(board.emitted('move')![0]).toEqual([cards[0], 'b', '3'])
    expect(board.find('[data-board-column="b"]').find('[data-board-card="1"]').exists()).toBe(true)
    expect(board.find('[aria-live="polite"]').text()).toContain('First moved to Doing')
    board.unmount()
  })

  it('refuses a column the card may not enter, saying why', async () => {
    const board = show((_, column) => (column === 'c' ? 'Not allowed here.' : true))
    const card = board.find('[data-board-card="3"]')
    await card.trigger('keydown', { key: ' ' })
    await card.trigger('keydown', { key: 'ArrowRight' })
    await card.trigger('keydown', { key: ' ' })
    expect(board.emitted('move')).toBeUndefined()
    expect(board.emitted('refused')![0]).toEqual(['Not allowed here.'])
    board.unmount()
  })
})
