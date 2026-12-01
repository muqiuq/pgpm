<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import InputText from 'primevue/inputtext'
import { computed, inject, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import '@/components/charts/charts.css'
import { save, fileName } from '@/components/charts/download'
import { colourClass, isColourName } from '@/components/charts/format'
import SparkChart from '@/components/charts/kinds/SparkChart.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { initials } from '@/maps/cards'
import { isTarget, valueAt } from '../elements/checks'
import type { Declaration } from '../elements/registry'
import { TABLE_ROW_LIMIT, tableColumnsOf, type TableColumn } from '../elements/tables'
import { screenContextKey } from './context'
import { pressWith, setSelection } from './selection'
import { cellText, sortOf, tableRowsCsv, tableTotals, tableView, type TableSort } from './tableView'
import { openTarget } from './target'

/**
 * A table (PLM's, grown into one that acts, docs/25-apps.md §6.3): rows of objects or of lists; columns by key or as
 * `{ key, label, format, width, align, link, cell, tone }`, a key a path (`status.name`) where the row has no such key.
 * Sorting (the declared one, then a click on a header), a search box, groups with counts, totals, pages, a sticky header,
 * frozen columns, rows picked for the next press (`pgpm.selection`), a row's click (`onRow`, a press with `pgpm.row`, or
 * `link`), a row's own buttons, and *Download CSV*. At most 5,000 rows.
 */
const props = defineProps<{ d: Declaration }>()
const ctx = inject(screenContextKey)!
const me = Symbol('table')

const allRows = computed(() => (Array.isArray(props.d.rows) ? (props.d.rows as unknown[]) : []))
const rows = computed(() => allRows.value.slice(0, TABLE_ROW_LIMIT))
const columns = computed(() => tableColumnsOf(props.d, rows.value))
const named = computed(() => Array.isArray(props.d.columns) || rows.value.some((row) => !Array.isArray(row)))

const query = ref('')
const sort = ref<TableSort | null>(sortOf(props.d.sort))
const page = ref(0)
watch(
  () => props.d.sort,
  (setting) => (sort.value = sortOf(setting)),
)
watch([query, sort], () => (page.value = 0))

const pageSize = computed(() => (typeof props.d.pageSize === 'number' ? props.d.pageSize : 100))
const group = computed(() => (typeof props.d.group === 'string' ? props.d.group : null))
const view = computed(() =>
  tableView(rows.value, columns.value, {
    query: query.value,
    sort: sort.value,
    group: group.value,
    pageSize: pageSize.value,
    page: page.value,
  }),
)
const totals = computed(() =>
  tableTotals(view.value.rows, columns.value, props.d.totals as Record<string, unknown> | null | undefined),
)
const hasTotals = computed(() => Object.keys(totals.value).length > 0)

// --- picking rows ---

const selectable = computed(() => props.d.select === 'many')
const picked = ref(new Set<string>())
watch(rows, (now) => {
  // Picks of rows that are still there stay picked.
  const keys = new Set(tableView(now, [], {}).rows.map((r) => r.key))
  picked.value = new Set([...picked.value].filter((k) => keys.has(k)))
})
watch(picked, () => {
  const byKey = new Map(tableView(rows.value, [], {}).rows.map((r) => [r.key, r.row]))
  setSelection(
    ctx,
    me,
    [...picked.value].map((k) => byKey.get(k)),
  )
})
onBeforeUnmount(() => setSelection(ctx, me, []))
function pick(key: string, on: boolean) {
  const next = new Set(picked.value)
  if (on) next.add(key)
  else next.delete(key)
  picked.value = next
}
const shownKeys = computed(() => view.value.rows.map((r) => r.key))
const allPicked = computed(() => shownKeys.value.length > 0 && shownKeys.value.every((k) => picked.value.has(k)))
function pickAll(on: boolean) {
  const next = new Set(picked.value)
  for (const key of shownKeys.value) {
    if (on) next.add(key)
    else next.delete(key)
  }
  picked.value = next
}

// --- acting on a row ---

const actions = computed(() =>
  (Array.isArray(props.d.actions) ? (props.d.actions as { name: string; label?: string }[]) : []).map((a) => ({
    name: a.name,
    label: a.label ?? a.name,
  })),
)
const rowAct = computed(() => typeof props.d.onRow === 'string' || typeof props.d.link === 'string')
function linkOf(row: unknown, key: string | null): string | null {
  if (!key) return null
  const target = valueAt(row, key)
  return isTarget(target) ? target : null
}
function act(row: unknown, event?: Event) {
  if ((event?.target as HTMLElement | null)?.closest?.('a, button, input, .p-checkbox')) return
  if (typeof props.d.onRow === 'string') {
    if (!ctx.disabled.value) pressWith(ctx, props.d.onRow, { row })
  } else {
    const to = linkOf(row, typeof props.d.link === 'string' ? props.d.link : null)
    if (to) openTarget(ctx, to)
  }
}
function follow(event: MouseEvent, to: string) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  openTarget(ctx, to)
}

