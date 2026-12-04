<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ApiError } from '@/api/client'
import { historyApi, type HistoryOperation } from '@/api/sync'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import RevisionView from '@/components/requests/RevisionView.vue'
import { useActions } from '@/composables/useActions'
import { useMedia } from '@/composables/useMedia'
import { useNow } from '@/composables/useNow'
import { useServerTable } from '@/composables/useServerTable'
import { localDb } from '@/local/db'
import { fieldReadOnly, setFieldValue } from '@/local/fields'
import { useOnline, useStatuses } from '@/local/lookups'
import { jsonEqual, type OutboxEntry } from '@/local/outbox'
import { repo } from '@/local/repo'
import { openRequest, requestsOf } from '@/local/requests'
import type { FormRequestRow, ItemRow, Stored } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import HistoryLine from './HistoryLine.vue'
import HistoryTimeline from './HistoryTimeline.vue'
import {
  byDay,
  collapse,
  hasHeadline,
  offlineNote,
  operationLines,
  pendingOperation,
  whatOptions,
  type HistoryLine as Line,
  type Refs,
} from './historyText'
import { useItemFields } from './useItemFields'

/**
 * An item's History tab (docs/01 §4.8, docs/11): a diary of operations – grouped by day, each with its time, who, and its
 * lines in words (historyText) –, creates and other whole operations with their headline and *Show details*, long texts
 * with *Show changes*; filtered by what, who and when on the server, the filters and the page in the URL
 * (`…/history?what=status`); the timeline strip above jumps to an operation, and so does `?operation=` (doc 31's link). Online only (`GET /api/v1/history`); the
 * device's changes not synced yet are on top, in the same words. Shown with *History: View* only (ItemView). Doc 17
 * §2.4: a form request's submission opens its revision or the comparison with the one before (RevisionView); *Restore
 * this value* on a field line, where the user may edit the field, writes the old value back as a normal change – asking
 * first when the field changed after the entry.
 */
const props = defineProps<{ itemId: string; type?: string }>()
const route = useRoute()
const online = useOnline()
const now = useNow()
const phone = useMedia('(max-width: 599px)')
const statuses = useStatuses()

const fromUrl = (value: unknown) => (typeof value === 'string' && value ? value : null)
const what = ref<string | null>(fromUrl(route.query.what))
const userId = ref<string | null>(fromUrl(route.query.user))
const from = ref<string | null>(fromUrl(route.query.from))
const to = ref<string | null>(fromUrl(route.query.to))

/** A local day's start as an instant; *To* is inclusive on the page, exclusive on the wire. */
function dayStart(day: string | null, plus = 0): string | undefined {
  const [y, m, d] = (day ?? '').split('-').map(Number)
  return y && m && d ? new Date(y, m - 1, d + plus).toISOString() : undefined
}
const filters = computed(() => ({
  what: what.value ?? undefined,
  userId: userId.value ?? undefined,
  from: dayStart(from.value),
  to: dayStart(to.value, 1),
}))
const urlQuery = computed(() => ({
  what: what.value ?? undefined,
  user: userId.value ?? undefined,
  from: from.value ?? undefined,
  to: to.value ?? undefined,
}))
const active = computed(() => [what.value, userId.value, from.value, to.value].filter((v) => v).length)

const table = useServerTable<HistoryOperation>({
  key: ['history', props.itemId],
  fetch: (q) => historyApi.list({ itemId: props.itemId, page: q.page, pageSize: q.pageSize, ...filters.value }),
  pageSize: 25,
  filters,
  syncUrl: true,
  urlQuery,
  enabled: online,
})
const overview = useQuery({
  queryKey: ['history-overview', props.itemId],
  queryFn: () => historyApi.overview(props.itemId),
  enabled: online,
})
const users = computed(() => (overview.data.value?.users ?? []).map((u) => ({ value: u.id, label: u.name })))

const rows = computed(() => collapse(table.items.value))
const days = computed(() => byDay(rows.value, now.value))
const pages = computed(() => Math.max(1, Math.ceil(table.total.value / table.pageSize.value)))

const details = ref(new Set<string>())
function toggle(key: string) {
  if (details.value.has(key)) details.value.delete(key)
  else details.value.add(key)
}

function clear() {
  what.value = null
  userId.value = null
  from.value = null
  to.value = null
}

// --- the timeline's jump -------------------------------------------------------------------------------------------

const selected = ref<string | null>(null)
const rowOf = (operation: string) => rows.value.find((r) => r.ops.some((o) => o.id === operation))

/** Resolves when the list's page has changed (or after 3 s). */
function nextPage(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, 3000)
    const stop = watch(() => table.items.value, done)
    function done() {
      clearTimeout(timer)
      stop()
      resolve()
    }
  })
}

