<script setup lang="ts">
import { computed, inject, useTemplateRef } from 'vue'
import { chartTipKey } from '../download'
import { dayText, linear } from '../geometry'
import type { Picked, TimelineSpec } from '../spec'
import { useWidth } from '../useWidth'

/**
 * What happened when (docs/25-apps.md §6.2 `timeline`): events as dots on a line of days, their labels alternating above and
 * below so that neighbours don't overlap, today's rule. Each event is a stop for Tab with its date and detail.
 */
const props = defineProps<{ spec: TimelineSpec }>()
const emit = defineEmits<{ pick: [picked: Picked] }>()
const tip = inject(chartTipKey, null)
const host = useTemplateRef<HTMLElement>('host')
const width = useWidth(host)
const height = 140
const axisY = 70
const x = computed(() =>
  linear([props.spec.from, Math.max(props.spec.from + 1, props.spec.to)], [16, width.value - 16]),
)
const text = (i: number) => {
  const e = props.spec.events[i]!
  return `${e.date}: ${e.label}${e.detail ? `\n${e.detail}` : ''}`
}
function pick(i: number) {
  if (!props.spec.clickable) return
  const e = props.spec.events[i]!
  emit('pick', { chart: props.spec.title, series: null, label: e.label, value: null, id: e.id, link: e.link })
}
</script>

<template>
  <div ref="host" class="timeline-chart">
    <svg :width="width" :height="height" role="img" :aria-label="spec.summary" data-test="timeline">
      <line :x1="16" :x2="width - 16" :y1="axisY" :y2="axisY" class="axis" />
      <text :x="16" :y="axisY + 46" class="tick">{{ dayText(spec.from) }}</text>
      <text :x="width - 16" :y="axisY + 46" text-anchor="end" class="tick">{{ dayText(spec.to) }}</text>
      <line
        v-if="spec.today !== null && spec.today >= spec.from && spec.today <= spec.to"
        :x1="x(spec.today)"
        :x2="x(spec.today)"
        :y1="axisY - 30"
        :y2="axisY + 30"
        class="today"
      />
      <g
        v-for="(e, i) in spec.events"
        :key="i"
        :class="[e.colour, { clickable: spec.clickable }]"
        class="event"
        tabindex="0"
        :role="spec.clickable ? 'button' : 'img'"
        :aria-label="text(i).replace(/\n/g, ', ')"
        @mousemove="tip?.show($event, text(i))"
        @focus="tip?.show($event, text(i))"
        @blur="tip?.hide()"
        @click="pick(i)"
        @keydown.enter.prevent="pick(i)"
      >
        <line :x1="x(e.day)" :x2="x(e.day)" :y1="axisY" :y2="i % 2 ? axisY + 18 : axisY - 18" class="stem" />
        <circle :cx="x(e.day)" :cy="axisY" r="5" class="dot" />
        <text :x="x(e.day)" :y="i % 2 ? axisY + 32 : axisY - 24" text-anchor="middle" class="event-label">
          {{ e.label.length > 18 ? `${e.label.slice(0, 17)}…` : e.label }}
        </text>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.timeline-chart {
  width: 100%;
  min-width: 0;
}

svg {
  display: block;
  overflow: visible;
}

.axis {
  stroke: var(--pgpm-muted);
}

.tick {
  fill: var(--pgpm-muted);
  font-size: 10px;
}

.today {
  stroke: var(--pgpm-fail);
  stroke-width: 1.5;
}

.event {
  outline: none;
}

.event.clickable {
  cursor: pointer;
}

.stem {
  stroke: var(--chart);
}

.dot {
  fill: var(--chart);
  stroke: var(--pgpm-panel);
  stroke-width: 1.5;
}

.event:focus-visible .dot {
  stroke: var(--p-primary-color);
  stroke-width: 2.5;
}

.event-label {
  fill: var(--pgpm-text);
  font-size: 11px;
}
</style>
