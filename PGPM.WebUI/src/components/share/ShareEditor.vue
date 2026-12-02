<script setup lang="ts">
import { computed } from 'vue'
import type { Area } from '@/api/rights'
import type { ShareSpec } from '@/api/sync'
import type { Access, GroupRow } from '@/local/rows'
import { inheritedShares } from '@/local/sharing'
import GroupAccessList, { type GroupAccessEntry } from './GroupAccessList.vue'
import InheritedShares from './InheritedShares.vue'

/**
 * The groups an item or a map is shared with, each with *read*, *report* (items only, doc 15 §2.1), *edit* or *manage*
 * (docs/01 §4.2): the groups with access only, and *Add group…* to search one (GroupAccessList, docs/12 §3.2). Used by
 * the create dialogs (local inserts, offline), template default shares, the personal default sharing and the Share
 * dialog (online). `map`: a map's shares, which have no *report* (decision #9). With `area`, the groups whose Default
 * Share reaches the type come first, locked (doc 26 §2).
 */
const props = withDefaults(
  defineProps<{
    groups: readonly GroupRow[]
    area?: Area
    disabled?: boolean
    idPrefix?: string
    map?: boolean
    readLabel?: string
  }>(),
  {
    area: undefined,
    disabled: false,
    idPrefix: 'share',
    map: false,
    readLabel: 'Read',
  },
)
const shares = defineModel<ShareSpec[]>({ required: true })

const levels = computed<{ label: string; value: Access }[]>(() => [
  // An app's read access is *Use* (docs/25-apps.md §7.1).
  { label: props.readLabel, value: 'read' },
  ...(props.map ? [] : [{ label: 'Report', value: 'report' as const }]),
  { label: 'Edit', value: 'edit' },
  { label: 'Manage', value: 'manage' },
])

const entries = computed<GroupAccessEntry[]>({
  get: () => shares.value.map((s) => ({ groupId: s.groupId, level: s.access })),
  set: (list) => (shares.value = list.map((e) => ({ groupId: e.groupId, access: e.level as Access }))),
})
const inherits = computed(() => inheritedShares(props.groups, props.area).length > 0)
</script>

<template>
  <div class="share-editor">
    <InheritedShares :groups="groups" :area="area" :shares="shares" />
    <GroupAccessList
      v-model="entries"
      :groups="props.groups"
      :levels="levels"
      default-level="read"
      :disabled="disabled"
      :id-prefix="idPrefix"
      :empty-text="inherits ? 'No other group shares.' : 'No group shares.'"
    >
      <slot />
    </GroupAccessList>
  </div>
</template>

<style scoped>
.share-editor {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  min-width: 0;
}
</style>
