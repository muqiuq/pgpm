<script lang="ts">
/** A group with its level, as GroupAccessList's v-model has it. */
export interface GroupAccessEntry {
  groupId: string
  level: string
}
</script>

<script setup lang="ts">
import Button from 'primevue/button'
import Select from 'primevue/select'
import { computed } from 'vue'
import type { GroupRow } from '@/local/rows'
import GroupPicker from './GroupPicker.vue'

/**
 * Who has access, listing only the groups that have it (docs/12 §3.2): each with its level and a remove button, and
 * *Add group…* below (GroupPicker). An added group starts at the level used most in the list (a tie: the lower one),
 * otherwise `defaultLevel`. The levels are the caller's – an item's or a map's *Read / Edit / Manage* (ShareEditor), a
 * section's *View / Edit* (SectionDialog) – so later packages can bring their own. Disabled, it shows the list only.
 */
const props = withDefaults(
  defineProps<{
    groups: readonly GroupRow[]
    levels: readonly { value: string; label: string }[]
    defaultLevel: string
    disabled?: boolean
    idPrefix?: string
    emptyText?: string
  }>(),
  { disabled: false, idPrefix: 'access', emptyText: 'No groups.' },
)
const entries = defineModel<GroupAccessEntry[]>({ required: true })

const byId = computed(() => new Map(props.groups.map((g) => [g.id, g])))
const rows = computed(() =>
  entries.value.map((e) => {
    const group = byId.value.get(e.groupId)
    return { ...e, name: group?.name ?? 'Unknown group', description: group?.description ?? null }
  }),
)
const ids = computed(() => entries.value.map((e) => e.groupId))

/** The level an added group starts at. */
const startLevel = computed(() => {
  let best = props.defaultLevel
  let most = 0
  for (const { value } of props.levels) {
    const count = entries.value.filter((e) => e.level === value).length
    if (count > most) {
      best = value
      most = count
    }
  }
  return best
})

function add(group: GroupRow) {
  if (ids.value.includes(group.id)) return
  entries.value = [...entries.value, { groupId: group.id, level: startLevel.value }]
}

function setLevel(groupId: string, level: string) {
  entries.value = entries.value.map((e) => (e.groupId === groupId ? { ...e, level } : e))
}

function remove(groupId: string) {
  entries.value = entries.value.filter((e) => e.groupId !== groupId)
}
</script>

<template>
  <div class="group-access">
    <ul v-if="rows.length" class="rows">
      <li v-for="row in rows" :key="row.groupId" :data-group="row.groupId">
        <label :id="`${idPrefix}-${row.groupId}-label`" :for="`${idPrefix}-${row.groupId}`" class="name">
          <span class="ellipsis">{{ row.name }}</span>
          <small v-if="row.description" class="muted ellipsis">{{ row.description }}</small>
        </label>
        <Select
          :input-id="`${idPrefix}-${row.groupId}`"
          :aria-labelledby="`${idPrefix}-${row.groupId}-label`"
          :model-value="row.level"
          :options="[...levels]"
          option-label="label"
          option-value="value"
          size="small"
          :disabled="disabled"
          class="level"
          @update:model-value="(v: string) => setLevel(row.groupId, v)"
        />
        <Button
          v-if="!disabled"
          icon="pi pi-times"
          text
          rounded
          size="small"
          severity="secondary"
          :aria-label="`Remove ${row.name}`"
          @click="remove(row.groupId)"
        />
      </li>
    </ul>
    <p v-else class="muted empty">{{ emptyText }}</p>
    <GroupPicker
      v-if="!disabled"
      :groups="groups"
      :exclude="ids"
      :input-id="`${idPrefix}-add`"
      aria-label="Add group"
      placeholder="Add group… (search)"
      size="small"
      @pick="add"
    />
    <slot />
  </div>
</template>

<style scoped>
.group-access {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  max-height: 18rem;
  overflow-y: auto;
}

.rows li {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.name {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.level {
  width: 9rem;
  flex: none;
}

.empty {
  margin: 0;
}
</style>
