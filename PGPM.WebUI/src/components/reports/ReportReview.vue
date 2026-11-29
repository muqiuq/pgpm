<script setup lang="ts">
import Button from 'primevue/button'
import Message from 'primevue/message'
import Textarea from 'primevue/textarea'
import { computed, ref, useId, watch } from 'vue'
import ReportMilestones from '@/components/reports/ReportMilestones.vue'
import { useNotify } from '@/composables/useNotify'
import { localDb } from '@/local/db'
import { maxReviewNote, milestoneChoices, reviewPreset, reviewReport, type MilestoneChoice } from '@/local/reports'
import { repo } from '@/local/repo'
import type { AssignmentRow, DodItemRow, ItemType, MilestoneRow, StatusReportRow, Stored } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'

/**
 * Reviewing a status report (doc 21 §4.4), inside its card: on a project the milestones and criteria the author reports
 * done come pre-ticked – the reviewer unticks what they decline and ticks more (*Also mark done…*: every open one of the
 * project) –, claims meanwhile done or deleted are said so; an optional note to the author; *Accept and mark reviewed* (or
 * *Mark reviewed* with nothing ticked). One patch, offline too: the server applies what it accepts (§4.5).
 */
const props = defineProps<{
  report: Stored<StatusReportRow>
  itemType: ItemType
  author: string
}>()
const emit = defineEmits<{ done: []; cancel: [] }>()
const notify = useNotify()
const session = useSession()
const noteId = useId()

const plan = useLive(
  async () => {
    if (props.itemType !== 'project') return [] as MilestoneChoice[]
    const db = localDb()
    const milestones = (await db
      .synced('milestones')
      .where('itemId')
      .equals(props.report.itemId)
      .toArray()) as unknown as Stored<MilestoneRow>[]
    const ids = milestones.map((m) => m.id)
    const dod = ids.length
      ? ((await db.synced('dod_items').where('milestoneId').anyOf(ids).toArray()) as unknown as Stored<DodItemRow>[])
      : []
    const assignments = ids.length
      ? ((await db.synced('assignments').where('milestoneId').anyOf(ids).toArray()) as unknown as AssignmentRow[])
      : []
    return milestoneChoices(milestones, dod, assignments, session.personId)
  },
  [] as MilestoneChoice[],
  () => `${props.report.itemId}:${props.itemType}`,
)

const milestones = ref<string[]>([])
const criteria = ref<string[]>([])
const stale = ref<string[]>([])
const note = ref('')
const open = ref(true)
const saving = ref(false)
let preset = false
watch(
  () => plan.loaded.value,
  (loaded) => {
    if (!loaded || preset) return
    preset = true
    const start = reviewPreset(props.report, plan.value.value)
    milestones.value = start.milestones
    criteria.value = start.criteria
    stale.value = start.stale
  },
  { immediate: true },
)

const claims = computed(
  () => (props.report.completesMilestones?.length ?? 0) + (props.report.meetsCriteria?.length ?? 0),
)
const accepting = computed(() => milestones.value.length + criteria.value.length > 0)
const noteError = computed(() =>
  note.value.length > maxReviewNote ? `At most ${maxReviewNote.toLocaleString()} characters.` : null,
)

function complete(choice: MilestoneChoice, on: boolean) {
  const id = choice.milestone.id
  milestones.value = on ? [...new Set([...milestones.value, id])] : milestones.value.filter((m) => m !== id)
}

function meet(criterionId: string, on: boolean) {
  criteria.value = on ? [...new Set([...criteria.value, criterionId])] : criteria.value.filter((c) => c !== criterionId)
}

async function submit() {
  if (noteError.value || saving.value) return
  saving.value = true
  try {
    await reviewReport(repo, props.report, { note: note.value, milestones: milestones.value, criteria: criteria.value })
    notify.saved(accepting.value ? 'Accepted and reviewed' : 'Reviewed')
    emit('done')
  } catch (e) {
    notify.error(e, 'Not reviewed')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form class="review" :aria-label="`Review ${report.title}`" data-testid="report-review" @submit.prevent="submit">
    <template v-if="itemType === 'project' && (claims || plan.value.value.length)">
      <p v-if="claims" class="lead">
        {{ author }} reports milestones or criteria done: they are ticked. Untick what you don’t accept.
      </p>
      <ReportMilestones
        v-model:open="open"
        :choices="plan.value.value"
        :completes="milestones"
        :meets="criteria"
        @complete="complete"
        @meet="meet"
      />
      <Message v-if="stale.length" severity="secondary" :closable="false" data-testid="review-stale">
        {{ stale.length }} of what the report names {{ stale.length === 1 ? 'is' : 'are' }} done, cancelled or deleted
        meanwhile, or a gate: nothing to accept there.
      </Message>
    </template>
    <div class="field">
      <label :for="noteId">Note to {{ author }} <span class="muted">(optional)</span></label>
      <Textarea
        :id="noteId"
        v-model="note"
        rows="2"
        auto-resize
        :maxlength="maxReviewNote"
        :invalid="!!noteError"
        fluid
        data-testid="review-note"
      />
      <small v-if="noteError" class="field-error">{{ noteError }}</small>
    </div>
    <div class="actions">
      <Button label="Cancel" severity="secondary" text size="small" @click="emit('cancel')" />
      <Button
        type="submit"
        :label="accepting ? 'Accept and mark reviewed' : 'Mark reviewed'"
        icon="pi pi-check"
        size="small"
        :loading="saving"
        data-testid="review-submit"
      />
    </div>
  </form>
</template>

<style scoped>
.review {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
  margin-top: var(--pgpm-space-2);
  padding: var(--pgpm-space-3);
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-md);
  background: var(--pgpm-panel);
}

.lead {
  margin: 0;
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--pgpm-space-2);
}
</style>
