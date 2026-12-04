<script setup lang="ts">
import Button from 'primevue/button'
import ProgressSpinner from 'primevue/progressspinner'
import Skeleton from 'primevue/skeleton'
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { choiceOf, choicesFor } from '@/local/appData'
import { formDataOf } from './render/formData'
import { localDb } from '@/local/db'
import FilesPanel from './FilesPanel.vue'
import OutputPanel from './OutputPanel.vue'
import { elementEntry, type Declaration } from './elements/registry'
import ElementView from './render/ElementView.vue'
import { screenContextKey, type ScreenContext } from './render/context'
import type { AppRunner } from './runner'
import { formatRunTime, runningLine, STARTING_LINE, waitingLine } from './sandbox/run'
import { rawValue } from './screen'
import { refusedLine } from './storage'

/**
 * An app's screen (docs/25-apps.md §5.2, §5.4): the elements its last run declared, drawn by PGPM's components, with PLM's
 * page parts – *Run*, the running state (Stop, the bar, the status line, the old screen dimmed after 300 ms), the last
 * run, the Output, the files from a press – and the loading states: a skeleton and *Preparing data…* until the first
 * screen. A failed run keeps the last good screen under a red strip with *Show in code* and *Fix with AI*.
 *
 * The runner (runner.ts) does the work; this draws it. What the code proposes is the host's to show (P34): the
 * `proposals` slot gets them.
 *
 * A live app (docs/30-live-apps.md §6.11) has no *Run*: its status line says *Live*, its timers and what it waits for,
 * with *Stop*, and *Restart* once it ended. Its controls stay usable while a press's handler runs; that button is busy.
 */
const props = withDefaults(
  defineProps<{
    runner: AppRunner
    /** The rows of a type for the object picker; the device's by default. */
    choices?: ScreenContext['choices']
    choice?: ScreenContext['choice']
    /** An item's fields for a form; the device's by default. */
    form?: ScreenContext['form']
    /** Offer *Fix with AI* on a failed run (the user may edit the app and has *AI: Use*). */
    canFix?: boolean
  }>(),
  { choices: undefined, choice: undefined, form: undefined, canFix: false },
)
const emit = defineEmits<{
  'show-line': [line: number, column: number | null]
  fix: [error: { message: string; line: number | null; column: number | null }]
}>()

const router = useRouter()
const r = props.runner

/** The writes that weren't saved: the app runs again on what the storage holds now (docs/29 §4.5). */
function runAgain() {
  r.storageRefused.value = []
  void r.run({ trigger: 'open' })
}
const running = r.running
const disabled = computed(() => !!running.value)
/** A live app's session, as its status line shows it; null for a run app. */
const live = computed(() => r.live.value?.status.value ?? null)
const theme = ref(0)
const prefix = `app-${Math.random().toString(36).slice(2, 8)}`

const context: ScreenContext = {
  id: (name) => `${prefix}-${name}`,
  raw: (d) => rawValue(d, r.values.value),
  change: (name, raw, final) => void r.change(name, raw, final),
  press: (name, extra) => void r.press(name, extra),
  file: (name) => r.fileInputs.value.get(name),
  choose: (d, files) => void r.chooseFiles(d, files),
  remove: (name) => r.removeFile(name),
  choices: (type, query) => (props.choices ? props.choices(type, query) : choicesFor(localDb(), type, query)),
  choice: (type, id) => (props.choice ? props.choice(type, id) : choiceOf(localDb(), type, id)),
  form: (itemId, keys) => (props.form ? props.form(itemId, keys) : formDataOf(localDb(), itemId, keys)),
  navigate: (path) => void router.push(path),
  disabled,
  theme,
}
provide(screenContextKey, context)

// --- the screen in blocks: buttons declared one after another share a row ---

type Block = { kind: 'element'; d: Declaration } | { kind: 'buttons'; items: Declaration[] }

const blocks = computed<Block[]>(() => {
  const out: Block[] = []
  for (const d of r.screen.value) {
    if (elementEntry(d.kind)?.kept) continue
    const last = out.at(-1)
    if (d.kind === 'button' && last?.kind === 'buttons') last.items.push(d)
    else if (d.kind === 'button') out.push({ kind: 'buttons', items: [d] })
    else out.push({ kind: 'element', d })
  }
  return out
})
const body = blocks

/** The press under way: its own button shows Stop; a press of something else (Run, a canvas) shows Stop on Run. */
const pressing = computed(() => (running.value?.trigger === 'press' ? running.value.button : null))
const buttonNames = computed(() => new Set(r.screen.value.filter((d) => d.kind === 'button').map((d) => d.name)))
const runStops = computed(() => pressing.value !== null && !buttonNames.value.has(pressing.value))

// --- the status line, ticking while a run is under way ---

