<script setup lang="ts">
import { computed, inject } from 'vue'
import { shareText } from '../chartData'
import { chartTipKey } from '../download'
import { arc } from '../geometry'
import type { Picked, PieSpec } from '../spec'

/**
 * Parts of a whole (docs/25-apps.md §6.2): PLM's `pieChart` and the `donut` (its middle holding a total or a word), each
 * slice with its tooltip on hover and on focus, and the legend of each part's colour, value and share. A part of 0 is not
 * drawn but stays in the legend.
 */
const props = defineProps<{ spec: PieSpec }>()
const emit = defineEmits<{ pick: [picked: Picked] }>()
const tip = inject(chartTipKey, null)

const total = computed(() => props.spec.data.reduce((sum, p) => sum + Math.max(0, p.value), 0))
const slices = computed(() => {
  let angle = 0
  return props.spec.data
    .map((p, index) => {
      if (!(p.value > 0) || !(total.value > 0)) return null
      const sweep = (p.value / total.value) * Math.PI * 2
      const from = angle
      angle += sweep
      const whole = sweep >= Math.PI * 2 - 1e-9
      return {
        index,
        whole,
        path: whole ? '' : arc(0, 0, props.spec.inner, 1, from, angle),
      }
    })
    .filter((s): s is NonNullable<typeof s> => s !== null)
})
const text = (i: number) => {
  const p = props.spec.data[i]!
  return `${p.label}: ${props.spec.fmt(p.value)} (${shareText(p.value, total.value)})`
}
function pick(i: number) {
  if (!props.spec.clickable) return
  const p = props.spec.data[i]!
  emit('pick', { chart: props.spec.title, series: null, label: p.label, value: p.value, id: p.id, link: p.link })
}
</script>

<template>
  <div class="pie-body">
    <svg viewBox="-1.04 -1.04 2.08 2.08" class="pie" role="img" :aria-label="spec.summary" data-test="pie">
      <template v-for="slice in slices" :key="slice.index">
        <circle
          v-if="slice.whole && !spec.inner"
          r="1"
          class="slice"
          :class="spec.data[slice.index]!.colour"
          :tabindex="0"
          role="img"
          :aria-label="text(slice.index)"
          @mousemove="tip?.show($event, text(slice.index))"
          @focus="tip?.show($event, text(slice.index))"
          @blur="tip?.hide()"
          @click="pick(slice.index)"
        />
        <path
          v-else
          :d="
            slice.whole
              ? `${arc(0, 0, spec.inner, 1, 0, Math.PI)}${arc(0, 0, spec.inner, 1, Math.PI, Math.PI * 2 - 1e-6)}`
              : slice.path
          "
          class="slice"
          :class="[spec.data[slice.index]!.colour, { clickable: spec.clickable }]"
          :tabindex="0"
          :role="spec.clickable ? 'button' : 'img'"
          :aria-label="text(slice.index)"
          @mousemove="tip?.show($event, text(slice.index))"
          @focus="tip?.show($event, text(slice.index))"
          @blur="tip?.hide()"
          @click="pick(slice.index)"
          @keydown.enter.prevent="pick(slice.index)"
        />
      </template>
      <text v-if="spec.inner && spec.center" x="0" y="0.08" text-anchor="middle" class="center">{{ spec.center }}</text>
    </svg>
    <ul class="legend">
      <li v-for="(p, i) in spec.data" :key="i">
        <span class="swatch" :class="p.colour" aria-hidden="true" />
        <bdi class="label">{{ p.label }}</bdi>
        <span class="number">{{ spec.fmt(p.value) }} · {{ shareText(p.value, total) }}</span>
      </li>
    </ul>
  </div>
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
  overflow: visible;
}

.slice {
  fill: var(--chart);
  stroke: var(--pgpm-panel);
  stroke-width: 0.012;
  outline: none;
}

.slice.clickable {
  cursor: pointer;
}

.slice:focus-visible {
  stroke: var(--p-primary-color);
  stroke-width: 0.04;
}

.center {
  fill: var(--pgpm-text);
  font-size: 0.24px;
  font-weight: 600;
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
