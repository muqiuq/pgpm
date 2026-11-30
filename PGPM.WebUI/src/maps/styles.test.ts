import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ShapeElement from './elements/ShapeElement.vue'
import { resolveStyle } from './styles'
import { element, uid } from './testFixtures'

const frame = { x: 10, y: 20, width: 120, height: 60 }

function shape(kind: 'rect' | 'ellipse', fill?: string, text: string | null = 'Discover') {
  return mount(ShapeElement, {
    props: { element: element(uid('5e1'), { kind, text, style: fill ? { fill } : {} }), frame, detail: 'full' },
  })
}

describe('hollow shapes (doc 24 §3)', () => {
  it('are those whose fill is none or transparent, never a kind’s default', () => {
    expect(resolveStyle({ kind: 'rect', style: { fill: 'none' } }).hollow).toBe(true)
    expect(resolveStyle({ kind: 'ellipse', style: { fill: 'transparent' } }).hollow).toBe(true)
    expect(resolveStyle({ kind: 'rect', style: {} }).hollow).toBe(false)
    expect(resolveStyle({ kind: 'rect', style: { fill: 'yellow' } }).hollow).toBe(false)
    expect(resolveStyle({ kind: 'rect', style: { fill: 'none' } }).fill).toBe('transparent')
  })

  it('draw their body without fill and a wide transparent edge on top; their text takes clicks', () => {
    for (const kind of ['rect', 'ellipse'] as const) {
      const wrapper = shape(kind, 'none')
      const body = wrapper.get('.body')
      expect(body.attributes('fill')).toBe('none')
      const edge = wrapper.get('.edge')
      expect(edge.element.tagName.toLowerCase()).toBe(kind)
      expect(edge.attributes('stroke-width')).toBe('14')
      expect(wrapper.classes()).toContain('hollow')
      expect(wrapper.get('.label span').text()).toBe('Discover')
      wrapper.unmount()
    }
  })

  it('give a thick stroke an even wider edge', () => {
    const wrapper = mount(ShapeElement, {
      props: {
        element: element(uid('5e2'), { kind: 'rect', style: { fill: 'none', strokeWidth: 10 } }),
        frame,
        detail: 'full',
      },
    })
    expect(wrapper.get('.edge').attributes('stroke-width')).toBe('18')
  })

  it('leave a filled shape as it was: its body painted, no edge', () => {
    const wrapper = shape('rect', 'yellow')
    expect(wrapper.get('.body').attributes('fill')).not.toBe('none')
    expect(wrapper.find('.edge').exists()).toBe(false)
    expect(wrapper.classes()).not.toContain('hollow')
  })
})
