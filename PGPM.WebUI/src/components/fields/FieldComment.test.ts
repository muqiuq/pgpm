import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { until } from '@/test/memoryDb'
import { mountWithUi } from '@/test/mount'
import { commentPresenceKey, type CommentPresence } from './commentPresence'
import FieldComment from './FieldComment.vue'

const field = {
  key: 'feas_data_access',
  label: 'Data access',
  config: { allowComment: true, commentPlaceholder: 'Why this rating?' },
}

describe('a field’s comment (docs/08 §2.2)', () => {
  const mounted: { unmount(): void }[] = []
  beforeEach(() => {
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
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })

  function view(props: Record<string, unknown>, presence?: CommentPresence) {
    const w = mountWithUi(FieldComment, {
      props: { field, comment: null, ...props } as never,
      attachTo: document.body,
      global: presence ? { provide: { [commentPresenceKey as symbol]: presence } } : {},
    })
    mounted.push(w)
    return w
  }

  it('without a comment: an Add comment button opens a one-line input with the placeholder; Enter saves trimmed', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const w = view({ save })
    const add = w.get('button[aria-label="Add comment to Data access"]')
    expect(add.find('.pi-comment').exists()).toBe(true)
    await add.trigger('click')
    await flushPromises()
    const input = w.get<HTMLInputElement>('input[aria-label="Data access comment"]')
    expect(input.attributes('placeholder')).toBe('Why this rating?')
    expect(input.attributes('maxlength')).toBe('500')
    await input.setValue('  Only via a CSV export  ')
    await input.trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(save).toHaveBeenCalledWith('Only via a CSV export')
    // Until the saved text is back from the local data, it is shown as saved.
    expect(w.text()).toContain('Only via a CSV export')
    await w.setProps({ comment: 'Only via a CSV export' })
    expect(w.find('button[aria-label="Edit Data access comment: Only via a CSV export"]').exists()).toBe(true)
  })

  it('with a comment: its text (whole in the button’s name); Esc discards, an empty text removes it', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const w = view({ save, comment: 'Source: finance report 2026' })
    const shown = w.get('button[aria-label="Edit Data access comment: Source: finance report 2026"]')
    await shown.trigger('click')
    await flushPromises()
    const input = w.get<HTMLInputElement>('input[aria-label="Data access comment"]')
    expect(input.element.value).toBe('Source: finance report 2026')
    await input.setValue('Changed')
    await input.trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(save).not.toHaveBeenCalled()
    expect(w.find('input').exists()).toBe(false)

    await w.get('button[aria-label^="Edit Data access comment"]').trigger('click')
    await flushPromises()
    await w.get<HTMLInputElement>('input').setValue('   ')
    await w.get('input').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(save).toHaveBeenCalledWith(null)
    await w.setProps({ comment: null })
    await until(() => w.find('button[aria-label="Add comment to Data access"]').exists(), 'Add comment again')
  })

  it('refuses control characters with the reason under the input (line breaks never get into a one-line input)', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const w = view({ save, comment: 'One' })
    await w.get('button[aria-label^="Edit Data access comment"]').trigger('click')
    await flushPromises()
    await w.get<HTMLInputElement>('input').setValue('a\tb')
    await w.get('input').trigger('keydown', { key: 'Enter' })
    await flushPromises()
    expect(save).not.toHaveBeenCalled()
    expect(w.get('[role="alert"]').text()).toBe('One line: no line breaks or other control characters.')
  })

  it('read-only: the text only, no button; nothing at all without a comment', () => {
    const w = view({ comment: 'Waiting for the data team' })
    expect(w.findAll('button')).toHaveLength(0)
    expect(w.get('.shown-text').text()).toBe('Waiting for the data team')
    const empty = view({ comment: null })
    expect(empty.text()).toBe('')
    expect(empty.findAll('button')).toHaveLength(0)
  })

  it('announces its open editor and names the others editing the same comment', async () => {
    const stop = vi.fn()
    const presence: CommentPresence = {
      start: vi.fn().mockReturnValue(stop),
      editors: (key) => (key === 'feas_data_access' ? ['Bea'] : []),
    }
    const w = view({ save: vi.fn().mockResolvedValue(undefined), comment: 'One' }, presence)
    expect(w.text()).toContain('Bea is editing')
    await w.get('button[aria-label^="Edit Data access comment"]').trigger('click')
    await flushPromises()
    expect(presence.start).toHaveBeenCalledWith('feas_data_access')
    await w.get('input').trigger('keydown', { key: 'Escape' })
    await flushPromises()
    expect(stop).toHaveBeenCalled()
  })
})
