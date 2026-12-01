<script setup lang="ts">
import { computed } from 'vue'
import ChartFrame from './ChartFrame.vue'
import { barLayout, chartNumber, chartSummary, type ChartPoint } from './chartData'

/**
 * Bars across, one a row: its label, the bar, its value (PLM's `barChart`, docs/25-apps.md §5.4). One hue: the length
 * tells them apart. A value below 0 grows left from the zero line, in the danger colour.
 */
const props = withDefaults(defineProps<{ title?: string; data: readonly ChartPoint[]; unit?: string | null }>(), {
  title: '',
  unit: null,
})
const layout = computed(() => barLayout(props.data))
const percent = (n: number) => `${n.toFixed(2)}%`
</script>

<template>
  <ChartFrame :title="title" :data="data" :unit="unit">
    <div class="bars" role="img" :aria-label="chartSummary('Bar', title, data, unit)" data-test="bars">
      <div v-for="(p, i) in data" :key="i" class="row">
        <bdi class="label ellipsis" :title="String(p.label)">{{ String(p.label) }}</bdi>
        <div class="track">
          <span v-if="layout.negative" class="zero" :style="{ left: percent(layout.zero) }" />
          <span
            class="fill"
            :class="{ negative: layout.bars[i]!.negative }"
            :style="{ left: percent(layout.bars[i]!.left), width: percent(layout.bars[i]!.width) }"
          />
        </div>
        <span class="number">{{ chartNumber(p.value, unit) }}</span>
      </div>
    </div>
  </ChartFrame>
</template>

<style scoped>
.bars {
  display: grid;
  gap: 4px;
}

.row {
  display: grid;
  grid-template-columns: minmax(5rem, 30%) minmax(0, 1fr) max-content;
  align-items: center;
  gap: var(--pgpm-space-2);
  font-size: 0.929rem;
}

.track {
  position: relative;
  height: 12px;
}

.zero {
  position: absolute;
  top: -2px;
  bottom: -2px;
  width: 1px;
  background: var(--pgpm-muted);
}

.fill {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: 0 4px 4px 0;
  background: var(--pgpm-chart-seq-5);
  min-width: 1px;
}

.fill.negative {
  border-radius: 4px 0 0 4px;
  background: var(--pgpm-fail);
}

.number {
  color: var(--pgpm-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
</style>
