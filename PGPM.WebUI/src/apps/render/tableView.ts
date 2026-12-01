import { formatValue } from '@/components/charts/format'
import { valueAt } from '../elements/checks'
import { shownValue } from '../elements/registry'
import type { TableColumn } from '../elements/tables'

/**
 * What a table that acts shows of its rows (docs/25-apps.md §6.3), without the DOM: the rows the search leaves, sorted,
 * under their groups, a page of them, and the totals. TableElement draws it; tableView.test.ts checks it.
 */

export interface TableRow {
  /** The row's place in the rows given: what its key and its pick are by when it has no id. */
  index: number
  key: string
  row: unknown
  group: string | null
}

export interface TableSort {
  key: string
  desc: boolean
}

export interface TableView {
  /** The rows the search leaves, sorted and grouped. */
  rows: TableRow[]
  /** The rows of the page shown, each with the group heading it opens (the first of its group on the page). */
  page: { row: TableRow; heading: { group: string; count: number } | null }[]
  pages: number
  pageIndex: number
}

/** The key of a sort setting: `'-value'` is value, descending. */
export function sortOf(setting: unknown): TableSort | null {
  if (typeof setting !== 'string' || !setting) return null
  return setting.startsWith('-') ? { key: setting.slice(1), desc: true } : { key: setting, desc: false }
}

/** A row's key: its id where it has one, else its place. */
export const rowKey = (row: unknown, index: number) => {
  const id = row !== null && typeof row === 'object' && !Array.isArray(row) ? (row as { id?: unknown }).id : undefined
  return typeof id === 'string' || typeof id === 'number' ? `id:${id}` : `i:${index}`
}

/** A cell's text as the table shows it: by the column's format, a list joined, a row by its name or title. */
export function cellText(value: unknown, column: Pick<TableColumn, 'format'>): string {
  if (value === null || value === undefined) return ''
  if (column.format && (typeof value === 'number' || typeof value === 'string'))
    return formatValue(value, column.format)
  if (Array.isArray(value) && value.every((v) => typeof v === 'number'))
    return value.length ? `${value.length} values` : ''
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const o = value as Record<string, unknown>
    if (typeof o.name === 'string') return o.name
    if (typeof o.title === 'string') return o.key ? `${String(o.key)} ${o.title}` : o.title
  }
  return shownValue(value)
}

const empty = (value: unknown) => value === null || value === undefined || value === ''

/** Nothing last, numbers by size, text by the user's collation (numbers in it by their size). */
export function compareValues(a: unknown, b: unknown): number {
  if (empty(a) || empty(b)) return empty(a) ? (empty(b) ? 0 : 1) : -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  const text = (v: unknown) => (typeof v === 'object' ? cellText(v, { format: null }) : String(v))
  return text(a).localeCompare(text(b), undefined, { numeric: true, sensitivity: 'base' })
}

export function tableView(
  rows: readonly unknown[],
  columns: readonly TableColumn[],
  options: { query?: string; sort?: TableSort | null; group?: string | null; pageSize?: number; page?: number },
): TableView {
  const q = options.query?.trim().toLocaleLowerCase() ?? ''
  const group = options.group ?? null
  let list: TableRow[] = rows.map((row, index) => ({
    index,
    key: rowKey(row, index),
    row,
    group: group ? cellText(valueAt(row, group), { format: null }) || '—' : null,
  }))
  if (q) {
    list = list.filter(
      ({ row }) =>
        columns.some((c) => cellText(valueAt(row, c.key), c).toLocaleLowerCase().includes(q)) ||
        (group !== null && cellText(valueAt(row, group), { format: null }).toLocaleLowerCase().includes(q)),
    )
  }
  const sort = options.sort
  if (sort) {
    const sign = sort.desc ? -1 : 1
    list = list
      .map((r) => ({ r, v: valueAt(r.row, sort.key) }))
      .sort((a, b) => {
        // Nothing stays last both ways.
        if (empty(a.v) !== empty(b.v)) return empty(a.v) ? 1 : -1
        return sign * compareValues(a.v, b.v) || a.r.index - b.r.index
      })
      .map(({ r }) => r)
  }
  const counts = new Map<string, number>()
  if (group !== null) {
    const order: string[] = []
    for (const r of list) {
      if (!counts.has(r.group!)) order.push(r.group!)
      counts.set(r.group!, (counts.get(r.group!) ?? 0) + 1)
    }
    const rank = new Map(order.map((g, i) => [g, i]))
    list = list
      .map((r, i) => ({ r, i }))
      .sort((a, b) => rank.get(a.r.group!)! - rank.get(b.r.group!)! || a.i - b.i)
      .map(({ r }) => r)
  }
  const size = Math.max(1, Math.floor(options.pageSize ?? 100))
  const pages = Math.max(1, Math.ceil(list.length / size))
  const pageIndex = Math.min(Math.max(0, options.page ?? 0), pages - 1)
  const slice = list.slice(pageIndex * size, pageIndex * size + size)
  const page = slice.map((row, i) => ({
    row,
    heading:
      row.group !== null && (i === 0 || slice[i - 1]!.group !== row.group)
        ? { group: row.group, count: counts.get(row.group)! }
        : null,
  }))
  return { rows: list, page, pages, pageIndex }
}

/** The totals row: per column its sum, average or count over the rows the search leaves, as the column writes it. */
export function tableTotals(
  rows: readonly TableRow[],
  columns: readonly TableColumn[],
  totals: Record<string, unknown> | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {}
  if (!totals) return out
  for (const c of columns) {
    const how = totals[c.key]
    if (how !== 'sum' && how !== 'avg' && how !== 'count') continue
    const values = rows.map((r) => valueAt(r.row, c.key))
    if (how === 'count') {
      out[c.key] = formatValue(values.filter((v) => !empty(v)).length, 'integer')
      continue
    }
    const numbers = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    const sum = numbers.reduce((a, b) => a + b, 0)
    const value = how === 'sum' ? sum : numbers.length ? sum / numbers.length : null
    out[c.key] = value === null ? '' : formatValue(value, c.format ?? 'number')
  }
  return out
}

/** The rows as CSV, the columns' labels first: numbers and text as they are, anything else as the table writes it. */
export function tableRowsCsv(rows: readonly TableRow[], columns: readonly TableColumn[]): string {
  const cell = (value: unknown) => {
    const text =
      typeof value === 'number' || typeof value === 'string' ? String(value) : cellText(value, { format: null })
    return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return [
    columns.map((c) => cell(c.label)).join(','),
    ...rows.map((r) => columns.map((c) => cell(valueAt(r.row, c.key))).join(',')),
  ].join('\n')
}
