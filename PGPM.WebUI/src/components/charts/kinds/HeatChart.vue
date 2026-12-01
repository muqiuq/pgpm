<script setup lang="ts">
import { computed, inject, useTemplateRef } from 'vue'
import { chartTipKey } from '../download'
import type { HeatSpec } from '../spec'
import { useWidth } from '../useWidth'

/**
 * Values on a grid (docs/25-apps.md §6.2 `heatmap`, `calendarHeatmap`): one category across, one down, each cell coloured in
 * the sequential blue by its value (lighter is less); the calendar's cells are days, its columns weeks, Monday first. A cell
 * without a value is left blank. Each cell with a value is a stop for Tab when there are at most 400.
 */
const props = defineProps<{ spec: HeatSpec }>()
const tip = inject(chartTipKey, null)
const host = useTemplateRef<HTMLElement>('host')
const width = useWidth(host)
const left = computed(() =>
  props.spec.calendar ? 28 : Math.min(140, Math.max(40, Math.max(...props.spec.ys.map((y) => y.length), 3) * 7)),
)
const cell = computed(() => {
  const across = Math.max(1, props.spec.xs.length)
  const size = (width.value - left.value - 8) / across
  return Math.max(6, Math.min(props.spec.calendar ? 16 : 48, size))
})
const top = computed(() => (props.spec.calendar ? 16 : 22))
const height = computed(() => top.value + props.spec.ys.length * (cell.value + 2) + 4)
const step = (value: number | null) => {
  if (value === null) return null
  const span = props.spec.max - props.spec.min
  const k = span > 0 ? (value - props.spec.min) / span : 1
  return Math.max(1, Math.min(7, Math.ceil(k * 7) || 1))
}
const focusable = computed(() => props.spec.cells.filter((c) => c.value !== null).length <= 400)
const text = (i: number) => {
  const c = props.spec.cells[i]!
  return `${c.label}: ${c.value === null ? '–' : props.spec.fmt(c.value)}`
}
const xLabel = (x: string, i: number) =>
  props.spec.calendar ? (i % 4 === 0 ? x : '') : x.length > 8 ? `${x.slice(0, 7)}…` : x
</script>

<template>
  <div ref="host" class="heat-chart">
    <svg
      :width="width"
      :height="height"
      role="img"
      :aria-label="spec.summary"
      :data-test="spec.calendar ? 'calendar' : 'heatmap'"
    >
      <text
        v-for="(x, i) in spec.xs"
        :key="`x${i}`"
        :x="left + i * (cell + 2) + cell / 2"
        :y="top - 6"
        text-anchor="middle"
        class="tick"
      >
        {{ xLabel(x, i) }}
      </text>
      <text
        v-for="(yl, j) in spec.ys"
        :key="`y${j}`"
        :x="left - 6"
        :y="top + j * (cell + 2) + cell / 2 + 4"
        text-anchor="end"
        class="tick"
      >
        {{ yl.length > 18 ? `${yl.slice(0, 17)}…` : yl }}
      </text>
      <rect
        v-for="(c, i) in spec.cells"
        :key="i"
        :x="left + c.x * (cell + 2)"
        :y="top + c.y * (cell + 2)"
        :width="cell"
        :height="cell"
        rx="2"
        class="cell"
        :class="step(c.value) ? `seq-${step(c.value)}` : 'blank'"
        :tabindex="focusable && c.value !== null ? 0 : undefined"
        role="img"
        :aria-label="text(i)"
        @mousemove="tip?.show($event, text(i))"
        @focus="tip?.show($event, text(i))"
        @blur="tip?.hide()"
      />
    </svg>
  </div>
</template>

<style scoped>
.heat-chart {
  width: 100%;
  min-width: 0;
  overflow-x: auto;
}

svg {
  display: block;
}

.tick {
  fill: var(--pgpm-muted);
  font-size: 10px;
}

.cell {
  outline: none;
}

.cell:focus-visible {
  stroke: var(--p-primary-color);
  stroke-width: 2;
}

.blank {
  fill: var(--pgpm-bg);
}

.seq-1 {
  fill: var(--pgpm-chart-seq-1);
}
.seq-2 {
  fill: var(--pgpm-chart-seq-2);
}
.seq-3 {
  fill: var(--pgpm-chart-seq-3);
}
.seq-4 {
  fill: var(--pgpm-chart-seq-4);
}
.seq-5 {
  fill: var(--pgpm-chart-seq-5);
}
.seq-6 {
  fill: var(--pgpm-chart-seq-6);
}
.seq-7 {
  fill: var(--pgpm-chart-seq-7);
}
</style>
