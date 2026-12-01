<script setup lang="ts">
import { computed, inject } from 'vue'
import AppChartView from '@/components/charts/AppChartView.vue'
import type { Picked } from '@/components/charts/spec'
import type { ChartPoint } from '../elements/drawing'
import type { Declaration } from '../elements/registry'
import { chartSpec } from './chartSpec'
import { screenContextKey } from './context'
import { pressWith } from './selection'
import { openTarget } from './target'

/**
 * Every chart of an app (docs/25-apps.md §6.2), PLM's three among them: the declaration as a spec (chartSpec.ts), drawn
 * by components/charts. A click on a mark presses `onClick` with `pgpm.point = { chart, series, label, value, id }`, or
 * opens the mark's link.
 */
const props = defineProps<{ d: Declaration }>()
const ctx = inject(screenContextKey)!
const spec = computed(() => chartSpec(props.d))

function pick(picked: Picked) {
  if (typeof props.d.onClick === 'string') {
    if (ctx.disabled.value) return
    const point: ChartPoint = {
      chart: picked.chart,
      series: picked.series,
      label: picked.label,
      value: picked.value,
      id: picked.id,
    }
    pressWith(ctx, props.d.onClick, { point })
  } else if (picked.link) openTarget(ctx, picked.link)
}
</script>

<template>
  <AppChartView :spec="spec" @pick="pick" />
</template>
