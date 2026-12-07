<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import InputText from 'primevue/inputtext'
import { computed, ref } from 'vue'
import { useNotify } from '@/composables/useNotify'
import { itemRoute } from '@/domain/itemTypes'
import { boardColumns, createTask, setDone, taskColumn } from '@/local/tasks'
import { formatDay } from '@/views/items/itemList'
import { today } from '@/local/items'
import { repo } from '@/local/repo'
import { allowsAccess, itemKey, type ItemRow, type Stored } from '@/local/rows'

/**
 * Tasks as rows (doc 32 §7.1): an item's top-level tasks (its Tasks tab, with their column) or a task's subtasks (its
 * checklist): a tick, the title to the task's page, the due date, the subtasks' progress; *Add* inline for who may edit the
 * parent. A tick shows at once – it is the device's own write – and the server moves the task on its board.
 */
const props = defineProps<{
  parent: Stored<ItemRow>
  tasks: readonly Stored<ItemRow>[]
  progress?: ReadonlyMap<string, { done: number; total: number }>
  withColumn?: boolean
  addLabel?: string
}>()
const notify = useNotify()
const columns = computed(() => boardColumns(props.parent))
const canAdd = computed(() => allowsAccess(props.parent.access, 'edit') && !props.parent.deleted)
const title = ref('')
const adding = ref(false)

async function add() {
  const text = title.value.trim()
  if (!text) return
  adding.value = true
  try {
    await createTask(repo, { title: text, parentItemId: props.parent.id, after: props.tasks.at(-1)?.sortKey ?? null })
    title.value = ''
  } catch (e) {
    notify.error(e, 'Task not added')
  } finally {
    adding.value = false
  }
}

async function tick(task: Stored<ItemRow>, done: boolean) {
  try {
    await setDone(repo, task, done)
  } catch (e) {
    notify.error(e, 'Not changed')
  }
}
</script>

<template>
  <div class="task-rows">
    <ul v-if="tasks.length" class="rows" :aria-label="withColumn ? 'Tasks' : 'Subtasks'">
      <li v-for="t in tasks" :key="t.id" class="row" :class="{ done: t.taskDone }" data-testid="task-row">
        <Checkbox
          :model-value="!!t.taskDone"
          binary
          :disabled="!allowsAccess(t.access, 'report')"
          :aria-label="`Done: ${t.title}`"
          @update:model-value="(v: boolean) => tick(t, v)"
        />
        <RouterLink :to="itemRoute(t)" class="title">{{ t.title }}</RouterLink>
        <small class="muted mono">{{ itemKey(t) }}</small>
        <span v-if="withColumn" class="column">{{ taskColumn(t, columns).name }}</span>
        <small v-if="progress?.get(t.id)" class="muted" title="Subtasks done"
          >{{ progress.get(t.id)!.done }} / {{ progress.get(t.id)!.total }}</small
        >
        <small v-if="t.taskDue" class="due" :class="{ late: !t.taskDone && t.taskDue < today() }">{{
          formatDay(t.taskDue)
        }}</small>
      </li>
    </ul>
    <form v-if="canAdd" class="add" @submit.prevent="add">
      <InputText
        v-model="title"
        size="small"
        :placeholder="addLabel ?? 'Add a task…'"
        :aria-label="addLabel ?? 'Add a task'"
        maxlength="300"
        data-testid="task-add"
      />
      <Button type="submit" label="Add" icon="pi pi-plus" size="small" :loading="adding" :disabled="!title.trim()" />
    </form>
  </div>
</template>

<style scoped>
.task-rows {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.rows {
  list-style: none;
  margin: 0;
  padding: 0;
}

.row {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  padding: var(--pgpm-space-1) 0;
  border-bottom: 1px solid var(--pgpm-border);
}

.row .title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row.done .title {
  text-decoration: line-through;
  color: var(--pgpm-muted);
}

.column {
  font-size: 0.8125rem;
  padding: 0 6px;
  border: 1px solid var(--pgpm-border);
  border-radius: 999px;
}

.due.late {
  color: var(--pgpm-fail);
  font-weight: 600;
}

.add {
  display: flex;
  gap: var(--pgpm-space-2);
}

.add :deep(input) {
  flex: 1;
}
</style>
