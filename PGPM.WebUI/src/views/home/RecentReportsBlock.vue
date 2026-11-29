<script setup lang="ts">
import { computed } from 'vue'
import { useNow } from '@/composables/useNow'
import { itemRoute, reportRoute } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { useUserPersons } from '@/local/lookups'
import { daysBefore } from '@/local/reports'
import { itemKey } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { formatDay } from '@/views/items/itemList'
import { readRecentReports, recentReportDays, type RecentReport } from './dashboard'

/**
 * *Recent reports* (doc 15 §2.4, doc 16 §2.6): the status reports on my items – those *My items* lists – of the last 30
 * days, newest first, at most 10 (myWork.ts `recentReports`). Each with its type (the icon in its colour, the name;
 * one that needs attention highlighted and said so), its title (to the report in its item's Reports tab), its item,
 * date and author. From the local data, live; a new day reads again. Nothing at all while nothing is mine; a line when
 * my items have no recent reports.
 */
const session = useSession()
const users = useUserPersons()
const now = useNow()
/** The period's first day. */
const since = computed(() => daysBefore(recentReportDays, now.value))

const reports = useLive(
  () => (session.personId ? readRecentReports(localDb(), session.personId, since.value) : null),
  null as RecentReport[] | null,
  () => `${session.personId ?? ''}:${since.value}`,
)
const iconOf = (entry: RecentReport) => `pi ${entry.type?.icon || 'pi-megaphone'}`
</script>

<template>
  <section v-if="reports.value.value" class="panel" aria-labelledby="recent-reports-title" data-testid="recent-reports">
    <div class="panel-header">
      <span id="recent-reports-title">Recent reports</span>
    </div>
    <div class="panel-body">
      <p v-if="!reports.value.value.length" class="muted empty">
        No reports on your items in the last {{ recentReportDays }} days.
      </p>
      <ul v-else class="reports">
        <li v-for="entry in reports.value.value" :key="entry.report.id" :data-report="entry.report.id">
          <i :class="iconOf(entry)" class="type-icon" :style="{ color: entry.type?.color }" aria-hidden="true" />
          <span class="main">
            <RouterLink :to="reportRoute(entry.item, entry.report.id)" class="title ellipsis">{{
              entry.report.title
            }}</RouterLink>
            <small class="muted ellipsis">
              <span class="type" :class="{ attention: entry.type?.needsAttention }">{{
                entry.type?.name ?? 'Report'
              }}</span>
              <i
                v-if="entry.type?.needsAttention"
                v-tooltip.top="'Needs attention'"
                role="img"
                class="pi pi-exclamation-triangle attention"
                aria-label="Needs attention"
              />
              ·
              <RouterLink :to="itemRoute(entry.item)" class="item"
                ><span class="mono">{{ itemKey(entry.item) }}</span> {{ entry.item.title }}</RouterLink
              >
            </small>
          </span>
          <span class="meta">
            <small class="muted">{{ formatDay(entry.report.occurredOn) }}</small>
            <small class="muted">{{ users.nameOf(entry.report.createdBy) }}</small>
          </span>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.empty {
  margin: 0;
}

.reports {
  list-style: none;
  margin: 0;
  padding: 0;
}

.reports li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-height: 40px;
  border-bottom: 1px solid var(--pgpm-border);
}

.reports li:last-child {
  border-bottom: none;
}

.main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;
}

.attention {
  color: var(--pgpm-warn);
  font-weight: 600;
}

.item {
  color: inherit;
}

.meta {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  justify-content: flex-end;
}

@media (max-width: 599px) {
  .meta {
    grid-column: 2;
    justify-content: flex-start;
  }
}
</style>
