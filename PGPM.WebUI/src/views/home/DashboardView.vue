<script setup lang="ts">
import { computed } from 'vue'
import PageHeader from '@/components/PageHeader.vue'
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
const session = useSession()
const now = useNow()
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
    <p class="greeting" data-testid="greeting">{{ hello }}</p>
    <WelcomeBox />
    <InitiativeBox />
    <DashboardTiles />
    <div class="blocks">
      <component :is="block.component" v-for="block in blocks" :key="block.key" :class="`block-${block.width}`" />
    </div>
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
