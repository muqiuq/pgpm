<script setup lang="ts">
import { computed } from 'vue'
import type { HistoryOverview } from '@/api/sync'

/**
 * The History's timeline strip (docs/11 §2.3, decision #3): status changes (dots), gate decisions (diamonds) and
 * milestones done (filled dots) on a time axis from the item's creation to today, as MilestoneTimeline draws its marks.
 * A click (or Enter) jumps to the operation in the list (`select`); the selected one is ringed.
 */
const props = defineProps<{ overview: HistoryOverview; now: number; selected?: string | null }>()
const emit = defineEmits<{ select: [operation: string] }>()

const axis = 20
const kinds: Record<string, string> = { status: 'Status', decision: 'Gate decision', done: 'Done' }

const range = computed(() => {
  const from = Date.parse(props.overview.start)
  const to = Math.max(props.now, from + 60_000)
  return { from, to }
})
/** An instant's place, 2–98 % of the width. */
const x = (at: string) => {
  const share = (Date.parse(at) - range.value.from) / (range.value.to - range.value.from)
  return `${2 + Math.min(1, Math.max(0, share)) * 96}%`
}
/** The local day of an instant: "26 Nov 2026". */
const day = (at: string | number) =>
  new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

const marks = computed(() =>
  props.overview.timeline.map((t, i) => ({
    key: `${t.operation}-${i}`,
    operation: t.operation,
    x: x(t.at),
    kind: t.kind,
    label: `${kinds[t.kind] ?? t.kind}: ${t.label}, ${day(t.at)}`,
  })),
)
const ends = computed(() => ({
  from: day(range.value.from),
  to: 'Today',
}))
</script>

<template>
  <figure v-if="marks.length" class="history-timeline" data-testid="history-timeline">
    <svg
      width="100%"
      height="40"
      role="group"
      aria-label="Timeline: status changes, gate decisions and milestones done"
    >
      <line class="axis" x1="2%" x2="98%" :y1="axis" :y2="axis" />
      <svg
        v-for="m in marks"
        :key="m.key"
        :x="m.x"
        :y="axis"
        overflow="visible"
        :class="['mark', m.kind, { selected: m.operation === selected }]"
        role="button"
        tabindex="0"
        :aria-label="m.label"
        @click="emit('select', m.operation)"
        @keydown.enter.prevent="emit('select', m.operation)"
      >
        <title>{{ m.label }}</title>
        <rect v-if="m.kind === 'decision'" x="-6" y="-6" width="12" height="12" transform="rotate(45)" />
        <circle v-else r="6" />
      </svg>
    </svg>
    <figcaption class="muted">
      <span>{{ ends.from }}</span>
      <span>{{ ends.to }}</span>
    </figcaption>
  </figure>
</template>

<style scoped>
.history-timeline {
  margin: 0;
}

svg {
  display: block;
}

.axis {
  stroke: var(--pgpm-border);
  stroke-width: 2;
}

.mark {
  --mark: var(--p-primary-color);
  cursor: pointer;
  outline: none;
}

.mark rect,
.mark circle {
  fill: var(--pgpm-panel);
  stroke: var(--mark);
  stroke-width: 2;
}

.mark.done {
  --mark: var(--pgpm-ok);
}

.mark.done circle {
  fill: var(--mark);
}

.mark.decision {
  --mark: var(--pgpm-warn);
}

.mark.selected rect,
.mark.selected circle,
.mark:focus-visible rect,
.mark:focus-visible circle {
  stroke-width: 4;
}

figcaption {
  display: flex;
  justify-content: space-between;
  gap: var(--pgpm-space-2);
  font-size: 0.786rem;
}
</style>
