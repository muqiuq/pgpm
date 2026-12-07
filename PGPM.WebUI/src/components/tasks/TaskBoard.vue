<script setup lang="ts">
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import type { MenuItem } from 'primevue/menuitem'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import BoardView, { type BoardColumn } from '@/components/board/BoardView.vue'
import ColorPicker from '@/components/items/ColorPicker.vue'
import MoreMenu from '@/components/MoreMenu.vue'
import { useActions } from '@/composables/useActions'
import { useNotify } from '@/composables/useNotify'
import { keyBetween } from '@/domain/fractional'
import { itemRoute } from '@/domain/itemTypes'
import { columnOf, columnsError, newColumnKey, parseColumns, type TaskColumn } from '@/domain/taskColumns'
import { repo } from '@/local/repo'
import { allowsAccess, itemKey, type ItemRow, type Stored } from '@/local/rows'
import { moveTask } from '@/local/tasks'
import { formatDay } from '@/views/items/itemList'

/**
 * An item's task board (doc 32 §7.2, §8): its own columns – the built-in three until an editor changes them, right here: add,
 * rename, colour, mark the done column, move left or right, remove (its tasks go to the first column, in the same change) –
 * and its top-level tasks in their order. A drop is one patch of the task (column and place); the server ticks or opens it
 * by the done column. The columns are a field of the item: offline too, in its History.
 */
const props = defineProps<{
  item: Stored<ItemRow>
  tasks: readonly Stored<ItemRow>[]
  progress?: ReadonlyMap<string, { done: number; total: number }>
}>()
const router = useRouter()
const notify = useNotify()
const { ask } = useActions()
const canEdit = computed(() => allowsAccess(props.item.access, 'edit') && !props.item.deleted)
const columns = computed(() => parseColumns(props.item.taskColumns))
const boardColumns = computed<BoardColumn[]>(() =>
  columns.value.map((c) => ({ key: c.key, name: c.name, color: c.color })),
)
const cards = computed(() =>
  props.tasks.map((t) => ({ id: t.id, column: columnOf(columns.value, t.taskColumn).key, title: t.title, task: t })),
)
type Card = (typeof cards.value)[number]

async function move(card: Card, column: string, before: string | null) {
  const inColumn = cards.value.filter((c) => c.column === column && c.id !== card.id)
  const at = before ? inColumn.findIndex((c) => c.id === before) : inColumn.length
  const prev = inColumn[at - 1]?.task.sortKey ?? null
  const next = at >= 0 && at < inColumn.length ? (inColumn[at]!.task.sortKey ?? null) : null
  try {
    await moveTask(repo, card.task, column, keyBetween(prev && next && prev >= next ? null : prev, next))
  } catch (e) {
    notify.error(e, 'Not moved')
  }
}

// --- the columns, edited by the item's editors ---
async function saveColumns(next: TaskColumn[], moved: readonly Stored<ItemRow>[] = [], to?: string) {
  const error = columnsError(next)
  if (error) {
    notify.info('Columns not changed', error)
    return
  }
  try {
    await repo.transaction(async (tx) => {
      await tx.patch('items', props.item.id, { taskColumns: JSON.stringify(next) })
      for (const t of moved) await tx.patch('items', t.id, { taskColumn: to })
    })
  } catch (e) {
    notify.error(e, 'Columns not changed')
  }
}

const adding = ref(false)
const newName = ref('')
function addColumn() {
  const name = newName.value.trim()
  if (!name) return
  void saveColumns([...columns.value, { key: newColumnKey(columns.value), name }])
  newName.value = ''
  adding.value = false
}

const renaming = ref<string | null>(null)
const renameTo = ref('')
function rename(key: string) {
  const name = renameTo.value.trim()
  renaming.value = null
  if (name) void saveColumns(columns.value.map((c) => (c.key === key ? { ...c, name } : c)))
}

const colouring = ref<string | null>(null)

async function remove(column: TaskColumn) {
  const rest = columns.value.filter((c) => c.key !== column.key)
  const inIt = props.tasks.filter((t) => columnOf(columns.value, t.taskColumn).key === column.key)
  if (!rest.length) return
  if (
    inIt.length &&
    !(await ask(
      'Remove column',
      `${inIt.length === 1 ? '1 task moves' : `${inIt.length} tasks move`} to ${rest[0]!.name}.`,
      'Remove',
    ))
  )
    return
  void saveColumns(rest, inIt, rest[0]!.key)
}

