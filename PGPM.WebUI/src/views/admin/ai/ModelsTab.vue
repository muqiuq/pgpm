<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import Message from 'primevue/message'
import ProgressSpinner from 'primevue/progressspinner'
import Tag from 'primevue/tag'
import { computed, ref } from 'vue'
import { aiAdminApi, aiKeys, type AiModelInput, type AiModelItem, type AiModelTestResult } from '@/api/aiAdmin'
import ErrorState from '@/components/ErrorState.vue'
import { useOnline } from '@/local/lookups'
import EmptyState from '@/components/EmptyState.vue'
import { useActions } from '@/composables/useActions'
import { useSession } from '@/stores/session'
import ModelDialog from './ModelDialog.vue'
import { outcomeLabel, outcomeSeverity, usd } from './aiFormat'
import { useLabel } from './modelForm'

/**
 * *AI → Models* (docs/25 §4.1, §4.7; Cookie's *Models*): the models administrators offer, in their order – which provider of
 * .env serves each under which name, its thinking levels (the default first), the transport and the edit format, the uses it
 * is for (★ the default), on or off. *Add*, *Edit* and *Delete* with *AI: Manage*; *Test* sends one short question with one
 * tool over the model's own transport and says whether it answered, called the tool and showed its thinking – with a link to
 * the request it made.
 */
const session = useSession()
const manages = computed(() => session.can('Ai', 'Manage'))
const online = useOnline()
const models = useQuery({ queryKey: aiKeys.models, queryFn: aiAdminApi.models })
const options = useQuery({ queryKey: aiKeys.modelOptions, queryFn: aiAdminApi.modelOptions })
const { run, done, ask, busy } = useActions()

const editing = ref<AiModelItem | null>(null)
const dialog = ref(false)
const saveError = ref<unknown>(null)
const saving = ref(false)
function add() {
  editing.value = null
  saveError.value = null
  dialog.value = true
}
function edit(m: AiModelItem) {
  editing.value = m
  saveError.value = null
  dialog.value = true
}
async function save(input: AiModelInput) {
  saving.value = true
  saveError.value = null
  try {
    const id = editing.value?.id
    await (id ? aiAdminApi.updateModel(id, input) : aiAdminApi.createModel(input))
    dialog.value = false
    await models.refetch()
  } catch (e) {
    saveError.value = e
  } finally {
    saving.value = false
  }
}
async function remove(m: AiModelItem) {
  if (!(await ask(`Delete ${m.label}?`, 'Chats that used it go on with another model. Its requests stay in the log.')))
    return
  await done(() => aiAdminApi.deleteModel(m.id), {
    success: 'Model deleted',
    failure: 'Not deleted',
    invalidate: [aiKeys.models],
  })
}

const tested = ref<{ model: AiModelItem; result: AiModelTestResult } | null>(null)
const testing = ref<string | null>(null)
async function test(m: AiModelItem) {
  testing.value = m.id
  try {
    const result = await run(() => aiAdminApi.testModel(m.id), { failure: 'Not tested' })
    if (result) tested.value = { model: m, result }
  } finally {
    testing.value = null
  }
}
const nameOf = (id: string | null) => models.data.value?.find((m) => m.id === id)?.label
</script>

