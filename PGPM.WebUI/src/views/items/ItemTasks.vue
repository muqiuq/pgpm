<script setup lang="ts">
import SelectButton from 'primevue/selectbutton'
import { computed, ref } from 'vue'
import EmptyState from '@/components/EmptyState.vue'
import TaskBoard from '@/components/tasks/TaskBoard.vue'
import TaskRows from '@/components/tasks/TaskRows.vue'
import { localDb } from '@/local/db'
import type { ItemRow, Stored } from '@/local/rows'
import { childrenOf, subtaskProgress } from '@/local/tasks'
import { useLive } from '@/local/useLive'

/**
 * An item's *Tasks* tab (doc 32 §7.1), where tasks are switched on: its top-level tasks in their order with their column,
 * their subtasks' progress, and *Add* for its editors. Read by the `parentItemId` index – its own tasks, never every task.
 */
const props = defineProps<{ item: Stored<ItemRow> }>()
const tasks = useLive(
  () => childrenOf(localDb(), props.item.id),
  [] as Stored<ItemRow>[],
  () => props.item.id,
)
const ids = computed(() => tasks.value.value.map((t) => t.id))
// doc 32 §8: the tasks as a list or on the item's own board.
const mode = ref<'list' | 'board'>('list')
const modes = [
  { value: 'list', label: 'List' },
  { value: 'board', label: 'Board' },
]
const progress = useLive(
  () => subtaskProgress(localDb(), ids.value),
  new Map<string, { done: number; total: number }>(),
  () => ids.value.join(),
)
</script>

<template>
  <section class="item-tasks" aria-label="Tasks" data-testid="item-tasks">
    <SelectButton
      v-model="mode"
      :options="modes"
      option-label="label"
      option-value="value"
      :allow-empty="false"
      size="small"
      aria-label="Show as"
      class="mode"
      data-testid="tasks-mode"
    />
    <TaskBoard v-if="mode === 'board'" :item="item" :tasks="tasks.value.value" :progress="progress.value.value" />
    <template v-else>
      <EmptyState v-if="!tasks.value.value.length" icon="pi pi-check-square" title="No tasks yet." />
      <TaskRows :parent="item" :tasks="tasks.value.value" :progress="progress.value.value" with-column />
    </template>
  </section>
</template>

<style scoped>
.item-tasks {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
}

.mode {
  align-self: flex-end;
}
</style>
