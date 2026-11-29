<script setup lang="ts">
import { computed } from 'vue'
import { reportRoute } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { lastReports, reportTypes, reviewStateOf } from '@/local/reports'
import type { ItemRow, ReportTypeRow, StatusReportRow } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { formatDay } from '@/views/items/itemList'

/**
 * The latest status report in one line (doc 16 §2.1), on the Overview below a project's status line: its type (icon,
 * colour, name), title and date – *To review* while it waits for its review (doc 21 §4.6) –, linking to it in the Reports
 * tab. Nothing without a report; live.
 */
const props = defineProps<{ item: Pick<ItemRow, 'id' | 'type'> }>()

const last = useLive(
  async () => (await lastReports(localDb(), [props.item.id])).get(props.item.id) ?? null,
  null as StatusReportRow | null,
  () => props.item.id,
)
const types = useLive(() => reportTypes(localDb()), [] as ReportTypeRow[])
const type = computed(() => types.value.value.find((t) => t.id === last.value.value?.typeId))
</script>

<template>
  <RouterLink
    v-if="last.value.value"
    :to="reportRoute(item, last.value.value.id)"
    class="latest-report"
    :class="{ attention: type?.needsAttention }"
    data-testid="latest-report"
  >
    <span class="label muted">Latest report</span>
    <i
      :class="`pi ${type?.icon ?? 'pi-megaphone'}`"
      :style="{ color: type?.needsAttention ? undefined : type?.color }"
      aria-hidden="true"
    />
    <span class="type">{{ type?.name ?? 'Report' }}</span>
    <span class="title ellipsis">{{ last.value.value.title }}</span>
    <span v-if="reviewStateOf(last.value.value) === 'pending'" class="to-review" data-testid="latest-report-to-review"
      ><i class="pi pi-eye" aria-hidden="true" /> To review</span
    >
    <span class="muted date">{{ formatDay(last.value.value.occurredOn) }}</span>
  </RouterLink>
</template>

<style scoped>
.latest-report {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 0;
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-md);
  background: var(--pgpm-panel);
  color: inherit;
  text-decoration: none;
}

.latest-report:hover .title {
  text-decoration: underline;
}

.label {
  font-size: 0.857rem;
  white-space: nowrap;
}

.type {
  font-weight: 600;
  white-space: nowrap;
}

.attention .type,
.attention .pi {
  color: var(--pgpm-warn);
}

.title {
  flex: 1;
  min-width: 0;
}

.date {
  white-space: nowrap;
}

.to-review {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--p-primary-color);
  font-size: 0.857rem;
  white-space: nowrap;
}
</style>
