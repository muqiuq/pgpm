<script setup lang="ts">
import Button from 'primevue/button'
import Column from 'primevue/column'
import MultiSelect from 'primevue/multiselect'
import Popover from 'primevue/popover'
import ToggleButton from 'primevue/togglebutton'
import { computed, ref, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FieldValue from '@/components/fields/FieldValue.vue'
import FilterBar from '@/components/FilterBar.vue'
import BulkActions from '@/components/items/BulkActions.vue'
import ColumnChooser from '@/components/items/ColumnChooser.vue'
import ItemFiltersPanel from '@/components/items/ItemFiltersPanel.vue'
import SavedViewMenu from '@/components/items/SavedViewMenu.vue'
import StatusBadge from '@/components/items/StatusBadge.vue'
import ListTable from '@/components/ListTable.vue'
import PageHeader from '@/components/PageHeader.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import FirstSyncNotice from '@/components/sync/FirstSyncNotice.vue'
import { useLocalTable, type ViewState } from '@/composables/useLocalTable'
import { useNotify } from '@/composables/useNotify'
import { useNow } from '@/composables/useNow'
import { timeboxPassed } from '@/domain/fields/renderValue'
import { itemRoute, itemTypes, reportRoute } from '@/domain/itemTypes'
import { nothingShared } from '@/layouts/navigation'
import { useCatalogue } from '@/local/catalogue'
import { localDb } from '@/local/db'
import { allowsComment, oneValuePerField } from '@/local/fields'
import { selectableStatuses, today } from '@/local/items'
import { linksOfType, rowsOfType, type TypeLinks } from '@/local/listLookups'
import { useNavPresence, usePersons, useStatuses, useUserPersons } from '@/local/lookups'
import { attentionCounts, attentionDays, reportTypes } from '@/local/reports'
import {
  allowsAccess,
  itemKey,
  type AssignmentRow,
  type FieldDefinitionRow,
  type FieldValueRow,
  type InitiativeFormRow,
  type ItemRow,
  type ItemShareRow,
  type ItemType,
  type ProjectTemplateRow,
  type ReportTypeRow,
  type SavedViewRow,
  type StatusReportRow,
  type Stored,
} from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { useSyncStore } from '@/stores/sync'
import SubmitInitiativeButton from '@/views/initiatives/SubmitInitiativeButton.vue'
import QuadrantFilter from '@/views/maps/QuadrantFilter.vue'
import { useItemQuadrants } from '@/views/maps/quadrants'
import { createRequested } from './createRequest'
import ItemBoard from './ItemBoard.vue'
import ItemCreateDialog from './ItemCreateDialog.vue'
import {
  cleanFilters,
  columnsFor,
  convertedKey,
  countFilters,
  defaultColumns,
  formatDay,
  formatValue,
  groupBy,
  itemFieldValue,
  itemText,
  lastReportOf,
  linkSummary,
  matchItem,
  newestReports,
  personNames,
  readFilters,
  sortValue,
  statusOf,
  visibleColumns,
  type HealthFilter,
  type ItemFilters,
  type ListContext,
} from './itemList'
import HealthBadge from '@/components/items/HealthBadge.vue'
import { formatDayTime } from '@/format'
import Checkbox from 'primevue/checkbox'
import SelectButton from 'primevue/selectbutton'
import { repo } from '@/local/repo'
import { setDone } from '@/local/tasks'
import { healthStates } from '@/domain/health'
import { healthOnFor, showsHealth } from '@/local/health'
import { useAppSettings } from '@/local/settings'

/**
 * An item type's list (docs/01 §4.3): every item of the type on this device – searched (key, title, description),
 * filtered, sorted by one or more columns (Ctrl/⌘-click adds one), with the columns chosen, saved views, bulk actions;
 * all in memory, offline. The state (filters, sort, columns, view) is remembered per user (`user_settings`
 * `list:<type>`) and the quick filters, sort, search and view are in the URL. Pinned notes first. Initiatives (doc 20
 * §6.2) have their form as a column and the quick filters *Submitted by me* and *Open*; they are submitted with a form,
 * so their list's *New* is *Submit an initiative* (doc 20 §6.3), which answers `?new=1` too.
 */
type Item = Stored<ItemRow>

const props = defineProps<{ type: ItemType }>()
const route = useRoute()
const router = useRouter()
const session = useSession()
const sync = useSyncStore()
const statuses = useStatuses()
const persons = usePersons()
const users = useUserPersons()
const now = useNow()
const info = itemTypes[props.type]

// --- the lookups the filters and columns need ---
// By index, for this type's items only (docs/35 §4): a change of another type's rows – a ticked task, a report on an
// idea – doesn't re-run them. Small configuration tables are read whole.
const all =
  <T,>(table: string) =>
  async () =>
    ((await localDb().synced(table).toArray()) as unknown as (T & { deleted?: boolean })[]).filter((r) => !r.deleted)
const ofType =
  <T,>(table: string) =>
  () =>
    rowsOfType<T>(localDb(), props.type, table)
const assignments = useLive(ofType<AssignmentRow>('assignments'), [] as AssignmentRow[])
const shares = useLive(ofType<ItemShareRow>('item_shares'), [] as ItemShareRow[])
// The links both ways, and the types of the items at their other ends (a link filter's target types).
const linked = useLive(() => linksOfType(localDb(), props.type), { links: [], types: new Map() } as TypeLinks)
// Matrix maps that show the type: a quadrant column and filter each (phase 5).
const quadrants = useItemQuadrants(props.type)
const templates = useLive(
  async () => new Map((await all<ProjectTemplateRow>('project_templates')()).map((t) => [t.id, t.name])),
  new Map<string, string>(),
)
// Tasks (doc 32 §7.1): their parents – an item (*Belongs to*, its board's columns) or a task (a subtask, not listed) –, and
// each one's subtasks. The parents by `bulkGet` of the ids the tasks name; the subtasks by the index (doc 35).
const isTasks = props.type === 'task'
const taskTree = useLive(
  async () => {
    const parents = new Map<string, Item>()
    const subtasks = new Map<string, { done: number; total: number }>()
    if (!isTasks && props.type !== 'meeting') return { parents, subtasks }
    const tasks = (
      (await localDb().synced('items').where('type').equals(props.type).toArray()) as unknown as Item[]
    ).filter((t) => !t.deleted)
    const byId = new Map(tasks.map((t) => [t.id, t]))
    const outside = [...new Set(tasks.map((t) => t.parentItemId).filter((p): p is string => !!p && !byId.has(p)))]
    const rows = (await localDb().synced('items').bulkGet(outside)) as unknown as (Item | undefined)[]
    for (const row of rows) if (row && !row.deleted) parents.set(row.id, row)
    for (const t of tasks) {
      if (!t.parentItemId) continue
      const parent = byId.get(t.parentItemId)
      if (parent) {
        parents.set(parent.id, parent)
        const p = subtasks.get(parent.id) ?? { done: 0, total: 0 }
        p.total++
        if (t.taskDone) p.done++
        subtasks.set(parent.id, p)
      }
    }
    return { parents, subtasks }
  },
  { parents: new Map<string, Item>(), subtasks: new Map<string, { done: number; total: number }>() },
)
// Initiatives (doc 20 §6.2): their forms' names, and the keys and types of what they were converted to.
const isInitiative = props.type === 'initiative'
const forms = useLive(
  async () =>
    isInitiative
      ? new Map((await all<InitiativeFormRow>('initiative_forms')()).map((f) => [f.id, f.name]))
      : new Map<string, string>(),
  new Map<string, string>(),
)
const converted = useLive(
  async () => {
    const keys = new Map<string, string>()
    const types = new Map<string, ItemType>()
    if (!isInitiative) return { keys, types }
    const db = localDb()
    const sources = (await db.synced('items').where('type').equals('initiative').toArray()) as unknown as ItemRow[]
    const ids = [...new Set(sources.flatMap((i) => (i.convertedToItemId ? [i.convertedToItemId] : [])))]
    const targets = (await db.synced('items').bulkGet(ids)) as unknown as (ItemRow | undefined)[]
    for (const t of targets) {
      if (!t || t.deleted) continue
      keys.set(t.id, itemKey(t))
      types.set(t.id, t.type)
    }
    return { keys, types }
  },
  { keys: new Map<string, string>(), types: new Map<string, ItemType>() },
)
const types = computed(() =>
  converted.value.value.types.size
    ? new Map([...linked.value.value.types, ...converted.value.value.types])
    : linked.value.value.types,
)
const { catalogue } = useCatalogue()
const hasFields = info.hasSections
const fieldValueRows = useLive(
  async () => (hasFields ? oneValuePerField(await ofType<FieldValueRow>('field_values')()) : []),
  [] as FieldValueRow[],
)
const fieldValues = computed(() => {
  const byItem = new Map<string, Record<string, unknown>>()
  for (const v of fieldValueRows.value.value) {
    const field = catalogue.value.fieldById.get(v.fieldId)
    if (!field) continue
    let values = byItem.get(v.itemId)
    if (!values) byItem.set(v.itemId, (values = {}))
    values[field.key] = v.value
  }
  return byItem
})
// The comments of the fields with comments on (docs/08): their columns and the search.
const fieldComments = computed(() => {
  const byItem = new Map<string, Record<string, string>>()
  for (const v of fieldValueRows.value.value) {
    const field = catalogue.value.fieldById.get(v.fieldId)
    if (!field || typeof v.comment !== 'string' || !v.comment || !allowsComment(field)) continue
    let comments = byItem.get(v.itemId)
    if (!comments) byItem.set(v.itemId, (comments = {}))
    comments[field.key] = v.comment
  }
  return byItem
})

// The status reports (doc 16 §2.6): an item's last one and its reports needing attention, as columns – read only while
// one of those columns is shown or sorted by (docs/35 §4.2: a report's body is the largest text on a device).
const hasReports = info.hasReports
const reportColumns = ['last_report', 'attention_reports']
const reportsNeeded = ref(false)
const reportRows = useLive(
  async () => (hasReports && reportsNeeded.value ? await ofType<StatusReportRow>('status_reports')() : []),
  [] as StatusReportRow[],
  () => reportsNeeded.value,
)
const reportTypeRows = useLive(async () => (hasReports ? await reportTypes(localDb()) : []), [] as ReportTypeRow[])
const reportTypesById = computed(() => new Map(reportTypeRows.value.value.map((t) => [t.id, t])))
const lastReports = computed(() => newestReports(reportRows.value.value))
const attentionReports = computed(() =>
  attentionCounts(reportRows.value.value, reportTypesById.value, attentionDays.list, now.value),
)

const context = computed<ListContext>(() => ({
  statuses: statuses.byId.value,
  assignments: groupBy(
    [...assignments.value.value].sort((a, b) => (a.sortOrder < b.sortOrder ? -1 : 1)),
    (a) => a.itemId,
  ),
  shares: groupBy(shares.value.value, (s) => s.itemId),
  outgoing: groupBy(linked.value.value.links, (l) => l.fromItemId),
  incoming: groupBy(linked.value.value.links, (l) => l.toItemId),
  types: types.value,
  persons: persons.byId.value,
  userName: (id) => users.nameOf(id, ''),
  templates: templates.value.value,
  forms: forms.value.value,
  keys: converted.value.value.keys,
  me: { userId: session.user?.id ?? null, personId: session.personId },
  now: now.value,
  catalogue: catalogue.value,
  fieldValues: fieldValues.value,
  fieldComments: fieldComments.value,
  lastReports: lastReports.value,
  attentionReports: attentionReports.value,
  reportTypes: reportTypesById.value,
  scoreCache: new Map(),
  columnValue: quadrants.columnValue,
  quadrantOf: quadrants.quadrantOf,
  parents: taskTree.value.value.parents,
  subtasks: taskTree.value.value.subtasks,
}))
const renderContext = computed(() => ({ personName: (id: string) => persons.byId.value.get(id)?.displayName }))

// --- filters, columns, view ---
const query = route.query
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
const filters = ref<ItemFilters>(
  readFilters({
    statusIds: text(query.status)?.split(','),
    assignedToMe: query.me === '1',
    overdue: query.overdue === '1',
    pinned: query.pinned === '1',
    mine: query.mine === '1',
    hideClosed: (isInitiative || isTasks) && query.open === '1',
  }),
)
const cleaned = computed(() => cleanFilters(filters.value))
// doc 32 §8.1: the list or its board – for the types with statuses, and tasks –, in the URL and a saved view.
const hasBoard = info.hasStatus || isTasks
const mode = ref<'list' | 'board'>(hasBoard && query.mode === 'board' ? 'board' : 'list')
const modes = [
  { value: 'list', label: 'List', icon: 'pi pi-list' },
  { value: 'board', label: 'Board', icon: 'pi pi-th-large' },
]
const columns = ref<string[]>(defaultColumns(props.type))
const viewId = ref<string | null>(text(query.view) ?? null)
const urlQuery = computed(() => ({
  status: cleaned.value.statusIds?.join(','),
  me: cleaned.value.assignedToMe ? '1' : undefined,
  overdue: cleaned.value.overdue ? '1' : undefined,
  pinned: cleaned.value.pinned ? '1' : undefined,
  mine: cleaned.value.mine ? '1' : undefined,
  open: (isInitiative || isTasks) && cleaned.value.hideClosed ? '1' : undefined,
  mode: mode.value === 'board' ? 'board' : undefined,
  view: viewId.value ?? undefined,
}))

/** Phase 2's notes list sorted by member names. */
const legacy: Record<string, string> = { updatedAt: 'updated_at', createdAt: 'created_at' }

const table = useLocalTable<Item>({
  rows: async () => (await localDb().synced('items').where('type').equals(props.type).toArray()) as unknown as Item[],
  text: (item) => itemText(item, context.value),
  filters: cleaned as unknown as Ref<Record<string, unknown>>,
  match: (item, f) => matchItem(item, f as ItemFilters, context.value),
  sortValue: (item, field) => sortValue(item, legacy[field] ?? field, context.value),
  lead: props.type === 'note' ? (a, b) => Number(!!b.pinned) - Number(!!a.pinned) : undefined,
  defaultSort: '-updated_at',
  multiSort: true,
  syncUrl: true,
  urlQuery,
  settingsKey: `list:${props.type}`,
  remember: () => cleanFilters(filters.value) as Record<string, unknown>,
  restore: (f) => (filters.value = readFilters(f)),
  columns,
  mode,
  viewId,
  pageSize: 50,
})

// A link to a view alone (`?view=<id>`): its definition, once it is on the device.
const linkedView = Object.keys(query).length === 1 ? text(query.view) : undefined
if (linkedView) {
  const row = useLive(
    async () => (await localDb().synced('saved_views').get(linkedView)) as unknown as SavedViewRow | undefined,
    undefined as SavedViewRow | undefined,
  )
  const stop = watch(row.value, (view) => {
    if (!view || view.deleted) return
    table.applyState(view.definition as ViewState)
    viewId.value = view.id
    stop()
  })
}

function applyView(state: ViewState | null) {
  if (state) {
    table.applyState(state)
    if (!state.columns?.length) columns.value = defaultColumns(props.type)
  } else {
    table.applyState({ search: '', filters: {}, sort: [], columns: defaultColumns(props.type) })
  }
}

const currentState = computed(() => table.currentState())
const shownColumns = computed(() => visibleColumns(props.type, columns.value, context.value, quadrants.columns.value))
watch(
  () =>
    (columns.value.length ? columns.value : defaultColumns(props.type)).some((id) => reportColumns.includes(id)) ||
    currentState.value.sort.some((key) => reportColumns.includes(key.replace(/^-/, ''))),
  (needed) => (reportsNeeded.value = needed),
  { immediate: true },
)
const allColumns = computed(() => columnsFor(props.type, context.value, quadrants.columns.value))
// doc 32 §5.1: the traffic light's column and filter, where the type has one.
const appSettings = useAppSettings()
const healthFilterOptions: { value: HealthFilter; label: string }[] = [
  ...healthStates.map((s) => ({ value: s.value, label: `${s.label} – ${s.meaning}` })),
  { value: 'unset', label: 'Not set' },
]
const statusOptions = computed(() =>
  info.hasStatus ? selectableStatuses(statuses.all.value, props.type, null).filter((s) => !s.isArchived) : [],
)
const quick: (keyof ItemFilters)[] = [
  'statusIds',
  'assignedToMe',
  'overdue',
  'pinned',
  'mine',
  ...(isInitiative || isTasks ? (['hideClosed'] as const) : []),
]
const furtherCount = computed(() => countFilters(filters.value, quick))
const activeCount = computed(() => countFilters(filters.value))
const filtersPanel = ref<InstanceType<typeof Popover> | null>(null)

function setFilter<K extends keyof ItemFilters>(key: K, value: ItemFilters[K]) {
  filters.value = { ...filters.value, [key]: value }
}

function clearFilters() {
  filters.value = {}
}

const conflicted = computed(() => new Set(sync.conflicts.filter((c) => c.table === 'items').map((c) => c.rowId)))
const canCreate = computed(() => info.createDialog && session.allows(info.create))
const creating = ref(false)
// *New note* / *New idea* from a link (`?new=1`, once the installed app's shortcuts); initiatives' is their button's.
const notify = useNotify()
watch(
  createRequested,
  (type) => {
    if (type !== props.type || isInitiative) return
    createRequested.value = null
    if (canCreate.value) creating.value = true
    else notify.info(`You can’t create ${info.plural.toLowerCase()}`, 'Your rights don’t include it.')
  },
  { immediate: true },
)
const selection = ref<Item[]>([])
const selectedIds = computed(() => selection.value.map((i) => i.id))
// The selection and the bulk actions only for a user who may change one of the list's items (doc 20 §5.2).
const editable = useLive(
  async () =>
    !!(await localDb()
      .synced('items')
      .where('type')
      .equals(props.type)
      .filter((row) => row.deleted !== true && allowsAccess((row as unknown as Item).access, 'edit'))
      .first()),
  false,
)
watch(editable.value, (may) => !may && (selection.value = []))
// Nothing of the type on the device and nothing to create: the drawer hides the entry, the list says why (doc 20 §5.1).
const { presence, loaded: presenceLoaded } = useNavPresence()
const emptyText = computed(() =>
  presenceLoaded.value && nothingShared(info.list, session.allows, presence.value)
    ? 'Nothing of this kind is shared with you.'
    : undefined,
)

function excerpt(value: string | null): string {
  const line = (value ?? '')
    .split('\n')
    .map((l) => l.replace(/^[#>*\-\s]+/, '').trim())
    .find(Boolean)
  return line ? (line.length > 120 ? `${line.slice(0, 120)}…` : line) : ''
}

const dueOver = (item: Item) =>
  !!item.leadNextActionDue &&
  item.leadNextActionDue < today(now.value) &&
  statusOf(item, context.value).status?.category !== 'closed'

const open = (item: Item) => router.push(itemRoute(item))

/** A timebox date column's *overdue* marker (docs/01 §6.1): passed while the item isn't closed. */
function fieldOverdue(item: Item, field: FieldDefinitionRow): string | null {
  if (field.config?.timebox !== true) return null
  const closed = statusOf(item, context.value).status?.category === 'closed'
  return timeboxPassed(field, itemFieldValue(item, field, context.value), today(now.value), closed) ? 'Passed' : null
}
</script>

<template>
  <div class="page">
    <PageHeader :title="info.plural">
      <template #actions>
        <Button
          v-if="type === 'project'"
          label="Gate decisions"
          icon="pi pi-directions"
          size="small"
          severity="secondary"
          outlined
          @click="router.push({ name: 'gates' })"
        />
        <Button v-if="canCreate" :label="`New ${info.label}`" icon="pi pi-plus" size="small" @click="creating = true" />
        <SubmitInitiativeButton v-if="isInitiative" request data-testid="submit-initiative-list" />
      </template>
    </PageHeader>
    <FilterBar
      v-model:search="table.search.value"
      :placeholder="`Search ${info.plural.toLowerCase()}…`"
      :active="activeCount"
    >
      <MultiSelect
        v-if="info.hasStatus"
        :model-value="filters.statusIds ?? []"
        :options="statusOptions"
        option-label="name"
        option-value="id"
        placeholder="Any status"
        :max-selected-labels="2"
        size="small"
        aria-label="Status"
        class="status-filter"
        @update:model-value="(v: string[]) => setFilter('statusIds', v)"
      >
        <template #option="{ option }">
          <span class="dot" :style="{ background: option.color }" aria-hidden="true" />{{ option.name }}
        </template>
      </MultiSelect>
      <MultiSelect
        v-if="healthOnFor(type, appSettings.settings.value)"
        :model-value="filters.health ?? []"
        :options="healthFilterOptions"
        option-label="label"
        option-value="value"
        placeholder="Any traffic light"
        :max-selected-labels="2"
        size="small"
        aria-label="Traffic light"
        data-testid="health-filter"
        @update:model-value="(v: HealthFilter[]) => setFilter('health', v)"
      />
      <ToggleButton
        :model-value="!!filters.assignedToMe"
        on-label="Assigned to me"
        off-label="Assigned to me"
        on-icon="pi pi-user"
        off-icon="pi pi-user"
        size="small"
        @update:model-value="(v: boolean) => setFilter('assignedToMe', v || undefined)"
      />
      <ToggleButton
        v-if="info.hasStatus"
        :model-value="!!filters.overdue"
        on-label="Overdue"
        off-label="Overdue"
        on-icon="pi pi-clock"
        off-icon="pi pi-clock"
        size="small"
        @update:model-value="(v: boolean) => setFilter('overdue', v || undefined)"
      />
      <ToggleButton
        v-if="type === 'note'"
        :model-value="!!filters.pinned"
        on-label="Pinned"
        off-label="Pinned"
        on-icon="pi pi-thumbtack"
        off-icon="pi pi-thumbtack"
        size="small"
        @update:model-value="(v: boolean) => setFilter('pinned', v || undefined)"
      />
      <ToggleButton
        :model-value="!!filters.mine"
        :on-label="isInitiative ? 'Submitted by me' : 'Mine'"
        :off-label="isInitiative ? 'Submitted by me' : 'Mine'"
        size="small"
        @update:model-value="(v: boolean) => setFilter('mine', v || undefined)"
      />
      <ToggleButton
        v-if="isInitiative || isTasks"
        :model-value="!!filters.hideClosed"
        on-label="Open"
        off-label="Open"
        size="small"
        @update:model-value="(v: boolean) => setFilter('hideClosed', v || undefined)"
      />
      <Button
        :label="furtherCount ? `Filters (${furtherCount})` : 'Filters'"
        icon="pi pi-filter"
        size="small"
        severity="secondary"
        :outlined="!furtherCount"
        aria-haspopup="dialog"
        @click="(e: Event) => filtersPanel?.toggle(e)"
      />
      <Popover ref="filtersPanel">
        <ItemFiltersPanel v-model="filters" :type="type" />
        <QuadrantFilter
          v-if="quadrants.maps.value.length"
          :model-value="filters.quadrant"
          :maps="quadrants.maps.value"
          @update:model-value="(v) => setFilter('quadrant', v)"
        />
      </Popover>
      <Button v-if="activeCount" label="Clear" icon="pi pi-filter-slash" size="small" text @click="clearFilters" />
      <template #end>
        <SelectButton
          v-if="hasBoard"
          v-model="mode"
          :options="modes"
          option-value="value"
          :allow-empty="false"
          size="small"
          aria-label="Show as"
          data-testid="list-mode"
        >
          <template #option="{ option }"><i :class="option.icon" aria-hidden="true" /> {{ option.label }}</template>
        </SelectButton>
        <SavedViewMenu v-model="viewId" :type="type" :plural="info.plural" :state="currentState" @apply="applyView" />
        <ColumnChooser v-model="columns" :columns="allColumns" :defaults="defaultColumns(type)" />
      </template>
    </FilterBar>
    <BulkActions
      v-if="editable.value.value && selection.length"
      :type="type"
      :ids="selectedIds"
      @done="selection = []"
    />
    <ItemBoard
      v-if="mode === 'board'"
      :type="type"
      :items="table.matching.value"
      :subtasks="taskTree.value.value.subtasks"
    />
    <ListTable
      v-else
      v-model:selection="selection"
      :table="table"
      :what="info.plural.toLowerCase()"
      :empty-text="emptyText"
      selectable
      fixed
      row-links
      @select="open"
    >
      <template v-if="sync.firstSync" #empty><FirstSyncNotice /></template>
      <Column v-if="editable.value.value" selection-mode="multiple" header-style="width: 2.75rem" />
      <Column
        v-for="col in shownColumns"
        :key="col.id"
        :field="col.id"
        :header="col.label"
        sortable
        :style="col.width ? { width: col.width } : undefined"
        :body-class="col.align === 'right' ? 'numeric' : undefined"
      >
        <template #body="{ data }">
          <span v-if="col.id === 'key'" class="mono muted">{{ itemKey(data) }}</span>
          <template v-else-if="col.id === 'title'">
            <div class="title-cell">
              <i v-if="data.pinned" role="img" class="pi pi-thumbtack pin" aria-label="Pinned" />
              <RouterLink :to="itemRoute(data)" class="strong ellipsis" @click.stop>{{ data.title }}</RouterLink>
              <i
                v-if="conflicted.has(data.id)"
                v-tooltip.top="'Sync conflict'"
                role="img"
                class="pi pi-exclamation-triangle conflict"
                aria-label="Sync conflict"
              />
              <i
                v-else-if="data._local?.pending"
                v-tooltip.top="'Not synced yet'"
                role="img"
                class="pi pi-cloud-upload muted"
                aria-label="Not synced yet"
              />
            </div>
            <div v-if="type === 'note' && excerpt(data.description)" class="muted small ellipsis">
              {{ excerpt(data.description) }}
            </div>
          </template>
          <StatusBadge
            v-else-if="col.id === 'status'"
            :status="statusOf(data, context).status"
            :overdue="statusOf(data, context).overdue"
          />
          <!-- doc 32 §7.1: a task's tick, due date, column, what it belongs to, its subtasks. -->
          <Checkbox
            v-else-if="col.id === 'done'"
            :model-value="!!data.taskDone"
            binary
            :disabled="!allowsAccess(data.access, 'report')"
            :aria-label="`Done: ${data.title}`"
            data-testid="task-done"
            @update:model-value="(v: boolean) => void setDone(repo, data, v)"
          />
          <span
            v-else-if="col.id === 'due'"
            :class="{ late: !data.taskDone && !!data.taskDue && data.taskDue < today() }"
            >{{ data.taskDue ? formatDay(data.taskDue) : '' }}</span
          >
          <span v-else-if="col.id === 'column'">{{ sortValue(data, 'column', context) }}</span>
          <span v-else-if="col.id === 'meeting_start' && data.meetingStart">{{
            formatDayTime(data.meetingStart)
          }}</span>
          <span v-else-if="col.id === 'meeting_place'" class="ellipsis">{{ data.meetingPlace ?? '' }}</span>
          <template v-else-if="col.id === 'parent' && data.parentItemId && context.parents?.get(data.parentItemId)">
            <RouterLink :to="itemRoute(context.parents!.get(data.parentItemId)!)" class="ellipsis">{{
              sortValue(data, 'parent', context)
            }}</RouterLink>
          </template>
          <span v-else-if="col.id === 'subtasks' && context.subtasks?.get(data.id)"
            >{{ context.subtasks.get(data.id)!.done }} / {{ context.subtasks.get(data.id)!.total }}</span
          >
          <template v-else-if="col.id === 'health'">
            <HealthBadge
              v-if="showsHealth(data, appSettings.settings.value)"
              :item="data"
              :can-edit="allowsAccess(data.access, 'edit')"
              size="small"
            />
            <span v-else-if="data.healthOff" class="muted small">Off</span>
          </template>
          <span v-else-if="col.id === 'owner'" class="ellipsis">{{ users.nameOf(data.ownerUserId, '–') }}</span>
          <span v-else-if="col.id === 'persons'" class="ellipsis">{{ personNames(data, context).join(', ') }}</span>
          <span
            v-else-if="col.id === 'color'"
            role="img"
            class="swatch"
            :style="{ background: data.color ?? 'transparent' }"
            :aria-label="data.color ?? 'No colour'"
          />
          <RelativeTime v-else-if="col.id === 'created_at'" :value="data.createdAt" />
          <RelativeTime v-else-if="col.id === 'updated_at'" :value="data.updatedAt" />
          <span v-else-if="col.id === 'status_line'" class="ellipsis" :title="data.statusLine ?? undefined">{{
            data.statusLine
          }}</span>
          <RelativeTime
            v-else-if="col.id === 'status_line_updated' && data.statusLine"
            :value="data.statusLineChangedAt"
            empty=""
          />
          <i
            v-else-if="col.id === 'pinned'"
            :class="data.pinned ? 'pi pi-thumbtack pin' : ''"
            :role="data.pinned ? 'img' : undefined"
            :aria-label="data.pinned ? 'Pinned' : undefined"
          />
          <span v-else-if="col.id === 'links'" class="ellipsis" :title="linkSummary(data, context).text">
            <template v-if="linkSummary(data, context).count">
              {{ linkSummary(data, context).count }} · {{ linkSummary(data, context).text }}
            </template>
          </span>
          <span
            v-else-if="col.id === 'last_report' && lastReportOf(data, context)"
            class="report-cell"
            :title="lastReportOf(data, context)!.report.title"
          >
            <i
              :class="`pi ${lastReportOf(data, context)!.type?.icon || 'pi-megaphone'}`"
              :style="{ color: lastReportOf(data, context)!.type?.color }"
              aria-hidden="true"
            />
            <RouterLink :to="reportRoute(data, lastReportOf(data, context)!.report.id)" class="ellipsis" @click.stop>
              {{ formatDay(lastReportOf(data, context)!.report.occurredOn) }} ·
              {{ lastReportOf(data, context)!.type?.name ?? 'Report' }}
            </RouterLink>
          </span>
          <span v-else-if="col.id === 'days_in_status'">{{ sortValue(data, 'days_in_status', context) ?? '' }}</span>
          <RouterLink
            v-else-if="col.id === 'converted_to' && data.convertedToItemId && context.types.get(data.convertedToItemId)"
            :to="itemRoute({ type: context.types.get(data.convertedToItemId)!, id: data.convertedToItemId })"
            class="mono"
            @click.stop
            >{{ convertedKey(data, context) }}</RouterLink
          >
          <span v-else-if="col.id === 'value'">{{ formatValue(data.leadValue, data.leadCurrency) }}</span>
          <span v-else-if="col.id === 'probability'">{{
            data.leadProbability === null || data.leadProbability === undefined ? '' : `${data.leadProbability} %`
          }}</span>
          <span v-else-if="col.id === 'next_action_due'" :class="{ late: dueOver(data) }">{{
            formatDay(data.leadNextActionDue)
          }}</span>
          <span v-else-if="['decision_date', 'start_date', 'end_date'].includes(col.id)">{{
            formatDay(sortValue(data, col.id, context) as string | null)
          }}</span>
          <FieldValue
            v-else-if="col.field"
            :field="col.field"
            :value="itemFieldValue(data, col.field, context)"
            :context="renderContext"
            :overdue="fieldOverdue(data, col.field)"
            compact
          />
          <span v-else class="ellipsis">{{ sortValue(data, col.id, context) ?? '' }}</span>
        </template>
      </Column>
      <template #mobile="{ item }">
        <RouterLink :to="itemRoute(item)" class="mobile-row">
          <span class="strong ellipsis">
            <i v-if="item.pinned" role="img" class="pi pi-thumbtack pin" aria-label="Pinned" />
            {{ item.title }}
          </span>
          <span class="muted small">
            {{ itemKey(item) }}
            <template v-if="statusOf(item, context).status"> · {{ statusOf(item, context).status!.name }}</template>
            <template v-if="statusOf(item, context).overdue"> · overdue</template>
            · <RelativeTime :value="item.updatedAt" />
          </span>
        </RouterLink>
      </template>
    </ListTable>
    <ItemCreateDialog v-if="info.createDialog" v-model:visible="creating" :type="type" />
  </div>
</template>

<style scoped>
.title-cell {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.report-cell {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-1);
  min-width: 0;
}

.pin {
  color: var(--p-primary-color);
  font-size: 0.857rem;
}

.conflict {
  color: var(--pgpm-warn);
}

.small {
  font-size: 0.857rem;
}

.swatch {
  display: inline-block;
  width: 0.875rem;
  height: 0.875rem;
  border-radius: 50%;
  border: 1px solid var(--pgpm-border);
  vertical-align: middle;
}

.dot {
  display: inline-block;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  margin-right: var(--pgpm-space-2);
}

.status-filter {
  min-width: 10rem;
}

.late {
  color: var(--pgpm-fail);
  font-weight: 600;
}

:deep(td.numeric) {
  text-align: right;
}

.mobile-row {
  display: flex;
  flex-direction: column;
  color: inherit;
  text-decoration: none;
}
</style>
