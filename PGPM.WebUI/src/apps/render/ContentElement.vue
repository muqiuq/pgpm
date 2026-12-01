<script setup lang="ts">
import { computed, inject } from 'vue'
import '@/components/charts/charts.css'
import { colourClass, formatterOf, isColourName } from '@/components/charts/format'
import SparkChart from '@/components/charts/kinds/SparkChart.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import MarkdownView from '@/components/markdown/MarkdownView.vue'
import type { Declaration } from '../elements/registry'
import { screenContextKey } from './context'
import { openTarget, targetText } from './target'

/**
 * The figures and words of an app's screen beyond PLM's (docs/25-apps.md §6.1): a stat tile (its delta with an arrow, its
 * trend as a sparkline, a link), progress as a bar, a ring or a list of bars, a callout, a badge, tags, a link, a feed of
 * activity, an empty state and room between elements. Colours are tone names; a state is never told by colour alone.
 */
const props = defineProps<{ d: Declaration }>()
const ctx = inject(screenContextKey)!
const fmt = computed(() => formatterOf(props.d.format, props.d.unit))
const tone = (name: unknown, fallback = 'info') => colourClass(isColourName(name) ? name : fallback)

// --- stat ---

const statValue = computed(() =>
  typeof props.d.value === 'number' ? fmt.value(props.d.value) : String(props.d.value ?? '–'),
)
const delta = computed(() => {
  const n = props.d.delta
  if (typeof n !== 'number') return null
  const text = formatterOf(
    props.d.deltaFormat ?? props.d.format,
    props.d.deltaFormat ? null : props.d.unit,
  )(Math.abs(n))
  return {
    arrow: n > 0 ? '▲' : n < 0 ? '▼' : '■',
    text: `${n > 0 ? '+' : n < 0 ? '−' : '±'}${text}`,
    words: n > 0 ? `up ${text}` : n < 0 ? `down ${text}` : 'unchanged',
    tone: n > 0 ? 'up' : n < 0 ? 'down' : 'flat',
  }
})
const trend = computed(() => (Array.isArray(props.d.trend) ? (props.d.trend as number[]) : []))
const link = computed(() => (typeof props.d.link === 'string' ? props.d.link : null))

// --- progress ---

const share = (value: number, max: number) => (max > 0 ? Math.max(0, Math.min(1, value / max)) : 0)
const max = computed(() => (typeof props.d.max === 'number' ? props.d.max : 100))
const progressValue = computed(() => (typeof props.d.value === 'number' ? props.d.value : 0))
const progressShare = computed(() => share(progressValue.value, max.value))
const percent = (s: number) =>
  new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 }).format(s)
const progressText = computed(() =>
  props.d.format ? `${fmt.value(progressValue.value)} of ${fmt.value(max.value)}` : percent(progressShare.value),
)
const RING = 2 * Math.PI * 15.5

const meters = computed(() =>
  (Array.isArray(props.d.items) ? (props.d.items as Record<string, unknown>[]) : []).map((m) => {
    const top = typeof m.max === 'number' ? m.max : 100
    const value = typeof m.value === 'number' ? m.value : 0
    const s = share(value, top)
    return {
      label: String(m.label),
      share: s,
      over: value > top,
      text: props.d.format ? `${fmt.value(value)} of ${fmt.value(top)}` : percent(value / (top || 1)),
      colour: tone(m.tone, value > top ? 'warn' : 'info'),
    }
  }),
)

// --- words ---

