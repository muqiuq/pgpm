<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import PageHeader from '@/components/PageHeader.vue'
import TabNav from '@/components/TabNav.vue'
import ModelsTab from './ModelsTab.vue'
import RequestsTab from './RequestsTab.vue'
import RunsTab from './RunsTab.vue'
import SettingsTab from './SettingsTab.vue'

/**
 * *Administration → AI* (docs/25 §4.7, PNMTD's Admin → AI), with *AI: View*: every request to a model, live; the runs of the
 * apps' chat (in place of PNMTD's work queue, decision D4); the settings, the budget and the spending; the models. Editing
 * the models and stopping another user's run need *AI: Manage*. The tab is in the query (`?tab=runs`), so a tab can be linked.
 */
const route = useRoute()
const keys = ['requests', 'runs', 'settings', 'models'] as const
type Tab = (typeof keys)[number]
const tab = computed<Tab>(() => {
  const t = route.query.tab
  return typeof t === 'string' && (keys as readonly string[]).includes(t) ? (t as Tab) : 'requests'
})
const labels: Record<Tab, { label: string; icon: string }> = {
  requests: { label: 'Requests', icon: 'pi pi-list' },
  runs: { label: 'Runs', icon: 'pi pi-play' },
  settings: { label: 'Settings', icon: 'pi pi-cog' },
  models: { label: 'Models', icon: 'pi pi-microchip-ai' },
}
const tabs = keys.map((key) => ({ key, ...labels[key], to: { name: 'admin-ai', query: { tab: key } } }))
</script>

<template>
  <div class="page">
    <PageHeader title="AI" :crumbs="[{ label: 'Administration' }]" />
    <TabNav :items="tabs" :active="tab" label="AI" />
    <RequestsTab v-if="tab === 'requests'" />
    <RunsTab v-else-if="tab === 'runs'" />
    <SettingsTab v-else-if="tab === 'settings'" />
    <ModelsTab v-else />
  </div>
</template>