// --- sorting by a header ---

function sortBy(column: TableColumn) {
  const now = sort.value
  sort.value =
    now?.key === column.key ? (now.desc ? null : { key: column.key, desc: true }) : { key: column.key, desc: false }
}
const ariaSort = (column: TableColumn) =>
  sort.value?.key === column.key ? (sort.value.desc ? 'descending' : 'ascending') : 'none'

// --- cells ---

function toneOf(row: unknown, column: TableColumn): string | null {
  if (!column.tone) return null
  const value = valueAt(row, column.tone.key)
  const tone = column.tone.map[String(value)]
  return isColourName(tone) ? colourClass(tone) : null
}
const numeric = (value: unknown) => typeof value === 'number'
const alignOf = (column: TableColumn, value?: unknown) => column.align ?? (numeric(value) ? 'right' : 'left')
function progressShare(value: unknown, column: TableColumn): number {
  if (typeof value !== 'number') return 0
  const share = column.format === 'percent' ? value : value / 100
  return Math.max(0, Math.min(1, share))
}
const sparkValues = (value: unknown) =>
  Array.isArray(value) ? value.filter((v): v is number => typeof v === 'number') : []
function itemOf(value: unknown): { text: string; url: string | null } {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const o = value as Record<string, unknown>
    return { text: cellText(o, { format: null }), url: isTarget(o.url) ? (o.url as string) : null }
  }
  return { text: cellText(value, { format: null }), url: null }
}
const personName = (value: unknown) => cellText(value, { format: null })

// --- frozen columns: each sticks where the ones before it end ---

const head = useTemplateRef<HTMLTableRowElement>('head')
const frozen = computed(() =>
  Math.min(columns.value.length, typeof props.d.frozenColumns === 'number' ? props.d.frozenColumns : 0),
)
const lefts = ref<number[]>([])
async function measure() {
  if (!frozen.value) return (lefts.value = [])
  await nextTick()
  const cells = head.value ? [...head.value.children] : []
  const out: number[] = []
  let at = 0
  for (const cell of cells) {
    out.push(at)
    at += (cell as HTMLElement).offsetWidth
  }
  lefts.value = out
}
watch([columns, frozen, () => view.value.page], () => void measure(), { immediate: true })
/** The style of the cell at a place (the pick column counts): sticky for frozen columns. */
const lead = computed(() => (selectable.value ? 1 : 0))
function stuck(place: number) {
  if (place >= frozen.value + lead.value) return undefined
  return { position: 'sticky' as const, left: `${lefts.value[place] ?? 0}px`, zIndex: 1 }
}

// --- download ---

function download() {
  const name = fileName(typeof props.d.title === 'string' ? props.d.title : '', 'table')
  save(
    `${name}.csv`,
    new Blob([`﻿${tableRowsCsv(view.value.rows, columns.value)}`], { type: 'text/csv;charset=utf-8' }),
  )
}
const columnCount = computed(() => columns.value.length + lead.value + (actions.value.length ? 1 : 0))
const emptyText = computed(() =>
  query.value && rows.value.length
    ? 'No rows match the search.'
    : typeof props.d.empty === 'string'
      ? props.d.empty
      : 'No rows.',
)
const range = computed(() => {
  const from = view.value.pageIndex * pageSize.value
  return `${from + 1}–${Math.min(view.value.rows.length, from + pageSize.value)} of ${view.value.rows.length}`
})
</script>

