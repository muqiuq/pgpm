<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import ProgressSpinner from 'primevue/progressspinner'
import Select from 'primevue/select'
import Textarea from 'primevue/textarea'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ItemPicker from '@/components/items/ItemPicker.vue'
import MarkdownEditor from '@/components/markdown/MarkdownEditor.vue'
import { provideMarkdownServices } from '@/components/markdown/services'
import type { ItemLink, MarkdownFile, MarkdownSave } from '@/components/markdown/types'
import RelativeTime from '@/components/RelativeTime.vue'
import ReportMilestones from '@/components/reports/ReportMilestones.vue'
import ReportOutcome from '@/components/reports/ReportOutcome.vue'
import { useNotify } from '@/composables/useNotify'
import { confidentialityLevels } from '@/domain/confidentiality'
import { itemPath, itemRoute, reportRoute } from '@/domain/itemTypes'
import { appFiles } from '@/local/boot'
import { localDb } from '@/local/db'
import { appDrafts } from '@/local/drafts'
import { useMarkdownFiles, type HeldFile } from '@/local/files'
import { today } from '@/local/items'
import { useOnline } from '@/local/lookups'
import { repo } from '@/local/repo'
import {
  backPath,
  editDraftKey,
  liveSelection,
  maxStatusLine,
  maxSummary,
  maxTitle,
  mayChangeReport,
  mayReview,
  mayWriteReports,
  milestoneChoices,
  newDraftKey,
  newDrafts,
  parseDraft,
  reportTypes,
  saveReport,
  submitReport,
  typesFor,
  validateReport,
  withCompleted,
  withMet,
  withSuggestedType,
  withTemplate,
  type MilestoneChoice,
  type ReportDraft,
  type ReportErrors,
  type ReportForm,
} from '@/local/reports'
import {
  itemKey,
  type AssignmentRow,
  type DodItemRow,
  type ItemRow,
  type ItemType,
  type MilestoneRow,
  type ReportTypeRow,
  type StatusReportRow,
  type Stored,
} from '@/local/rows'
import { healthStates } from '@/domain/health'
import { healthOnFor } from '@/local/health'
import { useAppSettings } from '@/local/settings'
import { useLive } from '@/local/useLive'
import { uuidv7 } from '@/local/uuid'
import { useSession } from '@/stores/session'
import { useItem } from './useItem'

/**
 * Writing a status report, or editing one, on a page of its own (doc 16 §2.2: `/<list>/:id/reports/new`,
 * `…/reports/:rid/edit`), built on the description's editing page: the long description is MarkdownEditor's (Visual or
 * Markdown, pasted images, documents, Mermaid, item links), the fields above it in the details row, open – the type
 * (picking one fills an empty long description with its template), title, short description, when it happened, the
 * confidentiality up to the user's clearance (docs/14) and, for a new report on a project, the status line (doc 16 §2.4).
 * The checks are the server's. A crash-safe draft is kept on this device while writing (`new:status_reports:<item>:<id>`,
 * `status_reports:<id>:edit`), a new report's files held with it until it is submitted; *Continue* in the Reports tab or
 * `?draft=<id>` opens one, *New report* the newest. Submitting works offline: the report and then its files go into the
 * outbox in one batch; the server refusing it (access lost meanwhile) brings the draft back (local/reports.ts).
 * *Report on* (doc 20 §4): a new report on a project has the block *Milestones* (`ReportMilestones`) – `?milestones=1`
 * unfolds it, `?milestone=<id>` with that milestone selected and the type suggested for milestone reports –; an edit
 * shows what the report completed, read-only. `?back=<path>`: where *Back* returns (the Overview, the Milestones tab).
 */
