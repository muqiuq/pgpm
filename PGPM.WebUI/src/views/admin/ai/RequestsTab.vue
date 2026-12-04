<script setup lang="ts">
import Button from 'primevue/button'
import Column from 'primevue/column'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { aiAdminApi, aiKeys, type AiOutcome, type AiRequestItem, type AiRequestQuery, type AiRole } from '@/api/aiAdmin'
import ListTable from '@/components/ListTable.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { useServerTable } from '@/composables/useServerTable'
import { useOnline } from '@/local/lookups'
import RequestDrawer from './RequestDrawer.vue'
import { outcomeLabel, outcomeSeverity, outcomes, purposes, roleLabel, tokens, usd } from './aiFormat'

/**
 * *AI → Requests* (docs/25 §4.7, PNMTD's RequestsTab): every request to a model, newest first, refreshed every 5 seconds.
 * Filters: the model's role and the outcome (PNMTD's), the purpose, one user and one run – a click on a user's name, or a
 * run's *Requests* on the Runs tab (`?user=`, `?run=`). A row opens what was sent and answered (`?request=` opens one).
 */
const route = useRoute()
const online = useOnline()
const router = useRouter()
const text = (v: unknown) => (typeof v === 'string' && v ? v : null)
const role = ref<AiRole | null>(text(route.query.role) as AiRole | null)
const outcome = ref<AiOutcome | null>(text(route.query.outcome) as AiOutcome | null)
const purpose = ref<string | null>(text(route.query.purpose))
const userId = computed(() => text(route.query.user))
const runId = computed(() => text(route.query.run))

const roles = [
  { label: 'Main', value: 'main' },
  { label: 'Verification', value: 'verify' },
  { label: 'Guard (Jev)', value: 'guard' },
]
const outcomeOptions = outcomes.map((o) => ({ value: o, label: outcomeLabel(o) }))

const filters = computed(() => ({
  role: role.value ?? undefined,
  outcome: outcome.value ?? undefined,
  purpose: purpose.value ?? undefined,
  userId: userId.value ?? undefined,
  runId: runId.value ?? undefined,
}))
const urlQuery = computed(() => ({
  tab: 'requests',
  role: role.value ?? undefined,
  outcome: outcome.value ?? undefined,
  purpose: purpose.value ?? undefined,
  user: userId.value ?? undefined,
  run: runId.value ?? undefined,
  request: text(route.query.request) ?? undefined,
}))
const active = computed(
  () => [role.value, outcome.value, purpose.value, userId.value, runId.value].filter((v) => v).length,
)

const table = useServerTable<AiRequestItem>({
  key: aiKeys.requests,
  fetch: (q) => aiAdminApi.requests(q as AiRequestQuery),
  filters,
  syncUrl: true,
  urlQuery,
  refetchInterval: 5_000,
})

const userName = ref<string | null>(null)
function onlyUser(r: AiRequestItem) {
  if (!r.userId) return
  userName.value = r.userName
  void router.replace({ query: { ...route.query, user: r.userId, page: undefined } })
}
function clear(key: 'user' | 'run') {
  void router.replace({ query: { ...route.query, [key]: undefined } })
}

const selected = ref<number | null>(Number(text(route.query.request)) || null)
watch(
  () => route.query.request,
  (v) => (selected.value = Number(text(v)) || null),
)
function open(id: number | null) {
  void router.replace({ query: { ...route.query, request: id ? String(id) : undefined } })
}
</script>

