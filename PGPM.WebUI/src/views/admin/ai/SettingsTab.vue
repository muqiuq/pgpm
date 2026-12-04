<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import Message from 'primevue/message'
import ProgressBar from 'primevue/progressbar'
import ProgressSpinner from 'primevue/progressspinner'
import Tag from 'primevue/tag'
import { computed } from 'vue'
import { aiAdminApi, aiKeys } from '@/api/aiAdmin'
import ErrorState from '@/components/ErrorState.vue'
import { useOnline } from '@/local/lookups'
import EmptyState from '@/components/EmptyState.vue'
import { formatAbsolute } from '@/format'
import { percent, usd } from './aiFormat'

/**
 * *AI → Settings* (docs/25 §4.7, PNMTD's SettingsTab): the AI's configuration as PGPM reads it from .env – the providers
 * (never a key, only whether one is set), data collection, the log's size, the limits per user and per run, the highest
 * confidentiality level a model sees –, the budget of this period, today and the last 30 days, the spending by purpose, model
 * and user, and how well the harness does: the cache's hit rate, edit failures, runs that end clean. Refreshed every 15
 * seconds. Changing any of it is a change to .env; the models are on their own tab.
 */
const online = useOnline()
const status = useQuery({ queryKey: aiKeys.status, queryFn: aiAdminApi.status, refetchInterval: 15_000 })
const s = computed(() => status.data.value)
const budgetPercent = computed(() => (s.value?.budget.share == null ? null : Math.round(s.value.budget.share * 100)))
const clearances: Record<number, string> = { 1: 'Normal', 2: 'Confidential', 3: 'Strictly confidential' }
const keySet = computed(() => s.value?.providers.some((p) => p.keySet) ?? false)
</script>

