<script setup lang="ts">
import Button from 'primevue/button'
import { computed } from 'vue'
import type { OutputLine } from './sandbox/app'

/**
 * The Output (PLM's, docs/25-apps.md §5.4): what the code printed and what the page says of the run, each line with its
 * level (› log, ⚠ warn, ✕ error, ℹ note). An error with a line is a button that opens the code there. Red and bold when it
 * holds an error; open after a failure, closed after a good run (runs.ts outputOpens). *Clear* empties it on the screen.
 */
const props = defineProps<{ lines: readonly OutputLine[]; open: boolean }>()
const emit = defineEmits<{
  'update:open': [open: boolean]
  'show-line': [line: number, column: number | null]
  clear: []
}>()

const MARKS = { log: '›', warn: '⚠', error: '✕', note: 'ℹ' } as const
const failed = computed(() => props.lines.some((line) => line.level === 'error'))
const count = computed(() => `${props.lines.length} line${props.lines.length === 1 ? '' : 's'}`)

function toggled(event: Event) {
  emit('update:open', (event.target as HTMLDetailsElement).open)
}
</script>

<template>
  <details class="app-output" :class="{ failed }" :open="open" data-test="app-output" @toggle="toggled">
    <summary>
      Output <span class="muted">({{ count }})</span>
    </summary>
    <ol class="lines">
      <li v-for="(line, i) in lines" :key="i" :class="line.level">
        <span class="mark" :aria-label="line.level">{{ MARKS[line.level] }}</span>
        <span class="text">
          {{ line.text }}
          <button
            v-if="line.line && line.level === 'error'"
            type="button"
            class="at"
            @click="emit('show-line', line.line, line.column ?? null)"
          >
            (line {{ line.line }})
          </button>
          <span v-else-if="line.line" class="muted"> (line {{ line.line }})</span>
          <pre v-if="line.stack" class="stack">{{ line.stack }}</pre>
        </span>
      </li>
    </ol>
    <Button v-if="lines.length" label="Clear" size="small" text @click="emit('clear')" />
  </details>
</template>

<style scoped>
.app-output summary {
  cursor: pointer;
  font-weight: 500;
}

.app-output.failed summary {
  color: var(--pgpm-fail);
  font-weight: 700;
}

.lines {
  list-style: none;
  margin: var(--pgpm-space-1) 0;
  padding: 0;
  font-family: var(--pgpm-mono);
  font-size: 0.857rem;
  display: grid;
  gap: 2px;
}

.lines li {
  display: flex;
  gap: var(--pgpm-space-2);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.mark {
  flex: none;
  width: 1rem;
  text-align: center;
}

.warn .mark {
  color: var(--pgpm-warn);
}

.error {
  color: var(--pgpm-fail);
}

.note {
  color: var(--pgpm-muted);
}

.at {
  border: none;
  background: none;
  padding: 0;
  color: inherit;
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}

.stack {
  margin: 2px 0 0;
  font-size: 0.8rem;
  color: var(--pgpm-muted);
}
</style>
