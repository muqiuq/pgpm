<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import Drawer from 'primevue/drawer'
import Message from 'primevue/message'
import ProgressSpinner from 'primevue/progressspinner'
import Tag from 'primevue/tag'
import { computed } from 'vue'
import { aiAdminApi, aiKeys } from '@/api/aiAdmin'
import ErrorState from '@/components/ErrorState.vue'
import { useOnline } from '@/local/lookups'
import EmptyState from '@/components/EmptyState.vue'
import { formatAbsolute } from '@/format'
import { outcomeLabel, outcomeSeverity, pretty, roleLabel, usd } from './aiFormat'

/**
 * One AI request (PNMTD's drawer, docs/25 §4.7): when, who, which purpose and prompt version, the model asked and the one
 * that answered, the outcome, time, tokens (in, out, reasoning, cached, written to the cache) and cost, the run with its other
 * requests and the app it was about – then **Sent** and **Answered**. Another user's request with a higher clearance than the
 * viewer's comes without its bodies (withheld, doc 14).
 */
const props = defineProps<{ id: number | null }>()
const emit = defineEmits<{ close: []; open: [id: number] }>()

const visible = computed({ get: () => props.id !== null, set: (v) => !v && emit('close') })
const online = useOnline()
const detail = useQuery({
  queryKey: computed(() => aiKeys.request(props.id ?? 0)),
  queryFn: () => aiAdminApi.request(props.id!),
  enabled: computed(() => props.id !== null),
})
const d = computed(() => detail.data.value)
</script>

<template>
  <Drawer v-model:visible="visible" position="right" header="AI request" :style="{ width: 'min(52rem, 100vw)' }">
    <ErrorState v-if="detail.isError.value" :error="detail.error.value" what="the request" @retry="detail.refetch()" />
    <EmptyState
      v-else-if="!d && !online"
      icon="pi pi-cloud"
      title="Available online only"
      text="The request is read from the server."
    />
    <div v-else-if="!d" class="center"><ProgressSpinner style="width: 32px; height: 32px" /></div>
    <template v-else>
      <dl class="facts">
        <dt>When</dt>
        <dd>{{ formatAbsolute(d.item.at) }}</dd>
        <dt>Who</dt>
        <dd>{{ d.item.userName ?? (d.item.userId ? 'a deleted user' : 'the server') }}</dd>
        <dt>Purpose</dt>
        <dd class="mono">{{ d.item.purpose }} ({{ d.promptVersion ?? '–' }})</dd>
        <dt>Model</dt>
        <dd>
          {{ roleLabel(d.item.role) }} · asked <span class="mono">{{ d.item.modelAsked }}</span><template
            v-if="d.item.modelServed"
          >
            · answered <span class="mono">{{ d.item.modelServed }}</span></template
          ><template v-if="d.item.provider"> via {{ d.item.provider }}</template>
        </dd>
        <dt>Outcome</dt>
        <dd>
          <Tag :value="outcomeLabel(d.item.outcome)" :severity="outcomeSeverity(d.item.outcome)" />
          <span v-if="d.item.httpStatus"> HTTP {{ d.item.httpStatus }}</span>
          <span v-if="d.item.error" class="error"> {{ d.item.error }}</span>
        </dd>
        <dt>Time and cost</dt>
        <dd>
          {{ d.item.durationMs }} ms · {{ d.item.promptTokens ?? '–' }} in, {{ d.item.completionTokens ?? '–' }} out,
          {{ d.reasoningTokens ?? 0 }} reasoning, {{ d.item.cachedTokens ?? 0 }} read from the cache,
          {{ d.item.cacheWriteTokens ?? 0 }} written to it · {{ usd(d.item.cost) }}
        </dd>
        <template v-if="d.item.subjectType === 'app' && d.item.subjectId">
          <dt>App</dt>
          <dd>
            <RouterLink :to="{ name: 'app', params: { id: d.item.subjectId } }">Open the app</RouterLink>
          </dd>
        </template>
        <template v-if="d.item.runId">
          <dt>Run</dt>
          <dd class="small">
            <RouterLink :to="{ name: 'admin-ai', query: { tab: 'requests', run: d.item.runId } }" class="mono">{{
              d.item.runId
            }}</RouterLink>
            · round {{ d.item.attempt }}
            <template v-if="d.sameRun.length"> · {{ d.sameRun.length }} other request(s):</template>
            <ul v-if="d.sameRun.length" class="same">
              <li v-for="r in d.sameRun" :key="r.id">
                <button type="button" class="link-button" @click="emit('open', r.id)">
                  {{ formatAbsolute(r.at) }} · {{ r.purpose }} · {{ outcomeLabel(r.outcome) }} · {{ usd(r.cost) }}
                </button>
              </li>
            </ul>
          </dd>
        </template>
        <template v-else-if="d.item.workId">
          <dt>Work</dt>
          <dd class="mono small">
            {{ d.item.workId }} · attempt {{ d.item.attempt }}
            <template v-if="d.sameRun.length"> · {{ d.sameRun.length }} other request(s)</template>
          </dd>
        </template>
      </dl>
      <Message v-if="d.withheld" severity="secondary" :closable="false" class="withheld" data-testid="ai-withheld">
        The request was made with a higher clearance than yours: what was sent and answered is not shown.
      </Message>
      <template v-else>
        <p v-if="d.truncated" class="muted small">A body was longer than 1 MiB and is cut.</p>
        <h3 class="title">Sent</h3>
        <pre class="body mono">{{ pretty(d.request) }}</pre>
        <h3 class="title">Answered</h3>
        <pre class="body mono">{{ pretty(d.response) || '(no answer)' }}</pre>
      </template>
    </template>
  </Drawer>
</template>

<style scoped>
.center {
  display: flex;
  justify-content: center;
  padding: var(--pgpm-space-3);
}

.small {
  font-size: 0.857rem;
}

.title {
  font-size: 0.93rem;
  margin: var(--pgpm-space-3) 0 var(--pgpm-space-1);
}

.body {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: var(--pgpm-bg);
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-md);
  padding: var(--pgpm-space-2);
  margin: 0;
  max-height: 40vh;
  overflow: auto;
  font-size: 0.8rem;
}

.error {
  color: var(--pgpm-fail);
}

.withheld {
  margin-top: var(--pgpm-space-3);
}

.same {
  margin: var(--pgpm-space-1) 0 0;
  padding-left: var(--pgpm-space-4);
}

.link-button {
  background: none;
  border: 0;
  padding: 0;
  color: var(--p-primary-color);
  cursor: pointer;
  font: inherit;
  text-align: left;
}

.link-button:hover {
  text-decoration: underline;
}
</style>
