<script setup lang="ts">
import { computed } from 'vue'
import type { Detail } from '../culling'
import type { Rect } from '../geometry'
import { iconOf } from '../icons'
import { cssColor } from '../cards'
import type { ElementRow } from '../types'

/**
 * An icon on a map (doc 21 §7): one of the eleven symbols of icons.ts, drawn as plain SVG in its square frame – its colour
 * or the one the style editor set, its opacity –, with an optional caption under it (the element's text). From far away
 * only its coloured disc. Named for assistive technology: *Icon: Accepted – Approved by the CFO*.
 */
const props = defineProps<{ element: ElementRow; frame: Rect; detail: Detail }>()

const info = computed(() => iconOf(props.element.config?.icon))
const color = computed(() => cssColor(props.element.style?.fill) ?? info.value.color)
const opacity = computed(() => props.element.style?.opacity ?? 1)
const scale = computed(() => Math.min(props.frame.width, props.frame.height) / 24)
const caption = computed(() => props.element.text?.trim() || null)
const label = computed(() => `Icon: ${info.value.label}${caption.value ? ` – ${caption.value}` : ''}`)
const paint = (value: string | undefined) => (value === 'bg' ? color.value : (value ?? 'none'))
</script>

<template>
  <g
    class="map-element icon"
    :data-element-id="element.id"
    :transform="`translate(${frame.x} ${frame.y})`"
    :opacity="opacity"
    role="img"
    :aria-label="label"
  >
    <rect class="hit" :width="frame.width" :height="frame.height" />
    <g :transform="`scale(${scale})`">
      <circle
        v-if="info.disc || detail === 'far'"
        cx="12"
        cy="12"
        r="11"
        :fill="color"
        :stroke="info.outline"
        :stroke-width="info.outline ? 1 : undefined"
      />
      <g v-if="detail !== 'far'" :transform="info.rotate ? `rotate(${info.rotate} 12 12)` : undefined">
        <template v-for="(shape, i) in info.shapes" :key="i">
          <circle
            v-if="shape.circle"
            :cx="shape.circle.cx"
            :cy="shape.circle.cy"
            :r="shape.circle.r"
            :fill="paint(shape.fill)"
          />
          <path
            v-else
            :d="shape.d"
            :fill="paint(shape.fill)"
            :stroke="shape.stroke ? paint(shape.stroke) : undefined"
            :stroke-width="shape.width"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </template>
      </g>
    </g>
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
.icon {
  cursor: pointer;
}

.hit {
  fill: transparent;
}

.caption {
  fill: var(--pgpm-text);
  font-size: 12px;
}
</style>
