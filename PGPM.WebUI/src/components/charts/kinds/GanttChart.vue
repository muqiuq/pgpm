<script setup lang="ts">
import { computed, inject, useTemplateRef } from 'vue'
import { chartTipKey } from '../download'
import { dayText, linear } from '../geometry'
import type { GanttSpec, Picked } from '../spec'
import { useWidth } from '../useWidth'

/**
 * A plan (docs/25-apps.md §6.2 `gantt`): a row per task with its bar from start to end (lighter when done), milestones as
 * diamonds and gates as squares on their day, rows grouped under their group's name, today's rule, and arrows for the
 * dependencies (from a task's end to the next one's start). Months along the top.
 */
const props = defineProps<{ spec: GanttSpec }>()
const emit = defineEmits<{ pick: [picked: Picked] }>()
const tip = inject(chartTipKey, null)
const host = useTemplateRef<HTMLElement>('host')
const width = useWidth(host)
const left = computed(() => Math.min(200, Math.max(80, Math.max(...props.spec.rows.map((r) => r.label.length), 6) * 7)))
const rowHeight = 24
const top = 26

interface Line {
  kind: 'group' | 'row'
  label: string
  index: number
}

const lines = computed<Line[]>(() => {
  const out: Line[] = []
  let group: string | null | undefined
  props.spec.rows.forEach((r, index) => {
    if (r.group !== null && r.group !== group) out.push({ kind: 'group', label: r.group, index: -1 })
    group = r.group
    out.push({ kind: 'row', label: r.label, index })
  })
  return out
})
const height = computed(() => top + lines.value.length * rowHeight + 6)
const x = computed(() => linear([props.spec.from, props.spec.to + 1], [left.value + 8, width.value - 8]))
const months = computed(() => {
  const out: { at: number; text: string }[] = []
  const start = new Date(dayText(props.spec.from) + 'T00:00:00Z')
  const at = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1))
  const fmt = new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' })
  for (let k = 0; k < 48; k++) {
    const day = Math.floor(at.getTime() / 86400000)
    if (day > props.spec.to) break
    if (day >= props.spec.from) out.push({ at: x.value(day), text: fmt.format(at) })
    at.setUTCMonth(at.getUTCMonth() + 1)
  }
  return out
})
const rowY = (index: number) => top + lines.value.findIndex((l) => l.kind === 'row' && l.index === index) * rowHeight
const text = (i: number) => {
  const r = props.spec.rows[i]!
  const span = r.kind === 'task' ? `${dayText(r.start)} – ${dayText(r.end)}` : dayText(r.start)
  return `${r.label}\n${span}${r.done ? ' (done)' : ''}`
}
const arrows = computed(() =>
  props.spec.dependencies
    .map((d) => {
      const a = props.spec.rows.findIndex((r) => r.id === d.from)
      const b = props.spec.rows.findIndex((r) => r.id === d.to)
      if (a < 0 || b < 0) return null
      const x1 = x.value(props.spec.rows[a]!.end + 1)
      const y1 = rowY(a) + rowHeight / 2
      const x2 = x.value(props.spec.rows[b]!.start)
      const y2 = rowY(b) + rowHeight / 2
      const mid = Math.max(x1 + 6, (x1 + x2) / 2)
      return `M${x1},${y1}H${mid}V${y2}H${x2 - 4}`
    })
    .filter((p): p is string => p !== null),
)
function pick(i: number) {
  if (!props.spec.clickable) return
  const r = props.spec.rows[i]!
  emit('pick', { chart: props.spec.title, series: r.kind, label: r.label, value: null, id: r.id, link: r.link })
}
</script>

<template>
  <div ref="host" class="gantt-chart">
    <svg :width="width" :height="height" role="img" :aria-label="spec.summary" data-test="gantt">
      <defs>
        <marker id="gantt-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0L8,4L0,8Z" class="arrow-head" />
        </marker>
      </defs>
      <g>
        <template v-for="(m, k) in months" :key="k">
          <line :x1="m.at" :x2="m.at" :y1="top - 6" :y2="height" class="gridline" />
          <text :x="m.at + 3" :y="14" class="tick">{{ m.text }}</text>
        </template>
      </g>
      <template v-for="(l, k) in lines" :key="k">
        <text v-if="l.kind === 'group'" :x="4" :y="top + k * rowHeight + 16" class="group">{{ l.label }}</text>
        <text v-else :x="12" :y="top + k * rowHeight + 16" class="label">
          {{ l.label.length > 26 ? `${l.label.slice(0, 25)}…` : l.label }}
        </text>
      </template>
      <path v-for="(a, k) in arrows" :key="`a${k}`" :d="a" class="dependency" marker-end="url(#gantt-arrow)" />
      <g
        v-for="(r, i) in spec.rows"
        :key="r.id"
        :class="[r.colour, { done: r.done, clickable: spec.clickable }]"
        class="task"
        tabindex="0"
        :role="spec.clickable ? 'button' : 'img'"
        :aria-label="text(i).replace(/\n/g, ', ')"
        @mousemove="tip?.show($event, text(i))"
        @focus="tip?.show($event, text(i))"
        @blur="tip?.hide()"
        @click="pick(i)"
        @keydown.enter.prevent="pick(i)"
      >
        <rect
          v-if="r.kind === 'task'"
          :x="x(r.start)"
          :y="rowY(i) + 5"
          :width="Math.max(3, x(r.end + 1) - x(r.start))"
          :height="rowHeight - 10"
          rx="3"
          class="bar"
        />
        <path v-else-if="r.kind === 'milestone'" :d="`M${x(r.start)},${rowY(i) + 4}l8,8l-8,8l-8,-8Z`" class="bar" />
        <rect v-else :x="x(r.start) - 7" :y="rowY(i) + 5" width="14" height="14" class="bar gate" />
      </g>
      <line
        v-if="spec.today !== null && spec.today >= spec.from && spec.today <= spec.to"
        :x1="x(spec.today)"
        :x2="x(spec.today)"
        :y1="top - 6"
        :y2="height"
        class="today"
      />
    </svg>
  </div>
</template>

<style scoped>
.gantt-chart {
  width: 100%;
  min-width: 0;
  overflow-x: auto;
}

svg {
  display: block;
}

.gridline {
  stroke: var(--pgpm-chart-grid);
  opacity: 0.5;
}

.tick {
  fill: var(--pgpm-muted);
  font-size: 10px;
}

.label {
  fill: var(--pgpm-text);
  font-size: 12px;
}

.group {
  fill: var(--pgpm-muted);
  font-size: 11px;
  font-weight: 600;
}

.task {
  outline: none;
}

.task.clickable {
  cursor: pointer;
}

.bar {
  fill: var(--chart);
}

.done .bar {
  fill-opacity: 0.45;
}

.task:focus-visible .bar {
  stroke: var(--p-primary-color);
  stroke-width: 2;
}

.gate {
  stroke: var(--pgpm-panel);
}

.today {
  stroke: var(--pgpm-fail);
  stroke-width: 1.5;
}

.dependency {
  fill: none;
  stroke: var(--pgpm-muted);
  stroke-width: 1;
}

.arrow-head {
  fill: var(--pgpm-muted);
}
</style>