const tags = computed(() => (Array.isArray(props.d.list) ? (props.d.list as unknown[]).map(String) : []))
const target = computed(() => (typeof props.d.to === 'string' ? props.d.to : ''))
const external = computed(() => /^https:\/\//i.test(target.value))
const CALLOUT_ICONS: Record<string, string> = {
  info: 'pi-info-circle',
  success: 'pi-check-circle',
  warn: 'pi-exclamation-triangle',
  danger: 'pi-times-circle',
  neutral: 'pi-info-circle',
}

const activityMax = computed(() => (typeof props.d.max === 'number' ? Math.max(1, Math.round(props.d.max)) : 20))
const entries = computed(() =>
  (Array.isArray(props.d.entries) ? (props.d.entries as Record<string, unknown>[]) : []).map((e) => ({
    at: typeof e.at === 'string' ? e.at : null,
    who:
      e.who === null || e.who === undefined
        ? ''
        : typeof e.who === 'object'
          ? String((e.who as { name?: unknown }).name ?? '')
          : String(e.who),
    what: String(e.what),
    link: typeof e.link === 'string' ? e.link : null,
  })),
)

function open(event: MouseEvent, to: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  openTarget(ctx, to)
}
</script>

<template>
  <component
    :is="link ? 'a' : 'div'"
    v-if="d.kind === 'stat'"
    :href="link ?? undefined"
    :target="link && /^https:/i.test(link) ? '_blank' : undefined"
    :rel="link && /^https:/i.test(link) ? 'noopener noreferrer' : undefined"
    class="app-stat panel"
    :class="[isColourName(d.tone) ? tone(d.tone) : null, { toned: isColourName(d.tone), link: !!link }]"
    data-test="app-stat"
    @click="link && open($event, link)"
  >
    <span class="label">{{ String(d.label) }}</span>
    <span class="value">{{ statValue }}</span>
    <span v-if="delta" class="delta" :class="delta.tone">
      <span aria-hidden="true">{{ delta.arrow }} {{ delta.text }}</span>
      <span class="sr-only">{{ delta.words }}</span>
    </span>
    <SparkChart
      v-if="trend.length > 1"
      :values="trend"
      :colour="tone(d.tone)"
      :width="120"
      :height="28"
      :label="`${String(d.label)} trend`"
      :fmt="fmt"
    />
    <span v-if="d.hint" class="hint muted">{{ String(d.hint) }}</span>
  </component>

  <div v-else-if="d.kind === 'progress'" class="app-progress" :class="tone(d.tone)" data-test="app-progress">
    <span class="row">
      <span class="label">{{ String(d.label) }}</span>
      <span class="figure">{{ progressText }}</span>
    </span>
    <span
      class="track"
      role="progressbar"
      :aria-label="String(d.label)"
      :aria-valuenow="progressValue"
      aria-valuemin="0"
      :aria-valuemax="max"
      :aria-valuetext="progressText"
    >
      <span class="fill" :style="{ width: `${progressShare * 100}%` }" />
    </span>
  </div>

  <div v-else-if="d.kind === 'progressRing'" class="app-ring" :class="tone(d.tone)" data-test="app-ring">
    <svg
      viewBox="0 0 36 36"
      width="72"
      height="72"
      role="progressbar"
      :aria-label="String(d.label)"
      :aria-valuenow="progressValue"
      aria-valuemin="0"
      :aria-valuemax="max"
      :aria-valuetext="progressText"
    >
      <circle cx="18" cy="18" r="15.5" class="ring-track" />
      <circle
        cx="18"
        cy="18"
        r="15.5"
        class="ring-fill"
        :stroke-dasharray="`${progressShare * RING} ${RING}`"
        transform="rotate(-90 18 18)"
      />
      <text x="18" y="18" class="ring-text" dominant-baseline="central" text-anchor="middle">
        {{ percent(progressShare) }}
      </text>
    </svg>
    <span class="label">{{ String(d.label) }}</span>
    <span v-if="d.format" class="muted figure">{{ progressText }}</span>
  </div>

  <ul v-else-if="d.kind === 'meters'" class="app-meters" data-test="app-meters">
    <li v-for="(m, i) in meters" :key="i" :class="m.colour">
      <span class="label ellipsis" :title="m.label">{{ m.label }}</span>
      <span
        class="track"
        role="progressbar"
        :aria-label="m.label"
        :aria-valuenow="Math.round(m.share * 100)"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuetext="`${m.text}${m.over ? ', over' : ''}`"
      >
        <span class="fill" :style="{ width: `${m.share * 100}%` }" />
      </span>
      <span class="figure">
        <i v-if="m.over" class="pi pi-exclamation-triangle" aria-hidden="true" />
        {{ m.text }}
      </span>
    </li>
  </ul>

  <div
    v-else-if="d.kind === 'callout'"
    class="app-callout"
    :class="tone(d.tone)"
    :role="d.tone === 'danger' || d.tone === 'warn' ? 'alert' : 'note'"
    data-test="app-callout"
  >
    <i class="pi" :class="CALLOUT_ICONS[String(d.tone ?? 'info')] ?? 'pi-info-circle'" aria-hidden="true" />
    <div class="callout-body">
      <strong v-if="d.title" class="callout-title">{{ String(d.title) }}</strong>
      <MarkdownView :source="String(d.text)" />
    </div>
  </div>

  <span v-else-if="d.kind === 'badge'" class="app-badge" :class="tone(d.tone, 'neutral')" data-test="app-badge">
    {{ String(d.text) }}
  </span>

  <ul v-else-if="d.kind === 'tagList'" class="app-tags" data-test="app-tags">
    <li v-for="(t, i) in tags" :key="i" class="app-badge" :class="tone(d.tone, 'neutral')">{{ t }}</li>
  </ul>

  <a
    v-else-if="d.kind === 'linkTo'"
    class="app-link"
    :href="target"
    :target="external ? '_blank' : undefined"
    :rel="external ? 'noopener noreferrer' : undefined"
    data-test="app-link"
    @click="open($event, target)"
  >
    {{ String(d.label) }}
    <span v-if="external" class="host muted"
      >({{ targetText(target) }}) <i class="pi pi-external-link" aria-hidden="true"
    /></span>
  </a>

  <ol v-else-if="d.kind === 'activity'" class="app-activity" data-test="app-activity">
    <li v-for="(e, i) in entries.slice(0, activityMax)" :key="i">
      <RelativeTime v-if="e.at" :value="e.at" class="muted when" />
      <span class="what">
        <strong v-if="e.who">{{ e.who }}</strong>
        {{ ' ' }}
        <a v-if="e.link" :href="e.link" @click="open($event, e.link)">{{ e.what }}</a>
        <template v-else>{{ e.what }}</template>
      </span>
    </li>
    <li v-if="entries.length > activityMax" class="muted more">and {{ entries.length - activityMax }} more</li>
  </ol>

  <p v-else-if="d.kind === 'empty'" class="app-empty muted" data-test="app-empty">
    <i class="pi pi-inbox" aria-hidden="true" />
    {{ String(d.text) }}
  </p>

  <div v-else-if="d.kind === 'spacer'" class="app-spacer" :class="String(d.size ?? 'normal')" aria-hidden="true" />
</template>

<style scoped>
.app-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--pgpm-space-3);
  min-width: 0;
  color: var(--pgpm-text);
}