const props = defineProps<{ type: ItemType; id: string; reportId?: string }>()
const route = useRoute()
const router = useRouter()
const session = useSession()
const notify = useNotify()
const online = useOnline()
const { item, loaded: itemLoaded } = useItem(
  () => props.type,
  () => props.id,
)
const isNew = computed(() => !props.reportId)
const stored = useLive(
  async () => {
    if (!props.reportId) return undefined
    const row = (await localDb().synced('status_reports').get(props.reportId)) as Stored<StatusReportRow> | undefined
    return row && !row.deleted && row.itemId === props.id ? row : undefined
  },
  undefined as Stored<StatusReportRow> | undefined,
  () => props.reportId ?? '',
)
const types = useLive(() => reportTypes(localDb()), [] as ReportTypeRow[])
const itemFiles = useMarkdownFiles(() => props.id)
/** A project's milestones with their criteria and persons, for the block *Milestones* (doc 20 §4.3). */
const plan = useLive(
  async () => {
    const db = localDb()
    if (props.type !== 'project' || props.reportId) return [] as MilestoneChoice[]
    const milestones = (await db.synced('milestones').where('itemId').equals(props.id).toArray()) as unknown as Stored<
      MilestoneRow[]
    >
    const ids = milestones.map((m) => m.id)
    const dod = ids.length
      ? ((await db.synced('dod_items').where('milestoneId').anyOf(ids).toArray()) as unknown as Stored<DodItemRow[]>)
      : []
    const assignments = ids.length
      ? ((await db.synced('assignments').where('milestoneId').anyOf(ids).toArray()) as unknown as AssignmentRow[])
      : []
    return milestoneChoices(milestones, dod, assignments, session.personId)
  },
  [] as MilestoneChoice[],
  () => `${props.type}:${props.id}:${props.reportId ?? ''}:${session.personId ?? ''}`,
)
const loaded = computed(() => itemLoaded.value && stored.loaded.value && types.loaded.value && plan.loaded.value)

/** The report's id: a new one's chosen when writing starts (or the draft's). */
const reportId = ref<string>(props.reportId ?? '')
const draftKey = computed(() => (isNew.value ? newDraftKey(props.id, reportId.value) : editDraftKey(reportId.value)))
const form = ref<ReportForm | null>(null)
const body = ref<string | null>(null)
const held = ref<HeldFile[]>([])
const base = ref<ReportDraft['base']>(null)
/** The form as opened (the details' unsaved changes are measured against it). */
let opened = ''
const restored = ref<{ at: string; refused: string | null } | null>(null)
const errors = ref<ReportErrors>({})
const saving = ref(false)
const detailsOpen = ref(true)
const editor = ref<InstanceType<typeof MarkdownEditor> | null>(null)
/** *Report on this milestone* (doc 20 §4.2): the milestone selected; *Report on milestones*: the block unfolded. */
const focus = typeof route.query.milestone === 'string' ? route.query.milestone : null
const milestonesOpen = ref(!!focus || route.query.milestones === '1')

const allowed = computed(() =>
  isNew.value
    ? mayWriteReports(item.value) && !item.value?.deleted
    : !!stored.value.value &&
      !item.value?.deleted &&
      mayChangeReport(stored.value.value, item.value?.access, session.user?.id ?? null),
)
const offered = computed(() =>
  item.value ? typesFor(types.value.value, item.value.type, base.value?.typeId ?? null) : [],
)
const typeOf = (id: string | null | undefined) => types.value.value.find((t) => t.id === id)
const chosen = computed(() => typeOf(form.value?.typeId))
const levels = computed(() => confidentialityLevels.filter((l) => l.value <= session.clearance))
// doc 32 §5.1: the traffic light a report may set, where the item's type has one.
const appSettings = useAppSettings()
const healthChoices = [
  { value: null, label: 'Unchanged' },
  ...healthStates.map((s) => ({ value: s.value, label: `${s.label} – ${s.meaning}` })),
]
const project = computed(() => item.value?.type === 'project')

function emptyForm(row: ItemRow): ReportForm {
  return {
    typeId: null,
    title: '',
    summary: '',
    body: '',
    occurredOn: today(),
    level: 1,
    updateStatusLine: false,
    statusLine: row.statusLine ?? '',
    completes: [],
    meets: [],
  }
}

function fromRow(row: StatusReportRow): ReportForm {
  return {
    typeId: row.typeId,
    title: row.title,
    summary: row.summary,
    body: row.body ?? '',
    occurredOn: row.occurredOn,
    level: row.level,
    updateStatusLine: false,
    statusLine: '',
    completes: [],
    meets: [],
  }
}

/** The type and long description as opened (a type suggested on opening and its template are not the user's yet). */
let openedType: string | null = null
let openedBody = ''
function open(next: ReportForm, files: HeldFile[] = []) {
  form.value = next
  body.value = next.body
  held.value = files
  opened = JSON.stringify({ ...next, body: '' })
  openedType = next.typeId
  openedBody = next.body
}

/** *Report on this milestone* (doc 20 §4.3): an empty type becomes the one suggested for milestone reports. */
const suggested = (next: ReportForm) => (focus ? withSuggestedType(next, types.value.value) : next)