<template>
  <div class="requests">
    <div class="filter-row" role="group" aria-label="Filters">
      <Select
        v-model="role"
        :options="roles"
        option-label="label"
        option-value="value"
        placeholder="Every model"
        show-clear
        size="small"
        aria-label="Model"
      />
      <Select
        v-model="outcome"
        :options="outcomeOptions"
        option-label="label"
        option-value="value"
        placeholder="Every outcome"
        show-clear
        size="small"
        aria-label="Outcome"
      />
      <Select
        v-model="purpose"
        :options="purposes"
        option-label="label"
        option-value="value"
        placeholder="Every purpose"
        show-clear
        size="small"
        aria-label="Purpose"
      />
      <Button
        v-if="userId"
        :label="userName ? `User: ${userName}` : 'One user'"
        icon="pi pi-times"
        icon-pos="right"
        size="small"
        severity="secondary"
        outlined
        @click="clear('user')"
      />
      <Button
        v-if="runId"
        label="One run"
        icon="pi pi-times"
        icon-pos="right"
        size="small"
        severity="secondary"
        outlined
        @click="clear('run')"
      />
      <span v-if="active" class="muted small">{{ active }} filter{{ active === 1 ? '' : 's' }}</span>
    </div>
    <Message v-if="!online" severity="secondary" :closable="false" data-testid="offline-hint">
      Available online only: the request log is read from the server.
    </Message>
    <ListTable
      :table="table"
      what="AI requests"
      selectable
      fixed
      empty-text="No AI request yet."
      @select="(r) => open(Number(r.id))"
    >
      <Column header="When" style="width: 8rem">
        <template #body="{ data }"><RelativeTime :value="data.at" /></template>
      </Column>
      <Column header="Purpose" style="width: 8rem">
        <template #body="{ data }"
          ><span class="mono ellipsis">{{ data.purpose }}</span></template
        >
      </Column>
      <Column header="User" style="width: 10rem">
        <template #body="{ data }">
          <button
            v-if="data.userId"
            type="button"
            class="link-button ellipsis"
            :title="`Only ${data.userName ?? 'this user'}'s requests`"
            @click.stop="onlyUser(data)"
          >
            {{ data.userName ?? 'a deleted user' }}
          </button>
          <span v-else class="muted">–</span>
        </template>
      </Column>
      <Column header="Model">
        <template #body="{ data }"
          ><span class="ellipsis"
            >{{ roleLabel(data.role) }} · <span class="mono">{{ data.modelServed ?? data.modelAsked }}</span></span
          ></template
        >
      </Column>
      <Column header="Outcome" style="width: 9rem">
        <template #body="{ data }"
          ><Tag :value="outcomeLabel(data.outcome)" :severity="outcomeSeverity(data.outcome)"
        /></template>
      </Column>
      <Column header="Time" style="width: 6rem">
        <template #body="{ data }">{{ data.durationMs }} ms</template>
      </Column>
      <Column header="Tokens" style="width: 9rem">
        <template #body="{ data }"
          ><span class="mono" :title="`${data.cachedTokens ?? 0} read from the cache`"
            >{{ tokens(data.promptTokens) }} / {{ tokens(data.completionTokens) }}</span
          ></template
        >
      </Column>
      <Column header="Cost" style="width: 7rem">
        <template #body="{ data }"
          ><span class="mono">{{ usd(data.cost) }}</span></template
        >
      </Column>
      <template #mobile="{ item }">
        <div class="line">
          <Tag :value="outcomeLabel(item.outcome)" :severity="outcomeSeverity(item.outcome)" />
          <span class="mono">{{ item.purpose }}</span>
          <RelativeTime :value="item.at" class="muted right" />
        </div>
        <div class="muted small">
          {{ item.userName ?? '' }} · {{ roleLabel(item.role) }} · {{ item.modelServed ?? item.modelAsked }} ·
          {{ usd(item.cost) }}
        </div>
      </template>
    </ListTable>
    <RequestDrawer :id="selected" @close="open(null)" @open="open" />
  </div>
</template>

<style scoped>
.requests {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
}

.filter-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2);
}

.line {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.right {
  margin-left: auto;
}

.small {
  font-size: 0.857rem;
}

.ellipsis {
  display: block;
}

.link-button {
  background: none;
  border: 0;
  padding: 0;
  color: var(--p-primary-color);
  cursor: pointer;
  font: inherit;
  text-align: left;
  max-width: 100%;
}

.link-button:hover {
  text-decoration: underline;
}
</style>
