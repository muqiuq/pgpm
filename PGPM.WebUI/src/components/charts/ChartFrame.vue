<script setup lang="ts">
import Button from 'primevue/button'
import { ref } from 'vue'
import './charts.css'
import { chartNumber, type ChartPoint } from './chartData'

/**
 * A chart's frame (PNMTD's charts, docs/25-apps.md §6.2): its title above it, and *Show as table*, which gives the same
 * figures as a table, so that nothing is readable only as a shape. The chart itself is the slot.
 */
const props = withDefaults(
  defineProps<{ title?: string; data: readonly ChartPoint[]; unit?: string | null; labelHeader?: string }>(),
  { title: '', unit: null, labelHeader: 'Label' },
)
const table = ref(false)
const total = () => props.data.reduce((sum, p) => sum + p.value, 0)
</script>

<template>
  <figure class="pgpm-chart" data-test="chart">
    <figcaption class="pgpm-chart-head">
      <span class="pgpm-chart-title">{{ title }}</span>
      <Button
        v-if="data.length"
        :label="table ? 'Show as chart' : 'Show as table'"
        :icon="table ? 'pi pi-chart-bar' : 'pi pi-table'"
        size="small"
        text
        :aria-pressed="table"
        @click="table = !table"
      />
    </figcaption>
    <slot v-if="!table" />
    <div v-else class="table-wrap">
      <table class="pgpm-chart-table" data-test="chart-table">
        <caption class="sr-only">
          {{
            title
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col">{{ labelHeader }}</th>
            <th scope="col" class="num">{{ unit ? `Value (${unit})` : 'Value' }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(p, i) in data" :key="i">
            <th scope="row">{{ String(p.label) }}</th>
            <td class="num">{{ chartNumber(p.value) }}</td>
          </tr>
        </tbody>
        <tfoot v-if="data.length > 1">
          <tr>
            <th scope="row">Total</th>
            <td class="num">{{ chartNumber(total()) }}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  </figure>
</template>

<style scoped>
.table-wrap {
  overflow-x: auto;
}
</style>
