<script setup lang="ts">
import { computed, inject, useTemplateRef } from 'vue'
import { chartTipKey } from '../download'
import { bands, linear, niceExtent, stack } from '../geometry'
import type { CategorySpec, Picked } from '../spec'
import { useWidth } from '../useWidth'

/**
 * Categories against values (docs/25-apps.md §6.2): columns (`columnChart`, `histogram`), bars across (`barChart`,
 * `rankedBars`), lines and areas (`lineChart`, `areaChart`) and both on two axes (`comboChart`), grouped or stacked (also
 * to 100 %), negatives below the zero line, a waterfall's floating bars, target lines and bands. Every category is a stop
 * for Tab when the chart can be clicked or has few enough categories, with its tooltip on hover and on focus.
 */
const props = defineProps<{ spec: CategorySpec; height?: number }>()
const emit = defineEmits<{ pick: [picked: Picked] }>()
const tip = inject(chartTipKey, null)
const host = useTemplateRef<HTMLElement>('host')
const width = useWidth(host)

const horizontal = computed(() => props.spec.orient === 'bar')
const labelWidth = computed(() =>
  horizontal.value ? Math.min(160, Math.max(60, Math.max(...props.spec.data.map((d) => d.label.length), 4) * 7)) : 0,
)
const height = computed(() =>
  horizontal.value ? Math.max(80, props.spec.data.length * 26 + 32) : (props.height ?? 240),
)
const left = computed(() => (horizontal.value ? labelWidth.value + 8 : 56))
const right = computed(() => (props.spec.series.some((s) => s.axis === 'right') ? 56 : 12))
const top = 10
const bottom = computed(() => (horizontal.value ? 22 : 30))
const plot = computed(() => ({
  x: left.value,
  y: top,
  w: Math.max(40, width.value - left.value - right.value),
  h: Math.max(40, height.value - top - bottom.value),
}))

const barSeries = computed(() => props.spec.series.map((s, i) => ({ s, i })).filter((x) => x.s.type === 'bar'))
const lineSeries = computed(() => props.spec.series.map((s, i) => ({ s, i })).filter((x) => x.s.type !== 'bar'))

/** The values per category of the series on one axis, stacked or not, with the waterfall's running total. */
function valuesOn(axis: 'left' | 'right') {
  const index = props.spec.series.map((s, i) => (s.axis === axis ? i : -1)).filter((i) => i >= 0)
  if (props.spec.waterfall) {
    let run = 0
    const floats = props.spec.data.map((d, row) => {
      const v = d.values[0] ?? 0
      if (props.spec.waterfall![row]) {
        const seg: [number, number] = [Math.min(0, v), Math.max(0, v)]
        run = v
        return [seg]
      }
      const seg: [number, number] = [Math.min(run, run + v), Math.max(run, run + v)]
      run += v
      return [seg]
    })
    const all = floats.flat(2)
    return { segments: floats, min: Math.min(0, ...all), max: Math.max(0, ...all), index }
  }
  if (props.spec.stacked) {
    const rows = props.spec.data.map((d) =>
      index.map((i) => (props.spec.series[i]!.type === 'line' ? null : d.values[i]!)),
    )
    const s = stack(rows, props.spec.stacked === 'percent')
    const lines = props.spec.data.flatMap((d) =>
      index.filter((i) => props.spec.series[i]!.type === 'line').map((i) => d.values[i] ?? 0),
    )
    return { segments: s.segments, min: Math.min(s.min, ...lines), max: Math.max(s.max, ...lines), index }
  }
  const values = props.spec.data.flatMap((d) => index.map((i) => d.values[i]).filter((v): v is number => v !== null))
  return {
    segments: props.spec.data.map((d) =>
      index.map((i) => [Math.min(0, d.values[i] ?? 0), Math.max(0, d.values[i] ?? 0)] as [number, number]),
    ),
    min: Math.min(0, ...values),
    max: Math.max(0, ...values),
    index,
  }
}

const leftValues = computed(() => valuesOn('left'))
const rightValues = computed(() => valuesOn('right'))
const marksExtent = computed(() =>
  props.spec.marks
    .filter((m) => m.axis === 'y')
    .flatMap((m) => [m.at, m.from, m.to].filter((v): v is number => v !== null)),
)
const leftExtent = computed(() =>
  props.spec.stacked === 'percent'
    ? { min: Math.min(0, leftValues.value.min), max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] }
    : niceExtent(
        Math.min(leftValues.value.min, ...marksExtent.value),
        Math.max(leftValues.value.max, ...marksExtent.value),
      ),
)
const rightExtent = computed(() => niceExtent(rightValues.value.min, rightValues.value.max))

