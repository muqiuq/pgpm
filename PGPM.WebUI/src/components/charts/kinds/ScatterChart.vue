<script setup lang="ts">
import { computed, inject, useTemplateRef } from 'vue'
import { chartTipKey } from '../download'
import { linear, niceExtent, trend } from '../geometry'
import type { Picked, ScatterSpec } from '../spec'
import { useWidth } from '../useWidth'

/**
 * Two scores against each other (docs/25-apps.md §6.2 `scatter`, `bubble`): a point per row, its size a third value, its
 * label beside it, the four quadrants of a split (like the matrix map's), a trend line, target lines on either axis. With up
 * to 200 points each is a stop for Tab; beyond, *Show as table* is the way through them by keyboard.
 */
const props = defineProps<{ spec: ScatterSpec }>()
const emit = defineEmits<{ pick: [picked: Picked] }>()
const tip = inject(chartTipKey, null)
const host = useTemplateRef<HTMLElement>('host')
const width = useWidth(host)
const height = computed(() => Math.max(220, Math.min(420, width.value * 0.62)))
const plot = computed(() => ({ x: 56, y: 12, w: Math.max(40, width.value - 70), h: height.value - 52 }))

const xs = computed(() => props.spec.points.map((p) => p.x))
const ys = computed(() => props.spec.points.map((p) => p.y))
const withMarks = (axis: 'x' | 'y', values: number[]) => [
  ...values,
  ...props.spec.marks
    .filter((m) => m.axis === axis)
    .flatMap((m) => [m.at, m.from, m.to].filter((v): v is number => v !== null)),
  ...(props.spec.quadrants ? [axis === 'x' ? props.spec.quadrants.x : props.spec.quadrants.y] : []),
]
const xExtent = computed(() =>
  niceExtent(Math.min(...withMarks('x', xs.value)), Math.max(...withMarks('x', xs.value)), { zero: false }),
)
const yExtent = computed(() =>
  niceExtent(Math.min(...withMarks('y', ys.value)), Math.max(...withMarks('y', ys.value)), { zero: false }),
)
const sx = computed(() => linear([xExtent.value.min, xExtent.value.max], [plot.value.x, plot.value.x + plot.value.w]))
const sy = computed(() => linear([yExtent.value.min, yExtent.value.max], [plot.value.y + plot.value.h, plot.value.y]))
const sizes = computed(() => props.spec.points.map((p) => p.size).filter((s): s is number => s !== null && s > 0))
const radius = (size: number | null) => {
  if (size === null || !sizes.value.length) return 4
  const most = Math.max(...sizes.value)
  return 3 + Math.sqrt(Math.max(0, size) / (most || 1)) * 14
}
const line = computed(() => {
  if (!props.spec.trend) return null
  const t = trend(props.spec.points)
  if (!t) return null
  const a = xExtent.value.min
  const b = xExtent.value.max
  return {
    x1: sx.value(a),
    y1: sy.value(t.slope * a + t.intercept),
    x2: sx.value(b),
    y2: sy.value(t.slope * b + t.intercept),
  }
})
const quadrants = computed(() => {
  const q = props.spec.quadrants
  if (!q) return null
  const p = plot.value
  return { x: sx.value(q.x), y: sy.value(q.y), labels: q.labels, p }
})
const focusable = computed(() => props.spec.points.length <= 200)
const text = (i: number) => {
  const p = props.spec.points[i]!
  return `${p.label ? `${p.label}\n` : ''}${props.spec.xLabel || 'x'}: ${props.spec.xFmt(p.x)}\n${props.spec.yLabel || 'y'}: ${props.spec.yFmt(p.y)}`
}
function pick(i: number) {
  if (!props.spec.clickable) return
  const p = props.spec.points[i]!
  emit('pick', { chart: props.spec.title, series: p.group, label: p.label, value: p.y, id: p.id, link: p.link })
}
</script>

