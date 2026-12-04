<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import ProgressSpinner from 'primevue/progressspinner'
import Tag from 'primevue/tag'
import { computed } from 'vue'
import { aiAdminApi, aiKeys, type AiRunItem } from '@/api/aiAdmin'
import ErrorState from '@/components/ErrorState.vue'
import { useOnline } from '@/local/lookups'
import EmptyState from '@/components/EmptyState.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { useActions } from '@/composables/useActions'
import { useNow } from '@/composables/useNow'
import { useSession } from '@/stores/session'
import { canStop, checkedSeverity, duration, stateLabel, stateSeverity, tokens, usd } from './aiFormat'

/**
 * *AI → Runs* (docs/25 §4.7, in place of PNMTD's Queue, decision D4): the runs of the apps' chat kept in memory – open ones and
 * those of the last minutes –, newest first, refreshed every 5 seconds. Per run: who, which app, the model and its thinking
 * level (and whether the ladder raised it), the state, rounds, tokens, cache reads, cost, the last version's checks, when and
 * how long, the error; its requests in the Requests tab. *Stop* for an open run with *AI: Manage* (audited).
 */
const session = useSession()
const manages = computed(() => session.can('Ai', 'Manage'))
const online = useOnline()
const runs = useQuery({ queryKey: aiKeys.runs, queryFn: aiAdminApi.runs, refetchInterval: 5_000 })
const now = useNow()
const { done, ask, busy } = useActions()

async function stop(run: AiRunItem) {
  if (
    !(await ask(
      'Stop the run?',
      `${run.userName ?? 'The user'}'s run on ${run.appName ?? 'an app'} ends now; what it changed stays.`,
      'Stop',
    ))
  )
    return
  await done(() => aiAdminApi.stopRun(run.id), {
    success: 'Run stopped',
    failure: 'Not stopped',
    invalidate: [aiKeys.runs],
  })
}
</script>

<template>
  <ErrorState v-if="runs.isError.value" :error="runs.error.value" what="the runs" @retry="runs.refetch()" />
  <EmptyState
    v-else-if="!runs.data.value && !online"
    icon="pi pi-cloud"
    title="Available online only"
    text="The runs are read from the server."
  />
  <div v-else-if="!runs.data.value" class="center"><ProgressSpinner style="width: 32px; height: 32px" /></div>
  <section v-else class="panel" aria-labelledby="runs-title">
    <header id="runs-title" class="panel-header">
      Runs <span class="muted normal">open, and those of the last minutes · kept in memory, gone after a restart</span>
    </header>
    <DataTable :value="runs.data.value" size="small" data-key="id" scrollable>
      <template #empty><p class="muted empty">No run right now.</p></template>
      <Column header="Started" style="width: 8rem">
        <template #body="{ data }"><RelativeTime :value="data.startedAt ?? data.createdAt" /></template>
      </Column>
      <Column header="User">
        <template #body="{ data }"
          ><RouterLink :to="{ name: 'admin-ai', query: { tab: 'requests', user: data.userId } }">{{
            data.userName ?? 'a deleted user'
          }}</RouterLink></template
        >
      </Column>
      <Column header="App">
        <template #body="{ data }"
          ><RouterLink :to="{ name: 'app', params: { id: data.appId } }">{{
            data.appName ?? 'an app'
          }}</RouterLink></template
        >
      </Column>
      <Column header="Model">
        <template #body="{ data }">
          <span class="mono">{{ data.model }}</span>
          <span v-if="data.effort" class="muted"> · {{ data.effort }}</span>
          <Tag v-if="data.escalated" value="escalated" severity="warn" class="tag" />
        </template>
      </Column>
      <Column header="State" style="width: 11rem">
        <template #body="{ data }"
          ><Tag :value="stateLabel(data.state)" :severity="stateSeverity(data.state)"
        /></template>
      </Column>
      <Column header="Rounds" style="width: 5rem">
        <template #body="{ data }">{{ data.rounds }}</template>
      </Column>
      <Column header="Tokens" style="width: 9rem">
        <template #body="{ data }"
          ><span class="mono" :title="`${data.cacheRead} read from the cache`"
            >{{ tokens(data.tokensIn) }} / {{ tokens(data.tokensOut) }}</span
          ></template
        >
      </Column>
      <Column header="Cache" style="width: 6rem">
        <template #body="{ data }"
          ><span class="mono">{{ tokens(data.cacheRead) }}</span></template
        >
      </Column>
      <Column header="Cost" style="width: 7rem">
        <template #body="{ data }"
          ><span class="mono">{{ usd(data.cost) }}</span></template
        >
      </Column>
      <Column header="Checked" style="width: 7rem">
        <template #body="{ data }"
          ><Tag v-if="data.checked" :value="data.checked" :severity="checkedSeverity(data.checked)" /><span
            v-else
            class="muted"
            >–</span
          ></template
        >
      </Column>
      <Column header="Duration" style="width: 7rem">
        <template #body="{ data }">{{ duration(data.startedAt, data.finishedAt, now) }}</template>
      </Column>
      <Column header="Error">
        <template #body="{ data }"
          ><span v-if="data.error" class="error ellipsis" :title="data.error">{{ data.error }}</span></template
        >
      </Column>
      <Column header="" style="width: 9rem">
        <template #body="{ data }">
          <div class="actions">
            <RouterLink :to="{ name: 'admin-ai', query: { tab: 'requests', run: data.id } }" class="small"
              >Requests</RouterLink
            >
            <Button
              v-if="canStop(data, manages)"
              label="Stop"
              icon="pi pi-stop"
              size="small"
              severity="danger"
              text
              :loading="busy"
              :data-testid="`stop-${data.id}`"
              @click="stop(data)"
            />
          </div>
        </template>
      </Column>
    </DataTable>
  </section>
</template>

<style scoped>
.center {
  display: flex;
  justify-content: center;
  padding: var(--pgpm-space-3);
}

.normal {
  font-weight: 400;
  font-size: 0.857rem;
}

.empty {
  margin: 0;
  padding: var(--pgpm-space-3);
}

.tag {
  margin-left: var(--pgpm-space-1);
}

.actions {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.small {
  font-size: 0.857rem;
}

.error {
  color: var(--pgpm-fail);
}

.ellipsis {
  display: block;
  max-width: 16rem;
}
</style>