function columnMenu(column: TaskColumn): MenuItem[] {
  const at = columns.value.findIndex((c) => c.key === column.key)
  const swap = (to: number) => {
    const next = [...columns.value]
    ;[next[at], next[to]] = [next[to]!, next[at]!]
    void saveColumns(next)
  }
  return [
    {
      label: 'Rename',
      icon: 'pi pi-pencil',
      command: () => {
        renameTo.value = column.name
        renaming.value = column.key
      },
    },
    { label: 'Colour', icon: 'pi pi-palette', command: () => (colouring.value = column.key) },
    {
      label: column.done ? 'Not the done column' : 'Done column',
      icon: 'pi pi-check',
      command: () =>
        void saveColumns(columns.value.map((c) => ({ ...c, done: c.key === column.key ? !column.done : false }))),
    },
    { label: 'Move left', icon: 'pi pi-arrow-left', disabled: at === 0, command: () => swap(at - 1) },
    {
      label: 'Move right',
      icon: 'pi pi-arrow-right',
      disabled: at === columns.value.length - 1,
      command: () => swap(at + 1),
    },
    { label: 'Remove', icon: 'pi pi-trash', disabled: columns.value.length === 1, command: () => void remove(column) },
  ]
}
</script>

<template>
  <div class="task-board">
    <BoardView
      :columns="boardColumns"
      :cards="cards"
      label="Task board"
      :can-drag="(c) => allowsAccess(c.task.access, 'report')"
      :can-drop="(c) => (allowsAccess(c.task.access, 'report') ? true : 'You may only read this task.')"
      data-testid="task-board"
      @move="move"
      @refused="(why) => notify.info('Not moved', why)"
      @open="(c) => router.push(itemRoute(c.task))"
    >
      <template #header="{ column, count }">
        <div class="column-head">
          <form v-if="renaming === column.key" @submit.prevent="rename(column.key)">
            <InputText
              v-model="renameTo"
              size="small"
              maxlength="40"
              aria-label="Column name"
              autofocus
              @blur="rename(column.key)"
            />
          </form>
          <h3 v-else>
            {{ column.name }} <span class="muted">{{ count }}</span>
            <i
              v-if="columns.find((c) => c.key === column.key)?.done"
              class="pi pi-check-circle muted"
              title="Done column"
              aria-label="Done column"
            />
          </h3>
          <MoreMenu
            v-if="canEdit"
            :items="columnMenu(columns.find((c) => c.key === column.key)!)"
            :label="`Column ${column.name}`"
          />
        </div>
        <ColorPicker
          v-if="colouring === column.key"
          :model-value="column.color ?? null"
          :id-prefix="`column-${column.key}`"
          @change="
            (color: string | null) => {
              colouring = null
              void saveColumns(columns.map((c) => (c.key === column.key ? { ...c, color } : c)))
            }
          "
        />
      </template>
      <template #card="{ card }">
        <RouterLink :to="itemRoute(card.task)" class="title" @pointerdown.stop>{{ card.title }}</RouterLink>
        <div class="meta muted">
          <span class="mono">{{ itemKey(card.task) }}</span>
          <span v-if="card.task.taskDue">{{ formatDay(card.task.taskDue) }}</span>
          <span v-if="progress?.get(card.id)"
            >{{ progress.get(card.id)!.done }} / {{ progress.get(card.id)!.total }}</span
          >
        </div>
      </template>
    </BoardView>
    <div v-if="canEdit" class="add-column">
      <form v-if="adding" @submit.prevent="addColumn">
        <InputText
          v-model="newName"
          size="small"
          maxlength="40"
          placeholder="Column name"
          aria-label="New column"
          autofocus
        />
        <Button type="submit" label="Add" size="small" :disabled="!newName.trim()" />
        <Button label="Cancel" size="small" text severity="secondary" @click="adding = false" />
      </form>
      <Button
        v-else
        label="Add column"
        icon="pi pi-plus"
        size="small"
        text
        data-testid="add-column"
        @click="adding = true"
      />
    </div>
  </div>
</template>

<style scoped>
.task-board {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.column-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.column-head h3 {
  margin: 0;
  font-size: 0.875rem;
}

.title {
  display: block;
  font-weight: 600;
  margin-right: 1.75rem;
}

.meta {
  display: flex;
  gap: var(--pgpm-space-2);
  font-size: 0.75rem;
}

.add-column form {
  display: flex;
  gap: var(--pgpm-space-2);
}
</style>
