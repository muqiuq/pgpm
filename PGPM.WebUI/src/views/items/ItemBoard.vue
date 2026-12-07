<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import BoardView from '@/components/board/BoardView.vue'
import { useNotify } from '@/composables/useNotify'
import { healthColor, healthText } from '@/domain/health'
import { itemRoute, itemTypes } from '@/domain/itemTypes'
import { useTemplates } from '@/local/catalogue'
import { daysInStatus } from '@/local/items'
import { useStatuses, useUserPersons } from '@/local/lookups'
import { repo } from '@/local/repo'
import { itemKey, type ItemRow, type ItemType } from '@/local/rows'
import { setDone } from '@/local/tasks'
import { useSession } from '@/stores/session'
import { formatDay } from './itemList'
import { canMoveTo, cardsOf, statusColumns, TASK_PAGE_COLUMNS, type BoardCard } from './boards'

/**
 * A list's *Board* (doc 32 §8.1): the items the list's filters and search let through, as cards in their status's column –
 * the tasks of many items by *Open* and *Done* –, in the list's order (only an item's own Tasks board has a manual order,
 * decision #21). A card: the traffic light, key, title, owner, days in status, a task's due date and subtasks. A drop is the
 * status select's change, under its rules; offline too.
 */
const props = defineProps<{
  type: ItemType
  items: readonly ItemRow[]
  subtasks?: ReadonlyMap<string, { done: number; total: number }>
}>()
const router = useRouter()
const notify = useNotify()
const session = useSession()
const statuses = useStatuses()
const users = useUserPersons()
const { templates } = useTemplates()
const info = computed(() => itemTypes[props.type])
const statusRight = computed(() => !info.value.statusRight || session.allows(info.value.statusRight))
const columns = computed(() =>
  props.type === 'task' ? TASK_PAGE_COLUMNS : statusColumns(statuses.all.value, props.type, props.items),
)
const cards = computed(() => cardsOf(props.items))
const rules = computed(() => ({
  statuses: statuses.all.value,
  templates: templates.value.byId,
  statusRight: statusRight.value,
}))

async function move(card: BoardCard, column: string) {
  try {
    if (card.item.type === 'task') await setDone(repo, card.item, column === 'done')
    else await repo.patch('items', card.id, { statusId: column }, { old: { statusId: card.item.statusId ?? null } })
  } catch (e) {
    notify.error(e, 'Not moved')
  }
}
</script>

<template>
  <BoardView
    :columns="columns"
    :cards="cards"
    :label="`${info.plural} board`"
    :can-drag="(c) => canMoveTo(c.item, c.column, rules) === true"
    :can-drop="(c, column) => canMoveTo(c.item, column, rules)"
    data-testid="item-board"
    @move="(c, column) => move(c, column)"
    @refused="(why) => notify.info('Not moved', why)"
    @open="(c) => router.push(itemRoute(c.item))"
  >
    <template #card="{ card }">
      <div class="head">
        <span
          v-if="card.item.health && !card.item.healthOff"
          class="dot"
          :style="{ background: healthColor(card.item.health) }"
          role="img"
          :aria-label="`Traffic light: ${healthText(card.item.health)}`"
        />
        <span class="mono muted">{{ itemKey(card.item) }}</span>
      </div>
      <RouterLink :to="itemRoute(card.item)" class="title" @pointerdown.stop>{{ card.title }}</RouterLink>
      <div class="meta muted">
        <span>{{ users.nameOf(card.item.ownerUserId, '') }}</span>
        <span v-if="card.item.type !== 'task' && daysInStatus(card.item) !== null"
          >{{ daysInStatus(card.item) }} d</span
        >
        <span v-if="card.item.taskDue">{{ formatDay(card.item.taskDue) }}</span>
        <span v-if="subtasks?.get(card.id)"
          >{{ subtasks.get(card.id)!.done }} / {{ subtasks.get(card.id)!.total }}</span
        >
      </div>
    </template>
  </BoardView>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-1);
  font-size: 0.75rem;
}

.dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1px solid var(--pgpm-health-ring);
}

.title {
  display: block;
  font-weight: 600;
  margin: 2px 1.75rem 2px 0;
}

.meta {
  display: flex;
  gap: var(--pgpm-space-2);
  font-size: 0.75rem;
}
</style>