watch(
  loaded,
  async (ready) => {
    if (!ready || form.value || !item.value) return
    if (isNew.value) {
      const wanted = typeof route.query.draft === 'string' ? route.query.draft : null
      const drafts = await newDrafts(localDb(), props.id)
      const found = wanted ? drafts.find((d) => d.draft.id === wanted) : drafts[0]
      if (found) {
        reportId.value = found.draft.id
        open(suggested(found.draft.form), found.draft.files)
        restored.value = { at: found.savedAt, refused: found.draft.refused ?? null }
        if (found.draft.form.completes.length || found.draft.form.meets.length) milestonesOpen.value = true
      } else {
        reportId.value = uuidv7()
        open(suggested(emptyForm(item.value)))
      }
      return
    }
    const row = stored.value.value
    if (!row) return
    base.value = {
      typeId: row.typeId,
      title: row.title,
      summary: row.summary,
      body: row.body,
      occurredOn: row.occurredOn,
      level: row.level,
    }
    const saved = await appDrafts.read(editDraftKey(row.id))
    const draft = parseDraft(saved?.text)
    if (draft && saved) {
      base.value = draft.base ?? base.value
      open(draft.form)
      restored.value = { at: saved.savedAt, refused: null }
    } else {
      open(fromRow(row))
    }
  },
  { immediate: true },
)

// --- the draft -------------------------------------------------------------------------------------------------------

function draft(): ReportDraft | null {
  if (!form.value) return null
  return {
    id: reportId.value,
    itemId: props.id,
    form: { ...form.value, body: body.value ?? '' },
    files: held.value,
    base: isNew.value ? null : base.value,
  }
}

const savedAt = ref(0)
const detailsDirty = computed(
  () => savedAt.value >= 0 && !!form.value && JSON.stringify({ ...form.value, body: '' }) !== opened,
)
/** The fields count as saved (leaving doesn't ask). */
function markSaved() {
  if (form.value) opened = JSON.stringify({ ...form.value, body: '' })
  savedAt.value = Date.now()
}
/** Worth keeping: a new report with anything in it (a type and template suggested on opening don't count), an edit with changes. */
function worthKeeping(): boolean {
  const f = form.value
  if (!f) return false
  if (!isNew.value) return detailsDirty.value || (body.value ?? '') !== (base.value?.body ?? '')
  const text = body.value ?? ''
  return !!(
    f.title.trim() ||
    f.summary.trim() ||
    (text.trim() && text !== openedBody) ||
    (f.typeId && f.typeId !== openedType) ||
    held.value.length ||
    f.completes.length ||
    f.meets.length
  )
}

let timer: ReturnType<typeof setTimeout> | undefined
/** Submitted or saved: no draft is written any more. */
let done = false
function stopTimer() {
  clearTimeout(timer)
  timer = undefined
}
function writeDraft() {
  stopTimer()
  const d = draft()
  if (!d || done) return
  if (!worthKeeping()) {
    if (!isNew.value) void appDrafts.remove(draftKey.value)
    return
  }
  void appDrafts.write(draftKey.value, {
    revision: stored.value.value?.rev ?? null,
    text: JSON.stringify(d),
    savedAt: new Date().toISOString(),
  })
}
watch(
  [form, body, held],
  () => {
    stopTimer()
    timer = setTimeout(writeDraft, 800)
  },
  { deep: true },
)
// Leaving within the pause: the draft is written now.
onBeforeUnmount(() => {
  if (timer !== undefined) writeDraft()
})

async function dropDraft() {
  stopTimer()
  await appDrafts.remove(draftKey.value)
  if (isNew.value) await appFiles.dropHeld(draftKey.value)
}

/** The restored draft goes: a fresh report (an edit: the report as it is). */
async function startOver() {
  await dropDraft()
  restored.value = null
  if (!item.value) return
  if (isNew.value) {
    reportId.value = uuidv7()
    open(emptyForm(item.value))
  } else if (stored.value.value) {
    open(fromRow(stored.value.value))
  }
}

// --- files and links -------------------------------------------------------------------------------------------------

provideMarkdownServices({
  fileSink: {
    store: (file, kind, progress) =>
      (isNew.value
        ? appFiles.heldSink(draftKey.value, (f) => (held.value = [...held.value, f]))
        : appFiles.sink(props.id, null, reportId.value)
      ).store(file, kind, progress),
  },
})
const files = computed<MarkdownFile[]>(() => [
  ...itemFiles.value,
  ...held.value.map((f) => ({
    id: f.id,
    name: f.fileName,
    size: f.sizeBytes,
    contentType: f.contentType,
    kind: f.purpose === 'attachment' ? ('attachment' as const) : ('image' as const),
    status: 'pending' as const,
  })),
])

