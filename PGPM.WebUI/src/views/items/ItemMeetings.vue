<script setup lang="ts">
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import EmptyState from '@/components/EmptyState.vue'
import { useNotify } from '@/composables/useNotify'
import { itemRoute } from '@/domain/itemTypes'
import { formatDayTime } from '@/format'
import { localDb } from '@/local/db'
import { repo } from '@/local/repo'
import { allowsAccess, itemKey, type ItemRow, type Stored } from '@/local/rows'
import { defaultTimes } from '@/local/meetings'
import { childrenOf } from '@/local/tasks'
import { useLive } from '@/local/useLive'

/**
 * An item's *Meetings* tab (doc 32 §9.1): its meeting notes, newest first, each with when and where, and *New meeting note*
 * for its editors – starting now (rounded to the half hour) for an hour, read with the item's access. Read by the
 * `parentItemId` index.
 */
const props = defineProps<{ item: Stored<ItemRow> }>()
const router = useRouter()
const notify = useNotify()
const meetings = useLive(
  async () =>
    (await childrenOf(localDb(), props.item.id, 'meeting')).sort((a, b) =>
      (b.meetingStart ?? '').localeCompare(a.meetingStart ?? ''),
    ),
  [] as Stored<ItemRow>[],
  () => props.item.id,
)
const canAdd = computed(() => allowsAccess(props.item.access, 'edit') && !props.item.deleted)
const title = ref('')

async function add() {
  const text = title.value.trim()
  if (!text) return
  try {
    const { start, end } = defaultTimes()
    const row = await repo.create<ItemRow>('items', {
      type: 'meeting',
      title: text,
      parentItemId: props.item.id,
      meetingStart: start,
      meetingEnd: end,
    } as Partial<ItemRow>)
    title.value = ''
    await router.push(itemRoute(row))
  } catch (e) {
    notify.error(e, 'Meeting note not added')
  }
}
</script>

<template>
  <section class="item-meetings" aria-label="Meeting notes" data-testid="item-meetings">
    <form v-if="canAdd" class="add" @submit.prevent="add">
      <InputText
        v-model="title"
        size="small"
        placeholder="New meeting note…"
        aria-label="New meeting note"
        maxlength="300"
      />
      <Button type="submit" label="Add" icon="pi pi-plus" size="small" :disabled="!title.trim()" />
    </form>
    <EmptyState v-if="!meetings.value.value.length" icon="pi pi-comments" title="No meeting notes yet." />
    <ul v-else class="list">
      <li v-for="m in meetings.value.value" :key="m.id">
        <RouterLink :to="itemRoute(m)" class="title">{{ m.title }}</RouterLink>
        <small class="muted mono">{{ itemKey(m) }}</small>
        <small class="muted">{{ m.meetingStart ? formatDayTime(m.meetingStart) : '' }}</small>
        <small v-if="m.meetingPlace" class="muted">{{ m.meetingPlace }}</small>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.item-meetings {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
  max-width: 56rem;
}

.add {
  display: flex;
  gap: var(--pgpm-space-2);
}

.add :deep(input) {
  flex: 1;
}

.list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.list li {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  padding: var(--pgpm-space-1) 0;
  border-bottom: 1px solid var(--pgpm-border);
}

.title {
  flex: 1;
  min-width: 0;
}
</style>