/** Jumps to an operation of the timeline: on its page (the filters' or, when they leave it out, all), in view. */
async function jump(operation: string) {
  selected.value = operation
  if (!rowOf(operation)) {
    const query = { itemId: props.itemId, pageSize: table.pageSize.value, operation }
    let page: number
    try {
      page = (await historyApi.list({ ...query, ...filters.value })).page
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 404) throw e
      clear()
      page = (await historyApi.list(query)).page
    }
    const changed = nextPage()
    table.goTo(page)
    await changed
  }
  await nextTick()
  const row = rowOf(operation)
  const element = row ? document.getElementById(`op-${row.key}`) : null
  element?.scrollIntoView?.({ block: 'center' })
  element?.focus({ preventScroll: true })
}

// Doc 31: Recent changes link here at an item's newest change (`…/history?operation=…`) – jumped to once, when online.
const linked = fromUrl(route.query.operation)
let jumped = false
watch(
  online,
  (on) => {
    if (!on || !linked || jumped) return
    jumped = true
    jump(linked).catch(() => (selected.value = null))
  },
  { immediate: true },
)

// --- revisions and restoring (doc 17 §2.4) -------------------------------------------------------------------------

const revision = ref<{ open: boolean; requestId: string | null; mode: 'show' | 'compare' }>({
  open: false,
  requestId: null,
  mode: 'show',
})
function openRevision(requestId: string, mode: 'show' | 'compare') {
  revision.value = { open: true, requestId, mode }
}

const session = useSession()
const { ask, notify } = useActions()
const fields = useItemFields(() => props.itemId)
const item = useLive(
  async () => (await localDb().synced('items').get(props.itemId)) as unknown as Stored<ItemRow> | undefined,
  undefined as Stored<ItemRow> | undefined,
  () => props.itemId,
)
const requests = useLive(
  () => requestsOf(localDb(), props.itemId),
  [] as Stored<FormRequestRow>[],
  () => props.itemId,
)

/** The field of a line the user may edit now: as on the Overview (with a form request for them too). */
function editableField(l: Line) {
  const it = item.value.value
  const field = l.restore ? fields.catalogue.value.fieldById.get(l.restore.fieldId) : undefined
  if (!it || !field || field.isArchived) return null
  const section = fields.catalogue.value.sectionById.get(field.sectionId)
  if (!section) return null
  const requested = !!openRequest(requests.value.value, section.id, session.personId)
  return fieldReadOnly(it, section, field, requested) === null ? { field, section } : null
}

async function restore(l: Line) {
  const target = editableField(l)
  if (!target || !l.restore) return
  const current = fields.valueRows.value.get(target.field.id)?.value ?? null
  if (
    !jsonEqual(current, l.restore.new) &&
    !(await ask('Restore anyway?', 'This field was changed after this entry. Restore anyway?', 'Restore'))
  )
    return
  try {
    await repo.transaction((tx) =>
      setFieldValue(tx, props.itemId, target.field, l.restore!.old, { section: target.section }),
    )
    notify.saved('Value restored', `${target.field.label} has its earlier value again.`)
  } catch (e) {
    notify.error(e, 'Not restored')
  }
}

// --- not synced yet ------------------------------------------------------------------------------------------------

const local = useLive(
  () => localDb().outbox.where('[table+id]').equals(['items', props.itemId]).sortBy('seq'),
  [] as OutboxEntry[],
  () => props.itemId,
)
const names = computed<Refs>(() =>
  Object.fromEntries(
    [...statuses.byId.value.values()].map((s) => [
      s.id,
      { kind: 'status', name: s.name, archived: s.isArchived, deleted: false },
    ]),
  ),
)
const pending = computed(() =>
  local.value.value.map((entry) => {
    const op = pendingOperation(entry, names.value, props.type)
    return { key: String(entry.seq), at: entry.clientChangedAt, headline: op.headline, lines: operationLines(op) }
  }),
)
</script>

