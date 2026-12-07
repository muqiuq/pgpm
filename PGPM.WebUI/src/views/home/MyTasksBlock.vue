<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import { computed, ref } from 'vue'
import { useNotify } from '@/composables/useNotify'
import { useNow } from '@/composables/useNow'
import { itemRoute } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { today as todayOf } from '@/local/items'
import { repo } from '@/local/repo'
import { allowsAccess, itemKey, type AssignmentRow, type ItemRow, type Stored } from '@/local/rows'
import { setDone } from '@/local/tasks'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { formatDay } from '@/views/items/itemList'

/**
 * *My tasks* (doc 32 §7.1): the open tasks assigned to me – overdue first, then by due date –, five with *Show more*; a tick
 * marks one done in place. Read through my assignments (the `personId` index) and those tasks by `bulkGet` (doc 35 §8), never
 * every task. Subtasks assigned to me are mine too. Nothing at all while there is none.
 */
const session = useSession()
const notify = useNotify()
const now = useNow()
const today = computed(() => todayOf(now.value))
const all = ref(false)

const tasks = useLive(
  async () => {
    if (!session.personId) return []
    const assigned = (
      (await localDb()
        .synced('assignments')
        .where('personId')
        .equals(session.personId)
        .toArray()) as unknown as AssignmentRow[]
    ).filter((a) => !a.deleted && a.itemId)
    const ids = [...new Set(assigned.map((a) => a.itemId!))]
    const rows = (await localDb().synced('items').bulkGet(ids)) as unknown as (Stored<ItemRow> | undefined)[]
    return rows
      .filter((r): r is Stored<ItemRow> => !!r && !r.deleted && r.type === 'task' && !r.taskDone)
      .sort((a, b) => (a.taskDue ?? '9999').localeCompare(b.taskDue ?? '9999') || a.title.localeCompare(b.title))
  },
  [] as Stored<ItemRow>[],
  () => session.personId ?? '',
)
const shown = computed(() => (all.value ? tasks.value.value : tasks.value.value.slice(0, 5)))

async function tick(task: Stored<ItemRow>) {
  try {
    await setDone(repo, task, true)
  } catch (e) {
    notify.error(e, 'Not changed')
  }
}
</script>

<template>
  <section v-if="tasks.value.value.length" class="panel" aria-labelledby="my-tasks-title" data-testid="my-tasks">
    <div class="panel-header">
      <span id="my-tasks-title"
        >My tasks <span class="muted">({{ tasks.value.value.length }})</span></span
      >
    </div>
    <div class="panel-body">
      <ul class="tasks">
        <li v-for="t in shown" :key="t.id">
          <Checkbox
            :model-value="false"
            binary
            :disabled="!allowsAccess(t.access, 'report')"
            :aria-label="`Done: ${t.title}`"
            @update:model-value="() => tick(t)"
          />
          <RouterLink :to="itemRoute(t)" class="title ellipsis">{{ t.title }}</RouterLink>
          <small class="muted mono">{{ itemKey(t) }}</small>
          <small v-if="t.taskDue" :class="t.taskDue < today ? 'overdue' : 'muted'">{{ formatDay(t.taskDue) }}</small>
        </li>
      </ul>
      <Button
        v-if="tasks.value.value.length > 5"
        :label="all ? 'Show fewer' : `Show more (${tasks.value.value.length - 5})`"
        size="small"
        text
        @click="all = !all"
      />
    </div>
  </section>
</template>

<style scoped>
.tasks {
  list-style: none;
  margin: 0;
  padding: 0;
}

.tasks li {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  padding: var(--pgpm-space-1) 0;
}

.title {
  flex: 1;
  min-width: 0;
}

.overdue {
  color: var(--pgpm-fail);
  font-weight: 600;
}
</style>
