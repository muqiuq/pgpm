<script setup lang="ts">
import Button from 'primevue/button'
import Column from 'primevue/column'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import ToggleButton from 'primevue/togglebutton'
import { computed, ref, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import EmptyState from '@/components/EmptyState.vue'
import FilterBar from '@/components/FilterBar.vue'
import ListTable from '@/components/ListTable.vue'
import PageHeader from '@/components/PageHeader.vue'
import FirstSyncNotice from '@/components/sync/FirstSyncNotice.vue'
import { useLocalTable } from '@/composables/useLocalTable'
import { useNow } from '@/composables/useNow'
import { levelTag } from '@/domain/confidentiality'
import { itemRoute, itemTypes, reportRoute } from '@/domain/itemTypes'
import { nothingShared } from '@/layouts/navigation'
import { localDb } from '@/local/db'
import { useNavPresence, useUserPersons } from '@/local/lookups'
import { daysBefore, reportTypes, reviewStateOf } from '@/local/reports'
import {
  itemKey,
  type ItemRow,
  type ReportItemType,
  type ReportTypeRow,
  type ReviewState,
  type StatusReportRow,
  type Stored,
} from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { useSyncStore } from '@/stores/sync'
import { formatDay } from '@/views/items/itemList'

/**
 * *Work → Reports* (doc 16 §2.6, decision #7): the status reports on every item the user can read – the device holds
 * only those (the server filters by item access and level) –, newest first (by *occurred on*, then by creation).
 * Searched (title, short description, item, type, author), filtered by type, *needs attention*, item type, period (by
 * *occurred on*) and author, sorted by any column; all in memory, offline. The filters are in the URL. A row opens the
 * report in its item's Reports tab.
 */
type Report = Stored<StatusReportRow> & { item: ItemRow }

interface ReportFilters {
  typeId?: string
  attentionOnly?: boolean
  itemType?: ReportItemType
  /** The last this many days, by *occurred on*. */
  days?: number
  /** The author's user id. */
  authorId?: string
  /** doc 21 §4.6: to review or reviewed. */
  review?: ReviewState
}

const route = useRoute()
const router = useRouter()
const sync = useSyncStore()
const users = useUserPersons()
const now = useNow()
// No item with reports on the device: the drawer hides *Reports*, the list says why (doc 20 §5.1).
const session = useSession()
const { presence, loaded: presenceLoaded } = useNavPresence()
const nothing = computed(() => presenceLoaded.value && nothingShared('reports', session.allows, presence.value))

const types = useLive(() => reportTypes(localDb()), [] as ReportTypeRow[])
const typesById = computed(() => new Map(types.value.value.map((t) => [t.id, t])))
// The authors of the reports on the device, for the author filter.
const authorIds = useLive(async () => {
  const ids = new Set<string>()
  await localDb()
    .synced('status_reports')
    .each((r) => {
      if (r.deleted !== true && typeof r.createdBy === 'string') ids.add(r.createdBy)
    })
  return [...ids]
}, [] as string[])

/** The live reports whose item is on the device (not deleted), each with its item. */
async function readReports(): Promise<Report[]> {
  const db = localDb()
  const reports = ((await db.synced('status_reports').toArray()) as unknown as Stored<StatusReportRow>[]).filter(
    (r) => r.deleted !== true,
  )
  const items = (await db.synced('items').bulkGet([...new Set(reports.map((r) => r.itemId))])) as unknown as (
    ItemRow | undefined
  )[]
  const byId = new Map(
    items.filter((i): i is ItemRow => !!i && i.deleted !== true && i.type !== 'note').map((i) => [i.id, i]),
  )
  return reports.flatMap((r) => {
    const item = byId.get(r.itemId)
    return item ? [{ ...r, item }] : []
  })
}

// --- filters ---
const itemTypeChoices = (['idea', 'lead', 'project'] as const).map((t) => ({ label: itemTypes[t].plural, value: t }))
const reviewChoices: { label: string; value: ReviewState }[] = [
  { label: 'To review', value: 'pending' },
  { label: 'Reviewed', value: 'reviewed' },
]
const periods = [
  { label: 'Last 7 days', value: 7 },
  { label: 'Last 30 days', value: 30 },
  { label: 'Last 90 days', value: 90 },
  { label: 'Last 12 months', value: 365 },
]
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)
const query = route.query
const filters = ref<ReportFilters>({
  typeId: text(query.type),
  attentionOnly: query.attention === '1' || undefined,
  itemType: itemTypeChoices.find((c) => c.value === query.item)?.value,
  days: periods.find((p) => String(p.value) === query.period)?.value,
  authorId: text(query.author),
  review: reviewChoices.find((c) => c.value === query.review)?.value,
})
/** The filters without empty members. */
const cleaned = computed<ReportFilters>(() =>
  Object.fromEntries(
    Object.entries(filters.value).filter(([, v]) => v !== undefined && v !== null && v !== false && v !== ''),
  ),
)
const activeCount = computed(() => Object.keys(cleaned.value).length)
const urlQuery = computed(() => ({
  type: cleaned.value.typeId,
  attention: cleaned.value.attentionOnly ? '1' : undefined,
  item: cleaned.value.itemType,
  period: cleaned.value.days ? String(cleaned.value.days) : undefined,
  author: cleaned.value.authorId,
  review: cleaned.value.review,
}))

