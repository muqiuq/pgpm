<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '@/components/PageHeader.vue'
import TabNav from '@/components/TabNav.vue'
import { localDb } from '@/local/db'
import type { AppRow } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { pinnedApps } from '@/views/apps/pinned'
import { useNow } from '@/composables/useNow'
import { useSession } from '@/stores/session'
import { orderedBlocks } from './blocks'
import { greeting } from './dashboard'
import DashboardTiles from './DashboardTiles.vue'
import InitiativeBox from './InitiativeBox.vue'
import WelcomeBox from './WelcomeBox.vue'

/**
 * The *Dashboard* (doc 21 §2, `/dashboard`; formerly the *Dashboard*, doc 15 §2.4): everyone's landing page (decision #1). A
 * greeting and the date, the welcome box an admin sets (*Administration → Settings*), the large box to submit an
 * initiative with *Your initiatives*, the tiles, then the blocks of `blocks.ts` – two side by side from 1200 px on. All of
 * it from the local data, offline too.
 */
const AppEmbed = defineAsyncComponent(() => import('@/views/apps/AppEmbed.vue'))

const session = useSession()
const route = useRoute()
const now = useNow()
// docs/25-apps.md §6.5: the apps one pinned, as tabs after *Overview*.
const pinned = pinnedApps()
const apps = useLive(
  async () => {
    const rows = (await localDb().synced('apps').bulkGet(pinned.value)) as unknown as (AppRow | undefined)[]
    return rows.filter((a): a is AppRow => !!a && !a.deleted)
  },
  [] as AppRow[],
  () => pinned.value.join(','),
)
// No router in the page's own tests: no app tab then.
const appTab = computed(() => {
  const wanted = route?.query.app
  return typeof wanted === 'string' && apps.value.value.some((a) => a.id === wanted) ? wanted : null
})
const tabs = computed(() => [
  { key: 'overview', label: 'Overview', icon: 'pi pi-home', to: { name: 'dashboard' } },
  ...apps.value.value.map((a) => ({
    key: a.id,
    label: a.name,
    icon: `pi pi-${a.icon ?? 'objects-column'}`,
    to: { name: 'dashboard', query: { app: a.id } },
  })),
])
const blocks = computed(() => orderedBlocks())
const hello = computed(() => greeting(new Date(now.value), session.user?.displayName))
const date = computed(() =>
  new Date(now.value).toLocaleDateString(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }),
)
</script>

<template>
  <div class="page dashboard">
    <PageHeader title="Dashboard">
      <template #actions
        ><span class="muted date" data-testid="dashboard-date">{{ date }}</span></template
      >
    </PageHeader>
    <TabNav v-if="apps.value.value.length" :items="tabs" :active="appTab ?? 'overview'" label="Dashboard" />
    <AppEmbed v-if="appTab" :key="appTab" :app-id="appTab" />
    <template v-else>
      <p class="greeting" data-testid="greeting">{{ hello }}</p>
      <WelcomeBox />
      <InitiativeBox />
      <DashboardTiles />
      <div class="blocks">
        <component :is="block.component" v-for="block in blocks" :key="block.key" :class="`block-${block.width}`" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.dashboard {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-4);
}

.greeting {
  margin: calc(-1 * var(--pgpm-space-2)) 0 0;
  font-size: 1.15rem;
  color: var(--pgpm-muted);
}

.blocks {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--pgpm-space-3);
  align-items: start;
}

@media (min-width: 1200px) {
  .blocks {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .blocks > .block-full {
    grid-column: 1 / -1;
  }
}
</style>
