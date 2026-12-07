<script setup lang="ts" generic="Card extends { id: string; column: string; title: string }">
import Button from 'primevue/button'
import Menu from 'primevue/menu'
import type { MenuItem } from 'primevue/menuitem'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'

/**
 * A Kanban board (doc 32 §8): columns with their cards, a card moved by dragging it (pointer events: mouse, pen and touch),
 * by the keyboard – Space picks it up, the arrows move it, Space drops it, Escape cancels, each step said in a live region –
 * or by its *Move to →* menu. A column a card may not enter is dimmed while it is dragged, a refused drop says why. A drop
 * shows at once (an overlay until the cards from the device have it: their query may be held up to 5 s, doc 35 P57).
 * Folded columns (closed statuses) open on a click; phones show one column at a time. Each column shows 50 cards, then
 * *Show more*. The caller decides what a move means (`move`) and whether it is allowed (`canDrop`).
 */
export interface BoardColumn {
  key: string
  name: string
  color?: string | null
  /** Drawn narrow until opened (closed statuses, decision #20). */
  folded?: boolean
}

const props = defineProps<{
  columns: readonly BoardColumn[]
  cards: readonly Card[]
  label: string
  /** Whether the user may move this card at all. */
  canDrag: (card: Card) => boolean
  /** True, or why the card may not go into this column. */
  canDrop: (card: Card, column: string) => true | string
}>()
const emit = defineEmits<{
  /** Into `column`, before the card `before` (null: at the end). */
  move: [card: Card, column: string, before: string | null]
  refused: [reason: string]
  open: [card: Card]
}>()
defineSlots<{
  card(props: { card: Card }): unknown
  header?(props: { column: BoardColumn; count: number }): unknown
}>()

const PAGE = 50

// --- what is shown: the cards with this tab's own moves applied, until the device's rows carry them ---
const overlay = ref(new Map<string, { column: string; before: string | null; at: number }>())
const shownCards = computed(() => {
  const list = props.cards.map((c) => {
    const o = overlay.value.get(c.id)
    return o ? { ...c, column: o.column } : c
  })
  for (const [id, o] of overlay.value) {
    if (o.before === null) continue
    const from = list.findIndex((c) => c.id === id)
    const to = list.findIndex((c) => c.id === o.before)
    if (from < 0 || to < 0) continue
    const [card] = list.splice(from, 1)
    list.splice(
      list.findIndex((c) => c.id === o.before),
      0,
      card!,
    )
  }
  return list
})
watch(
  () => props.cards,
  (cards) => {
    const now = Date.now()
    for (const [id, o] of overlay.value) {
      const card = cards.find((c) => c.id === id)
      if (!card || card.column === o.column || now - o.at > 10_000) overlay.value.delete(id)
    }
  },
)
const byColumn = computed(() => {
  const map = new Map<string, Card[]>()
  for (const c of props.columns) map.set(c.key, [])
  for (const card of shownCards.value) (map.get(card.column) ?? map.get(props.columns[0]?.key ?? ''))?.push(card)
  return map
})
const more = ref(new Set<string>())
const opened = ref(new Set<string>())
const isFolded = (c: BoardColumn) => !!c.folded && !opened.value.has(c.key)
const visibleCards = (key: string) => {
  const list = byColumn.value.get(key) ?? []
  return more.value.has(key) ? list : list.slice(0, PAGE)
}

// --- phones: one column at a time ---
const narrow = ref(typeof matchMedia === 'function' && matchMedia('(max-width: 720px)').matches)
const phoneColumn = ref<string | null>(null)
const shownColumns = computed(() =>
  narrow.value ? props.columns.filter((c) => c.key === (phoneColumn.value ?? props.columns[0]?.key)) : props.columns,
)

// --- moving ---
const announce = ref('')
function drop(card: Card, column: string, before: string | null) {
  const allowed = props.canDrop(card, column)
  if (allowed !== true) {
    emit('refused', allowed)
    announce.value = allowed
    return
  }
  if (card.column === column && before === null && (byColumn.value.get(column) ?? []).at(-1)?.id === card.id) return
  overlay.value.set(card.id, { column, before, at: Date.now() })
  overlay.value = new Map(overlay.value)
  emit('move', card, column, before)
  announce.value = `${card.title} moved to ${props.columns.find((c) => c.key === column)?.name ?? column}.`
}

// Pointer dragging: a card follows the pointer once it moved 6 px; the column and the place under it decide the drop.
const dragging = shallowRef<{ card: Card; x: number; y: number; dx: number; dy: number; width: number } | null>(null)
const target = ref<{ column: string; before: string | null } | null>(null)
let start: { card: Card; x: number; y: number; el: HTMLElement; pointer: number } | null = null

function onPointerDown(e: PointerEvent, card: Card) {
  if (e.button !== 0 || !props.canDrag(card)) return
  start = { card, x: e.clientX, y: e.clientY, el: e.currentTarget as HTMLElement, pointer: e.pointerId }
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', cancelDrag)
}

