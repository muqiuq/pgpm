<script setup lang="ts">
import Button from 'primevue/button'
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  drawingCanvas,
  playDrawing,
  pointFrom,
  regionAt,
  themeColours,
  type Drawing,
  type DrawingContext,
} from '../elements/drawing'
import type { Declaration } from '../elements/registry'
import { screenContextKey } from './context'

/**
 * A `pgpm.canvas()` on the screen (PLM's canvasFigure, docs/25-apps.md §5.6): the drawing at its own size and smaller on
 * a narrower screen, painted again when its size or the theme changes; *Download PNG* under it. With `onClick`, a click is
 * a press with the point in the drawing's units and the region under it, and each region a button over the drawing that
 * shows only with focus, for the keyboard and a screen reader.
 */
const props = defineProps<{ d: Declaration }>()
const context = inject(screenContextKey)
const canvas = ref<HTMLCanvasElement | null>(null)
const drawing = computed(() => props.d.drawing as Drawing)
const pressable = computed(() => typeof props.d.onClick === 'string' && !!context)
const alt = computed(() => String(props.d.alt ?? '').trim() || 'Drawing')

const percent = (part: number, whole: number) => `${((part / whole) * 100).toFixed(3)}%`

function press(point: { x: number; y: number; region: string | null }) {
  if (!pressable.value || context?.disabled.value) return
  context?.press(String(props.d.onClick), { point: { canvas: String(props.d.name), ...point } })
}

function onClick(event: MouseEvent) {
  const el = canvas.value
  if (!el) return
  const point = pointFrom(drawing.value, el.getBoundingClientRect(), event.clientX, event.clientY)
  press({ ...point, region: regionAt(drawing.value, point.x, point.y)?.name ?? null })
}

function paint() {
  const el = canvas.value
  if (!el) return
  const d = drawing.value
  const shown = el.clientWidth || d.width
  const ratio = Math.min(4, Math.max(1, globalThis.devicePixelRatio || 1))
  const width = Math.max(1, Math.round(shown * ratio))
  const height = Math.max(1, Math.round((shown * ratio * d.height) / d.width))
  if (el.width !== width) el.width = width
  if (el.height !== height) el.height = height
  const ctx = el.getContext('2d')
  if (!ctx) return
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  playDrawing(ctx as unknown as DrawingContext, d, { colours: themeColours(), scale: width / d.width })
}

function download() {
  const colours = themeColours()
  const picture = drawingCanvas(drawing.value, { colours, background: colours.surface, scale: 3, most: 4096 })
  picture?.toBlob((blob) => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${String(props.d.name)}.png`
    link.hidden = true
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }, 'image/png')
}

let observer: ResizeObserver | null = null
onMounted(() => {
  if (typeof ResizeObserver === 'function' && canvas.value) {
    observer = new ResizeObserver(() => paint())
    observer.observe(canvas.value)
  } else requestAnimationFrame(paint)
})
onBeforeUnmount(() => observer?.disconnect())
watch(drawing, () => paint())
watch(
  () => context?.theme.value,
  () => requestAnimationFrame(paint),
)
</script>

<template>
  <figure class="app-canvas" :class="{ pressable }" :data-name="String(d.name)">
    <div class="box" :style="{ maxWidth: `${drawing.width}px` }">
      <canvas
        ref="canvas"
        :width="Math.round(drawing.width)"
        :height="Math.round(drawing.height)"
        role="img"
        :aria-label="alt"
        @click="onClick"
      />
      <template v-if="pressable">
        <button
          v-for="region in drawing.regions"
          :key="region.name"
          type="button"
          class="region"
          :aria-label="region.label"
          :data-region="region.name"
          :disabled="context?.disabled.value"
          :style="{
            left: percent(region.x, drawing.width),
            top: percent(region.y, drawing.height),
            width: percent(region.width, drawing.width),
            height: percent(region.height, drawing.height),
          }"
          @click="
            press({
              x: Math.round((region.x + region.width / 2) * 100) / 100,
              y: Math.round((region.y + region.height / 2) * 100) / 100,
              region: region.name,
            })
          "
        />
      </template>
    </div>
    <Button label="Download PNG" icon="pi pi-download" size="small" text @click="download" />
  </figure>
</template>

<style scoped>
.app-canvas {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--pgpm-space-1);
}

.box {
  position: relative;
  width: 100%;
}

canvas {
  display: block;
  width: 100%;
  height: auto;
  touch-action: manipulation;
}

.pressable canvas {
  cursor: pointer;
}

.region {
  position: absolute;
  padding: 0;
  border: none;
  background: transparent;
  pointer-events: none;
}

.region:focus-visible {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 1px;
}
</style>
