import { isColourName, isFormat } from '@/components/charts/format'
import {
  absent,
  flagProblem,
  handlerProblem,
  isNumber,
  isPath,
  isRecord,
  isText,
  nameProblem,
  numberProblem,
  optionalText,
  type Declaration,
} from './checks'

/**
 * PLM's table grown into one that acts (docs/25-apps.md §6.3; PLM doc 33's gap "Tables that act"): columns with labels,
 * formats, links, cells of their own (a badge, a bar, a sparkline …) and tones by rule; sorting, paging, a search box,
 * groups with counts, totals, a sticky header, frozen columns; rows that can be picked (`pgpm.selection`), clicked
 * (`onRow`, a press with `pgpm.row`) or carry their own buttons (`actions`). No functions cross the sandbox: a tone is a
 * rule `{ key, map }` or a column of its own.
 */

export const TABLE_SETTINGS = [
  'title',
  'sort',
  'pageSize',
  'search',
  'group',
  'totals',
  'stickyHeader',
  'frozenColumns',
  'select',
  'onRow',
  'link',
  'actions',
  'empty',
] as const

/** The most rows a table shows (docs/25 §5.4): paged on the page. */
export const TABLE_ROW_LIMIT = 5000

export const CELLS = ['text', 'badge', 'progress', 'sparkline', 'person', 'date-relative', 'item'] as const
export type CellKind = (typeof CELLS)[number]

export interface TableColumn {
  key: string
  label: string
  format: string | null
  width: number | null
  align: 'left' | 'right' | 'center' | null
  /** The key of the row that holds the path or URL this column's cell opens. */
  link: string | null
  cell: CellKind
  tone: { key: string; map: Record<string, string> } | null
}

/** A table's columns, as declared (keys or objects), or the keys of its rows as they first appear. */
export function tableColumnsOf(d: Declaration, rows: readonly unknown[]): TableColumn[] {
  const plain = (key: string): TableColumn => ({
    key,
    label: key,
    format: null,
    width: null,
    align: null,
    link: null,
    cell: 'text',
    tone: null,
  })
  if (!Array.isArray(d.columns)) {
    const keys: string[] = []
    const seen = new Set<string>()
    for (const row of rows) {
      const own = Array.isArray(row) ? row.map((_, i) => String(i)) : isRecord(row) ? Object.keys(row) : []
      for (const key of own) if (!seen.has(key) && (seen.add(key), true)) keys.push(key)
    }
    return keys.map(plain)
  }
  return (d.columns as unknown[]).map((c) => {
    if (isText(c) || isNumber(c)) return plain(String(c))
    const o = c as Record<string, unknown>
    return {
      key: String(o.key),
      label: isText(o.label) ? o.label : String(o.key),
      format: isText(o.format) ? o.format : null,
      width: isNumber(o.width) ? o.width : null,
      align: o.align === 'left' || o.align === 'right' || o.align === 'center' ? o.align : null,
      link: isText(o.link) ? o.link : null,
      cell: (CELLS as readonly unknown[]).includes(o.cell) ? (o.cell as CellKind) : 'text',
      tone:
        isRecord(o.tone) && isText(o.tone.key) && isRecord(o.tone.map)
          ? { key: o.tone.key, map: o.tone.map as Record<string, string> }
          : null,
    }
  })
}

function columnProblem(c: unknown): string | null {
  if (isText(c) || isNumber(c)) return null
  if (!isRecord(c)) return "each column must be a key, such as 'title', or { key, label, format, … }."
  if (!(isText(c.key) || isNumber(c.key))) return 'each column object needs its key.'
  if (!absent(c.label) && !isText(c.label)) return 'a column label must be text.'
  if (!absent(c.format) && !isFormat(c.format))
    return 'a column format must be one such as number, percent, money or date.'
  if (!absent(c.width) && !(isNumber(c.width) && c.width > 0)) return 'a column width must be a number of px.'
  if (!absent(c.align) && !['left', 'right', 'center'].includes(c.align as string))
    return "a column's align must be 'left', 'right' or 'center'."
  if (!absent(c.link) && !isPath(c.link)) return "a column's link must be the key of a row's path, such as 'url'."
  if (!absent(c.cell) && !(CELLS as readonly unknown[]).includes(c.cell))
    return `a column's cell must be one of ${CELLS.join(', ')}.`
  if (!absent(c.tone)) {
    if (!isRecord(c.tone) || !isPath(c.tone.key) || !isRecord(c.tone.map))
      return "a column's tone must be { key, map: { value: tone } }."
    if (!Object.values(c.tone.map).every(isColourName))
      return 'the tones of a column must be colour names: neutral, info, success, warn, danger or c0…c9.'
  }
  return null
}

export function tableProblems(d: Declaration): (string | null)[] {
  return [
    Array.isArray(d.rows) && d.rows.every((row) => row !== null && typeof row === 'object')
      ? null
      : 'rows must be a list of objects or of lists.',
    absent(d.columns)
      ? null
      : Array.isArray(d.columns) && d.columns.length <= 50
        ? (d.columns.map(columnProblem).find((p) => p) ?? null)
        : 'columns must be a list of at most 50 keys or column objects.',
    optionalText(d, 'title'),
    absent(d.sort) || (isText(d.sort) && isPath(d.sort.replace(/^-/, '')))
      ? null
      : "sort must be a column's key, '-' first for descending: '-value'.",
    numberProblem(d, 'pageSize'),
    isNumber(d.pageSize) && (d.pageSize < 1 || d.pageSize > 500) ? 'pageSize must be from 1 to 500.' : null,
    flagProblem(d, 'search'),
    absent(d.group) || isPath(d.group) ? null : "group must be a key of the rows, such as 'status.name'.",
    absent(d.totals) ||
    (isRecord(d.totals) && Object.values(d.totals).every((t) => t === 'sum' || t === 'avg' || t === 'count'))
      ? null
      : "totals must be { key: 'sum' | 'avg' | 'count' }.",
    flagProblem(d, 'stickyHeader'),
    absent(d.frozenColumns) || (isNumber(d.frozenColumns) && d.frozenColumns >= 0 && d.frozenColumns <= 3)
      ? null
      : 'frozenColumns must be 0 to 3.',
    absent(d.select) || d.select === 'many' || d.select === 'none' ? null : "select must be 'many' (or 'none').",
    handlerProblem(d, 'onRow'),
    absent(d.link) || isPath(d.link) ? null : "link must be the key of the rows' paths, such as 'url'.",
    absent(d.actions) ||
    (Array.isArray(d.actions) &&
      d.actions.length <= 4 &&
      d.actions.every(
        (a) => isRecord(a) && !nameProblem(a.name) && a.name !== 'run' && (absent(a.label) || isText(a.label)),
      ))
      ? null
      : "actions must be at most 4 { name, label }, each name a handler's.",
    !absent(d.onRow) && !absent(d.link) ? 'a table has onRow or link, not both.' : null,
    optionalText(d, 'empty'),
  ]
}
