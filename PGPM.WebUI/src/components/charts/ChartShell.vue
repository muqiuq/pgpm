<script setup lang="ts">
import Button from 'primevue/button'
import Menu from 'primevue/menu'
import { computed, provide, ref, useTemplateRef } from 'vue'
import './charts.css'
import { chartTipKey, fileName, pngOf, save, standaloneSvg } from './download'
import { tableCsv, type ChartCommon } from './spec'

/**
 * The frame of the apps' charts (docs/25-apps.md §6.2): the title and subtitle, *Show as table* (the same figures, so that
 * nothing is readable only as a shape), *Download* as PNG, SVG or CSV, the legend of the series, and the tooltip its marks
 * show on hover and on focus. An empty chart says why instead of drawing an empty box.
 */
const props = defineProps<{ spec: ChartCommon }>()
const table = ref(false)
const body = useTemplateRef<HTMLElement>('body')
const menu = useTemplateRef<InstanceType<typeof Menu>>('menu')
const tip = ref<{ text: string; x: number; y: number } | null>(null)

provide(chartTipKey, {
  show(event: Event, text: string) {
    const host = body.value
    const target = event.target as Element | null
    if (!host || !target) return
    const box = host.getBoundingClientRect()
    const mouse = event as MouseEvent
    const at =
      typeof mouse.clientX === 'number' && mouse.clientX
        ? { x: mouse.clientX - box.left, y: mouse.clientY - box.top }
        : (() => {
            const own = target.getBoundingClientRect()
            return { x: own.left + own.width / 2 - box.left, y: own.top - box.top }
          })()
    tip.value = { text, x: Math.max(0, Math.min(box.width - 8, at.x)), y: Math.max(0, at.y) }
  },
  hide() {
    tip.value = null
  },
})

const name = computed(() => fileName(props.spec.title, props.spec.kind))

function svg(): SVGSVGElement | null {
  return body.value?.querySelector('svg') ?? null
}

async function download(kind: 'png' | 'svg' | 'csv') {
  if (kind === 'csv') {
    save(`${name.value}.csv`, new Blob([`﻿${tableCsv(props.spec.table)}`], { type: 'text/csv;charset=utf-8' }))
    return
  }
  const element = svg()
  if (!element) return
  const text = standaloneSvg(element)
  if (kind === 'svg') {
    save(`${name.value}.svg`, new Blob([text], { type: 'image/svg+xml' }))
    return
  }
  const box = element.getBoundingClientRect()
  const background = getComputedStyle(document.documentElement).getPropertyValue('--pgpm-panel').trim() || '#ffffff'
  save(`${name.value}.png`, await pngOf(text, box.width || 640, box.height || 320, background))
}

const items = computed(() => [
  { label: 'PNG', icon: 'pi pi-image', command: () => void download('png'), disabled: !!props.spec.empty },
  { label: 'SVG', icon: 'pi pi-file', command: () => void download('svg'), disabled: !!props.spec.empty },
  { label: 'CSV', icon: 'pi pi-table', command: () => void download('csv'), disabled: !props.spec.table.rows.length },
])
</script>

<template>
  <figure class="pgpm-chart chart-shell" :data-test="`chart-${spec.kind}`" :data-kind="spec.kind">
    <figcaption class="pgpm-chart-head">
      <span class="heads">
        <span v-if="spec.title" class="pgpm-chart-title">{{ spec.title }}</span>
        <span v-if="spec.subtitle" class="subtitle muted">{{ spec.subtitle }}</span>
      </span>
      <span v-if="!spec.empty" class="actions">
        <Button
          :label="table ? 'Show as chart' : 'Show as table'"
          :icon="table ? 'pi pi-chart-bar' : 'pi pi-table'"
          size="small"
          text
          :aria-pressed="table"
          data-test="chart-table-toggle"
          @click="table = !table"
        />
        <Button
          icon="pi pi-download"
          size="small"
          text
          aria-label="Download"
          aria-haspopup="true"
          data-test="chart-download"
          @click="menu?.toggle($event)"
        />
        <Menu ref="menu" :model="items" popup />
      </span>
    </figcaption>
    <p v-if="spec.empty" class="empty muted" data-test="chart-empty">{{ spec.empty }}</p>
    <template v-else>
      <ul v-if="spec.legend.length > 1 && !table" class="legend" aria-hidden="true">
        <li v-for="(entry, i) in spec.legend" :key="i">
          <span class="swatch" :class="entry.colour" />
          <bdi>{{ entry.label }}</bdi>
        </li>
      </ul>
      <div v-show="!table" ref="body" class="body" @mouseleave="tip = null">
        <slot />
        <div v-if="tip" class="tip" role="tooltip" :style="{ left: `${tip.x}px`, top: `${tip.y}px` }">
          {{ tip.text }}
        </div>
      </div>
      <div v-if="table" class="table-wrap">
        <table class="pgpm-chart-table" data-test="chart-table">
          <caption class="sr-only">
            {{
              spec.title
            }}
          </caption>
          <thead>
            <tr>
              <th v-for="(c, i) in spec.table.columns" :key="i" scope="col" :class="{ num: i > 0 }">{{ c }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, r) in spec.table.rows" :key="r">
              <template v-for="(cell, i) in row" :key="i">
                <th v-if="i === 0" scope="row">{{ cell ?? '' }}</th>
                <td v-else class="num">{{ cell ?? '' }}</td>
              </template>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </figure>
</template>

<style scoped>
.chart-shell {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  min-width: 0;
}

.heads {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.subtitle {
  font-size: 0.857rem;
}

.actions {
  display: flex;
  flex: none;
}

.legend {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-1) var(--pgpm-space-3);
  font-size: 0.857rem;
}

.legend li {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-1);
}

.swatch {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: var(--chart);
  flex: none;
}

.body {
  position: relative;
  min-width: 0;
}

.tip {
  position: absolute;
  transform: translate(-50%, calc(-100% - 8px));
  background: var(--pgpm-text);
  color: var(--pgpm-panel);
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 0.857rem;
  white-space: pre;
  pointer-events: none;
  z-index: 2;
  max-width: 320px;
}

.empty {
  margin: 0;
  padding: var(--pgpm-space-3) 0;
  font-size: 0.929rem;
}

.table-wrap {
  overflow-x: auto;
}
</style>
