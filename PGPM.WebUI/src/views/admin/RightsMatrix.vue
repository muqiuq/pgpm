<script setup lang="ts">
import { keepPreviousData, useQuery } from '@tanstack/vue-query'
import Button from 'primevue/button'
import IconField from 'primevue/iconfield'
import InputIcon from 'primevue/inputicon'
import InputText from 'primevue/inputtext'
import Popover from 'primevue/popover'
import ProgressSpinner from 'primevue/progressspinner'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { computed, nextTick, ref, watch } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import type { Schemas } from '@/api/client'
import { levelLabel, levelOrder, objectAccess, shareAreas, sourceLabel } from '@/api/objectAccess'
import ErrorState from '@/components/ErrorState.vue'
import FilterBar from '@/components/FilterBar.vue'

/**
 * *Groups & Rights → Rights matrices* (doc 26 §4), read-only: groups as rows, users or the objects of a type as columns,
 * both searched and paged on the server (`GET /groups/matrix`, the visible rectangle in one request). A cell is the
 * membership or the highest access the group contributes, with its sources; clicking it explains them and links to
 * where they change.
 */
type Cell = Schemas['MatrixCell']
type Group = Schemas['MatrixGroup']
type Column = Schemas['MatrixColumn']

const axis = ref<string>('Users')
const axes = ['Users', ...shareAreas].map((a) => ({ value: a, label: `Groups × ${a}` }))
const groupSearch = ref('')
const columnSearch = ref('')
const groupPage = ref(1)
const columnPage = ref(1)
watch(groupSearch, () => (groupPage.value = 1))
watch([axis, columnSearch], () => (columnPage.value = 1))
watch(axis, () => (columnSearch.value = ''))

const matrix = useQuery({
  queryKey: computed(() => [
    'rightsMatrix',
    axis.value,
    groupPage.value,
    columnPage.value,
    groupSearch.value,
    columnSearch.value,
  ]),
  queryFn: async () => {
    const shown = axis.value
    const result = await objectAccess.matrix(
      shown,
      groupPage.value,
      columnPage.value,
      groupSearch.value,
      columnSearch.value,
    )
    return { ...result, axis: shown }
  },
  placeholderData: keepPreviousData,
})
const data = computed(() => matrix.data.value)
// The axis of the data shown: while another one loads, the previous matrix stays as it was.
const shownAxis = computed(() => data.value?.axis ?? axis.value)
const users = computed(() => shownAxis.value === 'Users')
const apps = computed(() => shownAxis.value === 'Apps')
const pages = (p: { pageSize: number; totalCount: number } | undefined) =>
  Math.max(1, Math.ceil((p?.totalCount ?? 0) / (p?.pageSize || 1)))

const cells = computed(() => {
  const at = new Map<string, Cell[]>()
  for (const cell of data.value?.cells ?? []) {
    const key = `${cell.groupId}:${cell.columnId}`
    at.set(key, [...(at.get(key) ?? []), cell])
  }
  return at
})
const grantsAt = (group: string, column: string) => cells.value.get(`${group}:${column}`) ?? []
function highest(grants: Cell[]) {
  return levelOrder.findLast((level) => grants.some((g) => g.access === level)) ?? 'none'
}
function cellText(group: Group, grants: Cell[]) {
  if (users.value) return grants.length ? (group.managedByEntra ? 'Member · Entra' : 'Member') : 'No membership'
  const level = highest(grants)
  return level !== 'none'
    ? `${levelLabel(level, apps.value)} · ${grants.map((g) => sourceLabel(g.source)).join(', ')}`
    : 'No group access'
}

const objectPath = (column: Column) => `/${shownAxis.value.toLowerCase()}/${column.id}`
function changeAt(group: Group, column: Column, source?: string): RouteLocationRaw {
  if (users.value || source === 'member') return { name: 'group', params: { id: group.id }, hash: '#members-title' }
  if (source === 'default') return { name: 'group', params: { id: group.id }, hash: '#default-share-title' }
  if (source === 'manageAll') return { name: 'group', params: { id: group.id }, hash: '#rights-title' }
  return objectPath(column)
}
function changeLabel(source?: string) {
  if (users.value || source === 'member') return 'Members of the group'
  if (source === 'default') return 'Default Share of the group'
  if (source === 'manageAll') return 'Rights of the group'
  return `Sharing of the ${shownAxis.value === 'Initiatives' ? 'initiative' : shownAxis.value.slice(0, -1).toLowerCase()}`
}

