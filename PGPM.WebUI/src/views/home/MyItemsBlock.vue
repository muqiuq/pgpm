<script setup lang="ts">
import { computed } from 'vue'
import EmptyState from '@/components/EmptyState.vue'
import StatusBadge from '@/components/items/StatusBadge.vue'
import FirstSyncNotice from '@/components/sync/FirstSyncNotice.vue'
import { itemRoute, itemTypes } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { loadRoles } from '@/local/roles'
import type { AssignmentRow, ItemRow, StatusRow, Stored } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { useSyncStore } from '@/stores/sync'
import { myItemGroups, myItemsExtras, type MyItemGroup } from './myWork'

/**
 * *My items* (doc 15 §2.4): the items my person is assigned to, grouped by my role, each with its key and title (to its
 * page), its status, a project's status line (doc 10) and the access a role gives – plus the columns later packages
 * add (`myItemsExtras`, P7's last report). From the local data, live.
 */
const session = useSession()
const sync = useSyncStore()

const groups = useLive(
  async () => {
    const personId = session.personId
    if (!personId) return [] as MyItemGroup[]
    const db = localDb()
    const assignments = (
      (await db
        .synced('assignments')
        .where('personId')
        .equals(personId)
        .toArray()) as unknown as Stored<AssignmentRow>[]
    ).filter((a) => !a.deleted && !!a.itemId)
    const ids = [...new Set(assignments.map((a) => a.itemId!))]
    const items = ((await db.synced('items').bulkGet(ids)) as (Stored<ItemRow> | undefined)[]).filter(
      (i): i is Stored<ItemRow> => !!i && !i.deleted,
    )
    const statuses = (await db.synced('statuses').toArray()) as unknown as StatusRow[]
    const live = items.map((i) => i.id)
    const extras = Object.fromEntries(
      await Promise.all(myItemsExtras.map(async (e) => [e.key, await e.read(db, live)] as const)),
    )
    return myItemGroups(
      assignments,
      new Map(items.map((i) => [i.id, i])),
      await loadRoles(db),
      new Map(statuses.map((s) => [s.id, s])),
      extras,
    )
  },
  [] as MyItemGroup[],
  () => session.personId,
)
const count = computed(() => groups.value.value.reduce((n, g) => n + g.items.length, 0))
</script>

<template>
  <section class="panel" aria-labelledby="my-items-title" data-testid="my-items">
    <div class="panel-header">
      <span id="my-items-title"
        >My items <span v-if="count" class="muted">({{ count }})</span></span
      >
    </div>
    <div class="panel-body">
      <FirstSyncNotice v-if="!count && sync.firstSync" />
      <EmptyState
        v-else-if="groups.loaded.value && !count"
        icon="pi pi-briefcase"
        title="Nothing is assigned to you yet."
        text="Items you are assigned to show here, by your role."
      />
      <div v-for="group in groups.value.value" :key="group.role" class="group" :data-role="group.role">
        <h2 class="role">{{ group.role }}</h2>
        <ul class="items">
          <li v-for="entry in group.items" :key="entry.item.id">
            <i :class="itemTypes[entry.item.type].icon" class="muted" aria-hidden="true" />
            <span class="mono muted key">{{ entry.key }}</span>
            <span class="main">
              <RouterLink :to="itemRoute(entry.item)" class="title ellipsis">{{ entry.item.title }}</RouterLink>
              <small v-if="entry.item.statusLine" class="muted status-line ellipsis" data-testid="status-line">{{
                entry.item.statusLine
              }}</small>
            </span>
            <span class="meta">
              <StatusBadge v-if="itemTypes[entry.item.type].hasStatus" :status="entry.status" />
              <small v-if="entry.level" class="muted">{{ entry.level }}</small>
              <small v-for="extra in myItemsExtras" :key="extra.key" class="muted">
                <template v-if="entry.extras[extra.key]">{{ extra.label }}: {{ entry.extras[extra.key] }}</template>
              </small>
            </span>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.group + .group {
  margin-top: var(--pgpm-space-3);
}

.role {
  margin: 0 0 var(--pgpm-space-1);
  font-size: 0.857rem;
  font-weight: 600;
  color: var(--pgpm-muted);
}

.items {
  list-style: none;
  margin: 0;
  padding: 0;
}

.items li {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-height: 40px;
  border-bottom: 1px solid var(--pgpm-border);
}

.items li:last-child {
  border-bottom: none;
}

.main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.status-line {
  line-height: 1.3;
}

.meta {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  justify-content: flex-end;
}

@media (max-width: 599px) {
  .items li {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .key {
    display: none;
  }

  .meta {
    grid-column: 2;
    justify-content: flex-start;
  }
}
</style>