<template>
  <ErrorState v-if="models.isError.value" :error="models.error.value" what="the models" @retry="models.refetch()" />
  <EmptyState
    v-else-if="!models.data.value && !online"
    icon="pi pi-cloud"
    title="Available online only"
    text="The models are read from the server."
  />
  <div v-else-if="!models.data.value" class="center"><ProgressSpinner style="width: 32px; height: 32px" /></div>
  <div v-else class="models">
    <div v-if="tested" class="panel test" data-testid="ai-test-result">
      <div class="panel-header">
        Test of {{ tested.model.label }}
        <Tag :value="tested.result.ok ? 'works' : 'needs a look'" :severity="tested.result.ok ? 'success' : 'warn'" />
        <Button
          icon="pi pi-times"
          text
          rounded
          size="small"
          aria-label="Close the test"
          class="close"
          @click="tested = null"
        />
      </div>
      <dl class="panel-body facts">
        <dt>Outcome</dt>
        <dd>
          <Tag :value="outcomeLabel(tested.result.outcome)" :severity="outcomeSeverity(tested.result.outcome)" />
          {{ tested.result.detail }}
        </dd>
        <dt>Tool call</dt>
        <dd>{{ tested.result.toolCall ? '✓ called the tool' : '✗ no tool call' }}</dd>
        <dt>Thinking</dt>
        <dd>{{ tested.result.reasoning ? '✓ showed its thinking' : '– none shown' }}</dd>
        <dt>Time and cost</dt>
        <dd>{{ tested.result.durationMs }} ms · {{ usd(tested.result.cost) }}</dd>
        <dt>Answered</dt>
        <dd class="mono">{{ tested.result.modelServed ?? '–' }}</dd>
        <template v-if="tested.result.requestId">
          <dt>Request</dt>
          <dd>
            <RouterLink :to="{ name: 'admin-ai', query: { tab: 'requests', request: String(tested.result.requestId) } }"
              >Open what was sent and answered</RouterLink
            >
          </dd>
        </template>
      </dl>
    </div>

    <section class="panel" aria-labelledby="models-title">
      <header id="models-title" class="panel-header">
        Models
        <span class="muted normal">the providers and their keys are in .env (Settings)</span>
        <Button v-if="manages" label="Add model" icon="pi pi-plus" size="small" class="add" @click="add" />
      </header>
      <Message v-if="!models.data.value.length" severity="info" :closable="false" class="empty">
        No model yet: the apps' chat needs one. Add a model, then test it.
      </Message>
      <DataTable v-else :value="models.data.value" size="small" data-key="id" scrollable>
        <Column header="Model">
          <template #body="{ data }">
            <div class="strong">{{ data.label }}</div>
            <div class="muted small">
              <span class="mono">{{ data.providerId }}</span> · <span class="mono">{{ data.model }}</span>
            </div>
            <Tag v-if="!data.enabled" value="off" severity="secondary" class="tag" />
            <Tag v-if="!data.providerFound" value="provider missing" severity="danger" class="tag" />
          </template>
        </Column>
        <Column header="Family" style="width: 7rem">
          <template #body="{ data }">{{ data.family }}</template>
        </Column>
        <Column header="Thinking" style="width: 11rem">
          <template #body="{ data }">
            <span v-if="!data.efforts.length" class="muted">none</span>
            <span v-for="e in data.efforts" :key="e" :class="{ strong: e === data.defaultEffort }" class="effort">{{
              e
            }}</span>
          </template>
        </Column>
        <Column header="Transport" style="width: 10rem">
          <template #body="{ data }">
            {{ data.api === 'responses' ? 'Responses' : 'Chat' }}
            <div class="muted small">{{ data.editFormat === 'patch' ? 'apply_patch' : 'edit_code' }}</div>
          </template>
        </Column>
        <Column header="Features" style="width: 10rem">
          <template #body="{ data }">
            <span class="muted small">
              {{
                [
                  data.stream ? 'stream' : null,
                  data.tools ? 'tools' : null,
                  data.vision ? 'images' : null,
                  data.cacheControl ? 'cache' : null,
                  data.zdr ? 'ZDR' : null,
                ]
                  .filter((f) => f)
                  .join(' · ') || '–'
              }}
            </span>
            <div class="muted small">{{ data.maxTokens.toLocaleString() }} tokens</div>
          </template>
        </Column>
        <Column header="Used for">
          <template #body="{ data }">
            <div v-for="u in data.uses" :key="u" class="small">
              {{ data.defaultFor.includes(u) ? '★ ' : '' }}{{ useLabel(u) }}
            </div>
            <div v-if="data.strongerModelId" class="muted small">
              stronger: {{ nameOf(data.strongerModelId) ?? '–' }}
            </div>
          </template>
        </Column>
        <Column header="" style="width: 14rem">
          <template #body="{ data }">
            <div class="actions">
              <Button
                v-if="manages"
                label="Test"
                icon="pi pi-bolt"
                size="small"
                severity="secondary"
                text
                :loading="testing === data.id"
                :disabled="busy && testing !== data.id"
                @click="test(data)"
              />
              <Button
                v-if="manages"
                icon="pi pi-pencil"
                size="small"
                text
                rounded
                :aria-label="`Edit ${data.label}`"
                @click="edit(data)"
              />
              <Button
                v-if="manages"
                icon="pi pi-trash"
                size="small"
                severity="danger"
                text
                rounded
                :aria-label="`Delete ${data.label}`"
                @click="remove(data)"
              />
            </div>
          </template>
        </Column>
      </DataTable>
    </section>
    <ModelDialog
      v-model:visible="dialog"
      :model="editing"
      :options="options.data.value ?? null"
      :models="models.data.value"
      :saving="saving"
      :error="saveError"
      @save="save"
    />
  </div>
</template>

<style scoped>
.center {
  display: flex;
  justify-content: center;
  padding: var(--pgpm-space-3);
}

.models {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
}

.normal {
  font-weight: 400;
  font-size: 0.857rem;
}

.add,
.close {
  margin-left: auto;
}

.empty {
  margin: var(--pgpm-space-3);
}

.strong {
  font-weight: 600;
}

.small {
  font-size: 0.857rem;
}

.tag {
  margin: var(--pgpm-space-1) var(--pgpm-space-1) 0 0;
}

.effort + .effort::before {
  content: ' · ';
  font-weight: 400;
  color: var(--pgpm-muted);
}

.actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--pgpm-space-1);
}
</style>
