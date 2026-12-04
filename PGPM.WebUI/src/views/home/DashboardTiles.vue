<script setup lang="ts">
import { computed } from 'vue'
import { localDb } from '@/local/db'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { dashboardTiles } from './dashboard'
import { newCount, seenAt, useRecentChanges, useRecentChangesAllowed } from './recentChanges'

/**
 * The Dashboard's tiles (doc 21 §2.6): a count per entry of `dashboardTiles` that leads to its block – a tile shows only
 * when its count isn't 0 (its block shows then too); overdue ones are said, in red. From the local data, live. Doc 31's
 * *New changes* counts Recent changes' lines since the newest one seen here, from the block's own answer.
 */
const session = useSession()

const counts = useLive(
  async () => {
    const me = { userId: session.user?.id ?? null, personId: session.personId }
    const db = localDb()
    return Promise.all(
      dashboardTiles.map(async (t) => ({
        tile: t,
        count: await t.count(db, me),
        alert: (await t.alert?.(db, me)) ?? 0,
      })),
    )
  },
  [] as { tile: (typeof dashboardTiles)[number]; count: number; alert: number }[],
  () => `${session.user?.id ?? ''}:${session.personId ?? ''}`,
)
const shown = computed(() => counts.value.value.filter((c) => c.count > 0))

const allowed = useRecentChangesAllowed()
const recent = useRecentChanges()
const fresh = computed(() => (allowed() ? newCount(recent.data.value?.items ?? [], seenAt.value) : 0))

function open(block: string) {
  const target = document.querySelector<HTMLElement>(`[data-testid="${block}"]`)
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  target?.querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true })
}
</script>

<template>
  <ul v-if="shown.length || fresh" class="tiles" aria-label="At a glance" data-testid="dashboard-tiles">
    <li v-for="c in shown" :key="c.tile.key">
      <button
        type="button"
        class="tile"
        :class="{ alert: c.alert > 0 }"
        :data-testid="`tile-${c.tile.key}`"
        @click="open(c.tile.block)"
      >
        <span class="count">{{ c.count }}</span>
        <span class="label"><i :class="c.tile.icon" aria-hidden="true" /> {{ c.tile.label }}</span>
        <span v-if="c.alert" class="overdue">{{ c.alert }} overdue</span>
      </button>
    </li>
    <li v-if="fresh">
      <button type="button" class="tile" data-testid="tile-recent-changes" @click="open('recent-changes')">
        <span class="count">{{ fresh }}</span>
        <span class="label"><i class="pi pi-history" aria-hidden="true" /> New changes</span>
      </button>
    </li>
  </ul>
</template>

<style scoped>
.tiles {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
  gap: var(--pgpm-space-3);
}

.tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--pgpm-space-1);
  width: 100%;
  height: 100%;
  padding: var(--pgpm-space-3) var(--pgpm-space-4);
  background: var(--pgpm-panel);
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-md);
  color: var(--pgpm-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.tile:hover,
.tile:focus-visible {
  border-color: var(--p-primary-color);
}

.tile.alert {
  border-color: var(--pgpm-fail);
}

.count {
  font-size: 1.6rem;
  font-weight: 600;
  line-height: 1.1;
}

.label {
  color: var(--pgpm-muted);
  font-size: 0.9286rem;
}

.overdue {
  color: var(--pgpm-fail);
  font-size: 0.857rem;
  font-weight: 600;
}

@media (max-width: 599px) {
  .tiles {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