function onPointerMove(e: PointerEvent) {
  if (!start) return
  if (!dragging.value) {
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return
    const rect = start.el.getBoundingClientRect()
    dragging.value = {
      card: start.card,
      x: e.clientX,
      y: e.clientY,
      dx: start.x - rect.left,
      dy: start.y - rect.top,
      width: rect.width,
    }
  }
  dragging.value = { ...dragging.value!, x: e.clientX, y: e.clientY }
  target.value = targetAt(e.clientX, e.clientY)
  autoscroll(e.clientX)
}

function onPointerUp() {
  const d = dragging.value
  const t = target.value
  cancelDrag()
  if (d && t) drop(d.card, t.column, t.before === d.card.id ? null : t.before)
}

function cancelDrag() {
  start = null
  dragging.value = null
  target.value = null
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', cancelDrag)
}
onBeforeUnmount(cancelDrag)

function targetAt(x: number, y: number): { column: string; before: string | null } | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-board-column]')
  if (!el) return null
  const column = el.dataset.boardColumn!
  const cards = [...el.querySelectorAll<HTMLElement>('[data-board-card]')].filter(
    (c) => c.dataset.boardCard !== dragging.value?.card.id,
  )
  const before = cards.find((c) => {
    const r = c.getBoundingClientRect()
    return y < r.top + r.height / 2
  })
  return { column, before: before?.dataset.boardCard ?? null }
}

const lanes = ref<HTMLElement | null>(null)
function autoscroll(x: number) {
  const el = lanes.value
  if (!el) return
  const r = el.getBoundingClientRect()
  if (x < r.left + 40) el.scrollLeft -= 16
  else if (x > r.right - 40) el.scrollLeft += 16
}

const dimmed = (column: string) => !!dragging.value && props.canDrop(dragging.value.card, column) !== true

// Keyboard: Space picks a card up, arrows move it (←/→ columns, ↑/↓ places), Space drops, Escape cancels.
const lifted = shallowRef<{ card: Card; column: string; index: number } | null>(null)
function onKey(e: KeyboardEvent, card: Card) {
  if (e.key === 'Enter' && !lifted.value) {
    emit('open', card)
    return
  }
  if (e.key === ' ') {
    e.preventDefault()
    if (!lifted.value) {
      if (!props.canDrag(card)) return
      const list = byColumn.value.get(card.column) ?? []
      lifted.value = { card, column: card.column, index: list.findIndex((c) => c.id === card.id) }
      announce.value = `${card.title} picked up in ${columnName(card.column)}. Arrows move it, Space drops it, Escape cancels.`
    } else {
      const { card: moving, column, index } = lifted.value
      lifted.value = null
      const list = (byColumn.value.get(column) ?? []).filter((c) => c.id !== moving.id)
      drop(moving, column, list[index]?.id ?? null)
    }
    return
  }
  if (!lifted.value) return
  if (e.key === 'Escape') {
    lifted.value = null
    announce.value = `${card.title}: move cancelled.`
    return
  }
  const at = props.columns.findIndex((c) => c.key === lifted.value!.column)
  const step: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }
  const move = step[e.key]
  if (!move) return
  e.preventDefault()
  const column = props.columns[Math.max(0, Math.min(props.columns.length - 1, at + move[0]))]!.key
  const size = (byColumn.value.get(column) ?? []).filter((c) => c.id !== lifted.value!.card.id).length
  const index = move[0] ? Math.min(lifted.value.index, size) : Math.max(0, Math.min(size, lifted.value.index + move[1]))
  lifted.value = { ...lifted.value, column, index }
  announce.value = `${columnName(column)}, place ${index + 1} of ${size + 1}${dimmed2(column) ? ' – not allowed here' : ''}.`
}
const dimmed2 = (column: string) => !!lifted.value && props.canDrop(lifted.value.card, column) !== true
const columnName = (key: string) => props.columns.find((c) => c.key === key)?.name ?? key

// The card's *Move to →* menu: every other column.
const menu = ref<InstanceType<typeof Menu> | null>(null)
const menuItems = ref<MenuItem[]>([])
function openMenu(e: Event, card: Card) {
  menuItems.value = props.columns
    .filter((c) => c.key !== card.column)
    .map((c) => {
      const allowed = props.canDrop(card, c.key)
      return {
        label: c.name,
        disabled: allowed !== true,
        title: allowed === true ? undefined : allowed,
        command: () => drop(card, c.key, null),
      }
    })
  menu.value?.toggle(e)
}
</script>

