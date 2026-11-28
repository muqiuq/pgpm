<script setup lang="ts">
import Button from 'primevue/button'
import { computed, inject, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ApiError } from '@/api/client'
import InlineField from '@/components/InlineField.vue'
import { commentError, MAX_COMMENT } from '@/local/fields'
import type { FieldDefinitionRow } from '@/local/rows'
import { commentPresenceKey } from './commentPresence'

/**
 * The comment beside a field's value (docs/08 §2.2): one muted line, cut with "…" and whole in its tooltip; a click (or
 * Enter) edits it in place – Enter saves, Esc discards, an empty text removes it. Without a comment, a field one may edit
 * shows an *Add comment* icon button, always (touch screens have no hover), a read-only one shows nothing. Who else edits
 * the same comment is named beside it (`comment:<key>`, commentPresence.ts).
 */
const props = withDefaults(
  defineProps<{
    field: Pick<FieldDefinitionRow, 'key' | 'label'> & { config?: FieldDefinitionRow['config'] }
    comment: string | null | undefined
    /** Stores the trimmed text (null removes the comment); none: read-only. */
    save?: ((comment: string | null) => Promise<unknown>) | null
  }>(),
  { save: null },
)

const presence = inject(commentPresenceKey, null)
const label = computed(() => `${props.field.label} comment`)
const text = computed(() => props.comment?.trim() || null)
const placeholder = computed(() => {
  const own = props.field.config?.commentPlaceholder
  return typeof own === 'string' && own.trim() ? own.trim() : 'Add a comment'
})
const editors = computed(() => presence?.editors(props.field.key) ?? [])
const editorsText = computed(() =>
  editors.value.length ? `${editors.value.join(', ')} ${editors.value.length > 1 ? 'are' : 'is'} editing` : '',
)

const root = ref<HTMLElement | null>(null)
const inline = ref<InstanceType<typeof InlineField> | null>(null)
const addButton = ref<{ $el: HTMLElement } | null>(null)
/** A new comment's editor is open, or its text is saved and on its way back from the local data. */
const adding = ref(false)
const editing = ref(false)
let saved: string | null = null
let stopAnnouncing: (() => void) | null = null

async function add() {
  adding.value = true
  await nextTick()
  inline.value?.begin()
}

function onEditing(open: boolean) {
  editing.value = open
  if (open) {
    saved = null
    stopAnnouncing ??= presence?.start(props.field.key) ?? null
    return
  }
  stopAnnouncing?.()
  stopAnnouncing = null
  if (saved === null) adding.value = false
}

// The saved text is back: the shown comment replaces the new one's editor. A removed one leaves the focus on Add comment.
watch(text, async (now) => {
  if (now) {
    adding.value = false
    return
  }
  const focused = !!root.value?.contains(document.activeElement)
  await nextTick()
  if (focused && !editing.value) addButton.value?.$el.focus()
})

onBeforeUnmount(() => stopAnnouncing?.())

/** InlineField's save: checked as the server checks it, refusals shown under the input. */
async function store(draft: string | number | boolean | null) {
  const value = typeof draft === 'string' ? draft : ''
  const problem = commentError(value)
  if (problem) throw new ApiError(400, { code: 'validation_failed', errors: { comment: [problem] } })
  const next = value.trim() || null
  try {
    await props.save!(next)
    saved = next
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw new ApiError(400, { code: 'validation_failed', errors: { comment: [(e as Error).message] } })
  }
}
</script>

<template>
  <div ref="root" class="field-comment" :data-comment="field.key">
    <template v-if="save">
      <div v-if="text || adding" v-tooltip.top="{ value: text ?? '', disabled: editing || !text }" class="comment">
        <InlineField
          ref="inline"
          :value="text"
          :save="store"
          type="text"
          field="comment"
          :label="label"
          :placeholder="placeholder"
          :input-placeholder="placeholder"
          :maxlength="MAX_COMMENT"
          @editing="onEditing"
        />
      </div>
      <Button
        v-else
        ref="addButton"
        v-tooltip.top="'Add comment'"
        icon="pi pi-comment"
        size="small"
        text
        rounded
        severity="secondary"
        class="add"
        :aria-label="`Add comment to ${field.label}`"
        @click="add"
      />
    </template>
    <span v-else-if="text" v-tooltip.top="text" class="comment shown-text">{{ text }}</span>
    <span v-if="editorsText" class="editing"><i class="pi pi-pencil" aria-hidden="true" /> {{ editorsText }}</span>
  </div>
</template>

<style scoped>
.field-comment {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 0;
  font-size: 0.857rem;
}

.comment {
  min-width: 0;
  flex: 1 1 auto;
}

.comment :deep(.shown .text),
.shown-text {
  color: var(--pgpm-muted);
}

.shown-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.add {
  flex: none;
  width: 1.75rem;
  height: 1.75rem;
  padding: 0;
  color: var(--pgpm-muted);
}

.editing {
  flex: none;
  color: var(--pgpm-muted);
  white-space: nowrap;
}
</style>
