<script setup lang="ts">
import { computed } from 'vue'
import ChartShell from './ChartShell.vue'
import BoxChart from './kinds/BoxChart.vue'
import CategoryChart from './kinds/CategoryChart.vue'
import FunnelChart from './kinds/FunnelChart.vue'
import GanttChart from './kinds/GanttChart.vue'
import GaugeChart from './kinds/GaugeChart.vue'
import HeatChart from './kinds/HeatChart.vue'
import NetworkChart from './kinds/NetworkChart.vue'
import PieChart from './kinds/PieChart.vue'
import RadarChart from './kinds/RadarChart.vue'
import SankeyChart from './kinds/SankeyChart.vue'
import ScatterChart from './kinds/ScatterChart.vue'
import SparkChart from './kinds/SparkChart.vue'
import TimelineChart from './kinds/TimelineChart.vue'
import TreemapChart from './kinds/TreemapChart.vue'
import type { ChartSpec, Picked } from './spec'

/**
 * An app's chart (docs/25-apps.md §6.2): its frame (title, *Show as table*, *Download*, legend, tooltip) and the kind's
 * drawing. A click on a mark comes out as `pick`.
 */
const props = defineProps<{ spec: ChartSpec }>()
const emit = defineEmits<{ pick: [picked: Picked] }>()
const component = computed(() => {
  switch (props.spec.shape) {
    case 'category':
      return CategoryChart
    case 'pie':
      return PieChart
    case 'scatter':
      return ScatterChart
    case 'box':
      return BoxChart
    case 'heat':
      return HeatChart
    case 'gantt':
      return GanttChart
    case 'timeline':
      return TimelineChart
    case 'funnel':
      return FunnelChart
    case 'gauge':
    case 'bullet':
      return GaugeChart
    case 'radar':
      return RadarChart
    case 'treemap':
      return TreemapChart
    case 'sankey':
      return SankeyChart
    case 'network':
      return NetworkChart
    default:
      return null
  }
})
</script>

<template>
  <ChartShell :spec="spec">
    <SparkChart
      v-if="spec.shape === 'spark'"
      :values="spec.values"
      :colour="spec.colour"
      :width="240"
      :height="48"
      :label="spec.title || 'Trend'"
      :fmt="spec.fmt"
    />
    <component
      :is="component"
      v-else-if="component"
      :spec="spec as never"
      v-bind="spec.shape === 'category' && spec.height ? { height: spec.height } : {}"
      @pick="emit('pick', $event)"
    />
  </ChartShell>
</template>
