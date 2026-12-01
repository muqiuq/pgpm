<script setup lang="ts">
import { computed, inject, useTemplateRef } from 'vue'
import { chartTipKey } from '../download'
import { forceLayout } from '../geometry'
import type { NetworkSpec, Picked } from '../spec'
import { useWidth } from '../useWidth'

/**
 * Items and their links (docs/25-apps.md §6.2 `network`): a force layout (seeded by the nodes' ids, so the same graph lands
 * the same way every time), nodes coloured by group and sized by `size`, edges with their labels in the tooltip. Each node
 * is a stop for Tab.
 */
const props = defineProps<{ spec: NetworkSpec }>()
const emit = defineEmits<{ pick: [picked: Picked] }>()
const tip = inject(chartTipKey, null)
const host = useTemplateRef<HTMLElement>('host')
const width = useWidth(host)
const height = computed(() => Math.max(240, Math.min(480, width.value * 0.6)))
const placed = computed(() => {
  const at = forceLayout(props.spec.nodes, props.spec.edges, { width: width.value, height: height.value })
  return new Map(at.map((p) => [p.id, p]))
})
const radius = (size: number) => 5 + Math.min(14, Math.sqrt(Math.max(0, size)) * 2)
const degree = computed(() => {
  const count = new Map<string, number>()
  for (const e of props.spec.edges) {
    count.set(e.from, (count.get(e.from) ?? 0) + 1)
    count.set(e.to, (count.get(e.to) ?? 0) + 1)
  }
  return count
})
const text = (i: number) => {
  const n = props.spec.nodes[i]!
  return `${n.label}${n.group ? ` (${n.group})` : ''}\n${degree.value.get(n.id) ?? 0} links`
}
function pick(i: number) {
  if (!props.spec.clickable) return
  const n = props.spec.nodes[i]!
  emit('pick', { chart: props.spec.title, series: n.group, label: n.label, value: null, id: n.id, link: n.link })
}
</script>

<template>
  <div ref="host" class="network-chart">
    <svg :width="width" :height="height" role="img" :aria-label="spec.summary" data-test="network">
      <template v-for="(e, i) in spec.edges" :key="`e${i}`">
        <line
          v-if="placed.get(e.from) && placed.get(e.to)"
          :x1="placed.get(e.from)!.x"
          :y1="placed.get(e.from)!.y"
          :x2="placed.get(e.to)!.x"
          :y2="placed.get(e.to)!.y"
          class="edge"
          @mousemove="e.label && tip?.show($event, e.label)"
        />
      </template>
      <g
        v-for="(n, i) in spec.nodes"
        :key="n.id"
        :class="[n.colour, { clickable: spec.clickable }]"
        class="node"
        tabindex="0"
        :role="spec.clickable ? 'button' : 'img'"
        :aria-label="text(i).replace(/\n/g, ', ')"
        @mousemove="tip?.show($event, text(i))"
        @focus="tip?.show($event, text(i))"
        @blur="tip?.hide()"
        @click="pick(i)"
        @keydown.enter.prevent="pick(i)"
      >
        <circle :cx="placed.get(n.id)!.x" :cy="placed.get(n.id)!.y" :r="radius(n.size)" />
        <text v-if="spec.nodes.length <= 60" :x="placed.get(n.id)!.x + radius(n.size) + 3" :y="placed.get(n.id)!.y + 4">
          {{ n.label.length > 16 ? `${n.label.slice(0, 15)}…` : n.label }}
        </text>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.network-chart {
  width: 100%;
  min-width: 0;
}

svg {
  display: block;
  overflow: visible;
}

.edge {
  stroke: var(--pgpm-muted);
  stroke-opacity: 0.5;
  stroke-width: 1.2;
}

.node {
  outline: none;
}

.node.clickable {
  cursor: pointer;
}

.node circle {
  fill: var(--chart);
  stroke: var(--pgpm-panel);
  stroke-width: 1.5;
}

.node:focus-visible circle {
  stroke: var(--p-primary-color);
  stroke-width: 3;
}

.node text {
  fill: var(--pgpm-text);
  font-size: 11px;
}
</style>
