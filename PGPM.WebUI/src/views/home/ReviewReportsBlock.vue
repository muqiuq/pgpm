<script setup lang="ts">
import { computed } from 'vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { itemRoute, reportRoute } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { useUserPersons } from '@/local/lookups'
import { itemKey } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { formatDay } from '@/views/items/itemList'
import { readReportsToReview, type ReportToReview } from './dashboard'

/**
 * *Reports to review* (doc 21 §4.6): the status reports to review on items the user may review (edit access), the one
 * waiting longest first – type, title (to the report, where *Review* is), item, author, when written. From the local data,
 * live. Nothing at all when nothing waits.
 */
const users = useUserPersons()
const reports = useLive(() => readReportsToReview(localDb()), [] as ReportToReview[])
const count = computed(() => reports.value.value.length)
const iconOf = (entry: ReportToReview) => `pi ${entry.type?.icon || 'pi-megaphone'}`
</script>

<template>
  <section v-if="count" class="panel" aria-labelledby="reports-to-review-title" data-testid="reports-to-review">
    <div class="panel-header">
      <span id="reports-to-review-title"
        >Reports to review <span class="muted">({{ count }})</span></span
      >
    </div>
    <div class="panel-body">
      <ul class="reports">
        <li v-for="entry in reports.value.value" :key="entry.report.id" :data-report="entry.report.id">
          <i :class="iconOf(entry)" class="type-icon" :style="{ color: entry.type?.color }" aria-hidden="true" />
          <span class="main">
            <RouterLink :to="reportRoute(entry.item, entry.report.id)" class="title ellipsis">{{
              entry.report.title
            }}</RouterLink>
            <small class="muted ellipsis">
              {{ entry.type?.name ?? 'Report' }} ·
              <RouterLink :to="itemRoute(entry.item)" class="item"
                ><span class="mono">{{ itemKey(entry.item) }}</span> {{ entry.item.title }}</RouterLink
              >
            </small>
          </span>
          <span class="meta">
            <small class="muted">{{ formatDay(entry.report.occurredOn) }}</small>
            <small class="muted">{{ users.nameOf(entry.report.createdBy) }}</small>
            <small class="muted">written <RelativeTime :value="entry.report.createdAt" /></small>
          </span>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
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