const panel = ref<InstanceType<typeof Popover> | null>(null)
const open = ref<{ group: Group; column: Column; grants: Cell[] } | null>(null)
async function explain(event: Event, group: Group, column: Column) {
  const target = event.currentTarget as HTMLElement
  const same = open.value?.group.id === group.id && open.value.column.id === column.id
  if (open.value) panel.value?.hide()
  // The panel aligns when it opens, so another cell closes it first; the click must have passed before it opens, or
  // the panel takes it for a click outside.
  await nextTick()
  if (same) return
  open.value = { group, column, grants: grantsAt(group.id, column.id) }
  panel.value?.show({ currentTarget: target } as unknown as Event, target)
}
</script>

<template>
  <div class="matrix">
    <FilterBar v-model:search="groupSearch" placeholder="Search groups">
      <Select
        v-model="axis"
        :options="axes"
        option-label="label"
        option-value="value"
        size="small"
        aria-label="Matrix"
        data-testid="matrix-axis"
      />
      <IconField class="column-search">
        <InputIcon class="pi pi-search" />
        <InputText
          v-model="columnSearch"
          size="small"
          :placeholder="`Search ${axis.toLowerCase()}`"
          :aria-label="`Search ${axis.toLowerCase()}`"
          fluid
        />
      </IconField>
    </FilterBar>

    <ErrorState
      v-if="matrix.isError.value"
      :error="matrix.error.value"
      what="the rights matrix"
      @retry="matrix.refetch()"
    />
    <div v-else-if="!data" class="center"><ProgressSpinner style="width: 32px; height: 32px" /></div>
    <section v-else class="panel" aria-label="Rights matrix" :class="{ loading: matrix.isFetching.value }">
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col" class="corner">Group</th>
              <th
                v-for="c in data.columns.items"
                :key="c.id"
                scope="col"
                :title="[c.key, c.name].filter(Boolean).join(' ')"
              >
                <div class="column-head">
                  <span v-if="c.key && c.key !== c.name" class="mono muted ellipsis">{{ c.key }}</span>
                  <span class="ellipsis">{{ c.name }}</span>
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="g in data.groups.items" :key="g.id">
              <th scope="row">
                <RouterLink :to="{ name: 'group', params: { id: g.id } }" class="ellipsis group-link">{{
                  g.name
                }}</RouterLink>
              </th>
              <td v-for="c in data.columns.items" :key="c.id">
                <button
                  type="button"
                  class="cell"
                  :class="{ empty: !grantsAt(g.id, c.id).length }"
                  :aria-label="`${g.name}, ${c.name}: ${cellText(g, grantsAt(g.id, c.id))}`"
                  :aria-expanded="open?.group.id === g.id && open?.column.id === c.id"
                  @click="explain($event, g, c)"
                >
                  <template v-if="!grantsAt(g.id, c.id).length"><span aria-hidden="true">–</span></template>
                  <template v-else-if="users">
                    <i class="pi pi-check" aria-hidden="true" />
                    <small v-if="g.managedByEntra" class="muted">Entra</small>
                  </template>
                  <template v-else>
                    <Tag :value="levelLabel(highest(grantsAt(g.id, c.id)), apps)" severity="secondary" />
                    <small class="muted ellipsis">{{
                      grantsAt(g.id, c.id)
                        .map((x) => sourceLabel(x.source))
                        .join(', ')
                    }}</small>
                  </template>
                </button>
              </td>
            </tr>
            <tr v-if="!data.groups.items.length || !data.columns.items.length">
              <td :colspan="data.columns.items.length + 1" class="muted none">
                {{ !data.groups.items.length ? 'No group found.' : `No ${shownAxis.toLowerCase()} found.` }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="footer">
        <div class="pager">
          <Button
            icon="pi pi-angle-left"
            text
            size="small"
            :disabled="groupPage <= 1"
            aria-label="Previous groups"
            @click="groupPage--"
          />
          <span class="muted">Groups {{ groupPage }} / {{ pages(data.groups) }} · {{ data.groups.totalCount }}</span>
          <Button
            icon="pi pi-angle-right"
            text
            size="small"
            :disabled="groupPage >= pages(data.groups)"
            aria-label="Next groups"
            @click="groupPage++"
          />
        </div>
        <div class="pager">
          <Button
            icon="pi pi-angle-left"
            text
            size="small"
            :disabled="columnPage <= 1"
            :aria-label="`Previous ${shownAxis.toLowerCase()}`"
            @click="columnPage--"
          />
          <span class="muted"
            >{{ shownAxis }} {{ columnPage }} / {{ pages(data.columns) }} · {{ data.columns.totalCount }}</span
          >
          <Button
            icon="pi pi-angle-right"
            text
            size="small"
            :disabled="columnPage >= pages(data.columns)"
            :aria-label="`Next ${shownAxis.toLowerCase()}`"
            @click="columnPage++"
          />
        </div>
      </div>
    </section>

    <Popover ref="panel" @hide="open = null">
      <div v-if="open" class="explain" data-testid="matrix-cell">
        <div class="explain-title">
          <span class="ellipsis">{{ open.group.name }}</span>
          <i class="pi pi-times muted" aria-hidden="true" />
          <span class="ellipsis"
            ><span v-if="open.column.key" class="mono muted">{{ open.column.key }}</span> {{ open.column.name }}</span
          >
        </div>
        <ul v-if="open.grants.length" class="sources">
          <li v-for="grant in open.grants" :key="grant.source">
            <span class="source">
              <template v-if="users">{{
                open.group.managedByEntra ? 'Member through the Entra app role' : 'Member, added here'
              }}</template>
              <template v-else>
                <Tag v-if="grant.access" :value="levelLabel(grant.access, apps)" severity="secondary" />
                {{ sourceLabel(grant.source) }}
              </template>
            </span>
            <RouterLink :to="changeAt(open.group, open.column, grant.source)" @click="panel?.hide()"
              >{{ changeLabel(grant.source) }} <i class="pi pi-arrow-right" aria-hidden="true"
            /></RouterLink>
          </li>
        </ul>
        <template v-else>
          <p class="muted">
            {{
              users
                ? 'Not a member.'
                : 'This group contributes no access. Direct shares, owners and assignments are in the sharing.'
            }}
          </p>
          <RouterLink :to="changeAt(open.group, open.column)" @click="panel?.hide()"
            >{{ changeLabel() }} <i class="pi pi-arrow-right" aria-hidden="true"
          /></RouterLink>
        </template>
      </div>
    </Popover>
  </div>
</template>

<style scoped>
.matrix {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
}

.column-search {
  width: 14rem;
}

.center {
  display: flex;
  justify-content: center;
  padding: var(--pgpm-space-6);
}

.loading .scroll {
  opacity: 0.6;
}

.scroll {
  overflow-x: auto;
}

table {
  border-collapse: collapse;
  width: 100%;
}

th,
td {
  text-align: left;
  padding: var(--pgpm-space-1) var(--pgpm-space-2);
  border-bottom: 1px solid var(--pgpm-border);
  vertical-align: middle;
}

thead th {
  font-weight: 600;
  min-height: 40px;
  padding-block: var(--pgpm-space-2);
  max-width: 11rem;
}

tbody tr:last-child > * {
  border-bottom: none;
}

tbody th {
  font-weight: 500;
  max-width: 14rem;
}

.corner,
tbody th {
  position: sticky;
  left: 0;
  z-index: 1;
  background: var(--pgpm-panel);
  border-right: 1px solid var(--pgpm-border);
}

.column-head {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;
}

.column-head .mono {
  font-size: 0.857rem;
  font-weight: 400;
}

.group-link {
  display: block;
  color: var(--pgpm-text);
}

.cell {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  width: 100%;
  min-width: 7rem;
  min-height: 32px;
  padding: 0 var(--pgpm-space-2);
  border: 1px solid transparent;
  border-radius: var(--p-border-radius-sm);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.cell:hover,
.cell[aria-expanded='true'] {
  background: var(--p-content-hover-background);
  border-color: var(--pgpm-border);
}

.cell:focus-visible {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 1px;
}

.cell.empty {
  color: var(--pgpm-muted);
}

.cell .pi-check {
  color: var(--p-primary-color);
}

.none {
  padding: var(--pgpm-space-4);
  text-align: center;
}

.footer {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2);
  padding: var(--pgpm-space-1) var(--pgpm-space-2);
  border-top: 1px solid var(--pgpm-border);
}

.pager {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-1);
}

.explain {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  max-width: 22rem;
}

.explain-title {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  font-weight: 600;
  min-width: 0;
}

.explain-title .pi {
  font-size: 0.7rem;
}

.explain p {
  margin: 0;
}

.sources {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.sources li {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
}

.source {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

@media (max-width: 599px) {
  .column-search {
    flex: 1 1 auto;
    width: auto;
  }
}
</style>