function setFilter<K extends keyof ReportFilters>(key: K, value: ReportFilters[K] | null) {
  filters.value = { ...filters.value, [key]: value ?? undefined }
}

const typeOf = (r: Report) => typesById.value.get(r.typeId)
const iconOf = (t: ReportTypeRow | undefined) => `pi ${t?.icon || 'pi-megaphone'}`
const authorName = (r: Report) => users.nameOf(r.createdBy, '–')

/** Whether a report passes the filters. */
function matchReport(r: Report, f: ReportFilters): boolean {
  if (f.typeId && r.typeId !== f.typeId) return false
  if (f.attentionOnly && !typeOf(r)?.needsAttention) return false
  if (f.itemType && r.item.type !== f.itemType) return false
  if (f.days && r.occurredOn < daysBefore(f.days, now.value)) return false
  if (f.authorId && r.createdBy !== f.authorId) return false
  if (f.review && reviewStateOf(r) !== f.review) return false
  return true
}

/** What a column sorts by: the date by *occurred on*, then by creation (newest first, descending). */
function reportSortValue(r: Report, field: string): unknown {
  switch (field) {
    case 'item':
      return itemKey(r.item)
    case 'type':
      return typeOf(r)?.name ?? null
    case 'title':
      return r.title
    case 'occurred_on':
      return `${r.occurredOn} ${r.createdAt}`
    case 'author':
      return r.createdBy ? authorName(r) : null
    case 'level':
      return r.level
    case 'review':
      return reviewStateOf(r)
    default:
      return undefined
  }
}

const table = useLocalTable<Report>({
  rows: readReports,
  text: (r) => [r.title, r.summary, itemKey(r.item), r.item.title, typeOf(r)?.name, authorName(r)].join(' '),
  filters: cleaned as unknown as Ref<Record<string, unknown>>,
  match: (r, f) => matchReport(r, f as ReportFilters),
  sortValue: reportSortValue,
  defaultSort: '-occurred_on',
  syncUrl: true,
  urlQuery,
  pageSize: 50,
})

const typeChoices = computed(() =>
  types.value.value.map((t) => ({ ...t, label: t.isArchived ? `${t.name} (archived)` : t.name })),
)
const authorChoices = computed(() =>
  authorIds.value.value
    .map((id) => ({ label: users.nameOf(id), value: id }))
    .sort((a, b) => a.label.localeCompare(b.label)),
)
const searching = computed(() => activeCount.value > 0 || !!table.search.value.trim())

const open = (r: Report) => router.push(reportRoute(r.item, r.id))
</script>