<template>
  <div ref="host" class="scatter-chart">
    <svg :width="width" :height="height" role="img" :aria-label="spec.summary" data-test="scatter">
      <g v-if="quadrants">
        <line
          :x1="quadrants.x"
          :x2="quadrants.x"
          :y1="quadrants.p.y"
          :y2="quadrants.p.y + quadrants.p.h"
          class="split"
        />
        <line
          :x1="quadrants.p.x"
          :x2="quadrants.p.x + quadrants.p.w"
          :y1="quadrants.y"
          :y2="quadrants.y"
          class="split"
        />
        <text :x="quadrants.p.x + 6" :y="quadrants.p.y + 14" class="quadrant">{{ quadrants.labels.tl }}</text>
        <text :x="quadrants.p.x + quadrants.p.w - 6" :y="quadrants.p.y + 14" text-anchor="end" class="quadrant">
          {{ quadrants.labels.tr }}
        </text>
        <text :x="quadrants.p.x + 6" :y="quadrants.p.y + quadrants.p.h - 6" class="quadrant">
          {{ quadrants.labels.bl }}
        </text>
        <text
          :x="quadrants.p.x + quadrants.p.w - 6"
          :y="quadrants.p.y + quadrants.p.h - 6"
          text-anchor="end"
          class="quadrant"
        >
          {{ quadrants.labels.br }}
        </text>
      </g>
      <g>
        <template v-for="t in yExtent.ticks" :key="`y${t}`">
          <line :x1="plot.x" :x2="plot.x + plot.w" :y1="sy(t)" :y2="sy(t)" class="gridline" />
          <text :x="plot.x - 6" :y="sy(t) + 4" text-anchor="end" class="tick">{{ spec.yFmt(t) }}</text>
        </template>
        <template v-for="t in xExtent.ticks" :key="`x${t}`">
          <line :x1="sx(t)" :x2="sx(t)" :y1="plot.y" :y2="plot.y + plot.h" class="gridline" />
          <text :x="sx(t)" :y="plot.y + plot.h + 15" text-anchor="middle" class="tick">{{ spec.xFmt(t) }}</text>
        </template>
        <text v-if="spec.xLabel" :x="plot.x + plot.w" :y="height - 4" text-anchor="end" class="axis-label">
          {{ spec.xLabel }}
        </text>
        <text v-if="spec.yLabel" :x="plot.x" :y="plot.y - 2" class="axis-label" transform="">{{ spec.yLabel }}</text>
      </g>
      <g>
        <template v-for="(m, k) in spec.marks" :key="`m${k}`">
          <line
            v-if="m.at !== null"
            :x1="m.axis === 'x' ? sx(m.at) : plot.x"
            :x2="m.axis === 'x' ? sx(m.at) : plot.x + plot.w"
            :y1="m.axis === 'y' ? sy(m.at) : plot.y"
            :y2="m.axis === 'y' ? sy(m.at) : plot.y + plot.h"
            class="mark-line"
            :class="m.colour"
          />
        </template>
      </g>
      <line v-if="line" v-bind="line" class="trend" />
      <g>
        <template v-for="(p, i) in spec.points" :key="i">
          <circle
            :cx="sx(p.x)"
            :cy="sy(p.y)"
            :r="radius(p.size)"
            class="point"
            :class="[p.colour, { clickable: spec.clickable }]"
            :tabindex="focusable ? 0 : undefined"
            :role="spec.clickable ? 'button' : 'img'"
            :aria-label="text(i).replace(/\n/g, ', ')"
            @mousemove="tip?.show($event, text(i))"
            @focus="tip?.show($event, text(i))"
            @blur="tip?.hide()"
            @click="pick(i)"
            @keydown.enter.prevent="pick(i)"
          />
          <text v-if="spec.labels && p.label" :x="sx(p.x) + radius(p.size) + 3" :y="sy(p.y) + 4" class="point-label">
            {{ p.label.length > 18 ? `${p.label.slice(0, 17)}…` : p.label }}
          </text>
        </template>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.scatter-chart {
  width: 100%;
  min-width: 0;
}

svg {
  display: block;
  overflow: visible;
}

.gridline {
  stroke: var(--pgpm-chart-grid);
  opacity: 0.5;
}

.split {
  stroke: var(--pgpm-muted);
  stroke-dasharray: 4 3;
}

.tick,
.axis-label,
.quadrant,
.point-label {
  fill: var(--pgpm-muted);
  font-size: 11px;
}

.quadrant {
  font-weight: 600;
}

.point {
  fill: var(--chart);
  fill-opacity: 0.75;
  stroke: var(--pgpm-panel);
  stroke-width: 1;
  outline: none;
}

.point.clickable {
  cursor: pointer;
}

.point:focus-visible {
  stroke: var(--p-primary-color);
  stroke-width: 2;
}

.trend {
  stroke: var(--pgpm-muted);
  stroke-width: 1.5;
  stroke-dasharray: 6 4;
}

.mark-line {
  stroke: var(--chart);
  stroke-width: 1.5;
  stroke-dasharray: 5 3;
}
</style>
