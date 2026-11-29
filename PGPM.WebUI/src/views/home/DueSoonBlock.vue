<script setup lang="ts">
import Button from 'primevue/button'
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useNow } from '@/composables/useNow'
import { itemRoute } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { today as todayOf } from '@/local/items'
import { reportOnRoute } from '@/local/reports'
import { itemKey } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { formatDay } from '@/views/items/itemList'
import { dueSoonDays, readDueSoon, type DueMilestone } from './dashboard'

/**
 * *Due soon* (doc 21 §2.6): the milestones and gates of my items – those *My items* lists – that are not done or
 * cancelled, due within 14 days or overdue, by due date: the project, the milestone (to the project's Milestones tab),
 * when it is due (*3 days overdue* in red), and for a report-only user *Report on this milestone* (doc 20 §4.2). From the
 * local data, live; a new day reads again. Nothing at all while nothing is due.
 */
const session = useSession()
const router = useRouter()
const now = useNow()
const today = computed(() => todayOf(now.value))

const due = useLive(
  () => (session.personId ? readDueSoon(localDb(), session.personId, today.value) : []),
  [] as DueMilestone[],
  () => `${session.personId ?? ''}:${today.value}`,
)

function when(days: number): string {
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} overdue`
  if (days === 0) return 'due today'
  if (days === 1) return 'due tomorrow'
  return `due in ${days} days`
}

function reportOn(entry: DueMilestone) {
  void router.push(reportOnRoute(entry.item, '/dashboard', entry.milestone.id))
}
</script>

<template>
  <section v-if="due.value.value.length" class="panel" aria-labelledby="due-soon-title" data-testid="due-soon">
    <div class="panel-header">
      <span id="due-soon-title"
        >Due soon <span class="muted">(next {{ dueSoonDays }} days)</span></span
      >
    </div>
    <div class="panel-body">
      <ul class="due">
        <li v-for="entry in due.value.value" :key="entry.milestone.id" :data-milestone="entry.milestone.id">
          <i
            :class="entry.milestone.kind === 'gate' ? 'pi pi-directions' : 'pi pi-flag'"
            class="muted"
            :aria-label="entry.milestone.kind === 'gate' ? 'Gate' : 'Milestone'"
            role="img"
          />
          <span class="main">
            <RouterLink :to="itemRoute(entry.item, 'milestones')" class="title ellipsis">{{
              entry.milestone.title
            }}</RouterLink>
            <small class="muted ellipsis"
              ><span class="mono">{{ itemKey(entry.item) }}</span> {{ entry.item.title }}</small
            >
          </span>
          <span class="meta">
            <small :class="entry.days < 0 ? 'overdue' : 'muted'"
              >{{ formatDay(entry.milestone.dueDate) }} · {{ when(entry.days) }}</small
            >
            <Button
              v-if="entry.item.access === 'report' && entry.milestone.kind === 'milestone'"
              label="Report on this milestone"
              size="small"
              text
              @click="reportOn(entry)"
            />
          </span>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.due {
  list-style: none;
  margin: 0;
  padding: 0;
}

.due li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-height: 40px;
  border-bottom: 1px solid var(--pgpm-border);
}

.due li:last-child {
  border-bottom: none;
}

.main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;
}

.meta {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  justify-content: flex-end;
}

.overdue {
  color: var(--pgpm-fail);
  font-weight: 600;
}

@media (max-width: 599px) {
  .meta {
    grid-column: 2;
    justify-content: flex-start;
  }
}
</style>
