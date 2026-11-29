<script setup lang="ts">
import { computed } from 'vue'
import { iconOf } from '../icons'

/** An icon of icons.ts as a small standalone SVG (the palette, the side panel); decorative – its button names it. */
const props = withDefaults(defineProps<{ icon: string; size?: number; color?: string | null }>(), {
  size: 24,
  color: null,
})
const info = computed(() => iconOf(props.icon))
const fill = computed(() => props.color ?? info.value.color)
const paint = (value: string | undefined) => (value === 'bg' ? fill.value : (value ?? 'none'))
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <circle
      v-if="info.disc"
      cx="12"
      cy="12"
      r="11"
      :fill="fill"
      :stroke="info.outline"
      :stroke-width="info.outline ? 1 : undefined"
    />
    <g :transform="info.rotate ? `rotate(${info.rotate} 12 12)` : undefined">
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
  </svg>
</template>
