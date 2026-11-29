<script setup lang="ts">
import { computed } from 'vue'
import PageHeader from '@/components/PageHeader.vue'
import SubmitInitiativeButton from '@/views/initiatives/SubmitInitiativeButton.vue'
import { orderedBlocks } from './blocks'

/**
 * *My work* (doc 15 §2.4, `/my-work`): what is the user's and what is asked of them, from the local data – offline too.
 * Everyone's (the sidebar's first entry), and the landing page of users without any *create* right (decision #5,
 * router/guard.ts `homeRoute`). The page only lays out the blocks (blocks.ts): *My items* and the recent reports (P7)
 * now, the requests (P8) later. At its top *Submit an initiative* (doc 20 §6.3), for those who may.
 */
const blocks = computed(() => orderedBlocks())
</script>

<template>
  <div class="page">
    <PageHeader title="My work">
      <template #actions><SubmitInitiativeButton data-testid="submit-initiative-my-work" /></template>
    </PageHeader>
    <div class="blocks">
      <component :is="block.component" v-for="block in blocks" :key="block.key" />
    </div>
  </div>
</template>

<style scoped>
.blocks {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
}
</style>