<template>
  <div class="history">
    <section v-if="pending.length" class="panel" aria-labelledby="pending-title">
      <div id="pending-title" class="panel-header">Not synced yet</div>
      <ul class="panel-body pending">
        <li v-for="entry in pending" :key="entry.key">
          <RelativeTime :value="entry.at" clock class="muted" />
          <span v-if="entry.headline">{{ entry.headline }}</span>
          <HistoryLine v-for="(l, i) in entry.lines" :key="i" :line="l" />
        </li>
      </ul>
    </section>
    <EmptyState
      v-if="!online"
      icon="pi pi-wifi"
      title="Available online only"
      text="The history is kept on the server; it shows once the connection is back."
    />
    <template v-else>
      <HistoryTimeline
        v-if="overview.data.value"
        :overview="overview.data.value"
        :now="now"
        :selected="selected"
        @select="jump"
      />
      <div class="filters" role="search" aria-label="Filter the history">
        <Select
          v-model="what"
          :options="[...whatOptions]"
          option-label="label"
          option-value="value"
          placeholder="Everything"
          show-clear
          size="small"
          aria-label="What"
          class="filter"
        />
        <Select
          v-model="userId"
          :options="users"
          option-label="label"
          option-value="value"
          placeholder="Everybody"
          show-clear
          filter
          size="small"
          aria-label="Who"
          class="filter"
        />
        <span class="when">
          <InputText v-model="from" type="date" size="small" aria-label="From" />
          <span class="muted" aria-hidden="true">–</span>
          <InputText v-model="to" type="date" size="small" aria-label="To" />
        </span>
        <Button v-if="active" label="Clear filters" icon="pi pi-times" size="small" text @click="clear" />
      </div>
      <ErrorState
        v-if="table.query.isError.value && !table.query.data.value"
        :error="table.query.error.value"
        what="history"
        @retry="table.query.refetch()"
      />
      <p v-else-if="!table.query.data.value" class="muted">Loading the history…</p>
      <EmptyState
        v-else-if="!rows.length"
        icon="pi pi-history"
        :title="active ? 'Nothing matches these filters.' : 'No changes recorded yet.'"
      />
      <div v-else class="days" :class="{ phone }">
        <section v-for="day in days" :key="day.key" :aria-labelledby="`day-${day.key}`">
          <h3 :id="`day-${day.key}`" class="day-title">{{ day.label }}</h3>
          <ol class="operations">
            <li
              v-for="row in day.rows"
              :id="`op-${row.key}`"
              :key="row.key"
              class="operation"
              :class="{ selected: row.ops.some((o) => o.id === selected) }"
              tabindex="-1"
            >
              <RelativeTime :value="row.op.at" clock class="time muted" />
              <span class="who">
                <span class="ellipsis">{{ row.op.user?.name ?? 'PGPM' }}</span>
                <Tag
                  v-if="row.op.source !== 'ui'"
                  :value="row.op.source.toUpperCase()"
                  severity="secondary"
                  class="source"
                />
                <!-- docs/25-apps.md §8.3: a change an app proposed. -->
                <span v-if="row.op.app" class="muted via-app">via {{ row.op.app.name }}</span>
              </span>
              <div class="what">
                <template v-if="hasHeadline(row.op)">
                  <div class="headline">{{ row.op.headline }}</div>
                  <div v-if="row.op.summary" class="muted small">{{ row.op.summary }}</div>
                </template>
                <template v-if="!hasHeadline(row.op) || details.has(row.key)">
                  <HistoryLine
                    v-for="(l, i) in row.lines"
                    :key="i"
                    :line="l"
                    :restorable="!!editableField(l)"
                    @restore="restore(l)"
                    @show-revision="l.revision && openRevision(l.revision.requestId, 'show')"
                    @compare="l.revision && openRevision(l.revision.requestId, 'compare')"
                  />
                </template>
                <Button
                  v-if="hasHeadline(row.op) && row.lines.length"
                  :label="details.has(row.key) ? 'Hide details' : 'Show details'"
                  size="small"
                  text
                  class="inline-button"
                  :aria-expanded="details.has(row.key)"
                  @click="toggle(row.key)"
                />
                <div v-if="offlineNote(row.op)" class="muted small">
                  <i class="pi pi-wifi" aria-hidden="true" /> {{ offlineNote(row.op) }}
                </div>
              </div>
            </li>
          </ol>
        </section>
        <nav v-if="pages > 1" class="pager" aria-label="History pages">
          <Button
            icon="pi pi-angle-left"
            text
            size="small"
            :disabled="table.page.value <= 1"
            aria-label="Newer"
            @click="table.goTo(table.page.value - 1)"
          />
          <span class="muted">Page {{ table.page.value }} of {{ pages }}</span>
          <Button
            icon="pi pi-angle-right"
            text
            size="small"
            :disabled="table.page.value >= pages"
            aria-label="Older"
            @click="table.goTo(table.page.value + 1)"
          />
        </nav>
      </div>
    </template>
    <RevisionView v-model:visible="revision.open" :request-id="revision.requestId" :mode="revision.mode" />
  </div>
</template>

<style scoped>
.history {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
}

.pending {
  list-style: none;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
}

.pending li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-3);
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.filter {
  min-width: 12rem;
}

.when {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-1);
}

.day-title {
  font-size: 0.929rem;
  font-weight: 600;
  margin: var(--pgpm-space-3) 0 var(--pgpm-space-1);
}

.operations {
  list-style: none;
  margin: 0;
  padding: 0;
}

/* Time · who · what; on a phone the time sits above the line (docs/11 §5). */
.operation {
  display: grid;
  grid-template-columns: 4rem 12rem 1fr;
  gap: var(--pgpm-space-3);
  padding: var(--pgpm-space-2) var(--pgpm-space-1);
  border-bottom: 1px solid var(--pgpm-border);
  outline: none;
}

.operation.selected,
.operation:focus-visible {
  background: var(--p-highlight-background);
}

.days.phone .operation {
  grid-template-columns: 1fr;
  gap: var(--pgpm-space-1);
}

.who {
  display: flex;
  align-items: flex-start;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.what {
  min-width: 0;
  overflow-wrap: anywhere;
}

.headline {
  font-weight: 600;
}

.inline-button {
  padding-block: 0;
}

.small {
  font-size: 0.857rem;
}

.pager {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: var(--pgpm-space-2);
  margin-top: var(--pgpm-space-2);
}
</style>
