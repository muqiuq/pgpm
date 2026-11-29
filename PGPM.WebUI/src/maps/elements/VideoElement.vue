<script setup lang="ts">
import { computed } from 'vue'
import type { Detail } from '../culling'
import type { Rect } from '../geometry'
import type { VideoUpload } from '../sceneTypes'
import { resolveStyle } from '../styles'
import type { ElementRow } from '../types'
import { formatDuration, linkSiteName } from '../videos'

/**
 * A video (doc 13 §2.2–§2.3), drawn like an image and never a player: its poster (a map image, from the local store) or
 * a neutral tile at once when there is none here – the site's name for a link –, a play button, the title and the
 * duration on top, and below what keeps it from playing: the upload's progress, *Uploads when online*, *Plays when
 * online*. Nothing of the video itself is asked for. Resizable, with an optional border, as images – and like an image
 * clipped only with rounded corners (or a link's site name without a poster): the poster fills its own box (`slice`), the
 * bars and the cut title stay inside the frame.
 */
const props = withDefaults(
  defineProps<{
    element: ElementRow
    frame: Rect
    detail: Detail
    posterUrl?: string | null
    /** The upload's state (uploads only); none: on the server. */
    upload?: VideoUpload | null
    online?: boolean
  }>(),
  { posterUrl: null, upload: null, online: true },
)

const style = computed(() => resolveStyle(props.element))
const clipId = computed(() => `clip-${props.element.id}`)
const config = computed(() => props.element.config ?? {})
const link = computed(() => !props.element.file_id)
const title = computed(() => config.value.title?.trim() || (link.value ? linkSiteName(config.value.url) : 'Video'))
const duration = computed(() => formatDuration(config.value.durationS))
const far = computed(() => props.detail === 'far')
/** Clipped with rounded corners, or when a link's site name (of any length) shows instead of a poster. */
const clipped = computed(() => style.value.radius > 0 || (!props.posterUrl && link.value))

/** The title cut to the room the bar leaves (the duration's on the right). */
const shownTitle = computed(() => {
  const room = props.frame.width - 44 - (duration.value ? duration.value.length * 7 + 12 : 0)
  const max = Math.max(3, Math.floor(room / 7))
  return title.value.length > max ? `${title.value.slice(0, max - 1)}…` : title.value
})

/** What the element says below: why it doesn't play now, or how its upload goes. */
const note = computed<{ text: string; tone: 'info' | 'warn' | 'fail'; progress?: number } | null>(() => {
  const u = props.upload
  if (u?.kind === 'uploading')
    return { text: `Uploading ${Math.round(u.progress * 100)} %`, tone: 'info', progress: u.progress }
  if (u?.kind === 'failed') return { text: 'Upload failed', tone: 'fail' }
  if (u?.kind === 'queued') return { text: props.online ? 'Waiting to upload' : 'Uploads when online', tone: 'warn' }
  if (u?.kind === 'elsewhere') return { text: 'Not uploaded yet', tone: 'warn' }
  return props.online ? null : { text: 'Plays when online', tone: 'info' }
})
const playRadius = computed(() => Math.max(8, Math.min(26, props.frame.width / 9, props.frame.height / 5)))
const label = computed(
  () =>
    `Video: ${title.value}${duration.value ? ` (${duration.value})` : ''}${link.value ? `, ${linkSiteName(config.value.url)}` : ''}${note.value ? `. ${note.value.text}` : ''}`,
)
</script>

<template>
  <g
    class="map-element video"
    :data-element-id="element.id"
    role="button"
    :aria-label="label"
    :transform="`translate(${frame.x} ${frame.y})`"
    :opacity="style.opacity"
  >
    <clipPath v-if="clipped" :id="clipId">
      <rect :width="frame.width" :height="frame.height" :rx="style.radius" />
    </clipPath>
    <g :clip-path="clipped ? `url(#${clipId})` : undefined">
      <rect class="tile" :width="frame.width" :height="frame.height" />
      <image
        v-if="posterUrl"
        :href="posterUrl"
        :width="frame.width"
        :height="frame.height"
        preserveAspectRatio="xMidYMid slice"
      />
      <text
        v-else-if="!far && link"
        class="site"
        :x="frame.width / 2"
        :y="frame.height / 2 + playRadius + 18"
        text-anchor="middle"
      >
        {{ linkSiteName(config.url) }}
      </text>
      <template v-if="!far">
        <rect class="bar" :width="frame.width" height="28" />
        <path class="bar-icon" d="M 10 8 L 10 20 L 20 14 Z" />
        <text class="title" x="28" y="14" dominant-baseline="central">{{ shownTitle }}</text>
        <text
          v-if="duration"
          class="duration"
          :x="frame.width - 10"
          y="14"
          text-anchor="end"
          dominant-baseline="central"
        >
          {{ duration }}
        </text>
        <g class="play" :transform="`translate(${frame.width / 2} ${frame.height / 2})`">
          <circle :r="playRadius" />
          <path
            :d="`M ${-playRadius * 0.32} ${-playRadius * 0.45} L ${-playRadius * 0.32} ${playRadius * 0.45} L ${playRadius * 0.48} 0 Z`"
          />
        </g>
        <g v-if="note" class="note" :class="note.tone" :transform="`translate(0 ${frame.height - 24})`">
          <rect :width="frame.width" height="24" />
          <rect v-if="note.progress !== undefined" class="progress" :width="frame.width * note.progress" height="3" />
          <text :x="frame.width / 2" y="13" text-anchor="middle" dominant-baseline="central">{{ note.text }}</text>
        </g>
      </template>
    </g>
    <rect
      v-if="style.strokeWidth > 0"
      class="border"
      :width="frame.width"
      :height="frame.height"
      :rx="style.radius"
      :stroke="style.stroke"
      :stroke-width="style.strokeWidth"
      :stroke-dasharray="style.dash"
    />
  </g>
</template>

<style scoped>
.video {
  cursor: pointer;
}

.tile {
  fill: #1e293b;
}

.site {
  fill: #e2e8f0;
  font-size: 14px;
  font-weight: 600;
  pointer-events: none;
}

.bar {
  fill: rgb(15 23 42 / 72%);
}

.bar-icon {
  fill: #f8fafc;
}

.title,
.duration {
  fill: #f8fafc;
  font-size: 13px;
  font-weight: 600;
  pointer-events: none;
}

.duration {
  font-weight: 500;
  font-feature-settings: 'tnum';
}

.play circle {
  fill: rgb(15 23 42 / 62%);
  stroke: #f8fafc;
  stroke-width: 2;
}

.play path {
  fill: #f8fafc;
}

.note rect {
  fill: rgb(15 23 42 / 80%);
}

.note .progress {
  fill: #60a5fa;
}

.note text {
  fill: #f8fafc;
  font-size: 12px;
  pointer-events: none;
}

.note.warn text {
  fill: #fde68a;
}

.note.fail text {
  fill: #fecaca;
}

.border {
  fill: none;
}
</style>
