<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import { computed, ref, watch } from 'vue'
import { useActions } from '@/composables/useActions'
import { localDb } from '@/local/db'
import type { ShareSpec } from '@/api/sync'
import type { Proposal } from '../sandbox/app'
import {
  applyProposals,
  prepareProposals,
  type ApplyResult,
  type PreparedProposal,
  type ProposalGroup,
} from './proposals'

/**
 * What a press proposed (docs/25-apps.md §8.3; PLM's proposals panel): grouped – *New*, *Changed*, *Linked*, *Deleted and
 * unlinked* –, field by field, each with *line N*; removals red and unticked; refused ones struck through with the reason.
 * *Apply N changes* asks first, then saves the ticked ones through the outbox (offline too), each with the app's name;
 * *Dismiss* drops them. The summary says what was applied and what was refused, and why.
 */
const props = defineProps<{
  proposals: readonly Proposal[]
  app: { id: string; version: number; name: string }
  /** The new items' sharing: the user's default, as a create dialog would preselect it. */
  shares: readonly ShareSpec[]
  /** Offer *Fix with AI* for refused proposals (the user may edit the app and has *AI: Use*). */
  canFix?: boolean
}>()
const emit = defineEmits<{
  dismiss: []
  line: [line: number]
  applied: [result: ApplyResult]
  fix: [text: string]
}>()

const { ask, notify } = useActions()
const prepared = ref<PreparedProposal[]>([])
const applying = ref(false)
const summary = ref<ApplyResult | null>(null)

watch(
  () => props.proposals,
  async (list) => {
    summary.value = null
    prepared.value = list.length ? await prepareProposals(localDb(), list) : []
  },
  { immediate: true },
)

const groups: { key: ProposalGroup; title: string }[] = [
  { key: 'new', title: 'New' },
  { key: 'changed', title: 'Changed' },
  { key: 'linked', title: 'Linked' },
  { key: 'removed', title: 'Deleted and unlinked' },
]
const ticked = computed(() => prepared.value.filter((p) => p.ticked && !p.refusal))

/** What was refused – before applying (PGPM's checks) or while applying – as words for the chat. */
const refusals = computed(() =>
  summary.value
    ? summary.value.refused
    : prepared.value.filter((p) => p.refusal).map((p) => ({ label: p.label, reason: p.refusal!, line: p.line })),
)
function fixWithAi() {
  const lines = refusals.value.slice(0, 20).map((r) => `- ${r.label}: ${r.reason}${r.line ? ` (line ${r.line})` : ''}`)
  emit(
    'fix',
    `PGPM refuses ${refusals.value.length} of the app's proposed changes:\n${lines.join('\n')}\nPlease fix the app.`,
  )
}
const removals = computed(() => ticked.value.filter((p) => p.group === 'removed').length)

async function apply() {
  const n = ticked.value.length
  const sure = await ask(
    `Apply ${n} change${n === 1 ? '' : 's'}?`,
    'Each is saved now, unless its object changed since the run. What a change replaces is in the History.' +
      (removals.value ? ' What is deleted goes to the Trash.' : ''),
    'Apply',
  )
  if (!sure) return
  applying.value = true
  try {
    summary.value = await applyProposals(localDb(), prepared.value, props.app, props.shares)
    emit('applied', summary.value)
  } catch (e) {
    notify.error(e, 'Not applied')
  } finally {
    applying.value = false
  }
}
</script>

<template>
  <section v-if="prepared.length || summary" class="panel proposals" aria-labelledby="proposals-title">
    <template v-if="!summary">
      <h3 id="proposals-title">Proposed changes ({{ prepared.length }})</h3>
      <p class="muted">Nothing is saved until it is applied. What takes something away is ticked only by hand.</p>
      <template v-for="group in groups" :key="group.key">
        <div v-if="prepared.some((p) => p.group === group.key)" class="group">
          <h4 :class="{ danger: group.key === 'removed' }">{{ group.title }}</h4>
          <ul>
            <li
              v-for="p in prepared.filter((x) => x.group === group.key)"
              :key="p.index"
              :class="{ refused: !!p.refusal, removal: group.key === 'removed' }"
            >
              <Checkbox
                v-model="p.ticked"
                binary
                :disabled="!!p.refusal || applying"
                :input-id="`proposal-${p.index}`"
              />
              <label :for="`proposal-${p.index}`">
                <span class="label">{{ p.label }}</span>
                <span v-for="(d, i) in p.details" :key="i" class="detail">{{ d }}</span>
                <span v-if="p.refusal" class="refusal">Refused: {{ p.refusal }}</span>
              </label>
              <Button v-if="p.line" :label="`line ${p.line}`" text size="small" @click="emit('line', p.line)" />
            </li>
          </ul>
        </div>
      </template>
      <div class="buttons">
        <Button
          :label="`Apply ${ticked.length} change${ticked.length === 1 ? '' : 's'}`"
          :severity="removals ? 'danger' : undefined"
          :disabled="!ticked.length"
          :loading="applying"
          @click="apply"
        />
        <Button
          v-if="canFix && refusals.length"
          label="Fix with AI"
          icon="pi pi-sparkles"
          severity="secondary"
          text
          @click="fixWithAi"
        />
        <Button label="Dismiss" severity="secondary" text :disabled="applying" @click="emit('dismiss')" />
      </div>
    </template>
    <template v-else>
      <h3 id="proposals-title">Applied {{ summary.applied }} change{{ summary.applied === 1 ? '' : 's' }}.</h3>
      <template v-if="summary.refused.length">
        <p>{{ summary.refused.length }} refused:</p>
        <ul class="refused-list">
          <li v-for="(r, i) in summary.refused" :key="i">
            {{ r.label }} — {{ r.reason }}
            <Button v-if="r.line" :label="`line ${r.line}`" text size="small" @click="emit('line', r.line)" />
          </li>
        </ul>
      </template>
      <div class="buttons">
        <Button
          v-if="canFix && refusals.length"
          label="Fix with AI"
          icon="pi pi-sparkles"
          severity="secondary"
          @click="fixWithAi"
        />
        <Button label="Close" severity="secondary" @click="emit('dismiss')" />
      </div>
    </template>
  </section>
</template>

<style scoped>
.proposals {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.group h4 {
  margin: 0.5rem 0 0.25rem;
  font-size: 0.875rem;
}

.group h4.danger,
.removal .label {
  color: var(--p-red-600, #dc2626);
}

ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

li {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
}

label {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  flex: 1;
}

.detail {
  color: var(--pgpm-muted);
  font-size: 0.8125rem;
}

.refused .label {
  text-decoration: line-through;
}

.refusal {
  color: var(--p-red-600, #dc2626);
  font-size: 0.8125rem;
}

.buttons {
  display: flex;
  gap: 0.5rem;
}

.refused-list {
  color: var(--pgpm-muted);
}
</style>
