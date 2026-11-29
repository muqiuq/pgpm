<script setup lang="ts">
import { computed } from 'vue'
import { itemRoute } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { outcomeIds, reportOutcome } from '@/local/reports'
import type { DodItemRow, ItemType, MilestoneRow, StatusReportRow } from '@/local/rows'
import { useLive } from '@/local/useLive'

/**
 * What a status report says of its project's milestones (doc 20 §4.3, doc 21 §4.6), each linking to its milestone on the
 * Milestones tab: before its review *Reports done: Prototype built · Reports met: Test data – awaiting review*; after it
 * *Completed: … · Criteria met: … · Declined: …* (what the review applied, and the reported milestones it didn't accept).
 * Names as the device has them, live; nothing when the report names no milestone.
 */
const props = defineProps<{
  report: Pick<
    StatusReportRow,
    'itemId' | 'reviewState' | 'completesMilestones' | 'meetsCriteria' | 'acceptedMilestones' | 'acceptedCriteria'
  >
  itemType: ItemType
}>()

const ids = computed(() => outcomeIds(props.report))
const rows = useLive(
  async () => {
    const { milestones: milestoneIds, criteria } = ids.value
    if (!milestoneIds.length && !criteria.length) return { milestones: new Map(), dod: new Map() }
    const db = localDb()
    const dod = ((await db.synced('dod_items').bulkGet(criteria)) as unknown as (DodItemRow | undefined)[]).filter(
      (d): d is DodItemRow => !!d,
    )
    const all = [...new Set([...milestoneIds, ...dod.map((d) => d.milestoneId)])]
    const milestones = ((await db.synced('milestones').bulkGet(all)) as unknown as (MilestoneRow | undefined)[]).filter(
      (m): m is MilestoneRow => !!m && !m.deleted,
    )
    return {
      milestones: new Map(milestones.map((m) => [m.id, m])),
      dod: new Map(dod.filter((d) => !d.deleted).map((d) => [d.id, d])),
    }
  },
  { milestones: new Map<string, MilestoneRow>(), dod: new Map<string, DodItemRow>() },
  () => [...ids.value.milestones, ...ids.value.criteria].join(','),
)
const outcome = computed(() => reportOutcome(props.report, rows.value.value.milestones, rows.value.value.dod))
const link = (milestoneId: string) => ({
  ...itemRoute({ type: props.itemType, id: props.report.itemId }, 'milestones'),
  query: { milestone: milestoneId },
})
</script>

<template>
  <p
    v-if="outcome.completed.length || outcome.met.length || outcome.declined.length"
    class="report-outcome"
    :class="{ awaiting: outcome.awaiting }"
    data-testid="report-outcome"
  >
    <span v-if="outcome.completed.length">
      <i class="pi pi-flag" aria-hidden="true" />
      {{ outcome.awaiting ? 'Reports done:' : 'Completed:' }}
      <template v-for="(m, i) in outcome.completed" :key="m.id"
        >{{ i ? ', ' : ' ' }}<RouterLink :to="link(m.id)">{{ m.title }}</RouterLink></template
      >
    </span>
    <span v-if="outcome.completed.length && outcome.met.length" class="muted" aria-hidden="true"> · </span>
    <span v-if="outcome.met.length">
      <i class="pi pi-list-check" aria-hidden="true" />
      {{ outcome.awaiting ? 'Reports met:' : 'Criteria met:' }}
      <template v-for="(d, i) in outcome.met" :key="d.id"
        >{{ i ? ', ' : ' ' }}<RouterLink :to="link(d.milestoneId)">{{ d.text }}</RouterLink></template
      >
    </span>
    <span v-if="outcome.declined.length">
      <span v-if="outcome.completed.length || outcome.met.length" class="muted" aria-hidden="true"> · </span>
      <i class="pi pi-times" aria-hidden="true" />
      Declined:
      <template v-for="(m, i) in outcome.declined" :key="m.id"
        >{{ i ? ', ' : ' ' }}<RouterLink :to="link(m.id)">{{ m.title }}</RouterLink></template
      >
    </span>
    <span v-if="outcome.awaiting" class="muted"> – awaiting review</span>
  </p>
</template>

<style scoped>
.report-outcome {
  margin: 0;
  font-size: 0.9286rem;
}

.report-outcome .pi {
  color: var(--pgpm-muted);
  font-size: 0.857rem;
}
</style>