/** A value's place on the value axis (y for columns, x for bars). */
const valueAt = computed(() => {
  const p = plot.value
  const map = (extent: { min: number; max: number }) =>
    horizontal.value
      ? linear([extent.min, extent.max], [p.x, p.x + p.w])
      : linear([extent.min, extent.max], [p.y + p.h, p.y])
  return { left: map(leftExtent.value), right: map(rightExtent.value) }
})

const band = computed(() =>
  bands(
    props.spec.data.length,
    horizontal.value ? plot.value.h : plot.value.w,
    props.spec.kind === 'histogram' ? 0.04 : 0.28,
  ),
)

interface BarMark {
  key: string
  x: number
  y: number
  w: number
  h: number
  colour: string
  row: number
  series: number
}

const bars = computed<BarMark[]>(() => {
  const out: BarMark[] = []
  const p = plot.value
  const b = band.value
  const grouped = !props.spec.stacked && !props.spec.waterfall
  const shown = barSeries.value
  shown.forEach(({ s, i }, place) => {
    const axisValues = s.axis === 'right' ? rightValues.value : leftValues.value
    const scale = s.axis === 'right' ? valueAt.value.right : valueAt.value.left
    const slot = axisValues.index.indexOf(i)
    props.spec.data.forEach((d, row) => {
      const segment = axisValues.segments[row]?.[props.spec.waterfall ? 0 : slot]
      if (!segment || (d.values[i] === null && !props.spec.waterfall)) return
      const from = scale(segment[0])
      const to = scale(segment[1])
      const thickness = grouped ? b.width / shown.length : b.width
      const offset = (horizontal.value ? p.y : p.x) + b.start(row) + (grouped ? place * thickness : 0)
      const colour =
        props.spec.waterfall && !props.spec.waterfall[row] && (d.values[0] ?? 0) < 0 ? 'chart-tone-danger' : s.colour
      out.push(
        horizontal.value
          ? {
              key: `${i}-${row}`,
              x: Math.min(from, to),
              y: offset,
              w: Math.max(1, Math.abs(to - from)),
              h: Math.max(1, thickness - 1),
              colour,
              row,
              series: i,
            }
          : {
              key: `${i}-${row}`,
              x: offset,
              y: Math.min(from, to),
              w: Math.max(1, thickness - 1),
              h: Math.max(1, Math.abs(to - from)),
              colour,
              row,
              series: i,
            },
      )
    })
  })
  return out
})

const lines = computed(() =>
  lineSeries.value.map(({ s, i }) => {
    const axisValues = s.axis === 'right' ? rightValues.value : leftValues.value
    const scale = s.axis === 'right' ? valueAt.value.right : valueAt.value.left
    const slot = axisValues.index.indexOf(i)
    const stacked = !!props.spec.stacked && s.type === 'area'
    const points = props.spec.data.map((d, row) => {
      const v = d.values[i]
      if (v === null) return null
      const value = stacked ? (axisValues.segments[row]?.[slot]?.[1] ?? v) : v
      const base = stacked
        ? (axisValues.segments[row]?.[slot]?.[0] ?? 0)
        : Math.max(leftExtent.value.min, Math.min(0, leftExtent.value.max))
      const c = (horizontal.value ? plot.value.y : plot.value.x) + band.value.start(row) + band.value.width / 2
      return horizontal.value
        ? { x: scale(value), y: c, base: scale(base), row }
        : { x: c, y: scale(value), base: scale(base), row }
    })
    const present = points.filter((pt): pt is NonNullable<typeof pt> => pt !== null)
    const f = (n: number) => Math.round(n * 10) / 10
    const path = present.map((pt, k) => `${k ? 'L' : 'M'}${f(pt.x)},${f(pt.y)}`).join('')
    const area =
      s.type === 'area' && present.length
        ? `${path}${[...present]
            .reverse()
            .map((pt) => `L${f(horizontal.value ? pt.base : pt.x)},${f(horizontal.value ? pt.y : pt.base)}`)
            .join('')}Z`
        : ''
    return { s, i, path, area, points: present }
  }),
)

const zero = computed(() => valueAt.value.left(Math.max(leftExtent.value.min, Math.min(0, leftExtent.value.max))))
const ticks = computed(() =>
  leftExtent.value.ticks.map((t) => ({ t, at: valueAt.value.left(t), text: tickText(t, 'left') })),
)
const rightTicks = computed(() =>
  props.spec.series.some((s) => s.axis === 'right')
    ? rightExtent.value.ticks.map((t) => ({ t, at: valueAt.value.right(t), text: tickText(t, 'right') }))
    : [],
)

