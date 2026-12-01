<script setup lang="ts">
import { computed, inject, useTemplateRef } from 'vue'
import { chartTipKey } from '../download'
import { squarify } from '../geometry'
import type { Picked, TreemapSpec } from '../spec'
import { useWidth } from '../useWidth'

/**
 * Value by part (docs/25-apps.md §6.2 `treemap`): squarified rectangles, largest first, their area the value, coloured by
 * group; a rectangle large enough carries its label and value.
 */
const props = defineProps<{ spec: TreemapSpec }>()
const emit = defineEmits<{ pick: [picked: Picked] }>()
const tip = inject(chartTipKey, null)
const host = useTemplateRef<HTMLElement>('host')
const width = useWidth(host)
const height = computed(() => Math.max(180, Math.min(360, width.value * 0.5)))
const order = computed(() =>
  props.spec.items.map((item, index) => ({ item, index })).sort((a, b) => b.item.value - a.item.value),
)
const rects = computed(() =>
  squarify(
    order.value.map((o) => o.item.value),
    { x: 0, y: 0, width: width.value, height: height.value },
  ),
)
const text = (i: number) => {
  const it = props.spec.items[i]!
  return `${it.group ? `${it.group} · ` : ''}${it.label}: ${props.spec.fmt(it.value)}`
}
function pick(i: number) {
  if (!props.spec.clickable) return
  const it = props.spec.items[i]!
  emit('pick', {
    chart: props.spec.title,
    series: it.group,
    label: it.label,
    value: it.value,
    id: it.id,
    link: it.link,
  })
}
</script>

<template>
  <div ref="host" class="treemap-chart">
    <svg :width="width" :height="height" role="img" :aria-label="spec.summary" data-test="treemap">
      <template v-for="(o, k) in order" :key="o.index">
        <g
          v-if="rects[k]"
          :class="[o.item.colour, { clickable: spec.clickable }]"
          class="cell"
          tabindex="0"
          :role="spec.clickable ? 'button' : 'img'"
          :aria-label="text(o.index)"
          @mousemove="tip?.show($event, text(o.index))"
          @focus="tip?.show($event, text(o.index))"
          @blur="tip?.hide()"
          @click="pick(o.index)"
          @keydown.enter.prevent="pick(o.index)"
        >
          <rect
            :x="rects[k]!.x + 1"
            :y="rects[k]!.y + 1"
            :width="Math.max(0, rects[k]!.width - 2)"
            :height="Math.max(0, rects[k]!.height - 2)"
            rx="2"
          />
          <text
            v-if="rects[k]!.width > 56 && rects[k]!.height > 30"
            :x="rects[k]!.x + 6"
            :y="rects[k]!.y + 16"
            class="name"
          >
            {{
              o.item.label.length > Math.floor(rects[k]!.width / 7)
                ? `${o.item.label.slice(0, Math.max(1, Math.floor(rects[k]!.width / 7) - 1))}…`
                : o.item.label
            }}
          </text>
          <text
            v-if="rects[k]!.width > 56 && rects[k]!.height > 46"
            :x="rects[k]!.x + 6"
            :y="rects[k]!.y + 32"
            class="figure"
          >
            {{ spec.fmt(o.item.value) }}
          </text>
        </g>
      </template>
    </svg>
  </div>
</template>

<style scoped>
.treemap-chart {
  width: 100%;
  min-width: 0;
}

svg {
  display: block;
}

.cell {
  outline: none;
}

.cell.clickable {
  cursor: pointer;
}

.cell rect {
  fill: var(--chart);
}

.cell:focus-visible rect {
  stroke: var(--p-primary-color);
  stroke-width: 3;
}

.name,
.figure {
  fill: #fff;
  font-size: 11px;
  pointer-events: none;
}

.name {
  font-weight: 600;
}
</style>