<template>
  <div class="app-table" data-test="app-table-wrap">
    <div v-if="d.title || d.search || rows.length" class="toolbar">
      <span v-if="d.title" class="title">{{ String(d.title) }}</span>
      <InputText
        v-if="d.search"
        v-model="query"
        type="search"
        size="small"
        placeholder="Search"
        aria-label="Search the table"
        data-test="table-search"
      />
      <span class="spacer" />
      <span v-if="selectable && picked.size" class="muted picked" data-test="table-picked"
        >{{ picked.size }} picked</span
      >
      <Button
        v-if="rows.length"
        icon="pi pi-download"
        size="small"
        text
        aria-label="Download CSV"
        title="Download CSV"
        data-test="table-csv"
        @click="download"
      />
    </div>
    <div class="scroll" :class="{ sticky: d.stickyHeader === true }">
      <table data-test="app-table" :aria-label="typeof d.title === 'string' ? d.title : undefined">
        <thead v-if="named">
          <tr ref="head">
            <th v-if="selectable" scope="col" class="pick" :style="stuck(0)">
              <Checkbox
                binary
                :model-value="allPicked"
                aria-label="Pick all rows"
                :disabled="!shownKeys.length"
                @update:model-value="pickAll($event === true)"
              />
            </th>
            <th
              v-for="(c, i) in columns"
              :key="c.key"
              scope="col"
              :aria-sort="ariaSort(c)"
              :style="[
                { width: c.width ? `${c.width}px` : undefined, textAlign: c.align ?? undefined },
                stuck(i + lead),
              ]"
            >
              <button type="button" class="sort" :data-sort="c.key" @click="sortBy(c)">
                {{ c.label }}
                <i
                  class="pi"
                  :class="
                    sort?.key === c.key
                      ? sort.desc
                        ? 'pi-sort-amount-down'
                        : 'pi-sort-amount-up-alt'
                      : 'pi-sort-alt dim'
                  "
                  aria-hidden="true"
                />
              </button>
            </th>
            <th v-if="actions.length" scope="col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="!view.rows.length">
            <td :colspan="columnCount" class="muted empty" data-test="table-empty">{{ emptyText }}</td>
          </tr>
          <template v-for="{ row: r, heading } in view.page" :key="r.key">
            <tr v-if="heading" class="group-row">
              <th :colspan="columnCount" scope="rowgroup">
                {{ heading.group }} <span class="muted">({{ heading.count }})</span>
              </th>
            </tr>
            <tr
              :class="{ act: rowAct, picked: picked.has(r.key) }"
              :tabindex="rowAct ? 0 : undefined"
              :data-row="r.index"
              @click="rowAct && act(r.row, $event)"
              @keydown.enter="rowAct && act(r.row, $event)"
            >
              <td v-if="selectable" class="pick" :style="stuck(0)">
                <Checkbox
                  binary
                  :model-value="picked.has(r.key)"
                  :aria-label="`Pick row ${r.index + 1}`"
                  @update:model-value="pick(r.key, $event === true)"
                />
              </td>
              <td
                v-for="(c, i) in columns"
                :key="c.key"
                :class="[toneOf(r.row, c), { toned: !!toneOf(r.row, c) && c.cell === 'text' }]"
                :style="[{ textAlign: alignOf(c, valueAt(r.row, c.key)) }, stuck(i + lead)]"
              >
                <template v-if="c.cell === 'badge'">
                  <span
                    v-if="cellText(valueAt(r.row, c.key), c)"
                    class="badge"
                    :class="toneOf(r.row, c) ?? 'chart-tone-neutral'"
                  >
                    {{ cellText(valueAt(r.row, c.key), c) }}
                  </span>
                </template>
                <span v-else-if="c.cell === 'progress'" class="progress">
                  <span class="track" :class="toneOf(r.row, c) ?? 'chart-tone-info'">
                    <span class="fill" :style="{ width: `${progressShare(valueAt(r.row, c.key), c) * 100}%` }" />
                  </span>
                  <span class="figure">{{ cellText(valueAt(r.row, c.key), c) }}</span>
                </span>
                <SparkChart
                  v-else-if="c.cell === 'sparkline'"
                  :values="sparkValues(valueAt(r.row, c.key))"
                  :colour="toneOf(r.row, c) ?? 'chart-c0'"
                  :label="c.label"
                />
                <span v-else-if="c.cell === 'person'" class="person">
                  <span v-if="personName(valueAt(r.row, c.key))" class="avatar" aria-hidden="true">
                    {{ initials(personName(valueAt(r.row, c.key))) }}
                  </span>
                  {{ personName(valueAt(r.row, c.key)) }}
                </span>
                <RelativeTime
                  v-else-if="c.cell === 'date-relative'"
                  :value="(valueAt(r.row, c.key) as string | null) ?? null"
                  empty=""
                />
                <template v-else-if="c.cell === 'item'">
                  <a
                    v-if="itemOf(valueAt(r.row, c.key)).url"
                    :href="itemOf(valueAt(r.row, c.key)).url!"
                    @click="follow($event, itemOf(valueAt(r.row, c.key)).url!)"
                  >
                    {{ itemOf(valueAt(r.row, c.key)).text }}
                  </a>
                  <bdi v-else>{{ itemOf(valueAt(r.row, c.key)).text }}</bdi>
                </template>
                <a
                  v-else-if="linkOf(r.row, c.link)"
                  :href="linkOf(r.row, c.link)!"
                  :target="/^https:/i.test(linkOf(r.row, c.link)!) ? '_blank' : undefined"
                  :rel="/^https:/i.test(linkOf(r.row, c.link)!) ? 'noopener noreferrer' : undefined"
                  @click="follow($event, linkOf(r.row, c.link)!)"
                >
                  {{ cellText(valueAt(r.row, c.key), c) }}
                </a>
                <bdi v-else>{{ cellText(valueAt(r.row, c.key), c) }}</bdi>
              </td>
              <td v-if="actions.length" class="row-actions">
                <Button
                  v-for="a in actions"
                  :key="a.name"
                  :label="a.label"
                  size="small"
                  text
                  :data-button="a.name"
                  :disabled="ctx.disabled.value"
                  @click.stop="pressWith(ctx, a.name, { row: r.row })"
                />
              </td>
            </tr>
          </template>
        </tbody>
        <tfoot v-if="hasTotals && view.rows.length">
          <tr data-test="table-totals">
            <td v-if="selectable" :style="stuck(0)" />
            <td
              v-for="(c, i) in columns"
              :key="c.key"
              :style="[{ textAlign: c.align ?? (totals[c.key] ? 'right' : 'left') }, stuck(i + lead)]"
            >
              {{ totals[c.key] ?? (i === 0 ? 'Total' : '') }}
            </td>
            <td v-if="actions.length" />
          </tr>
        </tfoot>
      </table>
    </div>
    <div v-if="view.pages > 1" class="pager" data-test="table-pager">
      <Button
        icon="pi pi-angle-left"
        text
        size="small"
        aria-label="Previous page"
        :disabled="view.pageIndex === 0"
        @click="page = view.pageIndex - 1"
      />
      <span class="muted">{{ range }}</span>
      <Button
        icon="pi pi-angle-right"
        text
        size="small"
        aria-label="Next page"
        :disabled="view.pageIndex >= view.pages - 1"
        @click="page = view.pageIndex + 1"
      />
    </div>
    <p v-if="allRows.length > rows.length" class="muted cut">
      The first {{ rows.length }} of {{ allRows.length }} rows are shown.
    </p>
  </div>
