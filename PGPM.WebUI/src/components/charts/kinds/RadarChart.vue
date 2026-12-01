<script setup lang="ts">
import { computed, inject } from 'vue'
import { chartTipKey } from '../download'
import { polar } from '../geometry'
import type { RadarSpec } from '../spec'

/**
 * Several ratings at once (docs/25-apps.md §6.2 `radar`): an axis per rating from the middle (0) to the edge (`max`), rings
 * at each quarter, and a polygon per series, its points' tooltips on hover and on focus. A value missing is drawn at 0.
 */
const props = defineProps<{ spec: RadarSpec }>()
const tip = inject(chartTipKey, null)
const size = 300
const c = size / 2
const r = size / 2 - 56
const n = computed(() => props.spec.axes.length)
const point = (value: number | null, i: number) =>
  polar(c, c, (Math.max(0, Math.min(props.spec.max, value ?? 0)) / (props.spec.max || 1)) * r, i, n.value)
const ring = (k: number) =>
  props.spec.axes
    .map((_, i) => polar(c, c, r * k, i, n.value))
    .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join('') + 'Z'
const shape = (values: (number | null)[]) =>
  values
    .map((v, i) => point(v, i))
    .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join('') + 'Z'
const text = (s: number, i: number) => {
  const series = props.spec.series[s]!
  return `${props.spec.series.length > 1 ? `${series.label}\n` : ''}${props.spec.axes[i]}: ${series.values[i] === null ? '–' : props.spec.fmt(series.values[i])}`
}
</script>

<template>
  <svg :viewBox="`0 0 ${size} ${size}`" class="radar" role="img" :aria-label="spec.summary" data-test="radar">
    <path v-for="k in [0.25, 0.5, 0.75, 1]" :key="k" :d="ring(k)" class="ring" />
    <template v-for="(axis, i) in spec.axes" :key="i">
      <line :x1="c" :y1="c" :x2="polar(c, c, r, i, n).x" :y2="polar(c, c, r, i, n).y" class="spoke" />
      <text
        :x="polar(c, c, r + 14, i, n).x"
        :y="polar(c, c, r + 14, i, n).y + 4"
        :text-anchor="
          Math.abs(polar(c, c, r + 14, i, n).x - c) < 4 ? 'middle' : polar(c, c, r + 14, i, n).x > c ? 'start' : 'end'
        "
        class="axis"
      >
        {{ axis.length > 16 ? `${axis.slice(0, 15)}…` : axis }}
      </text>
    </template>
    <g v-for="(s, si) in spec.series" :key="si" :class="s.colour">
      <path :d="shape(s.values)" class="shape" />
      <circle
        v-for="(v, i) in s.values"
        :key="i"
        :cx="point(v, i).x"
        :cy="point(v, i).y"
        r="3.5"
        class="dot"
        tabindex="0"
        role="img"
        :aria-label="text(si, i).replace(/\n/g, ', ')"
        @mousemove="tip?.show($event, text(si, i))"
        @focus="tip?.show($event, text(si, i))"
        @blur="tip?.hide()"
      />
    </g>
  </svg>
</template>

<style scoped>
.radar {
  width: 300px;
  max-width: 100%;
  display: block;
  overflow: visible;
}

.ring,
.spoke {
  fill: none;
  stroke: var(--pgpm-chart-grid);
  opacity: 0.7;
}

.axis {
  fill: var(--pgpm-muted);
  font-size: 10px;
}

.shape {
  fill: var(--chart);
  fill-opacity: 0.18;
  stroke: var(--chart);
  stroke-width: 2;
}

.dot {
  fill: var(--chart);
  outline: none;
}

.dot:focus-visible {
  stroke: var(--p-primary-color);
  stroke-width: 2;
}
</style>