<template>
  <div class="page">
    <PageHeader title="Reports" />
    <FilterBar v-model:search="table.search.value" placeholder="Search reports…" :active="activeCount">
      <Select
        :model-value="filters.typeId ?? null"
        :options="typeChoices"
        option-label="label"
        option-value="id"
        placeholder="All types"
        show-clear
        size="small"
        aria-label="Type"
        class="type-filter"
        @update:model-value="(v: string | null) => setFilter('typeId', v)"
      >
        <template #option="{ option }">
          <i :class="iconOf(option)" class="type-icon" :style="{ color: option.color }" aria-hidden="true" />{{
            option.label
          }}
        </template>
      </Select>
      <ToggleButton
        :model-value="!!filters.attentionOnly"
        on-label="Needs attention only"
        off-label="Needs attention only"
        on-icon="pi pi-exclamation-triangle"
        off-icon="pi pi-exclamation-triangle"
        size="small"
        @update:model-value="(v: boolean) => setFilter('attentionOnly', v || undefined)"
      />
      <Select
        :model-value="filters.itemType ?? null"
        :options="itemTypeChoices"
        option-label="label"
        option-value="value"
        placeholder="All items"
        show-clear
        size="small"
        aria-label="Item type"
        @update:model-value="(v: ReportItemType | null) => setFilter('itemType', v)"
      />
      <Select
        :model-value="filters.days ?? null"
        :options="periods"
        option-label="label"
        option-value="value"
        placeholder="Any time"
        show-clear
        size="small"
        aria-label="Period"
        @update:model-value="(v: number | null) => setFilter('days', v)"
      />
      <Select
        :model-value="filters.authorId ?? null"
        :options="authorChoices"
        option-label="label"
        option-value="value"
        placeholder="Anyone"
        show-clear
        filter
        size="small"
        aria-label="Author"
        @update:model-value="(v: string | null) => setFilter('authorId', v)"
      />
      <Select
        :model-value="filters.review ?? null"
        :options="reviewChoices"
        option-label="label"
        option-value="value"
        placeholder="Review: all"
        show-clear
        size="small"
        aria-label="Review"
        data-testid="reports-review"
        @update:model-value="(v: ReviewState | null) => setFilter('review', v)"
      />
      <Button v-if="activeCount" label="Clear" icon="pi pi-filter-slash" size="small" text @click="filters = {}" />
    </FilterBar>
    <ListTable :table="table" what="reports" selectable fixed row-links @select="open">
      <template #empty>
        <FirstSyncNotice v-if="sync.firstSync" />
        <EmptyState
          v-else-if="searching"
          icon="pi pi-filter-slash"
          title="No reports match."
          text="Change or clear the search and the filters."
        />
        <EmptyState v-else-if="nothing" icon="pi pi-megaphone" title="Nothing of this kind is shared with you." />
        <EmptyState
          v-else
          icon="pi pi-megaphone"
          title="No reports yet."
          text="The status reports on the ideas, leads and projects you can read are listed here."
        />
      </template>
      <Column field="item" header="Item" sortable style="width: 16rem">
        <template #body="{ data }">
          <RouterLink :to="itemRoute(data.item)" class="ellipsis item-link" @click.stop>
            <span class="mono muted">{{ itemKey(data.item) }}</span> {{ data.item.title }}
          </RouterLink>
        </template>
      </Column>
      <Column field="type" header="Type" sortable style="width: 13rem">
        <template #body="{ data }">
          <span class="type-cell" :class="{ attention: typeOf(data)?.needsAttention }">
            <i
              :class="iconOf(typeOf(data))"
              class="type-icon"
              :style="{ color: typeOf(data)?.color }"
              aria-hidden="true"
            />
            <span class="ellipsis">{{ typeOf(data)?.name ?? 'Report' }}</span>
            <i
              v-if="typeOf(data)?.needsAttention"
              v-tooltip.top="'Needs attention'"
              role="img"
              class="pi pi-exclamation-triangle"
              aria-label="Needs attention"
            />
          </span>
        </template>
      </Column>
      <Column field="title" header="Title" sortable>
        <template #body="{ data }">
          <div class="title-cell">
            <RouterLink :to="reportRoute(data.item, data.id)" class="strong ellipsis" @click.stop>{{
              data.title
            }}</RouterLink>
            <i
              v-if="data._local?.pending"
              v-tooltip.top="'Not synced yet'"
              role="img"
              class="pi pi-cloud-upload muted"
              aria-label="Not synced yet"
            />
          </div>
          <div class="muted small ellipsis" :title="data.summary">{{ data.summary }}</div>
        </template>
      </Column>
      <Column field="review" header="Review" sortable style="width: 8rem">
        <template #body="{ data }">
          <Tag
            v-if="reviewStateOf(data) === 'pending'"
            icon="pi pi-eye"
            value="To review"
            severity="info"
            data-testid="report-row-to-review"
          />
          <span v-else class="muted small"><i class="pi pi-check-circle" aria-hidden="true" /> Reviewed</span>
        </template>
      </Column>
      <Column field="occurred_on" header="Date" sortable style="width: 8rem">
        <template #body="{ data }">{{ formatDay(data.occurredOn) }}</template>
      </Column>
      <Column field="author" header="Author" sortable style="width: 10rem">
        <template #body="{ data }">
          <span class="ellipsis">{{ authorName(data) }}</span>
        </template>
      </Column>
      <Column field="level" header="Level" sortable style="width: 11rem">
        <template #body="{ data }">
          <Tag
            v-if="levelTag(data.level)"
            :value="levelTag(data.level)!.label"
            :severity="levelTag(data.level)!.severity"
            icon="pi pi-shield"
          />
        </template>
      </Column>
      <template #mobile="{ item }">
        <RouterLink :to="reportRoute(item.item, item.id)" class="mobile-row">
          <span class="strong ellipsis">{{ item.title }}</span>
          <span class="muted small ellipsis">
            <i
              :class="iconOf(typeOf(item))"
              class="type-icon"
              :style="{ color: typeOf(item)?.color }"
              aria-hidden="true"
            />
            <span :class="{ attention: typeOf(item)?.needsAttention }">{{ typeOf(item)?.name ?? 'Report' }}</span>
            · {{ formatDay(item.occurredOn) }} · {{ itemKey(item.item) }} {{ item.item.title }}
            <template v-if="levelTag(item.level)"> · {{ levelTag(item.level)!.label }}</template>
          </span>
        </RouterLink>
      </template>
    </ListTable>
  </div>
</template>

<style scoped>
.type-filter {
  min-width: 10rem;
}

.type-icon {
  margin-right: var(--pgpm-space-2);
}

.type-cell {
  display: flex;
  align-items: center;
  min-width: 0;
}

.type-cell .pi-exclamation-triangle {
  margin-left: var(--pgpm-space-2);
}

.attention {
  color: var(--pgpm-warn);
  font-weight: 600;
}

.title-cell {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.item-link {
  color: inherit;
}

.small {
  font-size: 0.857rem;
}

.mobile-row {
  display: flex;
  flex-direction: column;
  color: inherit;
  text-decoration: none;
}
</style>
