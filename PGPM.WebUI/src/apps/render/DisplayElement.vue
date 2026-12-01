<script setup lang="ts">
import { computed, inject } from 'vue'
import MarkdownView from '@/components/markdown/MarkdownView.vue'
import { shownValue, type Declaration } from '../elements/registry'
import { screenContextKey } from './context'

/**
 * The display elements (PLM's, docs/25-apps.md §5.4): heading, text (its line breaks kept), Markdown (PGPM's renderer,
 * sanitised; a link to a PGPM path opens in place), divider, value (a label and its value), list.
 */
const props = defineProps<{ d: Declaration }>()
const context = inject(screenContextKey)
const items = computed(() => (Array.isArray(props.d.items) ? (props.d.items as unknown[]) : []))

function onMarkdownClick(event: MouseEvent) {
  const link = (event.target as HTMLElement | null)?.closest?.('a[href^="/"]') as HTMLAnchorElement | null
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey) return
  event.preventDefault()
  context?.navigate(link.getAttribute('href')!)
}
</script>

<template>
  <h3 v-if="d.kind === 'heading'" class="app-heading">{{ String(d.text) }}</h3>
  <p v-else-if="d.kind === 'text'" class="app-text">{{ String(d.text) }}</p>
  <div v-else-if="d.kind === 'markdown'" class="app-markdown" @click="onMarkdownClick">
    <MarkdownView :source="String(d.text)" />
  </div>
  <hr v-else-if="d.kind === 'divider'" class="app-divider" />
  <div v-else-if="d.kind === 'value'" class="app-value">
    <span class="label">{{ String(d.label) }}</span>
    <bdi class="text">{{ shownValue(d.value) }}</bdi>
  </div>
  <ul v-else-if="d.kind === 'list'" class="app-list">
    <li v-for="(item, i) in items" :key="i">
      <bdi>{{ shownValue(item) }}</bdi>
    </li>
  </ul>
</template>

<style scoped>
.app-heading {
  margin: var(--pgpm-space-2) 0 0;
  font-size: 1.143rem;
  font-weight: 600;
}

.app-text {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.app-divider {
  border: none;
  border-top: 1px solid var(--pgpm-border);
  margin: var(--pgpm-space-1) 0;
  width: 100%;
}

.app-value {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.app-value .label {
  color: var(--pgpm-muted);
  font-size: 0.929rem;
}

.app-value .text {
  font-size: 1.143rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.app-list {
  margin: 0;
  padding-left: 1.25rem;
}
</style>
