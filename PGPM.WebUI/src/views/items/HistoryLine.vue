<script setup lang="ts">
import Button from 'primevue/button'
import { computed, ref } from 'vue'
import DiffView from '@/components/DiffView.vue'
import { lineDiff } from '@/components/markdown/lineDiff'
import type { HistoryLine } from './historyText'

/**
 * One line of the History (docs/11 §2.2): the verb, the subject, a key's label, old → new (a colour with its swatch), a
 * text instead, a note; a long text's *Show changes* opens the diff below it. The parts are separated by real spaces, so
 * the line reads as one sentence (screen readers, copying). Doc 17 §2.4: a value entered for a form request says for
 * whose; a submission offers *Show revision* and *Compare with* the one before; a field value's line *Restore this value*
 * where the user may edit the field (`restorable`).
 */
const props = defineProps<{ line: HistoryLine; restorable?: boolean }>()
const emit = defineEmits<{ restore: []; showRevision: []; compare: [] }>()
const open = ref(false)
const diff = computed(() => (open.value && props.line.diff ? lineDiff(props.line.diff.old, props.line.diff.new) : null))
const values = computed(() => props.line.from !== null || props.line.to !== null)
</script>

<template>
  <div class="history-line">
    <span v-if="line.verb" class="verb">{{ line.verb }}</span>
    <span v-if="line.subject">{{ ' ' }}{{ line.subject }}</span>
    <span v-if="line.label" class="muted">{{ ' ' }}{{ line.label }}</span>
    <span v-if="values"
      >{{ ' ' }}<template v-if="line.from !== null">{{ line.from }} → </template
      ><span v-if="line.swatch" class="swatch" :style="{ background: line.swatch }" aria-hidden="true" />{{
        line.to
      }}</span
    >
    <span v-if="line.text">{{ ' ' }}{{ line.text }}</span>
    <span v-if="line.request" class="muted">{{ ' ' }}{{ line.request }}</span>
    <span v-if="line.note" class="muted">{{ ' ' }}({{ line.note }})</span>
    <template v-if="line.revision">
      <Button label="Show revision" size="small" text class="show-changes" @click="emit('showRevision')" />
      <Button
        v-if="line.revision.revision > 1"
        :label="`Compare with ${line.revision.revision - 1}`"
        size="small"
        text
        class="show-changes"
        @click="emit('compare')"
      />
    </template>
    <Button
      v-if="restorable && line.restore"
      label="Restore this value"
      size="small"
      text
      class="show-changes"
      @click="emit('restore')"
    />
    <Button
      v-if="line.diff"
      :label="open ? 'Hide changes' : 'Show changes'"
      size="small"
      text
      class="show-changes"
      :aria-expanded="open"
      @click="open = !open"
    />
    <DiffView v-if="diff" :diff="diff" class="diff" />
  </div>
</template>

<style scoped>
.history-line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: var(--pgpm-space-2);
}

.verb {
  font-weight: 600;
}

.swatch {
  display: inline-block;
  width: 0.857rem;
  height: 0.857rem;
  border-radius: 50%;
  margin-right: var(--pgpm-space-1);
  vertical-align: -0.1rem;
  border: 1px solid var(--pgpm-border);
}

.show-changes {
  padding-block: 0;
}

.diff {
  flex-basis: 100%;
  margin-top: var(--pgpm-space-1);
}
</style>
