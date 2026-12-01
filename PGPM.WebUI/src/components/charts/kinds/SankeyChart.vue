<script setup lang="ts">
import { computed, inject, useTemplateRef } from 'vue'
import { chartTipKey } from '../download'
import { sankey } from '../geometry'
import type { SankeySpec } from '../spec'
import { useWidth } from '../useWidth'

/**
 * Flows (docs/25-apps.md §6.2 `sankey`): conversions, status changes. Each node in the column of its longest path from a
 * source, each link a band as thick as its value; a band's tooltip names both ends and the value.
 */
const props = defineProps<{ spec: SankeySpec }>()
const tip = inject(chartTipKey, null)
const host = useTemplateRef<HTMLElement>('host')
const width = useWidth(host)
const height = 280
const margin = { left: 4, right: 110 }
const layout = computed(() =>
  sankey(props.spec.links, { width: Math.max(80, width.value - margin.left - margin.right), height: height - 8 }),
)
const colourOf = (name: string) =>
  `chart-c${
    Math.max(
      0,
      layout.value.nodes.findIndex((n) => n.name === name),
    ) % 10
  }`
const text = (i: number) => {
  const b = layout.value.bands[i]!
  return `${b.from} → ${b.to}: ${props.spec.fmt(b.value)}`
}
</script>

<template>
  <div ref="host" class="sankey-chart">
    <svg :width="width" :height="height" role="img" :aria-label="spec.summary" data-test="sankey">
      <g :transform="`translate(${margin.left},4)`">
        <path
          v-for="(b, i) in layout.bands"
          :key="i"
          :d="b.path"
          :stroke-width="b.width"
          class="band"
          :class="colourOf(b.from)"
          tabindex="0"
          role="img"
          :aria-label="text(i)"
          @mousemove="tip?.show($event, text(i))"
          @focus="tip?.show($event, text(i))"
          @blur="tip?.hide()"
        />
        <g v-for="n in layout.nodes" :key="n.name" :class="colourOf(n.name)">
          <rect :x="n.x" :y="n.y" width="12" :height="n.height" class="node" />
          <text :x="n.x + 16" :y="n.y + n.height / 2 + 4" class="name">
            {{ n.name.length > 16 ? `${n.name.slice(0, 15)}…` : n.name }} · {{ spec.fmt(n.value) }}
          </text>
        </g>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.sankey-chart {
  width: 100%;
  min-width: 0;
}

svg {
  display: block;
  overflow: visible;
}

.band {
  fill: none;
  stroke: var(--chart);
  stroke-opacity: 0.35;
  outline: none;
}

.band:hover,
.band:focus-visible {
  stroke-opacity: 0.6;
}

.node {
  fill: var(--chart);
}

.name {
  fill: var(--pgpm-text);
  font-size: 11px;
}
</style>
