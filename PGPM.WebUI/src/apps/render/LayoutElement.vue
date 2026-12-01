<script setup lang="ts">
import Button from 'primevue/button'
import Menu from 'primevue/menu'
import { computed, inject, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import '@/components/charts/charts.css'
import { colourClass, isColourName } from '@/components/charts/format'
import { parsed } from '../elements/inputs'
import type { Declaration } from '../elements/registry'
import { askAiKey, screenContextKey } from './context'
import ElementList from './ElementList.vue'
import ElementView from './ElementView.vue'
import { pressWith } from './selection'

/**
 * The containers (docs/25-apps.md §6.1): `columns` (12 columns, each child its span; below 960 px of room they stack),
 * `card` (PGPM's panel, its actions and ⋯ *Full screen* and *Ask AI about this card*), `section`, `tabs` and `accordion` – the tab chosen and the parts
 * open kept for the user like an input's value, a change running nothing.
 */
const props = defineProps<{ d: Declaration }>()
const ctx = inject(screenContextKey)!
const name = computed(() => String(props.d.name ?? ''))
const children = computed(() => (Array.isArray(props.d.children) ? (props.d.children as Declaration[]) : []))
const tone = computed(() => (isColourName(props.d.tone) ? colourClass(props.d.tone) : null))

// --- columns ---

const GAPS: Record<string, string> = {
  small: 'var(--pgpm-space-2)',
  normal: 'var(--pgpm-space-3)',
  large: 'var(--pgpm-space-6)',
}
function spanOf(child: Declaration, i: number): number {
  const spans = Array.isArray(props.d.spans) ? (props.d.spans as number[]) : []
  const given = spans[i] ?? (typeof child.span === 'number' ? child.span : null)
  if (given) return Math.max(1, Math.min(12, Math.round(given)))
  return Math.max(1, Math.floor(12 / Math.max(1, Math.min(12, children.value.length))))
}

// --- card ---

const full = ref(false)
const menu = useTemplateRef<InstanceType<typeof Menu>>('menu')
const actions = computed(() =>
  (Array.isArray(props.d.actions) ? (props.d.actions as { name: string; label?: string }[]) : []).map((a) => ({
    name: a.name,
    label: a.label ?? a.name,
  })),
)
const askAi = inject(askAiKey, null)
const canAsk = computed(() => !!askAi?.enabled.value)
const menuItems = computed(() => [
  ...(props.d.fullscreen !== false
    ? [
        {
          label: full.value ? 'Exit full screen' : 'Full screen',
          icon: full.value ? 'pi pi-window-minimize' : 'pi pi-window-maximize',
          command: () => (full.value = !full.value),
        },
      ]
    : []),
  ...(canAsk.value
    ? [
        {
          label: 'Ask AI about this card',
          icon: 'pi pi-sparkles',
          command: () => {
            full.value = false
            const title = props.d.title ? ` “${String(props.d.title)}”` : ''
            askAi!.ask(`About the card${title}${typeof props.d.line === 'number' ? ` (line ${props.d.line})` : ''}: `)
          },
        },
      ]
    : []),
])
const onKey = (event: KeyboardEvent) => {
  if (event.key === 'Escape') full.value = false
}
watch(full, (on) => (on ? window.addEventListener('keydown', onKey) : window.removeEventListener('keydown', onKey)))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

// --- tabs and accordion: their state is the element's value ---

const parts = computed(() => {
  const list = props.d.kind === 'tabs' ? props.d.tabs : props.d.items
  return (Array.isArray(list) ? (list as { label: unknown; children?: Declaration[] }[]) : []).map((p) => ({
    label: String(p.label),
    children: Array.isArray(p.children) ? p.children : [],
  }))
})
const selected = computed(() => {
  const n = Number(ctx.raw(props.d))
  return Number.isInteger(n) && n >= 0 && n < parts.value.length ? n : 0
})
const openParts = computed(() => {
  const list = parsed(ctx.raw(props.d))
  return new Set(Array.isArray(list) ? list.filter((n): n is number => typeof n === 'number') : [])
})
const tabButtons = useTemplateRef<HTMLButtonElement[]>('tabButtons')

function choose(i: number, focus = false) {
  ctx.change(name.value, i, true)
  if (focus) tabButtons.value?.[i]?.focus()
}
function onTabKey(event: KeyboardEvent, i: number) {
  const last = parts.value.length - 1
  const to =
    event.key === 'ArrowRight'
      ? i === last
        ? 0
        : i + 1
      : event.key === 'ArrowLeft'
        ? i === 0
          ? last
          : i - 1
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : null
  if (to === null) return
  event.preventDefault()
  choose(to, true)
}
function toggle(i: number) {
  const open = new Set(openParts.value)
  if (open.has(i)) open.delete(i)
  else open.add(i)
  ctx.change(name.value, JSON.stringify([...open].sort((a, b) => a - b)), true)
}
const partId = (i: number, what: string) => `${ctx.id(name.value)}-${what}-${i}`
</script>

<template>
  <div v-if="d.kind === 'columns'" class="app-columns-host" data-test="app-columns">
    <div
      class="app-columns"
      :class="`align-${d.align ?? 'top'}`"
      :style="{ gap: GAPS[String(d.gap ?? 'normal')] ?? GAPS.normal }"
    >
      <div v-for="(child, i) in children" :key="i" class="cell" :style="{ '--span': spanOf(child, i) }">
        <ElementView :d="child" />
      </div>
    </div>
  </div>

  <section
    v-else-if="d.kind === 'card'"
    class="app-card panel"
    :class="[tone, { toned: !!tone, full }]"
    :role="full ? 'dialog' : undefined"
    :aria-modal="full ? 'true' : undefined"
    :aria-label="full ? String(d.title ?? 'Card') : undefined"
    data-test="app-card"
  >
    <header v-if="d.title || d.subtitle || actions.length || menuItems.length" class="card-head">
      <span class="heads">
        <span v-if="d.title" class="title">{{ String(d.title) }}</span>
        <span v-if="d.subtitle" class="subtitle muted">{{ String(d.subtitle) }}</span>
      </span>
      <span class="card-actions">
        <Button
          v-for="a in actions"
          :key="a.name"
          :label="a.label"
          size="small"
          text
          :data-button="a.name"
          :disabled="ctx.disabled.value"
          @click="pressWith(ctx, a.name)"
        />
        <template v-if="menuItems.length">
          <Button
            icon="pi pi-ellipsis-h"
            size="small"
            text
            rounded
            aria-label="More"
            aria-haspopup="true"
            data-test="card-more"
            @click="menu?.toggle($event)"
          />
          <Menu ref="menu" :model="menuItems" popup />
        </template>
      </span>
    </header>
    <div class="card-body">
      <ElementList :children="children" />
    </div>
  </section>

  <section v-else-if="d.kind === 'section'" class="app-section" data-test="app-section">
    <h3 class="section-title">{{ String(d.title) }}</h3>
    <p v-if="d.subtitle" class="subtitle muted">{{ String(d.subtitle) }}</p>
    <ElementList :children="children" />
  </section>

  <div v-else-if="d.kind === 'tabs'" class="app-tabs" :data-name="name" data-test="app-tabs">
    <div class="tab-list" role="tablist">
      <button
        v-for="(p, i) in parts"
        :id="partId(i, 'tab')"
        ref="tabButtons"
        :key="i"
        type="button"
        role="tab"
        class="tab"
        :class="{ active: i === selected }"
        :aria-selected="i === selected"
        :aria-controls="partId(i, 'panel')"
        :tabindex="i === selected ? 0 : -1"
        @click="choose(i)"
        @keydown="onTabKey($event, i)"
      >
        {{ p.label }}
      </button>
    </div>
    <div :id="partId(selected, 'panel')" role="tabpanel" :aria-labelledby="partId(selected, 'tab')" class="tab-panel">
      <ElementList v-if="parts[selected]" :key="selected" :children="parts[selected]!.children" />
    </div>
  </div>

  <div v-else-if="d.kind === 'accordion'" class="app-accordion panel" :data-name="name" data-test="app-accordion">
    <div v-for="(p, i) in parts" :key="i" class="part">
      <h3 class="part-head">
        <button
          :id="partId(i, 'head')"
          type="button"
          class="part-toggle"
          :aria-expanded="openParts.has(i)"
          :aria-controls="partId(i, 'body')"
          @click="toggle(i)"
        >
          <i class="pi" :class="openParts.has(i) ? 'pi-chevron-down' : 'pi-chevron-right'" aria-hidden="true" />
          <span>{{ p.label }}</span>
        </button>
      </h3>
      <div
        v-if="openParts.has(i)"
        :id="partId(i, 'body')"
        role="region"
        :aria-labelledby="partId(i, 'head')"
        class="part-body"
      >
        <ElementList :children="p.children" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.app-columns-host {
  container-type: inline-size;
  min-width: 0;
}

.app-columns {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
}

.align-center {
  align-items: center;
}

.align-stretch > .cell {
  display: flex;
  flex-direction: column;
}

.align-stretch > .cell > :deep(*) {
  flex: 1;
}

.align-top {
  align-items: start;
}

.cell {
  grid-column: span var(--span);
  min-width: 0;
}

@container (max-width: 959px) {
  .cell {
    grid-column: span 12;
  }
}

.app-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.app-card.toned {
  border-left: 3px solid var(--chart);
}

.app-card.full {
  position: fixed;
  inset: var(--pgpm-space-3);
  z-index: 1100;
  overflow: auto;
  box-shadow: 0 8px 40px rgb(0 0 0 / 0.35);
}

.card-head {
  display: flex;
  align-items: flex-start;
  gap: var(--pgpm-space-2);
  padding: var(--pgpm-space-2) var(--pgpm-space-3) 0;
}

.heads {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  padding-top: 4px;
}

.title {
  font-weight: 600;
}

.subtitle {
  font-size: 0.857rem;
  margin: 0;
}

.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  flex: none;
}

.card-body {
  padding: var(--pgpm-space-3);
  min-width: 0;
}

.app-section {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.section-title {
  margin: var(--pgpm-space-2) 0 0;
  font-size: 1.143rem;
  font-weight: 600;
}

.tab-list {
  display: flex;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--pgpm-border);
  margin-bottom: var(--pgpm-space-3);
}

.tab {
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  color: var(--pgpm-muted);
  font: inherit;
  cursor: pointer;
}

.tab.active {
  color: var(--pgpm-text);
  border-bottom-color: var(--p-primary-color);
  font-weight: 600;
}

.tab:focus-visible,
.part-toggle:focus-visible {
  outline: 2px solid var(--p-primary-color);
  outline-offset: -2px;
}

.part + .part {
  border-top: 1px solid var(--pgpm-border);
}

.part-head {
  margin: 0;
  font-size: 1rem;
}

.part-toggle {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  width: 100%;
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  background: none;
  border: none;
  color: var(--pgpm-text);
  font: inherit;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}

.part-body {
  padding: 0 var(--pgpm-space-3) var(--pgpm-space-3);
}
</style>
