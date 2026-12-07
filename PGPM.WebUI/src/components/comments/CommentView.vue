<script setup lang="ts">
import Button from 'primevue/button'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import type { MenuItem } from 'primevue/menuitem'
import { computed, ref } from 'vue'
import MarkdownView from '@/components/markdown/MarkdownView.vue'
import MoreMenu from '@/components/MoreMenu.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { useActions } from '@/composables/useActions'
import { useNotify } from '@/composables/useNotify'
import { levelTag } from '@/domain/confidentiality'
import {
  commentError,
  deleteComment,
  editComment,
  levelChoices,
  mayChangeComment,
  mayDeleteComment,
  MAX_COMMENT,
  setCommentLevel,
} from '@/local/comments'
import { useUserPersons } from '@/local/lookups'
import { repo } from '@/local/repo'
import type { Access, CommentRow, Stored } from '@/local/rows'
import { useSession } from '@/stores/session'

/**
 * One comment (doc 32 §4.1): its author, when, its level's tag (none for *Normal*), *edited*, the text rendered. Its ⋯ menu:
 * *Edit* and *Confidentiality…* for its author, *Delete* for its author and a manager of the item. `clamp` cuts a long one
 * after four lines with *More* (the Overview's panel).
 */
const props = defineProps<{
  comment: Stored<CommentRow>
  access: Access | null
  clamp?: boolean
  highlighted?: boolean
}>()
const session = useSession()
const people = useUserPersons()
const notify = useNotify()
const { ask } = useActions()
const who = computed(() => ({ userId: session.user?.id ?? null, isAdmin: session.isAdmin, access: props.access }))
const tag = computed(() => levelTag(props.comment.level))
const editing = ref(false)
const draft = ref('')
const error = ref<string | null>(null)
const levelling = ref(false)
const choices = computed(() => levelChoices(session.clearance))
const expanded = ref(false)

const menu = computed<MenuItem[]>(() => {
  const items: MenuItem[] = []
  if (mayChangeComment(props.comment, who.value)) {
    items.push({ label: 'Edit', icon: 'pi pi-pencil', command: startEdit })
    if (choices.value.length > 1)
      items.push({ label: 'Confidentiality…', icon: 'pi pi-lock', command: () => (levelling.value = true) })
  }
  if (mayDeleteComment(props.comment, who.value)) items.push({ label: 'Delete', icon: 'pi pi-trash', command: remove })
  return items
})

function startEdit() {
  draft.value = props.comment.body
  error.value = null
  editing.value = true
}

async function saveEdit() {
  error.value = commentError(draft.value)
  if (error.value) return
  try {
    if (draft.value !== props.comment.body) await editComment(repo, props.comment, draft.value)
    editing.value = false
  } catch (e) {
    notify.error(e, 'Comment not saved')
  }
}

async function setLevel(level: number) {
  levelling.value = false
  if (level === props.comment.level) return
  try {
    await setCommentLevel(repo, props.comment, level)
  } catch (e) {
    notify.error(e, 'Confidentiality not changed')
  }
}

async function remove() {
  if (!(await ask('Delete comment', 'Delete this comment for everyone?'))) return
  try {
    await deleteComment(repo, props.comment.id)
  } catch (e) {
    notify.error(e, 'Comment not deleted')
  }
}
</script>

<template>
  <article
    class="comment"
    :class="{ highlighted }"
    :data-comment="comment.id"
    :aria-label="`Comment by ${people.nameOf(comment.createdBy, 'someone')}`"
  >
    <header class="head">
      <strong>{{ people.nameOf(comment.createdBy, 'Unknown') }}</strong>
      <small class="muted"><RelativeTime :value="comment.createdAt" /></small>
      <small v-if="comment.editedAt" class="muted" :title="comment.editedAt">· edited</small>
      <Tag v-if="tag" :value="tag.label" :severity="tag.severity" class="level" />
      <MoreMenu v-if="menu.length" :items="menu" label="Comment actions" class="more" />
    </header>
    <div v-if="editing" class="edit">
      <Textarea v-model="draft" :rows="3" :maxlength="MAX_COMMENT" aria-label="Edit comment" :invalid="!!error" />
      <small v-if="error" class="error" role="alert">{{ error }}</small>
      <div class="actions">
        <Button label="Cancel" size="small" text severity="secondary" @click="editing = false" />
        <Button label="Save" size="small" @click="saveEdit" />
      </div>
    </div>
    <template v-else>
      <div class="body" :class="{ clamped: clamp && !expanded }">
        <MarkdownView :source="comment.body" />
      </div>
      <Button
        v-if="clamp && !expanded && comment.body.split('\n').length + comment.body.length / 80 > 4"
        label="More"
        size="small"
        text
        class="more-text"
        @click="expanded = true"
      />
    </template>
    <div v-if="levelling" class="levelling">
      <Select
        :model-value="comment.level"
        :options="choices"
        option-label="label"
        option-value="value"
        size="small"
        aria-label="Confidentiality"
        @update:model-value="setLevel"
      />
      <Button label="Cancel" size="small" text severity="secondary" @click="levelling = false" />
    </div>
  </article>
</template>

<style scoped>
.comment {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  padding: var(--pgpm-space-2) 0;
  border-bottom: 1px solid var(--pgpm-border);
}

.comment:last-child {
  border-bottom: none;
}

.comment.highlighted {
  background: var(--pgpm-highlight, color-mix(in srgb, var(--p-primary-color) 8%, transparent));
}

.head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2);
}

.head .more {
  margin-left: auto;
}

.body.clamped {
  display: -webkit-box;
  -webkit-line-clamp: 4;
  line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.more-text {
  align-self: flex-start;
  padding: 0;
}

.edit,
.levelling {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.levelling {
  flex-direction: row;
  align-items: center;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--pgpm-space-2);
}

.error {
  color: var(--pgpm-danger);
}
</style>