</template>

<style scoped>
.app-table {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  max-width: 100%;
  min-width: 0;
}

.toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2);
}

.toolbar .title {
  font-weight: 600;
}

.spacer {
  flex: 1;
}

.picked {
  font-size: 0.857rem;
}

.scroll {
  overflow-x: auto;
  max-width: 100%;
}

.scroll.sticky {
  max-height: 70vh;
  overflow-y: auto;
}

.scroll.sticky thead th {
  position: sticky;
  top: 0;
  z-index: 2;
}

table {
  border-collapse: separate;
  border-spacing: 0;
  width: 100%;
  font-size: 0.929rem;
}

th,
td {
  padding: 4px var(--pgpm-space-2);
  border-bottom: 1px solid var(--pgpm-border);
  text-align: left;
  vertical-align: top;
  background: var(--pgpm-panel);
}

thead th {
  color: var(--pgpm-muted);
  font-weight: 500;
  white-space: nowrap;
}

.sort {
  all: unset;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.sort:focus-visible {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 2px;
}

.sort .pi {
  font-size: 0.75rem;
}

.dim {
  opacity: 0.35;
}

td {
  font-variant-numeric: tabular-nums;
}

.pick {
  width: 2rem;
}

tr.act {
  cursor: pointer;
}

tr.act:hover td,
tr.act:focus-visible td,
tr.picked td {
  background: color-mix(in srgb, var(--p-primary-color) 7%, var(--pgpm-panel));
}

tr.act:focus-visible {
  outline: 2px solid var(--p-primary-color);
  outline-offset: -2px;
}

.group-row th {
  font-weight: 600;
  background: var(--pgpm-bg);
}

td.toned {
  box-shadow: inset 3px 0 0 var(--chart);
}

.badge {
  display: inline-block;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 0.857rem;
  background: color-mix(in srgb, var(--chart) 16%, var(--pgpm-panel));
  border: 1px solid color-mix(in srgb, var(--chart) 45%, transparent);
  white-space: nowrap;
}

.progress {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 7rem;
}

.track {
  flex: 1;
  height: 6px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--chart) 18%, transparent);
  overflow: hidden;
}

.fill {
  display: block;
  height: 100%;
  background: var(--chart);
}

.figure {
  font-size: 0.857rem;
  white-space: nowrap;
}

.person {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--p-primary-color) 16%, var(--pgpm-panel));
  font-size: 0.643rem;
  font-weight: 600;
}

.row-actions {
  white-space: nowrap;
  text-align: right;
}

tfoot td {
  font-weight: 600;
  border-top: 2px solid var(--pgpm-border);
}

.empty {
  text-align: center;
  padding: var(--pgpm-space-3);
}

.pager {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--pgpm-space-1);
  font-size: 0.857rem;
}

.cut {
  margin: var(--pgpm-space-1) 0 0;
  font-size: 0.857rem;
}
</style>
