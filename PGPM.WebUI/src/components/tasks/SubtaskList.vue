<script setup lang="ts">
import { computed } from 'vue'
import { MAX_DEPTH } from '@/domain/itemTypeFacts'
import { localDb } from '@/local/db'
import type { ItemRow, Stored } from '@/local/rows'
import { childrenOf, subtaskProgress } from '@/local/tasks'
import { useLive } from '@/local/useLive'
import TaskRows from './TaskRows.vue'

/** A task's subtasks (doc 32 §7.1): a checklist on its Overview, *Add subtask* while the depth allows (decision #13). */
const props = defineProps<{ task: Stored<ItemRow>; depth: number }>()
const subtasks = useLive(
  () => childrenOf(localDb(), props.task.id),
  [] as Stored<ItemRow>[],
  () => props.task.id,
)
const ids = computed(() => subtasks.value.value.map((t) => t.id))
const progress = useLive(
  () => subtaskProgress(localDb(), ids.value),
  new Map<string, { done: number; total: number }>(),
  () => ids.value.join(),
)
const canNest = computed(() => props.depth < MAX_DEPTH)
const done = computed(() => subtasks.value.value.filter((t) => t.taskDone).length)
</script>

<template>
  <section class="panel" aria-labelledby="subtasks-title" data-testid="subtasks">
    <div id="subtasks-title" class="panel-header">
      Subtasks
      <small v-if="subtasks.value.value.length" class="muted">{{ done }} / {{ subtasks.value.value.length }}</small>
    </div>
    <div class="panel-body">
      <TaskRows
        :parent="canNest ? task : { ...task, access: 'read' }"
        :tasks="subtasks.value.value"
        :progress="progress.value.value"
        add-label="Add a subtask…"
      />
    </div>
  </section>
</template>
