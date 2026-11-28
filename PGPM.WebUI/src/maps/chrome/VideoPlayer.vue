<script setup lang="ts">
import Button from 'primevue/button'
import Message from 'primevue/message'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { MapDataSource } from '../dataSource'
import type { VideoUpload } from '../sceneTypes'
import type { ElementRow } from '../types'
import { DEFAULT_VIDEO_SITES, formatDuration, linkSiteName, videoSiteOf } from '../videos'

/**
 * A video's player in the side panel (doc 13 §2.2–§2.3): until *Play* only the poster (or the neutral tile) and the
 * title – nothing is requested, not even the video's metadata. *Play* makes the player: the browser's own `<video>`
 * controls for an upload (streamed from PGPM with range requests, or the bytes on this device before they went up), the
 * site's player in a frame for a link (YouTube through youtube-nocookie.com). *Full screen* (and a double-click on the
 * map) plays it full screen. Offline nothing is tried: *Plays when online*.
 */
const props = withDefaults(
  defineProps<{
    element: ElementRow
    source: Pick<MapDataSource, 'videoUrl' | 'videoSites'>
    online: boolean
    posterUrl?: string | null
    upload?: VideoUpload | null
  }>(),
  { posterUrl: null, upload: null },
)

const config = computed(() => props.element.config ?? {})
const isLink = computed(() => !props.element.file_id)
const title = computed(() => config.value.title?.trim() || (isLink.value ? linkSiteName(config.value.url) : 'Video'))
const duration = computed(() => formatDuration(config.value.durationS))
const site = computed(() =>
  isLink.value ? videoSiteOf(config.value.url, props.source.videoSites?.value ?? DEFAULT_VIDEO_SITES) : null,
)

const box = ref<HTMLElement | null>(null)
const video = ref<HTMLVideoElement | null>(null)
/** The player's source once started: a URL for `<video>`, or the frame's. */
const playing = ref<{ kind: 'file' | 'frame'; src: string } | null>(null)
const problem = ref<string | null>(null)
const starting = ref(false)

/** Why it can't play now; null: it can. */
const blocked = computed(() => {
  if (!props.online) return 'Plays when online.'
  if (isLink.value && !site.value) return 'This link’s site isn’t one PGPM plays (Maps:VideoSites).'
  if (props.upload?.kind === 'elsewhere') return 'Not uploaded yet: it is still on the device it came from.'
  if (props.upload?.kind === 'failed') return 'The upload failed: it plays on the device it came from only.'
  return null
})

/** Makes the player. Answers whether it plays. */
async function play(): Promise<boolean> {
  if (playing.value) return true
  if (blocked.value || starting.value) return false
  problem.value = null
  if (isLink.value) {
    const url = new URL(site.value!.embedUrl)
    url.searchParams.set('autoplay', '1')
    playing.value = { kind: 'frame', src: url.href }
    return true
  }
  starting.value = true
  try {
    const src = props.element.file_id ? ((await props.source.videoUrl?.(props.element.file_id)) ?? null) : null
    if (!src) {
      problem.value = 'The video isn’t available here now.'
      return false
    }
    playing.value = { kind: 'file', src }
    return true
  } finally {
    starting.value = false
  }
}

async function fullscreen() {
  if (!(await play())) return
  await nextTick()
  try {
    await box.value?.requestFullscreen?.()
  } catch {
    // Not allowed here (no gesture left, an embedded browser): it plays in the panel.
  }
}

function stop() {
  video.value?.pause()
  playing.value = null
}

// Another element in the panel, or offline: the player goes (a frame would go on playing unseen).
watch(
  () => [props.element.id, props.online] as const,
  ([, online], before) => {
    if (before && (before[0] !== props.element.id || !online)) stop()
  },
)
onBeforeUnmount(stop)

function failed() {
  problem.value = 'This browser can’t play the video.'
}

defineExpose({ play, fullscreen })
</script>

<template>
  <div class="video-player" data-testid="video-player">
    <div ref="box" class="screen" :class="{ playing: !!playing }">
      <video
        v-if="playing?.kind === 'file'"
        ref="video"
        :src="playing.src"
        :poster="posterUrl ?? undefined"
        controls
        autoplay
        playsinline
        preload="auto"
        :aria-label="`Video: ${title}`"
        @error="failed"
      />
      <iframe
        v-else-if="playing?.kind === 'frame'"
        :src="playing.src"
        :title="`Video player: ${title}`"
        allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
        allowfullscreen
        referrerpolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms"
      />
      <template v-else>
        <img v-if="posterUrl" class="poster" :src="posterUrl" alt="" draggable="false" />
        <div v-else class="tile">
          <i class="pi pi-video" aria-hidden="true" />
          <span v-if="isLink">{{ linkSiteName(config.url) }}</span>
        </div>
        <button
          v-if="!blocked"
          type="button"
          class="start"
          :aria-label="`Play ${title}`"
          :disabled="starting"
          @click="play"
        >
          <i class="pi pi-play" aria-hidden="true" />
        </button>
      </template>
    </div>
    <div class="meta">
      <span class="title">{{ title }}</span>
      <span v-if="duration" class="muted">{{ duration }}</span>
      <span v-if="isLink" class="muted">{{ site?.name ?? linkSiteName(config.url) }}</span>
    </div>
    <Message v-if="blocked" severity="secondary" size="small" :closable="false" data-testid="video-blocked">
      {{ blocked }}
    </Message>
    <Message v-else-if="problem" severity="warn" size="small" :closable="false">{{ problem }}</Message>
    <div class="actions">
      <Button
        v-if="!playing"
        label="Play"
        icon="pi pi-play"
        size="small"
        :disabled="!!blocked || starting"
        :loading="starting"
        @click="play"
      />
      <Button v-else label="Stop" icon="pi pi-stop" size="small" severity="secondary" @click="stop" />
      <Button
        label="Full screen"
        icon="pi pi-window-maximize"
        size="small"
        severity="secondary"
        :disabled="!!blocked"
        @click="fullscreen"
      />
      <a v-if="isLink && config.url" :href="config.url" target="_blank" rel="noopener noreferrer" class="open">
        Open on {{ site?.name ?? linkSiteName(config.url) }} <i class="pi pi-external-link" aria-hidden="true" />
      </a>
    </div>
  </div>
</template>

<style scoped>
.video-player {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.screen {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: var(--p-border-radius-md);
  overflow: hidden;
  background: #0f172a;
}

.screen video,
.screen iframe,
.poster {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
  object-fit: contain;
}

.poster {
  object-fit: cover;
}

.screen:fullscreen video,
.screen:fullscreen iframe {
  object-fit: contain;
}

.tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--pgpm-space-2);
  height: 100%;
  color: #e2e8f0;
  font-weight: 600;
}

.tile .pi {
  font-size: 2rem;
}

.start {
  position: absolute;
  inset: 0;
  margin: auto;
  width: 3.5rem;
  height: 3.5rem;
  border-radius: 50%;
  border: 2px solid #f8fafc;
  background: rgb(15 23 42 / 65%);
  color: #f8fafc;
  font-size: 1.25rem;
  cursor: pointer;
}

.start:focus-visible {
  outline: 3px solid var(--p-primary-color);
  outline-offset: 2px;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--pgpm-space-2);
}

.title {
  font-weight: 600;
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.open {
  font-size: 0.929rem;
}
</style>
