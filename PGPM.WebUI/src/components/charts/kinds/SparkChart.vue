<script setup lang="ts">
import { computed } from 'vue'
import '../charts.css'
import { linear } from '../geometry'

/**
 * A trend in little space (docs/25-apps.md §6.2 `sparkline`; in a stat tile and a table cell too): a line through the values,
 * the last one marked, no axes. Its accessible name says the first, the last, the lowest and the highest.
 */
const props = withDefaults(
  defineProps<{
    values: readonly number[]
    colour?: string
    width?: number
    height?: number
    label?: string
    fmt?: (v: number) => string
  }>(),
  { colour: 'chart-c0', width: 96, height: 24, label: 'Trend', fmt: (v: number) => String(v) },
)
const points = computed(() => {
  const v = props.values.filter(Number.isFinite)
  if (v.length < 2) return []
  const lo = Math.min(...v)
  const hi = Math.max(...v)
  const x = linear([0, v.length - 1], [2, props.width - 3])
  const y = linear([lo === hi ? lo - 1 : lo, lo === hi ? hi + 1 : hi], [props.height - 3, 3])
  return v.map((value, i) => ({ x: x(i), y: y(value) }))
})
const path = computed(() =>
  points.value.map((p, i) => `${i ? 'L' : 'M'}${Math.round(p.x * 10) / 10},${Math.round(p.y * 10) / 10}`).join(''),
)
const name = computed(() => {
  const v = props.values.filter(Number.isFinite)
  if (!v.length) return `${props.label}: no values`
  return `${props.label}: from ${props.fmt(v[0]!)} to ${props.fmt(v[v.length - 1]!)}, lowest ${props.fmt(Math.min(...v))}, highest ${props.fmt(Math.max(...v))}`
})
</script>

<template>
  <svg
    :width="width"
    :height="height"
    class="spark"
    :class="colour"
    role="img"
    :aria-label="name"
    data-test="sparkline"
  >
    <path v-if="points.length" :d="path" class="spark-line" />
    <circle
      v-if="points.length"
      :cx="points[points.length - 1]!.x"
      :cy="points[points.length - 1]!.y"
      r="2"
      class="spark-end"
    />
  </svg>
</template>

<style scoped>
.spark {
  display: inline-block;
  vertical-align: middle;
  overflow: visible;
}

.spark-line {
  fill: none;
  stroke: var(--chart);
  stroke-width: 1.5;
}

.spark-end {
  fill: var(--chart);
}
</style>
