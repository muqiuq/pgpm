<script setup lang="ts">
import { computed } from 'vue'
import type { ShareSpec } from '@/api/sync'
import type { Access, GroupRow } from '@/local/rows'
import GroupAccessList, { type GroupAccessEntry } from './GroupAccessList.vue'

/**
 * The groups an item or a map is shared with, each with *read*, *edit* or *manage* (docs/01 §4.2): the groups with
 * access only, and *Add group…* to search one (GroupAccessList, docs/12 §3.2). Used by the create dialogs (local
 * inserts, offline), template default shares, the personal default sharing and the Share dialog (online).
 */
const props = withDefaults(defineProps<{ groups: readonly GroupRow[]; disabled?: boolean; idPrefix?: string }>(), {
  disabled: false,
  idPrefix: 'share',
})
const shares = defineModel<ShareSpec[]>({ required: true })

const levels: { label: string; value: Access }[] = [
  { label: 'Read', value: 'read' },
  { label: 'Edit', value: 'edit' },
  { label: 'Manage', value: 'manage' },
]

const entries = computed<GroupAccessEntry[]>({
  get: () => shares.value.map((s) => ({ groupId: s.groupId, level: s.access })),
  set: (list) => (shares.value = list.map((e) => ({ groupId: e.groupId, access: e.level as Access }))),
})
</script>

<template>
  <GroupAccessList
    v-model="entries"
    :groups="props.groups"
    :levels="levels"
    default-level="read"
    :disabled="disabled"
    :id-prefix="idPrefix"
    empty-text="Not shared with any group."
  >
    <slot />
  </GroupAccessList>
</template>
