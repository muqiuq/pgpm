import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { mountWithUi } from '@/test/mount'
import MapToolbar from './chrome/MapToolbar.vue'
import IconElement from './elements/IconElement.vue'
import { chosenIcon, ICON_KEYS, ICONS, iconOf, isIconKey } from './icons'
import { CANVAS_TOOLS, MATRIX_TOOLS, SIZES, type Tool } from './tools'
import type { ElementRow } from './types'

/** Icons on maps (doc 21 §7). */
describe('icons on maps', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    chosenIcon.value = 'accepted'
  })

  it('has the eleven of the wish, each with a label, a colour and a symbol, and the server’s keys', () => {
    expect(ICONS.map((i) => i.label)).toEqual([
      'Good',
      'Bad',
      'To review',
      'Accepted',
      'Declined',
      'Check',
      'Pending',
      'Happy',
      'Funny',
      'Heart',
      'Laughter',
    ])
    // PGPM/Maps/MapTables.cs IconKeys.
    expect([...ICON_KEYS]).toEqual([
      'good',
      'bad',
      'to_review',
      'accepted',
      'declined',
      'check',
      'pending',
      'happy',
      'funny',
      'heart',
      'laughter',
    ])
    for (const icon of ICONS) {
      expect(icon.shapes.length, icon.key).toBeGreaterThan(0)
      expect(icon.color, icon.key).toMatch(/^#[0-9a-f]{6}$/)
    }
    expect(isIconKey('heart')).toBe(true)
    expect(isIconKey('nope')).toBe(false)
    expect(iconOf('nope')).toMatchObject({ label: 'Icon', shapes: [] })
    expect(CANVAS_TOOLS).toContain('icon')
    expect(MATRIX_TOOLS).toContain('icon')
    expect(SIZES.icon).toEqual({ width: 48, height: 48 })
  })

  it('draws an icon with its name and caption, only its disc from far away', async () => {
    const element = {
      id: 'e1',
      map_id: 'm',
      layer_id: 'l',
      kind: 'icon',
      z: 'a0',
      x: 10,
      y: 20,
      width: 48,
      height: 48,
      text: 'Approved by the CFO',
      config: { icon: 'accepted' },
      style: { fill: '#123456' },
    } as ElementRow
    const frame = { x: 10, y: 20, width: 48, height: 48 }
    const w = mountWithUi(IconElement, { props: { element, frame, detail: 'full' } })
    expect(w.attributes('aria-label')).toBe('Icon: Accepted – Approved by the CFO')
    expect(w.find('circle').attributes('fill')).toBe('#123456')
    expect(w.find('path').exists()).toBe(true)
    expect(w.find('.caption').text()).toBe('Approved by the CFO')
    await w.setProps({ detail: 'far' })
    expect(w.find('path').exists()).toBe(false)
    expect(w.find('.caption').exists()).toBe(false)
    expect(w.find('circle').exists()).toBe(true)
  })

  it('picks the icon in the toolbar’s palette and arms the Icon tool', async () => {
    const w = mountWithUi(MapToolbar, {
      props: {
        tool: 'select' as Tool,
        tools: CANVAS_TOOLS,
        canEdit: true,
        canUndo: false,
        canRedo: false,
        undoLabel: null,
        redoLabel: null,
        layersOpen: false,
        'onUpdate:tool': (t: Tool) => w.setProps({ tool: t }),
      },
      attachTo: document.body,
    })
    await w.find('[data-tool="icon"]').trigger('click')
    await flushPromises()
    const heart = document.body.querySelector<HTMLButtonElement>('[data-testid="icon-palette"] [data-icon="heart"]')!
    expect(heart.getAttribute('aria-label')).toBe('Heart')
    heart.click()
    await flushPromises()
    expect(chosenIcon.value).toBe('heart')
    expect(w.props('tool')).toBe('icon')
    w.unmount()
  })
})
