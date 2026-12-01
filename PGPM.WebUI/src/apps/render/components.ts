import type { Component } from 'vue'
import { ELEMENTS } from '../elements/registry'
import ButtonElement from './ButtonElement.vue'
import CanvasFigure from './CanvasFigure.vue'
import ChartElement from './ChartElement.vue'
import ContentElement from './ContentElement.vue'
import DisplayElement from './DisplayElement.vue'
import FileField from './FileField.vue'
import FormElement from './FormElement.vue'
import InputElement from './InputElement.vue'
import LayoutElement from './LayoutElement.vue'
import MoreInputs from './MoreInputs.vue'
import ObjectPicker from './ObjectPicker.vue'
import ObjectsElement from './ObjectsElement.vue'
import TableElement from './TableElement.vue'

/**
 * Which component draws which element (docs/25-apps.md §5.4): each takes the checked declaration as `d` and injects the
 * screen's context (context.ts). PLM's 23 here; P32 adds its own with {@link registerRenderer}, next to its registry
 * entries (elements/registry.ts `addElements`). A kind without a component (`keep`) draws nothing.
 */
const renderers = new Map<string, Component>()
const CHART_KINDS = ELEMENTS.filter((e) => e.group === 'chart').map((e) => e.kind)

export function registerRenderer(kind: string, component: Component): void {
  renderers.set(kind, component)
}

export function rendererOf(kind: string): Component | null {
  return renderers.get(kind) ?? null
}

for (const kind of ['heading', 'text', 'markdown', 'divider', 'value', 'list']) registerRenderer(kind, DisplayElement)
registerRenderer('table', TableElement)
for (const kind of CHART_KINDS) registerRenderer(kind, ChartElement)
registerRenderer('canvas', CanvasFigure)
for (const kind of ['textInput', 'textarea', 'number', 'checkbox', 'select', 'radio', 'date', 'month']) {
  registerRenderer(kind, InputElement)
}
registerRenderer('object', ObjectPicker)
registerRenderer('file', FileField)
registerRenderer('button', ButtonElement)

// P32 (docs/25 §6): layout, content, PGPM's objects, the inputs beyond PLM's; every chart above.
for (const kind of ['columns', 'card', 'section', 'tabs', 'accordion']) registerRenderer(kind, LayoutElement)
for (const kind of [
  'stat',
  'progress',
  'progressRing',
  'meters',
  'callout',
  'badge',
  'tagList',
  'linkTo',
  'activity',
  'empty',
  'spacer',
]) {
  registerRenderer(kind, ContentElement)
}
for (const kind of ['itemCard', 'itemCards', 'personChip', 'avatars', 'image']) registerRenderer(kind, ObjectsElement)
for (const kind of [
  'multiSelect',
  'segmented',
  'toggle',
  'slider',
  'dateRange',
  'time',
  'datetime',
  'search',
  'rating',
  'person',
  'item',
  'tags',
]) {
  registerRenderer(kind, MoreInputs)
}

// docs/25 §8.4 (D-N7): a form on a record.
registerRenderer('form', FormElement)