function tickText(value: number, axis: 'left' | 'right') {
  if (props.spec.stacked === 'percent' && axis === 'left') return `${Math.round(value * 100)} %`
  return (axis === 'right' ? props.spec.fmtRight : props.spec.fmt)(value)
}

const every = computed(() => {
  if (horizontal.value) return 1
  const longest = Math.max(...props.spec.data.map((d) => Math.min(14, d.label.length)), 1) * 7 + 8
  return Math.max(1, Math.ceil(longest / Math.max(1, band.value.slot)))
})
const short = (text: string) => (text.length > 14 ? `${text.slice(0, 13)}…` : text)

const marks = computed(() =>
  props.spec.marks
    .filter((m) => m.axis === 'y')
    .map((m) => {
      const s = valueAt.value.left
      return m.at !== null ? { ...m, line: s(m.at) } : { ...m, from: s(m.from ?? 0), to: s(m.to ?? 0) }
    }),
)

const focusable = computed(() => props.spec.clickable || props.spec.data.length <= 60)

function tipText(row: number, series?: number) {
  const d = props.spec.data[row]!
  const list = series === undefined ? props.spec.series.map((_, i) => i) : [series]
  const values = list
    .filter((i) => d.values[i] !== null)
    .map((i) => {
      const s = props.spec.series[i]!
      const fmt = s.axis === 'right' ? props.spec.fmtRight : props.spec.fmt
      return `${props.spec.series.length > 1 ? `${s.label}: ` : ''}${fmt(d.values[i])}`
    })
  return [d.label, ...values].join('\n')
}

function pick(row: number, series: number | null) {
  const d = props.spec.data[row]!
  emit('pick', {
    chart: props.spec.title,
    series: series === null ? null : (props.spec.series[series]?.key ?? null),
    label: d.label,
    value: series === null ? (d.values[0] ?? null) : (d.values[series] ?? null),
    id: d.id,
    link: d.link,
  })
}

const hits = computed(() =>
  props.spec.data.map((d, row) => {
    const p = plot.value
    const start = (horizontal.value ? p.y : p.x) + band.value.start(row) - (band.value.slot - band.value.width) / 2
    return horizontal.value
      ? { row, x: p.x, y: start, w: p.w, h: band.value.slot, label: d.label }
      : { row, x: start, y: p.y, w: band.value.slot, h: p.h, label: d.label }
  }),
)
</script>

