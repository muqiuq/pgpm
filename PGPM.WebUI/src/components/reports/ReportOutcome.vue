<script setup lang="ts">
import { computed } from 'vue'
import { itemRoute } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { reportOutcome } from '@/local/reports'
import type { DodItemRow, ItemType, MilestoneRow, StatusReportRow } from '@/local/rows'
import { useLive } from '@/local/useLive'

/**
 * What a status report did to its project's milestones (doc 20 §4.3): *Completed: Prototype built · Criteria met: Test
 * data, Evaluation criteria*, each linking to its milestone on the Milestones tab. Names as the device has them, live;
 * nothing when the report completed nothing.
 */
const props = defineProps<{
  report: Pick<StatusReportRow, 'itemId' | 'completesMilestones' | 'meetsCriteria'>
  itemType: ItemType
}>()

const ids = computed(() => [...(props.report.completesMilestones ?? []), ...(props.report.meetsCriteria ?? [])])
const rows = useLive(
  async () => {
    if (!ids.value.length) return { milestones: new Map(), dod: new Map() }
    const db = localDb()
    const dod = (
      (await db.synced('dod_items').bulkGet(props.report.meetsCriteria ?? [])) as unknown as (DodItemRow | undefined)[]
    ).filter((d): d is DodItemRow => !!d)
    const milestoneIds = [...new Set([...(props.report.completesMilestones ?? []), ...dod.map((d) => d.milestoneId)])]
    const milestones = (
      (await db.synced('milestones').bulkGet(milestoneIds)) as unknown as (MilestoneRow | undefined)[]
    ).filter((m): m is MilestoneRow => !!m && !m.deleted)
    return {
      milestones: new Map(milestones.map((m) => [m.id, m])),
      dod: new Map(dod.filter((d) => !d.deleted).map((d) => [d.id, d])),
    }
  },
  { milestones: new Map<string, MilestoneRow>(), dod: new Map<string, DodItemRow>() },
  () => ids.value.join(','),
)
const outcome = computed(() => reportOutcome(props.report, rows.value.value.milestones, rows.value.value.dod))
const link = (milestoneId: string) => ({
  ...itemRoute({ type: props.itemType, id: props.report.itemId }, 'milestones'),
  query: { milestone: milestoneId },
})
</script>

<template>
  <p v-if="outcome.completed.length || outcome.met.length" class="report-outcome" data-testid="report-outcome">
    <span v-if="outcome.completed.length">
      <i class="pi pi-flag" aria-hidden="true" />
      Completed:
      <template v-for="(m, i) in outcome.completed" :key="m.id"
        >{{ i ? ', ' : ' ' }}<RouterLink :to="link(m.id)">{{ m.title }}</RouterLink></template
      >
    </span>
    <span v-if="outcome.completed.length && outcome.met.length" class="muted" aria-hidden="true"> · </span>
    <span v-if="outcome.met.length">
      <i class="pi pi-list-check" aria-hidden="true" />
      Criteria met:
      <template v-for="(d, i) in outcome.met" :key="d.id"
        >{{ i ? ', ' : ' ' }}<RouterLink :to="link(d.milestoneId)">{{ d.text }}</RouterLink></template
      >
    </span>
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
