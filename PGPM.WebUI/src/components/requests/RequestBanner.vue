<script setup lang="ts">
import Button from 'primevue/button'
import { computed } from 'vue'
import { formatDate } from '@/domain/fields/renderValue'
import type { FormRequestRow } from '@/local/rows'

/**
 * The banner of a section requested from the user (doc 17 §2.2): who asked, by when (*overdue* when passed), the message,
 * the progress over the section's required fields, and *Submit* – which checks them and names any without a value. Above
 * the section's fields, on the item page and in the map's side panel.
 */
const props = defineProps<{
  request: FormRequestRow
  /** Who asked (the requester's name). */
  requester: string
  progress: { filled: number; total: number }
  overdue: boolean
  submitting?: boolean
}>()
const emit = defineEmits<{ submit: [] }>()

const due = computed(() => (props.request.dueOn ? formatDate(props.request.dueOn) : null))
const progressText = computed(() =>
  props.progress.total === 0
    ? 'No required fields'
    : `${props.progress.filled} of ${props.progress.total} required field${props.progress.total === 1 ? '' : 's'} filled`,
)
</script>

<template>
  <div class="request-banner" role="region" aria-label="Request for you" data-testid="request-banner">
    <i class="pi pi-envelope icon" aria-hidden="true" />
    <div class="body">
      <p class="lead">
        <strong>{{ requester }}</strong> asked you to fill out this section<template v-if="due">
          by <span :class="{ overdue }">{{ due }}</span></template
        >.
        <span v-if="overdue" class="overdue-tag">Overdue</span>
      </p>
      <p v-if="request.message" class="message">“{{ request.message }}”</p>
      <div class="foot">
        <span class="progress" data-testid="request-progress">{{ progressText }}</span>
        <Button label="Submit" icon="pi pi-check" size="small" :loading="submitting" @click="emit('submit')" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.request-banner {
  display: flex;
  gap: var(--pgpm-space-3);
  padding: var(--pgpm-space-3);
  margin-bottom: var(--pgpm-space-3);
  border: 1px solid var(--p-primary-color);
  border-radius: var(--p-border-radius-md);
  background: var(--p-highlight-background);
  color: var(--pgpm-text);
}

.icon {
  margin-top: 0.2rem;
  color: var(--p-primary-color);
}

.body {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  flex: 1;
  min-width: 0;
}

.lead,
.message {
  margin: 0;
  overflow-wrap: anywhere;
}

.message {
  white-space: pre-line;
}

.foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--pgpm-space-2);
}

.overdue {
  color: var(--pgpm-fail);
  font-weight: 600;
}

.overdue-tag {
  margin-left: var(--pgpm-space-1);
  font-size: 0.786rem;
  font-weight: 600;
  color: var(--pgpm-fail);
}
</style>