<template>
  <ErrorState
    v-if="status.isError.value"
    :error="status.error.value"
    what="the AI's settings"
    @retry="status.refetch()"
  />
  <EmptyState
    v-else-if="!s && !online"
    icon="pi pi-cloud"
    title="Available online only"
    text="The AI's settings are read from the server."
  />
  <div v-else-if="!s" class="center"><ProgressSpinner style="width: 32px; height: 32px" /></div>
  <div v-else class="settings">
    <Message v-for="w in s.warnings" :key="w" severity="warn" :closable="false" size="small">{{ w }}</Message>
    <div class="two-columns">
      <section class="panel" aria-labelledby="config-title">
        <div id="config-title" class="panel-header">
          Configuration
          <Tag :value="s.enabled ? 'on' : 'off'" :severity="s.enabled ? 'success' : 'secondary'" />
        </div>
        <div class="panel-body body">
          <dl class="facts">
            <dt>AI</dt>
            <dd>{{ s.enabled ? 'on' : 'off (Ai__Enabled)' }}</dd>
            <dt>Models offered</dt>
            <dd>{{ s.models }}</dd>
            <dt>Data collection</dt>
            <dd>{{ s.dataCollection }}</dd>
            <dt>Request log</dt>
            <dd>the newest {{ s.logEntries.toLocaleString() }}</dd>
            <dt>Per user</dt>
            <dd>
              {{ s.userDailyUsd > 0 ? `${usd(s.userDailyUsd)} a day` : 'no day limit (Ai__UserDailyUsd=0)' }} ·
              {{ s.runsPerHour }} runs an hour · {{ s.runsPerUser }} at once
            </dd>
            <dt>Per run</dt>
            <dd>{{ s.maxRounds }} rounds · at most {{ usd(s.runUsd) }}</dd>
            <dt>Models see</dt>
            <dd>
              fields up to {{ clearances[s.maxClearance] ?? s.maxClearance }} (Ai__MaxClearance); higher ones are named,
              never shown
            </dd>
            <dt>Chats</dt>
            <dd>kept {{ s.chatDays }} days after their last message</dd>
          </dl>
          <h3 class="subtitle">Providers <span class="muted normal">(.env)</span></h3>
          <ul class="providers">
            <li v-for="p in s.providers" :key="p.id">
              <span class="mono">{{ p.id }}</span> · {{ p.label }}
              <Tag v-if="p.isOpenRouter" value="OpenRouter" severity="info" class="tag" />
              <div class="muted small">
                <span class="mono">{{ p.baseUrl }}</span> ·
                {{ p.keySet ? 'key set' : p.isOpenRouter ? 'no key (Ai__ApiKey)' : 'no key' }}
              </div>
            </li>
            <li v-if="!s.providers.length" class="muted">No provider: set Ai__BaseUrl.</li>
          </ul>
          <p v-if="!keySet" class="muted small">No provider has a key: only servers that need none answer.</p>
        </div>
      </section>
      <section class="panel" aria-labelledby="budget-title">
        <div id="budget-title" class="panel-header">Budget</div>
        <div class="panel-body body">
          <template v-if="s.budget.usd > 0">
            <p>
              {{ usd(s.budget.spent) }} of {{ usd(s.budget.usd) }} this {{ s.budget.period }} ({{
                s.budget.periodKey
              }}), until {{ formatAbsolute(s.budget.periodEndsAt) }}.
            </p>
            <ProgressBar
              :value="Math.min(100, budgetPercent ?? 0)"
              :show-value="true"
              :aria-label="`The AI budget: ${Math.min(100, budgetPercent ?? 0)} % used`"
            />
            <p class="muted small">
              Warnings at 80 % and 90 % (in the server's log and here); at 100 % no new run starts until the next
              {{ s.budget.period }}.
            </p>
          </template>
          <p v-else>No limit (Ai__Budget__Usd=0).</p>
          <dl class="facts">
            <dt>Today</dt>
            <dd>{{ usd(s.spending.today) }} · {{ s.spending.requestsToday }} request(s)</dd>
            <dt>Last 30 days</dt>
            <dd>{{ usd(s.spending.last30Days) }} · {{ s.spending.requests30Days }} request(s)</dd>
            <dt>Cache hit rate</dt>
            <dd>
              {{ percent(s.spending.cacheHitRate) }}
              <span class="muted small">of the input read from the cache, 30 days</span>
            </dd>
            <dt>Edit failures</dt>
            <dd>{{ s.spending.editFailures30Days }} <span class="muted small">refused code changes, 30 days</span></dd>
            <dt>Clean runs</dt>
            <dd>
              {{ percent(s.spending.cleanRunShare) }}
              <span class="muted small">ending with a clean check, 30 days</span>
            </dd>
          </dl>
        </div>
      </section>
    </div>
    <div class="three-columns">
      <section class="panel" aria-labelledby="purpose-title">
        <div id="purpose-title" class="panel-header">Spending by purpose, 30 days</div>
        <DataTable :value="s.spending.byPurpose" size="small" data-key="name">
          <template #empty><span class="muted">Nothing yet.</span></template>
          <Column header="Purpose">
            <template #body="{ data }"
              ><span class="mono">{{ data.name }}</span></template
            >
          </Column>
          <Column field="requests" header="Requests" style="width: 6rem" />
          <Column header="Cost" style="width: 7rem">
            <template #body="{ data }">{{ usd(data.cost) }}</template>
          </Column>
        </DataTable>
      </section>
      <section class="panel" aria-labelledby="model-title">
        <div id="model-title" class="panel-header">Spending by model, 30 days</div>
        <DataTable :value="s.spending.byModel" size="small" data-key="name">
          <template #empty><span class="muted">Nothing yet.</span></template>
          <Column header="Model">
            <template #body="{ data }"
              ><span class="mono">{{ data.name }}</span></template
            >
          </Column>
          <Column field="requests" header="Requests" style="width: 6rem" />
          <Column header="Cost" style="width: 7rem">
            <template #body="{ data }">{{ usd(data.cost) }}</template>
          </Column>
        </DataTable>
      </section>
      <section class="panel" aria-labelledby="user-title">
        <div id="user-title" class="panel-header">Spending by user, 30 days</div>
        <DataTable :value="s.spending.byUser" size="small" data-key="name">
          <template #empty><span class="muted">Nothing yet.</span></template>
          <Column field="name" header="User" />
          <Column field="requests" header="Requests" style="width: 6rem" />
          <Column header="Cost" style="width: 7rem">
            <template #body="{ data }">{{ usd(data.cost) }}</template>
          </Column>
        </DataTable>
      </section>
    </div>
  </div>
</template>

<style scoped>
.center {
  display: flex;
  justify-content: center;
  padding: var(--pgpm-space-3);
}

.settings {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
}

.body {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.body p {
  margin: 0;
}

.subtitle {
  font-size: 0.93rem;
  margin: var(--pgpm-space-2) 0 0;
}

.normal {
  font-weight: 400;
}

.providers {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.tag {
  margin-left: var(--pgpm-space-1);
}

.small {
  font-size: 0.857rem;
}

.three-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
  gap: var(--pgpm-space-3);
}
</style>