const now = ref(performance.now())
let ticker: ReturnType<typeof setInterval> | undefined
watch(
  [running, () => live.value?.waiting ?? null],
  ([state, waiting]) => {
    clearInterval(ticker)
    if (state || waiting) ticker = setInterval(() => (now.value = performance.now()), 100)
  },
  { immediate: true },
)

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** *Live · 2 timers · waiting for the AI (3 s)*, *Starting…*, or why it ended (docs/30 §6.11). */
const liveLine = computed(() => {
  const s = live.value
  if (!s) return ''
  void now.value
  if (s.state === 'starting') return r.preparing.value ? preparingLine.value : STARTING_LINE
  if (s.state === 'ended') return s.ended ? 'Ended' : 'Stopped'
  const parts = [s.engine === 'asyncify' ? 'Live · compatibility engine' : 'Live']
  if (s.timers) parts.push(plural(s.timers, 'timer'))
  if (s.waiting) parts.push(waitingLine(performance.now() - s.waiting.since, s.waiting.model).toLowerCase())
  return parts.join(' · ')
})

const statusLine = computed(() => {
  const state = running.value
  if (!state) return ''
  void now.value
  if (state.waiting) return waitingLine(performance.now() - state.waiting.since, state.waiting.model)
  if (!state.clock) return r.preparing.value ? preparingLine.value : STARTING_LINE
  return runningLine(state.clock.elapsed(), r.app.value!.timeLimit)
})

/** *Preparing data…*, and after a second which dataset. */
const preparingSince = ref<number | null>(null)
watch(
  () => r.preparing.value,
  (name) => (preparingSince.value = name ? performance.now() : null),
)
const preparingLine = computed(() => {
  void now.value
  const name = r.preparing.value
  if (!name) return 'Preparing data…'
  return preparingSince.value !== null && performance.now() - preparingSince.value > 1000
    ? `Preparing data: ${name}…`
    : 'Preparing data…'
})

const lastRunLine = computed(() => {
  const last = r.lastRun.value
  if (!last) return 'Not run yet'
  const at = new Date(last.at)
  const when = at.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  return `Last run ${when}${last.ms === null ? '' : ` · ${formatRunTime(last.ms)}`}`
})

const updated = computed(() =>
  r.updatedAt.value ? r.updatedAt.value.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : null,
)

const waitingForFirst = computed(
  () => !r.screen.value.length && (r.phase.value !== 'ready' || !!running.value || live.value?.state === 'starting'),
)

// --- the theme, and whether the page is shown ---

let themeObserver: MutationObserver | null = null
const onVisibility = () => r.setVisible(!document.hidden)
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
const onScheme = () => theme.value++

