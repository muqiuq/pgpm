<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import ProgressBar from 'primevue/progressbar'
import ProgressSpinner from 'primevue/progressspinner'
import { computed } from 'vue'
import { aiAdminApi, aiKeys } from '@/api/aiAdmin'
import ErrorState from '@/components/ErrorState.vue'
import { useOnline } from '@/local/lookups'
import EmptyState from '@/components/EmptyState.vue'
import { formatAbsolute } from '@/format'
import { usd } from '@/views/admin/ai/aiFormat'

/**
 * One's own AI usage (docs/25 §4.4, PLM's *Settings → Chat*): today against the day's limit (`Ai:UserDailyUsd`), and the last
 * 31 days, a column per day with its cost. Shown with *AI: Use* (the page decides); refreshed every minute.
 */
const online = useOnline()
const usage = useQuery({ queryKey: aiKeys.usage, queryFn: aiAdminApi.usage, refetchInterval: 60_000 })
const u = computed(() => usage.data.value)
const share = computed(() =>
  u.value?.dayLimit ? Math.min(100, Math.round((u.value.today / u.value.dayLimit) * 100)) : null,
)

/** The last 31 days, oldest first, the missing ones as nothing. */
const days = computed(() => {
  const byDay = new Map((u.value?.days ?? []).map((d) => [d.day, d]))
  const today = new Date()
  return Array.from({ length: 31 }, (_, i) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 30 + i)
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    return { day: key, requests: byDay.get(key)?.requests ?? 0, cost: byDay.get(key)?.cost ?? 0 }
  })
})
const peak = computed(() => Math.max(0.0001, ...days.value.map((d) => d.cost)))
const total = computed(() => days.value.reduce((sum, d) => sum + d.cost, 0))
</script>

<template>
  <section class="panel" aria-labelledby="ai-usage-title" data-testid="ai-usage">
    <div id="ai-usage-title" class="panel-header">
      AI usage <span class="muted normal">the apps' chat and AI inside apps</span>
    </div>
    <div class="panel-body body">
      <ErrorState v-if="usage.isError.value" :error="usage.error.value" what="your AI usage" @retry="usage.refetch()" />
      <EmptyState
        v-else-if="!u && !online"
        icon="pi pi-cloud"
        title="Available online only"
        text="Your AI usage is read from the server."
      />
      <div v-else-if="!u" class="center"><ProgressSpinner style="width: 28px; height: 28px" /></div>
      <template v-else>
        <p class="text">
          Today {{ usd(u.today) }}<template v-if="u.dayLimit !== null"> of {{ usd(u.dayLimit) }}</template
          ><template v-else> (no day limit)</template>. The day's limit starts again at
          {{ formatAbsolute(u.todayEndsAt) }}.
        </p>
        <ProgressBar
          v-if="share !== null"
          :value="share"
          :show-value="true"
          :aria-label="`Today's AI use: ${share} % of the day's limit`"
        />
        <div class="columns" role="img" :aria-label="`The last 31 days: ${usd(total)} together`">
          <div v-for="d in days" :key="d.day" class="day" :title="`${d.day}: ${usd(d.cost)}, ${d.requests} request(s)`">
            <span class="bar" :style="{ height: `${(d.cost / peak) * 100}%` }" />
          </div>
        </div>
        <p class="muted small">The last 31 days: {{ usd(total) }} together.</p>
      </template>
    </div>
  </section>
</template>

<style scoped>
.body {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.text {
  margin: 0;
}

.normal {
  font-weight: 400;
  font-size: 0.857rem;
}

.center {
  display: flex;
  justify-content: center;
}

.columns {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 3.5rem;
}

.day {
  flex: 1;
  height: 100%;
  display: flex;
  align-items: flex-end;
}

.bar {
  display: block;
  width: 100%;
  min-height: 1px;
  background: var(--p-primary-color);
  border-radius: 2px 2px 0 0;
}

.small {
  font-size: 0.857rem;
  margin: 0;
}
</style>
