<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Message from 'primevue/message'
import Select from 'primevue/select'
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import EmptyState from '@/components/EmptyState.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import ReportCard from '@/components/reports/ReportCard.vue'
import { useActions } from '@/composables/useActions'
import { useNow } from '@/composables/useNow'
import { itemTypes } from '@/domain/itemTypes'
import { appFiles } from '@/local/boot'
import { localDb } from '@/local/db'
import { appDrafts } from '@/local/drafts'
import { useMarkdownFiles } from '@/local/files'
import { useUserPersons } from '@/local/lookups'
import { repo } from '@/local/repo'
import ReportReview from '@/components/reports/ReportReview.vue'
import {
  deleteReport,
  mayChangeReport,
  mayDeleteReport,
  mayReopenReview,
  mayReview,
  mayWriteReports,
  newDraftKey,
  newDrafts,
  reopenReview,
  reportsOf,
  reportTypes,
  reviewGroups,
} from '@/local/reports'
import type { FileRow, ItemRow, ReportTypeRow, StatusReportRow, Stored } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'

/**
 * An idea's, lead's or project's *Reports* tab (doc 16 §2.1): the reports in two groups (doc 21 §4.3) – *To review* first,
 * then *Reviewed* –, each newest first (by *occurred on*, then by creation), filtered by type, *Needs attention only* and
 * the review; *New report* with *report* access (editors and managers too). Reviewers review a report in its card; managers
 * reopen a review. A deep link (`…/reports/<id>`) opens one. The drafts of new reports on this device are listed above –
 * one the server refused (its author lost access meanwhile) with the server's answer. Everything is local data, live.
 */
const props = defineProps<{ item: Stored<ItemRow>; reportId?: string }>()
const router = useRouter()
const session = useSession()
const people = useUserPersons()
const { ask, notify } = useActions()
// An author's *Delete* goes when their 24 hours are over, though the page stays open (the server refuses it then).
const now = useNow()
const files = useMarkdownFiles(() => props.item.id)

const reports = useLive(
  async () => (await reportsOf(localDb(), props.item.id)) as Stored<StatusReportRow>[],
  [] as Stored<StatusReportRow>[],
  () => props.item.id,
)
const types = useLive(() => reportTypes(localDb()), [] as ReportTypeRow[])
const typesById = computed(() => new Map(types.value.value.map((t) => [t.id, t])))
const attachments = useLive(
  async () => {
    const rows = (await localDb()
      .synced('files')
      .where('itemId')
      .equals(props.item.id)
      .toArray()) as unknown as FileRow[]
    const counts = new Map<string, number>()
    for (const f of rows) {
      if (f.reportId && !f.deleted && f.purpose === 'attachment')
        counts.set(f.reportId, (counts.get(f.reportId) ?? 0) + 1)
    }
    return counts
  },
  new Map<string, number>(),
  () => props.item.id,
)
const drafts = useLive(
  () => newDrafts(localDb(), props.item.id),
  [],
  () => props.item.id,
)

const typeFilter = ref<string | null>(null)
const attentionOnly = ref(false)
/** doc 21 §4.3: both groups, or one. */
const reviewFilter = ref<'pending' | 'reviewed' | null>(null)
const reviewOptions = [
  { label: 'To review', value: 'pending' },
  { label: 'Reviewed', value: 'reviewed' },
]
const typeOptions = computed(() => {
  const used = new Set(reports.value.value.map((r) => r.typeId))
  return types.value.value.filter((t) => used.has(t.id)).map((t) => ({ label: t.name, value: t.id }))
})
const shown = computed(() =>
  reports.value.value.filter(
    (r) =>
      (!typeFilter.value || r.typeId === typeFilter.value) &&
      (!attentionOnly.value || typesById.value.get(r.typeId)?.needsAttention === true),
  ),
)
const groups = computed(() => {
  const both = reviewGroups(shown.value)
  return [
    { key: 'pending', label: 'To review', reports: reviewFilter.value === 'reviewed' ? [] : both.toReview },
    { key: 'reviewed', label: 'Reviewed', reports: reviewFilter.value === 'pending' ? [] : both.reviewed },
  ].filter((g) => g.reports.length)
})
const visible = computed(() => groups.value.reduce((n, g) => n + g.reports.length, 0))
const canWrite = computed(() => mayWriteReports(props.item) && !props.item.deleted)
const canReview = computed(() => mayReview(props.item))
const canReopen = computed(() => !props.item.deleted && mayReopenReview(props.item.access))
/** The report being reviewed in its card (one at a time). */
const reviewing = ref<string | null>(null)

async function reopen(report: StatusReportRow) {
  if (
    !(await ask(
      `Reopen the review of ${report.title}?`,
      'It is to review again; what its review applied stays.',
      'Reopen',
    ))
  )
    return
  try {
    await reopenReview(repo, report)
    notify.saved('Review reopened')
  } catch (e) {
    notify.error(e, 'Not reopened')
  }
}
const userId = computed(() => session.user?.id ?? null)
const info = computed(() => itemTypes[props.item.type])

