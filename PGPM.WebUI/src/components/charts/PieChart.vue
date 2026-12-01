<script setup lang="ts">
import { computed } from 'vue'
import ChartFrame from './ChartFrame.vue'
import { CHART_COLOURS, chartNumber, chartSummary, pieSlices, shareText, type ChartPoint } from './chartData'

/**
 * A pie, and beside it a legend of each label's colour, value and share (PLM's `pieChart`, docs/25-apps.md §5.4). Each
 * slice has its tooltip; a slice of 0 is not drawn but stays in the legend.
 */
const props = withDefaults(defineProps<{ title?: string; data: readonly ChartPoint[]; unit?: string | null }>(), {
  title: '',
  unit: null,
})
const total = computed(() => props.data.reduce((sum, p) => sum + Math.max(0, p.value), 0))
const slices = computed(() => pieSlices(props.data))
const tip = (p: ChartPoint) =>
  `${String(p.label)}: ${chartNumber(p.value, props.unit)} (${shareText(p.value, total.value)})`
</script>

<template>
  <ChartFrame :title="title" :data="data" :unit="unit">
    <div class="pie-body">
      <svg
        viewBox="-1.02 -1.02 2.04 2.04"
        class="pie"
        role="img"
        :aria-label="chartSummary('Pie', title, data, unit)"
        data-test="pie"
      >
        <template v-for="slice in slices" :key="slice.index">
          <circle v-if="slice.whole" cx="0" cy="0" r="1" class="slice" :class="`chart-c${slice.index % CHART_COLOURS}`">
            <title>{{ tip(data[slice.index]!) }}</title>
          </circle>
          <path v-else :d="slice.path!" class="slice" :class="`chart-c${slice.index % CHART_COLOURS}`">
            <title>{{ tip(data[slice.index]!) }}</title>
          </path>
        </template>
      </svg>
      <ul class="legend">
        <li v-for="(p, i) in data" :key="i">
          <span class="swatch" :class="`chart-c${i % CHART_COLOURS}`" aria-hidden="true" />
          <bdi class="label">{{ String(p.label) }}</bdi>
          <span class="number">{{ chartNumber(p.value, unit) }} · {{ shareText(p.value, total) }}</span>
        </li>
      </ul>
    </div>
  </ChartFrame>
</template>

<style scoped>
.pie-body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--pgpm-space-4);
}

.pie {
  width: 160px;
  height: 160px;
  flex: none;
}

.slice {
  fill: var(--chart);
  stroke: var(--pgpm-panel);
  stroke-width: 0.01;
}

.legend {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 2px;
  font-size: 0.929rem;
  min-width: 0;
}

.legend li {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.swatch {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: var(--chart);
  flex: none;
}

.number {
  color: var(--pgpm-muted);
  font-variant-numeric: tabular-nums;
}
</style>