<template>
  <div ref="host" class="category-chart">
    <svg
      :width="width"
      :height="height"
      :viewBox="`0 0 ${width} ${height}`"
      role="img"
      :aria-label="spec.summary"
      data-test="category"
    >
      <g class="grid">
        <template v-for="tick in ticks" :key="`t${tick.t}`">
          <line v-if="!horizontal" :x1="plot.x" :x2="plot.x + plot.w" :y1="tick.at" :y2="tick.at" class="gridline" />
          <line v-else :x1="tick.at" :x2="tick.at" :y1="plot.y" :y2="plot.y + plot.h" class="gridline" />
          <text v-if="!horizontal" :x="plot.x - 6" :y="tick.at + 4" text-anchor="end" class="tick">
            {{ tick.text }}
          </text>
          <text v-else :x="tick.at" :y="plot.y + plot.h + 15" text-anchor="middle" class="tick">{{ tick.text }}</text>
        </template>
        <text v-for="tick in rightTicks" :key="`r${tick.t}`" :x="plot.x + plot.w + 6" :y="tick.at + 4" class="tick">
          {{ tick.text }}
        </text>
      </g>
      <g class="marks">
        <template v-for="(m, k) in marks" :key="`m${k}`">
          <template v-if="'line' in m && m.line !== undefined">
            <line
              v-if="!horizontal"
              :x1="plot.x"
              :x2="plot.x + plot.w"
              :y1="m.line"
              :y2="m.line"
              class="mark-line"
              :class="m.colour"
            />
            <line
              v-else
              :x1="m.line"
              :x2="m.line"
              :y1="plot.y"
              :y2="plot.y + plot.h"
              class="mark-line"
              :class="m.colour"
            />
            <text
              v-if="m.label"
              :x="horizontal ? m.line + 4 : plot.x + plot.w - 4"
              :y="horizontal ? plot.y + 10 : m.line - 4"
              :text-anchor="horizontal ? 'start' : 'end'"
              class="mark-label"
            >
              {{ m.label }}
            </text>
          </template>
          <rect
            v-else
            :x="horizontal ? Math.min(m.from as number, m.to as number) : plot.x"
            :y="horizontal ? plot.y : Math.min(m.from as number, m.to as number)"
            :width="horizontal ? Math.abs((m.to as number) - (m.from as number)) : plot.w"
            :height="horizontal ? plot.h : Math.abs((m.to as number) - (m.from as number))"
            class="mark-band"
            :class="m.colour"
          />
        </template>
      </g>
      <g class="bars">
        <rect
          v-for="b in bars"
          :key="b.key"
          :x="b.x"
          :y="b.y"
          :width="b.w"
          :height="b.h"
          rx="2"
          class="bar"
          :class="b.colour"
          @mousemove="tip?.show($event, tipText(b.row, b.series))"
          @click="spec.clickable && pick(b.row, b.series)"
        />
      </g>
      <g class="lines">
        <template v-for="l in lines" :key="`l${l.i}`">
          <path v-if="l.area" :d="l.area" class="area" :class="l.s.colour" />
          <path :d="l.path" class="line" :class="l.s.colour" />
          <circle
            v-for="pt in l.points"
            :key="`p${l.i}-${pt.row}`"
            :cx="pt.x"
            :cy="pt.y"
            r="3"
            class="dot"
            :class="l.s.colour"
            @mousemove="tip?.show($event, tipText(pt.row, l.i))"
            @click="spec.clickable && pick(pt.row, l.i)"
          />
        </template>
      </g>
      <line v-if="!horizontal" :x1="plot.x" :x2="plot.x + plot.w" :y1="zero" :y2="zero" class="axis" />
      <line v-else :x1="zero" :x2="zero" :y1="plot.y" :y2="plot.y + plot.h" class="axis" />
      <g class="labels">
        <template v-for="h in hits" :key="`h${h.row}`">
          <text v-if="horizontal" :x="plot.x - 8" :y="h.y + h.h / 2 + 4" text-anchor="end" class="label">
            {{ short(h.label) }}
          </text>
          <text
            v-else-if="h.row % every === 0"
            :x="h.x + h.w / 2"
            :y="plot.y + plot.h + 16"
            text-anchor="middle"
            class="label"
          >
            {{ short(h.label) }}
          </text>
        </template>
      </g>
      <g class="hits">
        <rect
          v-for="h in hits"
          :key="`k${h.row}`"
          :x="h.x"
          :y="h.y"
          :width="h.w"
          :height="h.h"
          class="hit"
          :class="{ clickable: spec.clickable }"
          :tabindex="focusable ? 0 : undefined"
          :role="spec.clickable ? 'button' : 'img'"
          :aria-label="tipText(h.row).replace(/\n/g, ', ')"
          @mousemove="tip?.show($event, tipText(h.row))"
          @focus="tip?.show($event, tipText(h.row))"
          @blur="tip?.hide()"
          @click="spec.clickable && pick(h.row, spec.series.length === 1 ? 0 : null)"
          @keydown.enter.prevent="spec.clickable && pick(h.row, spec.series.length === 1 ? 0 : null)"
          @keydown.space.prevent="spec.clickable && pick(h.row, spec.series.length === 1 ? 0 : null)"
        />
      </g>
    </svg>
  </div>
</template>

<style scoped>
.category-chart {
  width: 100%;
  min-width: 0;
}

svg {
  display: block;
  overflow: visible;
}

.gridline {
  stroke: var(--pgpm-chart-grid);
  stroke-width: 1;
  opacity: 0.6;
}

.axis {
  stroke: var(--pgpm-muted);
  stroke-width: 1;
}

.tick,
.label,
.mark-label {
  fill: var(--pgpm-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.label {
  fill: var(--pgpm-text);
}

.bar {
  fill: var(--chart);
}

.line {
  fill: none;
  stroke: var(--chart);
  stroke-width: 2;
}

.area {
  fill: var(--chart);
  opacity: 0.25;
  stroke: none;
}

.dot {
  fill: var(--chart);
  stroke: var(--pgpm-panel);
  stroke-width: 1;
}

.mark-line {
  stroke: var(--chart);
  stroke-width: 1.5;
  stroke-dasharray: 5 3;
}

.mark-band {
  fill: var(--chart);
  opacity: 0.12;
}

.hit {
  fill: transparent;
  outline: none;
}

.hit.clickable {
  cursor: pointer;
}

.hit:focus-visible {
  stroke: var(--p-primary-color);
  stroke-width: 2;
}
</style>