onMounted(() => {
  themeObserver = new MutationObserver(() => theme.value++)
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  media?.addEventListener?.('change', onScheme)
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => {
  clearInterval(ticker)
  themeObserver?.disconnect()
  media?.removeEventListener?.('change', onScheme)
  document.removeEventListener('visibilitychange', onVisibility)
})

function fix() {
  const failure = r.failure.value
  if (failure) emit('fix', { message: failure.message, line: failure.line, column: failure.column })
}
</script>

<template>
  <div class="app-screen" :aria-busy="!!running" data-test="app-screen">
    <div v-if="running" class="bar" aria-hidden="true" />

    <div v-if="live" class="run-row" data-test="app-live">
      <span class="status muted" data-test="app-status">
        <i
          v-if="live.state === 'running'"
          class="pi pi-circle-fill live-dot"
          aria-hidden="true"
          :title="
            live.engine === 'asyncify'
              ? 'This browser has no JSPI: the app runs in the slower compatibility engine.'
              : undefined
          "
        />
        {{ liveLine }}<template v-if="updated && live.state === 'running'"> · Updated {{ updated }}</template>
      </span>
      <Button
        v-if="live.state !== 'ended'"
        label="Stop"
        icon="pi pi-stop"
        severity="secondary"
        size="small"
        data-button="stop"
        :disabled="live.state === 'starting'"
        @click="r.stop()"
      />
      <Button v-else label="Restart" icon="pi pi-refresh" size="small" data-button="restart" @click="r.restart()" />
    </div>
    <div v-else class="run-row">
      <span v-if="running" class="status muted" data-test="app-status">
        <ProgressSpinner style="width: 0.9rem; height: 0.9rem" stroke-width="6" />
        {{ statusLine }}
      </span>
      <span v-else class="status muted">
        {{ lastRunLine }}<template v-if="updated"> · Updated {{ updated }}</template>
      </span>
      <Button
        v-if="runStops"
        label="Stop"
        icon="pi pi-stop"
        severity="danger"
        size="small"
        data-button="run"
        @click="r.stop()"
      />
      <Button
        v-else
        label="Run"
        icon="pi pi-play"
        size="small"
        data-button="run"
        :disabled="disabled"
        @click="r.press('run')"
      />
    </div>

    <div v-if="r.failure.value" class="failure" role="alert" data-test="app-failure">
      <i class="pi pi-times-circle" aria-hidden="true" />
      <span class="message">
        {{ r.failure.value.message }}
        <span v-if="r.failure.value.line" class="at">(line {{ r.failure.value.line }})</span>
      </span>
      <Button
        v-if="r.failure.value.line"
        label="Show in code"
        size="small"
        text
        @click="emit('show-line', r.failure.value.line!, r.failure.value.column)"
      />
      <Button
        v-if="canFix && !r.failure.value.connection"
        label="Fix with AI"
        icon="pi pi-sparkles"
        size="small"
        text
        @click="fix"
      />
    </div>
    <div v-if="r.storageRefused.value.length" class="storage-refused" role="status" data-test="app-storage-refused">
      <i class="pi pi-exclamation-triangle" aria-hidden="true" />
      <span class="message">{{ refusedLine(r.storageRefused.value) }}</span>
      <Button
        v-if="!r.live.value"
        label="Run again"
        size="small"
        text
        data-button="storage-run-again"
        @click="runAgain"
      />
      <Button
        icon="pi pi-times"
        size="small"
        text
        rounded
        aria-label="Dismiss"
        data-button="storage-dismiss"
        @click="r.storageRefused.value = []"
      />
    </div>
    <p v-if="r.dataStopped.value" class="muted note">
      Changes of the data no longer run this app: it ran out of time three times in a row. Open it again to try once
      more.
    </p>

    <div v-if="waitingForFirst" class="loading" data-test="app-loading">
      <p class="muted">
        <ProgressSpinner style="width: 1rem; height: 1rem" stroke-width="6" />
        {{ r.phase.value === 'loading' ? 'Opening…' : statusLine || liveLine || 'Preparing data…' }}
      </p>
      <Skeleton height="4.5rem" />
      <div class="skeleton-row">
        <Skeleton height="10rem" />
        <Skeleton height="10rem" />
      </div>
    </div>

    <div v-else class="elements" :class="{ dim: running?.dim }">
      <template v-for="(block, i) in body" :key="i">
        <div v-if="block.kind === 'buttons'" class="buttons">
          <ElementView
            v-for="d in block.items"
            :key="String(d.name)"
            :d="d"
            :stopping="pressing === d.name"
            :busy="live?.pressing.has(String(d.name)) ?? false"
          />
        </div>
        <ElementView v-else :d="block.d" />
      </template>
      <p v-if="!r.screen.value.length && r.lastRun.value?.status === 'ok'" class="muted">This app shows nothing yet.</p>
    </div>

    <slot name="proposals" :proposals="r.proposals.value" />
    <OutputPanel
      v-if="r.output.value.length"
      :lines="r.output.value"
      :open="r.outputOpen.value"
      @update:open="r.outputOpen.value = $event"
      @show-line="(line, column) => emit('show-line', line, column)"
      @clear="r.clearOutput()"
    />
    <FilesPanel :files="r.files.value" :taken="r.taken.value" @took="r.tookFile($event)" @dismiss="r.dismissFiles()" />
    <p class="sr-only" aria-live="polite">{{ r.announcement.value }}</p>
  </div>
</template>

<style scoped>
.app-screen {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
  min-width: 0;
}

.bar {
  position: absolute;
  top: calc(-1 * var(--pgpm-space-2));
  left: 0;
  right: 0;
  height: 4px;
  border-radius: 2px;
  background: repeating-linear-gradient(
    -45deg,
    var(--p-primary-color) 0 10px,
    color-mix(in srgb, var(--p-primary-color) 45%, transparent) 10px 20px
  );
  background-size: 200% 100%;
  animation: sweep 1s linear infinite;
}

@keyframes sweep {
  to {
    background-position: -28px 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bar {
    animation: none;
  }
}

.failure {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--pgpm-space-2);
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  border-radius: var(--p-border-radius-md);
  background: var(--pgpm-fail-soft);
  color: var(--pgpm-fail);
}

.storage-refused {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--pgpm-space-2);
  padding: var(--pgpm-space-1) var(--pgpm-space-3);
  border-radius: var(--p-border-radius-md);
  background: var(--pgpm-warn-soft);
}

.storage-refused .message {
  flex: 1 1 16rem;
  overflow-wrap: anywhere;
}

.failure .message {
  flex: 1 1 16rem;
  overflow-wrap: anywhere;
}

.note {
  margin: 0;
}

.loading {
  display: grid;
  gap: var(--pgpm-space-3);
}

.loading p {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  margin: 0;
}

.skeleton-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--pgpm-space-3);
}

.elements {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
  transition: opacity 0.15s;
  min-width: 0;
}

.elements.dim {
  opacity: 0.45;
}

.buttons,
.run-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--pgpm-space-2);
}

/* A live app's dot: it runs. */
.live-dot {
  font-size: 0.5rem;
  color: var(--pgpm-ok);
  margin-right: 0.25rem;
  vertical-align: middle;
}

/* Run at the top right, the run's state or the last run beside it. */
.run-row {
  justify-content: flex-end;
}

.status {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-1);
  font-size: 0.857rem;
  font-variant-numeric: tabular-nums;
}

.last {
  margin: 0;
  font-size: 0.857rem;
}
</style>
