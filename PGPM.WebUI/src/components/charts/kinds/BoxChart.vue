<script setup lang="ts">
import { computed, inject, useTemplateRef } from 'vue'
import { chartTipKey } from '../download'
import { bands, linear, niceExtent } from '../geometry'
import type { BoxSpec } from '../spec'
import { useWidth } from '../useWidth'

/**
 * Distributions side by side (docs/25-apps.md §6.2 `boxPlot`): per group the box from the first to the third quartile, the
 * median across it, whiskers to the last values within 1.5 × the box, and the values beyond as dots.
 */
const props = defineProps<{ spec: BoxSpec }>()
const tip = inject(chartTipKey, null)
const host = useTemplateRef<HTMLElement>('host')
const width = useWidth(host)
const height = 240
const plot = computed(() => ({ x: 56, y: 10, w: Math.max(40, width.value - 68), h: height - 40 }))
const extent = computed(() => {
  const all = props.spec.groups.flatMap((g) => [g.stats.min, g.stats.max, ...g.stats.outliers])
  return niceExtent(Math.min(...all), Math.max(...all), { zero: false })
})
const y = computed(() => linear([extent.value.min, extent.value.max], [plot.value.y + plot.value.h, plot.value.y]))
const band = computed(() => bands(props.spec.groups.length, plot.value.w, 0.45))
const text = (i: number) => {
  const g = props.spec.groups[i]!
  const f = props.spec.fmt
  return `${g.label} (${g.stats.count})\nmedian ${f(g.stats.median)}\nquartiles ${f(g.stats.q1)} – ${f(g.stats.q3)}\nrange ${f(g.stats.min)} – ${f(g.stats.max)}`
}
</script>

<template>
  <div ref="host" class="box-chart">
    <svg :width="width" :height="height" role="img" :aria-label="spec.summary" data-test="boxplot">
      <template v-for="t in extent.ticks" :key="t">
        <line :x1="plot.x" :x2="plot.x + plot.w" :y1="y(t)" :y2="y(t)" class="gridline" />
        <text :x="plot.x - 6" :y="y(t) + 4" text-anchor="end" class="tick">{{ spec.fmt(t) }}</text>
      </template>
      <g
        v-for="(g, i) in spec.groups"
        :key="i"
        :class="g.colour"
        tabindex="0"
        role="img"
        :aria-label="text(i).replace(/\n/g, ', ')"
        class="group"
        @mousemove="tip?.show($event, text(i))"
        @focus="tip?.show($event, text(i))"
        @blur="tip?.hide()"
      >
        <line
          :x1="plot.x + band.start(i) + band.width / 2"
          :x2="plot.x + band.start(i) + band.width / 2"
          :y1="y(g.stats.min)"
          :y2="y(g.stats.max)"
          class="whisker"
        />
        <rect
          :x="plot.x + band.start(i)"
          :y="y(g.stats.q3)"
          :width="band.width"
          :height="Math.max(1, y(g.stats.q1) - y(g.stats.q3))"
          class="box"
        />
        <line
          :x1="plot.x + band.start(i)"
          :x2="plot.x + band.start(i) + band.width"
          :y1="y(g.stats.median)"
          :y2="y(g.stats.median)"
          class="median"
        />
        <circle
          v-for="(o, k) in g.stats.outliers"
          :key="k"
          :cx="plot.x + band.start(i) + band.width / 2"
          :cy="y(o)"
          r="2.5"
          class="outlier"
        />
        <text :x="plot.x + band.start(i) + band.width / 2" :y="plot.y + plot.h + 16" text-anchor="middle" class="label">
          {{ g.label.length > 14 ? `${g.label.slice(0, 13)}…` : g.label }}
        </text>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.box-chart {
  width: 100%;
  min-width: 0;
}

svg {
  display: block;
}

.gridline {
  stroke: var(--pgpm-chart-grid);
  opacity: 0.5;
}

.tick,
.label {
  fill: var(--pgpm-muted);
  font-size: 11px;
}

.label {
  fill: var(--pgpm-text);
}

.group {
  outline: none;
}

.group:focus-visible .box {
  stroke: var(--p-primary-color);
  stroke-width: 2;
}

.box {
  fill: var(--chart);
  fill-opacity: 0.3;
  stroke: var(--chart);
}

.whisker,
.median {
  stroke: var(--chart);
  stroke-width: 1.5;
}

.median {
  stroke-width: 2.5;
}

.outlier {
  fill: none;
  stroke: var(--chart);
}
</style>
