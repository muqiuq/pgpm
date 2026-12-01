<script setup lang="ts">
import Button from 'primevue/button'
import { computed } from 'vue'
import MarkdownView from '@/components/markdown/MarkdownView.vue'
import { clock, usd } from './format'
import type { StepPart, Turn } from './turns'

/**
 * One turn of the apps' chat (docs/25-apps.md §9.1): the user's words; then the AI's – when, how long, what it cost –, its
 * thinking (closed, preformatted), its text in Markdown, and one line per tool: a code change with +/−, its version,
 * *Diff*, *Undo* (while it is the app's version) and its checks.
 */
const props = defineProps<{ turn: Turn; currentVersion: number; canUndo: boolean }>()
const emit = defineEmits<{
  diff: [change: NonNullable<StepPart['change']>]
  undo: [change: NonNullable<StepPart['change']>]
}>()

const ai = computed(() => props.turn.parts.filter((p) => p.kind !== 'user'))
const firstAi = computed(() => props.turn.parts.findIndex((p) => p.kind !== 'user'))
</script>

<template>
  <section class="turn" :data-turn="turn.turn">
    <template v-for="(part, index) in turn.parts" :key="part.key">
      <div v-if="part.kind === 'user'" class="said user">
        <div class="who">
          You <span class="muted">{{ clock(part.at) }}</span>
        </div>
        <p class="words">{{ part.text }}</p>
      </div>
      <template v-else>
        <div v-if="index === firstAi" class="who ai">
          AI
          <span class="muted">
            {{ clock(turn.at) }}<template v-if="turn.seconds"> · {{ turn.seconds }} s</template
            ><template v-if="turn.cost"> · {{ usd(turn.cost) }}</template>
          </span>
        </div>
        <details v-if="part.kind === 'thinking'" class="thinking">
          <summary>Thinking</summary>
          <pre>{{ part.text }}</pre>
        </details>
        <div v-else-if="part.kind === 'text'" class="said ai-text">
          <MarkdownView :source="part.text" />
          <span v-if="part.stopped" class="tag">Stopped</span>
        </div>
        <p v-else-if="part.kind === 'question'" class="asked">
          <i class="pi pi-question-circle" aria-hidden="true" /> {{ part.question }}
        </p>
        <div
          v-else-if="part.kind === 'step'"
          class="step"
          :class="{ failed: !part.ok, pending: part.pending }"
          :data-step="part.tool"
        >
          <span class="dot" aria-hidden="true">{{ part.pending ? '…' : part.ok ? '·' : '!' }}</span>
          <span class="text">{{ part.text }}</span>
          <template v-if="part.change">
            <Button
              label="Diff"
              text
              size="small"
              class="inline"
              :aria-label="`Show the change from v${part.change.previous} to v${part.change.version}`"
              @click="emit('diff', part.change)"
            />
            <Button
              v-if="canUndo && part.change.version === currentVersion && part.change.previous"
              label="Undo"
              text
              size="small"
              class="inline"
              :aria-label="`Undo: back to v${part.change.previous}`"
              @click="emit('undo', part.change)"
            />
          </template>
          <span v-if="part.checks" class="checks">{{ part.checks }}</span>
        </div>
      </template>
    </template>
    <p v-if="!ai.length && turn.answered" class="muted">No answer.</p>
  </section>
</template>

<style scoped>
.turn {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  padding: 0.5rem 0;
}
.who {
  font-size: 0.8rem;
  font-weight: 600;
}
.who.ai {
  margin-top: 0.5rem;
}
.muted {
  color: var(--pgpm-muted);
  font-weight: 400;
}
.words {
  margin: 0.15rem 0 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.said.user {
  align-self: stretch;
  background: var(--pgpm-bg);
  border-radius: 0.5rem;
  padding: 0.4rem 0.6rem;
}
.ai-text {
  overflow-wrap: anywhere;
}
.tag {
  font-size: 0.75rem;
  color: var(--pgpm-warn);
}
.thinking summary {
  cursor: pointer;
  font-size: 0.8rem;
  color: var(--pgpm-muted);
}
.thinking pre {
  white-space: pre-wrap;
  font-size: 0.78rem;
  max-height: 16rem;
  overflow: auto;
  color: var(--pgpm-muted);
  margin: 0.25rem 0 0;
}
.asked {
  margin: 0;
  font-style: italic;
}
.step {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.15rem 0.4rem;
  font-size: 0.85rem;
}
.step .dot {
  width: 0.75rem;
  color: var(--pgpm-muted);
}
.step.failed .text,
.step.failed .dot {
  color: var(--pgpm-fail);
}
.step.pending .text {
  color: var(--pgpm-muted);
}
.step .checks {
  flex-basis: 100%;
  padding-left: 1.15rem;
  font-size: 0.78rem;
  color: var(--pgpm-muted);
}
.inline {
  padding: 0 0.25rem;
}
</style>
