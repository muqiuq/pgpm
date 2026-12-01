<script setup lang="ts">
import { computed } from 'vue'
import ChartFrame from './ChartFrame.vue'
import { chartNumber, chartSummary, lineLayout, type ChartPoint } from './chartData'

/**
 * A line through the values in their order, left to right, with the most, the middle and the least on its axis and,
 * beneath, as many labels as fit (PLM's `lineChart`, docs/25-apps.md §5.4). Each point has its tooltip.
 */
const props = withDefaults(defineProps<{ title?: string; data: readonly ChartPoint[]; unit?: string | null }>(), {
  title: '',
  unit: null,
})
const layout = computed(() => lineLayout(props.data))
const points = computed(() => layout.value.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '))
</script>

<template>
  <ChartFrame :title="title" :data="data" :unit="unit">
    <svg
      :viewBox="`0 0 ${layout.box.width} ${layout.box.height}`"
      class="line-chart"
      role="img"
      :aria-label="chartSummary('Line', title, data, unit)"
      data-test="line"
    >
      <template v-for="(value, i) in layout.grid" :key="`g${i}`">
        <line
          :x1="layout.box.left"
          :x2="layout.box.width - layout.box.right"
          :y1="layout.y(value)"
          :y2="layout.y(value)"
          class="grid"
        />
        <text :x="layout.box.left - 6" :y="layout.y(value) + 4" text-anchor="end" class="axis">
          {{ chartNumber(value) }}
        </text>
      </template>
      <text
        v-for="index in layout.labelled"
        :key="`l${index}`"
        :x="layout.x(index)"
        :y="layout.box.height - 8"
        text-anchor="middle"
        class="axis"
      >
        {{ String(data[index]!.label).slice(0, 12) }}
      </text>
      <polyline :points="points" class="path chart-c0" />
      <circle v-for="(p, i) in layout.points" :key="`p${i}`" :cx="p.x" :cy="p.y" r="3" class="dot chart-c0">
        <title>{{ `${String(data[i]!.label)}: ${chartNumber(data[i]!.value, unit)}` }}</title>
      </circle>
    </svg>
  </ChartFrame>
</template>

<style scoped>
.line-chart {
  display: block;
  width: 100%;
  max-width: 28rem;
}

.grid {
  stroke: var(--pgpm-chart-grid);
  stroke-width: 1;
}

.axis {
  fill: var(--pgpm-muted);
  font-size: 10px;
}

.path {
  fill: none;
  stroke: var(--chart);
  stroke-width: 2;
  stroke-linejoin: round;
}

.dot {
  fill: var(--chart);
}
</style>
