<script setup lang="ts">
import Button from 'primevue/button'
import Select from 'primevue/select'
import Textarea from 'primevue/textarea'
import { computed, ref } from 'vue'
import { useNotify } from '@/composables/useNotify'
import { commentError, defaultLevel, levelChoices, MAX_COMMENT, postComment } from '@/local/comments'
import { repo } from '@/local/repo'
import { useSession } from '@/stores/session'

/**
 * Writing a comment (doc 32 §4.1): Markdown, posted with *Post* or Ctrl/⌘+Enter, offline too. Its confidentiality defaults
 * to the highest level the user is cleared for, every time (an admin's: *Strictly confidential*); a lower one can be chosen.
 * A user cleared for *Normal* only has no choice and sees none. No presence (§4.2 #9): the level isn't known before posting.
 */
const props = defineProps<{ itemId: string; compact?: boolean }>()
const emit = defineEmits<{ posted: [] }>()
const session = useSession()
const notify = useNotify()
const body = ref('')
const choices = computed(() => levelChoices(session.clearance))
const level = ref<number>(defaultLevel(session.clearance))
const error = ref<string | null>(null)
const busy = ref(false)
const inputId = `comment-${Math.random().toString(36).slice(2, 8)}`

async function post() {
  error.value = commentError(body.value)
  if (error.value || busy.value) return
  busy.value = true
  try {
    await postComment(repo, props.itemId, body.value, level.value)
    body.value = ''
    // The default again for the next one (§4.1): the last choice isn't remembered.
    level.value = defaultLevel(session.clearance)
    emit('posted')
  } catch (e) {
    notify.error(e, 'Comment not posted')
  } finally {
    busy.value = false
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    void post()
  }
}
</script>

<template>
  <div class="composer" data-testid="comment-composer">
    <label :for="inputId" class="sr-only">Write a comment</label>
    <Textarea
      :id="inputId"
      v-model="body"
      :rows="compact ? 2 : 3"
      :maxlength="MAX_COMMENT"
      placeholder="Write a comment…"
      :invalid="!!error"
      @keydown="onKey"
      @input="error = null"
    />
    <small v-if="error" class="error" role="alert">{{ error }}</small>
    <div class="actions">
      <Select
        v-if="choices.length > 1"
        v-model="level"
        :options="choices"
        option-label="label"
        option-value="value"
        size="small"
        aria-label="Confidentiality"
        data-testid="comment-level"
      />
      <Button label="Post" icon="pi pi-send" size="small" :loading="busy" data-testid="comment-post" @click="post" />
    </div>
  </div>
</template>

<style scoped>
.composer {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.composer :deep(textarea) {
  width: 100%;
}

.actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.error {
  color: var(--pgpm-danger);
}
</style>
