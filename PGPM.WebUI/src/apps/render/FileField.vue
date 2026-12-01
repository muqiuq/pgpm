<script setup lang="ts">
import Button from 'primevue/button'
import { computed, inject, ref } from 'vue'
import { acceptParts, type Declaration } from '../elements/registry'
import type { ReadFile } from '../screen'
import { screenContextKey } from './context'

/**
 * A file input (PLM's `plm.file`, docs/34 "F"; docs/25-apps.md §5.4): the browser's own input behind a button, *Choose
 * file*, which says *Change* once one is chosen; then its name and size, with *Remove*, and why a choice was refused. With
 * `multiple`, a line a file and their total. A file dropped on it is chosen as if picked. Read on the device, held in
 * memory only: never kept, never synced.
 */
const props = defineProps<{ d: Declaration }>()
const context = inject(screenContextKey)!
const name = computed(() => String(props.d.name))
const id = computed(() => context.id(name.value))
const label = computed(() => `${String(props.d.label ?? '') || name.value}${props.d.required ? ' *' : ''}`)
const many = computed(() => props.d.multiple === true)
const state = computed(() => context.file(name.value))
const chosen = computed<ReadFile[]>(() => {
  const value = state.value?.value
  return (Array.isArray(value) ? value : value ? [value] : []).filter(Boolean)
})
const total = computed(() => chosen.value.reduce((sum, one) => sum + (one.size ?? 0), 0))
const input = ref<HTMLInputElement | null>(null)
const dropping = ref(false)

const size = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1048576).toFixed(1)} MB`

function picked() {
  const files = input.value?.files
  if (files?.length) context.choose(props.d, files)
  if (input.value) input.value.value = ''
}

function dragging(event: DragEvent) {
  return !context.disabled.value && [...(event.dataTransfer?.types ?? [])].includes('Files')
}

function onDrop(event: DragEvent) {
  dropping.value = false
  if (!dragging(event) || !event.dataTransfer?.files.length) return
  event.preventDefault()
  context.choose(props.d, event.dataTransfer.files)
}
</script>

<template>
  <div
    class="app-field app-file"
    :class="{ dropping }"
    :data-name="name"
    @dragover="dragging($event) && ($event.preventDefault(), (dropping = true))"
    @dragleave="dropping = false"
    @drop="onDrop"
  >
    <label :for="id">{{ label }}</label>
    <div class="row">
      <input
        :id="id"
        ref="input"
        type="file"
        class="sr-only"
        :multiple="many"
        :accept="acceptParts(d.accept).join(',') || undefined"
        :disabled="context.disabled.value"
        @change="picked"
      />
      <Button
        :label="chosen.length ? 'Change' : many ? 'Choose files' : 'Choose file'"
        icon="pi pi-upload"
        size="small"
        severity="secondary"
        :disabled="context.disabled.value"
        @click="input?.click()"
      />
      <span v-if="!many && chosen.length" class="line">
        <bdi>{{ chosen[0]!.name }}</bdi> · {{ size(chosen[0]!.size) }}
        <span v-if="chosen[0]!.encoding === 'windows-1252'" class="muted"> · read as Windows-1252</span>
      </span>
      <Button v-if="chosen.length" label="Remove" size="small" text @click="context.remove(name)" />
    </div>
    <ul v-if="many && chosen.length" class="list">
      <li v-for="(one, i) in chosen" :key="i">
        <bdi>{{ one.name }}</bdi> · {{ size(one.size) }}
      </li>
      <li v-if="chosen.length > 1" class="muted">{{ chosen.length }} files · {{ size(total) }}</li>
    </ul>
    <small v-if="state?.reading" class="muted">Reading…</small>
    <small v-if="state?.problem" class="problem">{{ state.problem }}</small>
  </div>
</template>

<style scoped>
.app-field {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  max-width: 40rem;
  border-radius: var(--p-border-radius-md);
}

.app-field > label {
  color: var(--pgpm-muted);
  font-size: 0.929rem;
}

.dropping {
  outline: 2px dashed var(--p-primary-color);
  outline-offset: 4px;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.line,
.list {
  font-size: 0.929rem;
}

.list {
  margin: 0;
  padding-left: 1.25rem;
}

.problem {
  color: var(--pgpm-fail);
}
</style>
