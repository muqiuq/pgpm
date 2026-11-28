<script setup lang="ts">
import { computed } from 'vue'
import { itemTypes } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { itemKey, type AssignmentRow, type ItemRow, type MilestoneRow } from '@/local/rows'
import { useLive } from '@/local/useLive'
import PersonSummary from '@/maps/chrome/PersonSummary.vue'
import type { PersonAssignment } from '@/maps/sceneTypes'
import type { PersonRow } from '@/maps/types'

/**
 * A person card's side panel on the map page (the canvas' `#person-panel`, doc 13 §2.1): the directory's details and
 * *Assigned on* – every item on this device where the person is assigned (an item on the device is one the user can
 * read), a milestone's or gate's assignment under its project, with the roles – each opening its item.
 */
const props = defineProps<{ person: PersonRow; cardCount: number }>()
const emit = defineEmits<{ openItem: [itemId: string]; selectAll: [] }>()

const assigned = useLive(
  async (): Promise<PersonAssignment[]> => {
    const db = localDb()
    const rows = (
      (await db.synced('assignments').where('personId').equals(props.person.id).toArray()) as unknown as AssignmentRow[]
    ).filter((a) => !a.deleted)
    const milestoneIds = rows.map((a) => a.milestoneId).filter((id): id is string => !!id)
    const milestones = new Map(
      ((await db.synced('milestones').bulkGet(milestoneIds)) as unknown as (MilestoneRow | undefined)[])
        .filter((m): m is MilestoneRow => !!m && !m.deleted)
        .map((m) => [m.id, m]),
    )
    const itemIds = [
      ...new Set(rows.map((a) => a.itemId ?? milestones.get(a.milestoneId ?? '')?.itemId).filter(Boolean)),
    ]
    const items = new Map(
      ((await db.synced('items').bulkGet(itemIds as string[])) as unknown as (ItemRow | undefined)[])
        .filter((i): i is ItemRow => !!i && !i.deleted)
        .map((i) => [i.id, i]),
    )
    const out: PersonAssignment[] = []
    for (const a of rows) {
      const milestone = a.milestoneId ? milestones.get(a.milestoneId) : undefined
      const item = items.get(a.itemId ?? milestone?.itemId ?? '')
      if (!item) continue
      out.push({
        id: a.id,
        itemId: item.id,
        label: `${itemKey(item)} ${item.title}${milestone ? ` · ${milestone.title}` : ''}`,
        icon: itemTypes[item.type].icon,
        role: a.role,
      })
    }
    return out.sort((x, y) => x.label.localeCompare(y.label))
  },
  [] as PersonAssignment[],
  () => props.person.id,
)
const list = computed(() => assigned.value.value)
</script>

<template>
  <PersonSummary
    :person="person"
    :assigned="list"
    :card-count="cardCount"
    @open-item="(id) => emit('openItem', id)"
    @select-all="emit('selectAll')"
  />
</template>