const open = ref(new Set<string>())
function toggle(id: string) {
  const next = new Set(open.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  open.value = next
}

// A deep link opens its report, once it is here, and scrolls to it.
watch(
  () => [props.reportId, reports.value.value.some((r) => r.id === props.reportId)] as const,
  async ([id, here]) => {
    if (!id || !here || open.value.has(id)) return
    typeFilter.value = null
    attentionOnly.value = false
    reviewFilter.value = null
    open.value = new Set([...open.value, id])
    await nextTick()
    document.querySelector(`[data-testid="report-${id}"]`)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  },
  { immediate: true },
)
const missing = computed(
  () => !!props.reportId && reports.loaded.value && !reports.value.value.some((r) => r.id === props.reportId),
)

function newReport(draft?: string) {
  void router.push({
    name: `${props.item.type}-report-new`,
    params: { id: props.item.id },
    query: draft ? { draft } : {},
  })
}

function edit(report: StatusReportRow) {
  void router.push({ name: `${props.item.type}-report-edit`, params: { id: props.item.id, rid: report.id } })
}

async function remove(report: StatusReportRow) {
  if (
    !(await ask(`Delete the report ${report.title}?`, 'It leaves the Reports tab for everyone; the History keeps it.'))
  ) {
    return
  }
  try {
    await deleteReport(repo, report.id)
    notify.saved('Report deleted')
  } catch (e) {
    notify.error(e, 'Not deleted')
  }
}

async function discardDraft(reportId: string) {
  if (!(await ask('Discard this draft?', 'What was written in it is gone from this device.', 'Discard'))) return
  const key = newDraftKey(props.item.id, reportId)
  await appDrafts.remove(key)
  await appFiles.dropHeld(key)
}
</script>

<template>
  <div class="reports">
    <div class="toolbar">
      <span class="filters">
        <Select
          v-model="typeFilter"
          :options="typeOptions"
          option-label="label"
          option-value="value"
          placeholder="All types"
          show-clear
          size="small"
          aria-label="Type"
          :disabled="!reports.value.value.length"
        />
        <label class="check" for="reports-attention">
          <Checkbox
            v-model="attentionOnly"
            input-id="reports-attention"
            binary
            :disabled="!reports.value.value.length"
          />
          <span>Needs attention only</span>
        </label>
        <Select
          v-model="reviewFilter"
          :options="reviewOptions"
          option-label="label"
          option-value="value"
          placeholder="Review: all"
          show-clear
          size="small"
          aria-label="Review"
          data-testid="reports-review-filter"
          :disabled="!reports.value.value.length"
        />
      </span>
      <Button v-if="canWrite" label="New report" icon="pi pi-plus" size="small" @click="newReport()" />
    </div>
    <section v-if="drafts.value.value.length" class="panel drafts" aria-labelledby="report-drafts-title">
      <div id="report-drafts-title" class="panel-header">Drafts on this device</div>
      <ul class="panel-body draft-list">
        <li v-for="d in drafts.value.value" :key="d.key" :data-testid="`report-draft-${d.draft.id}`">
          <Message v-if="d.draft.refused" severity="warn" :closable="false" class="refused">
            Not submitted: {{ d.draft.refused }}
          </Message>
          <span class="draft-line">
            <span class="strong ellipsis">{{ d.draft.form.title.trim() || 'Untitled report' }}</span>
            <small class="muted">saved <RelativeTime :value="d.savedAt" /></small>
            <span class="spacer" />
            <Button v-if="canWrite" label="Continue" size="small" text @click="newReport(d.draft.id)" />
            <Button label="Discard" size="small" text severity="secondary" @click="discardDraft(d.draft.id)" />
          </span>
        </li>
      </ul>
    </section>
    <Message v-if="missing" severity="secondary" :closable="false">
      This report is not on this device: it was deleted, or you may not see it.
    </Message>
    <EmptyState
      v-if="reports.loaded.value && !reports.value.value.length"
      icon="pi pi-megaphone"
      title="No reports yet."
      :text="
        canWrite
          ? 'Tell the others what happened – progress, a delay, a blocker, a decision needed.'
          : `Nobody reported on this ${info.label} yet.`
      "
    />
    <p v-else-if="reports.value.value.length && !visible" class="muted">No report matches the filters.</p>
    <section
      v-for="group in groups"
      :key="group.key"
      class="group"
      :aria-labelledby="`reports-${group.key}`"
      :data-testid="`reports-${group.key}`"
    >
      <h2 :id="`reports-${group.key}`" class="group-title">
        {{ group.label }} <span class="muted">({{ group.reports.length }})</span>
      </h2>
      <div class="panel list">
        <ReportCard
          v-for="r in group.reports"
          :key="r.id"
          :report="r"
          :type="typesById.get(r.typeId)"
          :author="people.nameOf(r.createdBy, 'Someone')"
          :attachments="attachments.value.value.get(r.id) ?? 0"
          :files="files"
          :open="open.has(r.id)"
          :can-change="!item.deleted && mayChangeReport(r, item.access, userId)"
          :can-delete="!item.deleted && mayDeleteReport(r, item.access, userId, now)"
          :item-type="item.type"
          :can-review="canReview"
          :can-reopen="canReopen"
          :reviewer="r.reviewedBy ? people.nameOf(r.reviewedBy, 'Someone') : null"
          :reviewing="reviewing === r.id"
          @toggle="toggle(r.id)"
          @edit="edit(r)"
          @delete="remove(r)"
          @review="reviewing = r.id"
          @reopen="reopen(r)"
        >
          <template #review>
            <ReportReview
              :report="r"
              :item-type="item.type"
              :author="people.nameOf(r.createdBy, 'the author')"
              @done="reviewing = null"
              @cancel="reviewing = null"
            />
          </template>
        </ReportCard>
      </div>
    </section>
  </div>
</template>

<style scoped>
.reports {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-4);
}

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--pgpm-space-3);
  flex-wrap: wrap;
}

.filters {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-3);
  flex-wrap: wrap;
}

.check {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.list > :deep(.report + .report) {
  border-top: 1px solid var(--pgpm-border);
}

.group {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.group-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
}

.draft-list {
  list-style: none;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.draft-line {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.spacer {
  flex: 1;
}

.refused {
  margin: 0 0 var(--pgpm-space-1);
}
</style>