<template>
  <div class="board" :aria-label="label" role="region">
    <div v-if="narrow" class="phone-tabs" role="tablist" aria-label="Columns">
      <button
        v-for="c in columns"
        :key="c.key"
        type="button"
        role="tab"
        :aria-selected="(phoneColumn ?? columns[0]?.key) === c.key"
        @click="phoneColumn = c.key"
      >
        {{ c.name }} <span class="muted">{{ byColumn.get(c.key)?.length ?? 0 }}</span>
      </button>
    </div>
    <div ref="lanes" class="lanes">
      <section
        v-for="c in shownColumns"
        :key="c.key"
        class="column"
        :class="{ folded: isFolded(c), dimmed: dimmed(c.key), target: target?.column === c.key }"
        :data-board-column="c.key"
        :aria-label="`${c.name}, ${byColumn.get(c.key)?.length ?? 0} cards`"
      >
        <header class="column-header" :style="c.color ? { '--column': c.color } : undefined">
          <button
            v-if="isFolded(c)"
            type="button"
            class="unfold"
            :aria-label="`Open ${c.name}`"
            @click="opened.add(c.key)"
          >
            {{ c.name }} <span class="muted">{{ byColumn.get(c.key)?.length ?? 0 }}</span>
          </button>
          <slot v-else name="header" :column="c" :count="byColumn.get(c.key)?.length ?? 0">
            <h3>
              {{ c.name }} <span class="muted">{{ byColumn.get(c.key)?.length ?? 0 }}</span>
            </h3>
          </slot>
        </header>
        <ul v-if="!isFolded(c)" class="cards">
          <template v-for="card in visibleCards(c.key)" :key="card.id">
            <li v-if="target?.column === c.key && target.before === card.id" class="placeholder" aria-hidden="true" />
            <li
              class="card"
              :class="{ lifted: lifted?.card.id === card.id, ghost: dragging?.card.id === card.id }"
              :data-board-card="card.id"
              tabindex="0"
              :aria-grabbed="lifted?.card.id === card.id"
              :aria-label="card.title"
              @pointerdown="(e: PointerEvent) => onPointerDown(e, card)"
              @keydown="(e: KeyboardEvent) => onKey(e, card)"
            >
              <slot name="card" :card="card" />
              <Button
                v-if="canDrag(card)"
                icon="pi pi-arrow-right-arrow-left"
                text
                size="small"
                severity="secondary"
                class="move"
                :aria-label="`Move ${card.title} to…`"
                @pointerdown.stop
                @click.stop="(e: Event) => openMenu(e, card)"
              />
            </li>
          </template>
          <li v-if="target?.column === c.key && !target.before" class="placeholder" aria-hidden="true" />
          <li v-if="(byColumn.get(c.key)?.length ?? 0) > PAGE && !more.has(c.key)">
            <Button
              :label="`Show more (${(byColumn.get(c.key)?.length ?? 0) - PAGE})`"
              size="small"
              text
              @click="more.add(c.key)"
            />
          </li>
        </ul>
      </section>
    </div>
    <div
      v-if="dragging"
      class="drag-image card"
      :style="{
        left: `${dragging.x - dragging.dx}px`,
        top: `${dragging.y - dragging.dy}px`,
        width: `${dragging.width}px`,
      }"
      aria-hidden="true"
    >
      <slot name="card" :card="dragging.card" />
    </div>
    <Menu ref="menu" :model="menuItems" popup aria-label="Move to" />
    <div class="sr-only" aria-live="polite">{{ announce }}</div>
  </div>
</template>

<style scoped>
.board {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.lanes {
  display: flex;
  gap: var(--pgpm-space-3);
  overflow-x: auto;
  align-items: flex-start;
  padding-bottom: var(--pgpm-space-2);
}

.column {
  flex: 0 0 17rem;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  background: var(--pgpm-bg);
  border: 1px solid var(--pgpm-border);
  border-radius: 8px;
  padding: var(--pgpm-space-2);
  max-height: 75vh;
}

.column.folded {
  flex-basis: 3rem;
}

.column.dimmed {
  opacity: 0.45;
}

.column.target:not(.dimmed) {
  outline: 2px solid var(--p-primary-color);
}

.column-header {
  border-top: 3px solid var(--column, transparent);
  padding-top: 2px;
}

.column-header h3 {
  margin: 0;
  font-size: 0.875rem;
}

.unfold {
  writing-mode: vertical-rl;
  background: none;
  border: none;
  cursor: pointer;
  color: inherit;
  font-weight: 600;
}

.cards {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  overflow-y: auto;
}

.card {
  position: relative;
  background: var(--pgpm-panel);
  border: 1px solid var(--pgpm-border);
  border-radius: 6px;
  padding: var(--pgpm-space-2);
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.card:focus-visible,
.card.lifted {
  outline: 2px solid var(--p-primary-color);
}

.card.ghost {
  opacity: 0.35;
}

.card .move {
  position: absolute;
  top: 2px;
  right: 2px;
}

.placeholder {
  height: 2.5rem;
  border: 2px dashed var(--p-primary-color);
  border-radius: 6px;
}

.drag-image {
  position: fixed;
  z-index: 1000;
  pointer-events: none;
  box-shadow: 0 8px 24px rgb(0 0 0 / 25%);
  cursor: grabbing;
}

.phone-tabs {
  display: flex;
  gap: var(--pgpm-space-1);
  overflow-x: auto;
}

.phone-tabs button {
  border: 1px solid var(--pgpm-border);
  border-radius: 999px;
  background: none;
  padding: 2px 10px;
  color: inherit;
}

.phone-tabs button[aria-selected='true'] {
  background: var(--pgpm-selected-bg);
  color: var(--pgpm-selected-text);
}

.phone-tabs ~ .lanes .column {
  flex-basis: 100%;
}
</style>