const picking = ref(false)
let resolvePick: ((link: ItemLink | null) => void) | null = null
function pickItem(): Promise<ItemLink | null> {
  resolvePick?.(null)
  picking.value = true
  return new Promise((resolve) => (resolvePick = resolve))
}
function picked(other: ItemRow) {
  resolvePick?.({ label: `${itemKey(other)} ${other.title}`, href: itemPath(other) })
  resolvePick = null
}
watch(picking, (isOpen) => {
  if (!isOpen && resolvePick) {
    setTimeout(() => {
      resolvePick?.(null)
      resolvePick = null
    })
  }
})
onBeforeUnmount(() => resolvePick?.(null))

// --- the form --------------------------------------------------------------------------------------------------------

function pickType(id: string | null) {
  if (!form.value) return
  const next = withTemplate({ ...form.value, body: body.value ?? '' }, typeOf(id))
  form.value = { ...form.value, typeId: next.typeId }
  if (next.body !== (body.value ?? '')) body.value = next.body
  errors.value = { ...errors.value, typeId: undefined }
}

// --- the milestones (doc 20 §4.3) --------------------------------------------------------------------------------

/** Ticking *completed*: the type suggested for milestone reports and *<milestone> reached* fill empty fields. */
function completeMilestone(choice: MilestoneChoice, on: boolean) {
  if (!form.value) return
  const next = withCompleted({ ...form.value, body: body.value ?? '' }, choice.milestone, on, types.value.value)
  form.value = { ...next, body: form.value.body }
  if (next.body !== (body.value ?? '')) body.value = next.body
  errors.value = { ...errors.value, completes: undefined, typeId: next.typeId ? undefined : errors.value.typeId }
}

function meetCriterion(id: string, on: boolean) {
  if (form.value) form.value = withMet(form.value, id, on)
}

const detailsSummary = computed(() => [chosen.value?.name, form.value?.title.trim()].filter((s) => !!s).join(' · '))

/** *Back*: where *Report on* was opened (doc 20 §4.1), else the Reports tab; an edit back to its report. */
const back = () =>
  isNew.value && backPath(route.query.back)
    ? router.push(backPath(route.query.back)!)
    : isNew.value || !reportId.value
      ? router.push(itemRoute({ type: props.type, id: props.id }, 'reports'))
      : router.push(reportRoute({ type: props.type, id: props.id }, reportId.value))

/** *Submit and mark reviewed* (doc 21 decision #14): a reviewer's own report, reviewed at once. */
const submittingReviewed = ref(false)
const mayReviewIt = computed(() => isNew.value && mayReview(item.value))
function submitReviewed() {
  const text = editor.value?.current() ?? body.value ?? ''
  submittingReviewed.value = true
  void save({ markdown: text, base: '', revision: null, overwrite: false, close: true }).finally(
    () => (submittingReviewed.value = false),
  )
}