.app-stat.toned {
  border-left: 3px solid var(--chart);
}

.app-stat.link {
  text-decoration: none;
  cursor: pointer;
}

.app-stat.link:hover {
  border-color: var(--p-primary-color);
}

.app-stat.link:focus-visible,
.app-link:focus-visible {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 2px;
}

.label {
  color: var(--pgpm-muted);
  font-size: 0.929rem;
}

.value {
  font-size: 1.5rem;
  font-weight: 600;
  line-height: 1.25;
  font-feature-settings:
    'cv11',
    'tnum' 0;
  overflow-wrap: anywhere;
}

.delta {
  font-size: 0.857rem;
  font-variant-numeric: tabular-nums;
}

.delta.up {
  color: var(--pgpm-ok);
}

.delta.down {
  color: var(--pgpm-fail);
}

.delta.flat,
.hint {
  color: var(--pgpm-muted);
}

.hint {
  font-size: 0.857rem;
}

.app-progress {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.row {
  display: flex;
  justify-content: space-between;
  gap: var(--pgpm-space-2);
}

.figure {
  font-size: 0.857rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.track {
  display: block;
  position: relative;
  height: 8px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--chart) 18%, transparent);
  overflow: hidden;
}

.fill {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--chart);
}

.app-ring {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.ring-track {
  fill: none;
  stroke: color-mix(in srgb, var(--chart) 18%, transparent);
  stroke-width: 3.5;
}

.ring-fill {
  fill: none;
  stroke: var(--chart);
  stroke-width: 3.5;
  stroke-linecap: round;
}

.ring-text {
  fill: var(--pgpm-text);
  font-size: 8px;
  font-weight: 600;
}

.app-meters {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.app-meters li {
  display: grid;
  grid-template-columns: minmax(6rem, 12rem) minmax(4rem, 1fr) auto;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.app-meters .label {
  color: var(--pgpm-text);
}

.app-callout {
  display: flex;
  gap: var(--pgpm-space-2);
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  border: 1px solid color-mix(in srgb, var(--chart) 45%, transparent);
  border-left: 4px solid var(--chart);
  border-radius: var(--p-border-radius-md);
  background: color-mix(in srgb, var(--chart) 8%, var(--pgpm-panel));
}

.app-callout > .pi {
  color: var(--chart);
  margin-top: 3px;
}

.callout-body {
  min-width: 0;
}

.callout-body :deep(p) {
  margin: 0;
}

.callout-title {
  display: block;
  margin-bottom: 2px;
}

.app-badge {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 0.857rem;
  line-height: 1.5;
  color: var(--pgpm-text);
  background: color-mix(in srgb, var(--chart) 16%, var(--pgpm-panel));
  border: 1px solid color-mix(in srgb, var(--chart) 45%, transparent);
  white-space: nowrap;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  align-self: flex-start;
}

.app-tags {
  list-style: none;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  padding: 0;
}

.app-link {
  align-self: flex-start;
  overflow-wrap: anywhere;
}

.host {
  font-size: 0.857rem;
}

.app-activity {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.app-activity li {
  display: flex;
  gap: var(--pgpm-space-2);
  align-items: baseline;
}

.when {
  font-size: 0.857rem;
  flex: none;
  min-width: 5.5rem;
}

.what {
  min-width: 0;
  overflow-wrap: anywhere;
}

.app-empty {
  margin: 0;
  padding: var(--pgpm-space-4) 0;
  text-align: center;
}

.app-spacer.small {
  height: var(--pgpm-space-2);
}

.app-spacer.normal {
  height: var(--pgpm-space-4);
}

.app-spacer.large {
  height: var(--pgpm-space-6);
}
</style>
