<script setup lang="ts">
import { computed } from 'vue'
import { fileSize } from '@/components/markdown/files'
import type { Detail } from '../culling'
import type { Rect } from '../geometry'
import { resolveStyle } from '../styles'
import type { ElementRow } from '../types'

/**
 * A file on a map (doc 21 §5.2), drawn like an image and never anything heavier: a PDF as the picture of its page – a map
 * image the browser drew once when the file was added (§5.3), here from the local store like any image –, another file as
 * a tile with its type and size. A title bar above, the pages below (*12 pages · p. 1*). From far away a plain box.
 * Nothing of the file itself is read to draw it.
 */
const props = withDefaults(
  defineProps<{ element: ElementRow; frame: Rect; detail: Detail; previewUrl?: string | null }>(),
  {
    previewUrl: null,
  },
)

const style = computed(() => resolveStyle(props.element))
const config = computed(() => props.element.config ?? {})
const name = computed(() => (typeof config.value.fileName === 'string' ? config.value.fileName : ''))
const title = computed(() => config.value.title?.trim() || name.value || 'File')
/** The type's short name: PDF, DOCX, … from the file's name. */
const kind = computed(() => {
  const dot = name.value.lastIndexOf('.')
  const ext = dot > 0 ? name.value.slice(dot + 1) : ''
  return (ext || 'file').slice(0, 5).toUpperCase()
})
const size = computed(() => (typeof config.value.sizeBytes === 'number' ? fileSize(config.value.sizeBytes) : ''))
const pages = computed(() => {
  const count = config.value.pageCount
  if (!count) return size.value
  return `${count} page${count === 1 ? '' : 's'}${size.value ? ` · ${size.value}` : ''}`
})
const bar = 24
const foot = computed(() => (pages.value || config.value.page ? 20 : 0))
const clipId = computed(() => `clip-${props.element.id}`)
/** The title cut to the room the bar leaves (the type badge on the left). */
const shownTitle = computed(() => {
  const max = Math.max(3, Math.floor((props.frame.width - 52) / 7))
  return title.value.length > max ? `${title.value.slice(0, max - 1)}…` : title.value
})
const label = computed(
  () => `File: ${title.value}${kind.value ? `, ${kind.value}` : ''}${pages.value ? `, ${pages.value}` : ''}`,
)
</script>

<template>
  <g
    class="map-element file"
    :data-element-id="element.id"
    :transform="`translate(${frame.x} ${frame.y})`"
    :opacity="style.opacity"
    role="img"
    :aria-label="label"
  >
    <rect class="paper" :width="frame.width" :height="frame.height" rx="4" />
    <template v-if="detail !== 'far'">
      <template v-if="previewUrl">
        <clipPath :id="clipId">
          <rect :y="bar" :width="frame.width" :height="Math.max(1, frame.height - bar - foot)" />
        </clipPath>
        <image
          :href="previewUrl"
          :y="bar"
          :width="frame.width"
          :height="Math.max(1, frame.height - bar - foot)"
          preserveAspectRatio="xMidYMin meet"
          :clip-path="`url(#${clipId})`"
        />
      </template>
      <g v-else class="tile">
        <path
          :transform="`translate(${frame.width / 2 - 18} ${bar + (frame.height - bar - foot) / 2 - 24})`"
          d="M0 0h24l12 12v36H0z M24 0v12h12"
        />
        <text :x="frame.width / 2" :y="bar + (frame.height - bar - foot) / 2 + 6" text-anchor="middle" class="kind">
          {{ kind }}
        </text>
      </g>
      <rect class="bar" :width="frame.width" :height="bar" rx="4" />
      <text x="8" y="16" class="badge">{{ kind }}</text>
      <text :x="Math.min(48, 8 + kind.length * 8)" y="16" class="title">{{ shownTitle }}</text>
      <text v-if="foot" x="8" :y="frame.height - 6" class="pages">{{ pages }}</text>
      <text v-if="foot && config.page" :x="frame.width - 8" :y="frame.height - 6" text-anchor="end" class="pages">
        p. {{ config.page }}
      </text>
    </template>
    <rect
      class="border"
      :width="frame.width"
      :height="frame.height"
      rx="4"
      :stroke="style.strokeWidth > 0 ? style.stroke : 'var(--pgpm-border)'"
      :stroke-width="Math.max(1, style.strokeWidth)"
    />
  </g>
</template>

<style scoped>
.file {
  cursor: pointer;
}

.paper {
  fill: var(--pgpm-panel);
}

.bar {
  fill: var(--pgpm-none-soft);
}

.badge {
  fill: var(--p-primary-color);
  font-size: 11px;
  font-weight: 700;
}

.title {
  fill: var(--pgpm-text);
  font-size: 12px;
  font-weight: 600;
}

.pages {
  fill: var(--pgpm-muted);
  font-size: 11px;
}

.tile path {
  fill: var(--pgpm-none-soft);
  stroke: var(--pgpm-muted);
  stroke-width: 1.5;
}

.kind {
  fill: var(--pgpm-muted);
  font-size: 12px;
  font-weight: 700;
}

.border {
  fill: none;
}
</style>