async function save(change: MarkdownSave) {
  const f = form.value
  if (!f || !item.value) return
  body.value = change.markdown
  // What was done or deleted meanwhile goes before the report does (doc 20 §4.4).
  const next: ReportForm = {
    ...f,
    body: change.markdown,
    ...(isNew.value && project.value ? liveSelection(f, plan.value.value) : {}),
  }
  errors.value = validateReport(next, {
    itemType: item.value.type,
    clearance: session.clearance,
    types: types.value.value,
    isNew: isNew.value,
  })
  if (Object.values(errors.value).some(Boolean)) {
    detailsOpen.value = true
    notify.error(new Error('Check the fields marked.'), 'Not submitted')
    return
  }
  saving.value = true
  stopTimer()
  try {
    if (isNew.value) {
      const d = draft()!
      const reviewed = submittingReviewed.value
      await submitReport({ repo, files: appFiles, drafts: appDrafts }, { ...d, form: next }, item.value.type, reviewed)
      done = true
      markSaved()
      editor.value?.saved()
      notify.saved(
        reviewed ? 'Report submitted and reviewed' : 'Report submitted',
        online.value ? undefined : 'It is sent when the connection is back.',
      )
      await router.replace(reportRoute(item.value, reportId.value))
    } else {
      const changed = await saveReport(repo, reportId.value, next, base.value ?? {})
      await appDrafts.remove(draftKey.value)
      markSaved()
      editor.value?.saved()
      if (change.close) {
        done = true
        if (changed) notify.saved('Report saved')
        await back()
      } else {
        // Saved in place (doc 21 §6): the next save's `old` is what was saved now.
        base.value = {
          typeId: next.typeId ?? undefined,
          title: next.title.trim(),
          summary: next.summary.trim(),
          body: next.body.trim() ? next.body : null,
          occurredOn: next.occurredOn,
          level: next.level,
        }
      }
    }
  } catch (e) {
    notify.error(e, isNew.value ? 'Not submitted' : 'Not saved')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div v-if="!loaded" class="center"><ProgressSpinner style="width: 32px; height: 32px" /></div>
  <div v-else-if="!item || item.deleted || (!isNew && !stored.value.value)" class="page">
    <Message severity="warn" :closable="false"
      >This {{ isNew ? 'item' : 'report' }} is not on this device (any more).</Message
    >
  </div>
  <div v-else-if="!allowed" class="page">
    <Message severity="secondary" :closable="false">
      {{
        isNew
          ? `You can read this ${type}, not report on it.`
          : 'Only its author or a manager of the item changes a report.'
      }}
    </Message>
  </div>
  <template v-else-if="form && body !== null">
    <MarkdownEditor
      ref="editor"
      v-model="body"
      v-model:details-open="detailsOpen"
      mode="page"
      layout="page"
      :draft-key="null"
      :back-label="itemKey(item)"
      :saving="saving"
      :save-label="isNew ? 'Submit report' : 'Save'"
      :submits="isNew"
      :files="files"
      :pick-item="pickItem"
      :details-summary="detailsSummary"
      :details-dirty="detailsDirty"
      placeholder="What happened, in detail (optional)…"
      @save="save"
      @keep-draft="writeDraft"
      @cancel="back"
      @discarded="dropDraft"
    >
      <template #title>
        <span class="mono muted">{{ itemKey(item) }}</span> {{ isNew ? 'New report' : 'Edit report' }}
      </template>
      <template v-if="mayReviewIt" #actions>
        <Button
          label="Submit and mark reviewed"
          icon="pi pi-check-circle"
          severity="secondary"
          outlined
          :loading="saving && submittingReviewed"
          data-testid="submit-reviewed"
          @click="submitReviewed"
        />
      </template>
      <template #details>
        <Message v-if="restored" :severity="restored.refused ? 'warn' : 'info'" :closable="false" class="restored">
          <span v-if="restored.refused">Not submitted: {{ restored.refused }} It was kept as a draft.</span>
          <span v-else>Your draft from <RelativeTime :value="restored.at" /> is back.</span>
          <Button :label="isNew ? 'Start over' : 'Discard changes'" size="small" text @click="startOver" />
        </Message>
        <form class="report-form" novalidate data-testid="report-form" @submit.prevent>
          <div class="field type">
            <label id="report-type-label" for="report-type">Type</label>
            <Select
              :model-value="form.typeId"
              input-id="report-type"
              aria-labelledby="report-type-label"
              :options="offered"
              option-label="name"
              option-value="id"
              placeholder="Pick a type"
              :invalid="!!errors.typeId"
              @update:model-value="pickType"
            >
              <template #option="{ option }">
                <span class="type-option">
                  <i
                    :class="`pi ${option.icon ?? 'pi-megaphone'}`"
                    :style="{ color: option.color }"
                    aria-hidden="true"
                  />
                  <span>{{ option.name }}</span>
                  <i
                    v-if="option.needsAttention"
                    v-tooltip="'Needs attention'"
                    class="pi pi-exclamation-triangle attention"
                    aria-label="Needs attention"
                  />
                </span>
              </template>
            </Select>
            <small v-if="errors.typeId" class="field-error">{{ errors.typeId }}</small>
            <small v-else-if="chosen?.description" class="field-hint">{{ chosen.description }}</small>
          </div>
          <div class="field title">
            <label for="report-title">Title</label>
            <InputText id="report-title" v-model="form.title" :maxlength="maxTitle" :invalid="!!errors.title" />
            <small v-if="errors.title" class="field-error">{{ errors.title }}</small>
          </div>
          <div class="field summary">
            <label for="report-summary">Short description</label>
            <Textarea
              id="report-summary"
              v-model="form.summary"
              rows="3"
              auto-resize
              :maxlength="maxSummary"
              :invalid="!!errors.summary"
            />
            <small v-if="errors.summary" class="field-error">{{ errors.summary }}</small>
            <small v-else class="field-hint"
              >What lists and cards show. {{ form.summary.length }} / {{ maxSummary }}</small
            >
          </div>
          <div class="field">
            <label for="report-occurred">Occurred on</label>
            <InputText id="report-occurred" v-model="form.occurredOn" type="date" :invalid="!!errors.occurredOn" />
            <small v-if="errors.occurredOn" class="field-error">{{ errors.occurredOn }}</small>
            <small v-else class="field-hint">When it happened, not when it was written.</small>
          </div>
          <div v-if="levels.length > 1" class="field">
            <label id="report-level-label" for="report-level">Confidentiality</label>
            <Select
              v-model="form.level"
              input-id="report-level"
              aria-labelledby="report-level-label"
              :options="levels"
              option-label="label"
              option-value="value"
              :invalid="!!errors.level"
            />
            <small v-if="errors.level" class="field-error">{{ errors.level }}</small>
          </div>
          <div v-if="isNew && project" class="field status-line">
            <label class="check" for="report-update-line">
              <Checkbox v-model="form.updateStatusLine" input-id="report-update-line" binary />
              <span>Update the project’s status line</span>
            </label>
            <InputText
              v-if="form.updateStatusLine"
              id="report-status-line"
              v-model="form.statusLine"
              aria-label="Status line"
              :maxlength="maxStatusLine"
              :invalid="!!errors.statusLine"
            />
            <small v-if="errors.statusLine" class="field-error">{{ errors.statusLine }}</small>
            <small v-else-if="form.updateStatusLine && form.level > 1" class="field-hint">
              Everyone who reads the project sees its status line, whatever the report’s confidentiality.
            </small>
          </div>
          <!-- doc 32 §5.1 (decision #9): the report may set the item's traffic light. -->
          <div v-if="isNew && item && healthOnFor(item.type, appSettings.settings.value)" class="field">
            <label id="report-health-label" for="report-health">Traffic light</label>
            <Select
              v-model="form.setsHealth"
              input-id="report-health"
              aria-labelledby="report-health-label"
              :options="healthChoices"
              option-label="label"
              option-value="value"
              data-testid="report-health"
            />
          </div>
          <div v-if="isNew && project" class="field milestones">
            <ReportMilestones
              v-model:open="milestonesOpen"
              :choices="plan.value.value"
              :completes="form.completes"
              :meets="form.meets"
              :focus="focus"
              :error="errors.completes"
              @complete="completeMilestone"
              @meet="meetCriterion"
            />
            <small v-if="form.completes.length || form.meets.length" class="field-hint" data-testid="applied-on-review">
              Applied to the milestones when the report is reviewed{{
                mayReviewIt ? ' – at once with Submit and mark reviewed' : ''
              }}.
            </small>
            <small
              v-if="milestonesOpen && (form.completes.length || form.meets.length) && form.level > 1"
              class="field-hint"
            >
              Everyone who reads the project sees its milestones, whatever the report’s confidentiality.
            </small>
          </div>
          <div
            v-else-if="
              !isNew &&
              stored.value.value &&
              (stored.value.value.completesMilestones?.length || stored.value.value.meetsCriteria?.length)
            "
            class="field milestones"
            data-testid="report-milestones-done"
          >
            <span class="label">Milestones</span>
            <ReportOutcome :report="stored.value.value" :item-type="type" />
            <small class="field-hint">Set when the report was submitted; editing it doesn’t change them.</small>
          </div>
        </form>
      </template>
    </MarkdownEditor>
    <ItemPicker v-model:visible="picking" header="Link to an item" :exclude="[id]" @pick="picked" />
  </template>
</template>

<style scoped>
.center {
  display: flex;
  justify-content: center;
  padding: var(--pgpm-space-6);
}

.report-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: var(--pgpm-space-3) var(--pgpm-space-4);
}

.report-form .title,
.report-form .summary,
.report-form .status-line,
.report-form .milestones {
  grid-column: 1 / -1;
}

.milestones > .label {
  font-weight: 600;
}

.type-option {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.attention {
  color: var(--pgpm-warn);
}

.check {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.restored {
  margin: 0 0 var(--pgpm-space-3);
}
</style>
