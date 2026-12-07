<script setup lang="ts">
import { computed } from 'vue'
import type { Detail } from '../culling'
import { flagColor, flagName, useFlagUrl } from '../flags'
import type { Rect } from '../geometry'
import type { ElementRow } from '../types'

/**
 * A country flag on a map (doc 32 §10): its picture in the element's frame – a rectangle, rounded or a circle (the style's
 * `shape`) – with a thin border so white flags show on white, and an optional caption under it. From far away only the
 * flag's main colour. Named for assistive technology: *Flag: Switzerland – Zurich office*.
 */
const props = defineProps<{ element: ElementRow; frame: Rect; detail: Detail }>()

const code = computed(() => (typeof props.element.config?.flag === 'string' ? props.element.config.flag : null))
const url = useFlagUrl(() => code.value)
const shape = computed(() => props.element.style?.shape ?? 'rect')
const opacity = computed(() => props.element.style?.opacity ?? 1)
const caption = computed(() => props.element.text?.trim() || null)
const label = computed(
  () => `Flag: ${code.value ? flagName(code.value) : 'unknown'}${caption.value ? ` – ${caption.value}` : ''}`,
)
const radius = computed(() =>
  shape.value === 'circle'
    ? Math.min(props.frame.width, props.frame.height) / 2
    : shape.value === 'rounded'
      ? Math.min(props.frame.width, props.frame.height) / 8
      : 0,
)
const clipId = computed(() => `flag-clip-${props.element.id}`)
</script>

<template>
  <g
    class="map-element flag"
    :data-element-id="element.id"
    :transform="`translate(${frame.x} ${frame.y})`"
    :opacity="opacity"
    role="img"
    :aria-label="label"
  >
    <defs v-if="radius">
      <clipPath :id="clipId">
        <rect :width="frame.width" :height="frame.height" :rx="radius" />
      </clipPath>
    </defs>
    <rect
      v-if="detail === 'far' || !url"
      class="field"
      :width="frame.width"
      :height="frame.height"
      :rx="radius"
      :fill="flagColor(code)"
    />
    <image
      v-else
      :href="url"
      :width="frame.width"
      :height="frame.height"
      preserveAspectRatio="xMidYMid slice"
      :clip-path="radius ? `url(#${clipId})` : undefined"
    />
    <rect class="border" :width="frame.width" :height="frame.height" :rx="radius" />
    <text
      v-if="caption && detail === 'full'"
      class="caption"
      :x="frame.width / 2"
      :y="frame.height + 14"
      text-anchor="middle"
      >{{ caption }}</text
    >
  </g>
</template>

<style scoped>
.flag {
  cursor: pointer;
}

.border {
  fill: transparent;
  stroke: var(--pgpm-border);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}

.caption {
  font-size: 12px;
  fill: var(--pgpm-text);
}
</style>
