import { formatValue } from '@/components/charts/format'
import { labelKey, seriesKeys } from './elements/charts'
import type { Drawing } from './elements/drawing'
import { elementEntry, shownValue, type Declaration } from './elements/registry'
import { tableColumnsOf } from './elements/tables'
import type { Problem } from './screen'

/**
 * The screen as text (docs/25-apps.md §9.4, layer 5): the element tree a run declared, one line per element, with the
 * facts that tell the AI whether it shows what it should, and **data warnings** – a chart with no points, `undefined` or
 * `NaN` shown, a column empty in most rows, a key that names no field, rows cut. It works like Playwright's accessibility
 * snapshot, which beats a screenshot for a model that reads text. Elements with `children` (P32's layout) are indented
 * under their parent, a tab's and an accordion part's under its label. Every kind of P32 (§6) has its line here; later
 * ones add theirs with {@link describeKind}.
 */

export interface SnapshotOptions {
  /** How long the run took. */
  ms?: number | null
  /** The inputs' values as the run had them, by name. */
  inputs?: Record<string, unknown>
  /** This instance's field keys (the catalogue): a `fields.<key>` that names none is a warning. */
  fieldKeys?: readonly string[]
  /** What checkScreen left out, each a warning. */
  problems?: readonly Problem[]
}

export interface Snapshot {
  text: string
  warnings: string[]
}

/** The most rows a table shows (docs/25 §5.4). */
export const TABLE_ROWS = 5000

/** One element's line: its description, and its warnings. */
export interface Described {
  line: string
  warnings: string[]
}

type Describer = (d: Declaration, options: SnapshotOptions) => Described

const describers = new Map<string, Describer>()

/** Another kind's line (P32 and later). */
export function describeKind(kind: string, describer: Describer): void {
  describers.set(kind, describer)
}

const quote = (value: unknown, most = 60) => {
  const text = shownValue(value).replace(/\s+/g, ' ')
  return JSON.stringify(text.length > most ? `${text.slice(0, most - 1)}…` : text)
}

/** Text that shows the code went wrong somewhere: undefined, NaN, an object written as text. */
export function brokenText(value: unknown): string | null {
  if (value === undefined) return 'undefined'
  if (typeof value === 'number' && Number.isNaN(value)) return 'NaN'
  if (typeof value !== 'string') return null
  if (/\bundefined\b/.test(value)) return 'undefined'
  if (/\bNaN\b/.test(value)) return 'NaN'
  if (value.includes('[object Object]')) return '[object Object]'
  return null
}

const isEmpty = (value: unknown) =>
  value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)

/** A value at a key, or at a dotted path where the row has no such key (a table's `status.name`). */
export function cellValue(row: unknown, key: string): unknown {
  if (row === null || typeof row !== 'object') return undefined
  const record = row as Record<string, unknown>
  if (Object.hasOwn(record, key)) return record[key]
  if (!key.includes('.')) return undefined
  let at: unknown = record
  for (const part of key.split('.')) {
    if (at === null || typeof at !== 'object') return undefined
    at = (at as Record<string, unknown>)[part]
  }
  return at
}

/** The closest of `keys` to `key`, if close enough to be meant (two edits, or a prefix). */
export function nearest(key: string, keys: readonly string[]): string | null {
  let best: string | null = null
  let score = Infinity
  for (const candidate of keys) {
    const d = distance(key, candidate)
    if (d < score) {
      score = d
      best = candidate
    }
  }
  if (best && (score <= 2 || best.startsWith(key) || key.startsWith(best))) return best
  return null
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const kept = row[j]!
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
      previous = kept
    }
  }
  return row[b.length]!
}

/** Keys of the form `fields.<key>` that name no field, with the nearest key. */
export function unknownFieldKeys(keys: readonly string[], fieldKeys: readonly string[] | undefined): string[] {
  if (!fieldKeys?.length) return []
  const warnings: string[] = []
  for (const key of keys) {
    const found = /^fields\.([a-z][a-z0-9_]*)/.exec(key)
    if (!found || fieldKeys.includes(found[1]!)) continue
    const close = nearest(found[1]!, fieldKeys)
    warnings.push(`"${key}" is not a field${close ? ` (did you mean fields.${close}?)` : ''}`)
  }
  return warnings
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const rowsOf = (value: unknown) =>
  Array.isArray(value)
    ? (value as unknown[]).filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    : []
const numberAt = (row: unknown, key: string) => {
  const v = cellValue(row, key)
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}
const shortList = (items: readonly string[], most = 5) =>
  items.length ? `: ${items.slice(0, most).join(', ')}${items.length > most ? ' …' : ''}` : ''
const keysOf = (...keys: unknown[]) => keys.filter((k): k is string => typeof k === 'string' && !!k)
const handlers = (d: Declaration) =>
  `${typeof d.onClick === 'string' ? `, onClick ${d.onClick}` : ''}${typeof d.link === 'string' ? `, link ${d.link}` : ''}`

/** A category chart (PLM's three among them): its points, label and value(s) of the first five; its warnings. */
function chartLine(d: Declaration, options: SnapshotOptions): Described {
  const data = rowsOf(d.data)
  const x = labelKey(d)
  const keys = seriesKeys(d)
  const warnings: string[] = []
  if (!data.length) warnings.push('no points')
  const badLabel = (p: Record<string, unknown>) => {
    const label = cellValue(p, x)
    return isEmpty(label) || brokenText(label) || brokenText(String(label))
  }
  const bad = data.filter(badLabel).length
  if (bad) warnings.push(`label ${quote(cellValue(data.find(badLabel), x) ?? '')} ×${bad}`)
  for (const key of keys) {
    if (data.length && keys.length > 1 && data.every((p) => isEmpty(cellValue(p, key)))) {
      warnings.push(`no row has a value at "${key}"`)
    }
  }
  if (data.length && data.every((p) => keys.every((key) => (numberAt(p, key) ?? 0) === 0)))
    warnings.push('every value is 0')
  warnings.push(...unknownFieldKeys(keysOf(x, ...keys, d.link), options.fieldKeys))
  const shown = data
    .slice(0, 5)
    .map((p) => `${shownValue(cellValue(p, x))} ${keys.map((key) => shownValue(cellValue(p, key))).join('/')}`)
  const series = keys.length > 1 ? ` × ${keys.length} series (${keys.join(', ')})` : ''
  return {
    line: `${d.kind} ${quote(d.title)} ${plural(data.length, 'point')}${series}${shown.length ? `: ${shown.join(', ')}${data.length > 5 ? ' …' : ''}` : ''}${d.stacked ? `, stacked${d.stacked === 'percent' ? ' 100 %' : ''}` : ''}${handlers(d)}`,
    warnings,
  }
}

function scatterLine(d: Declaration, options: SnapshotOptions): Described {
  const data = rowsOf(d.data)
  const x = String(d.x)
  const y = String(d.y)
  const drawn = data.filter((r) => numberAt(r, x) !== null && numberAt(r, y) !== null).length
  const warnings: string[] = []
  if (!drawn) warnings.push('no points')
  else if (drawn < data.length)
    warnings.push(`${plural(data.length - drawn, 'row')} without numbers at ${x} and ${y} left out`)
  if (d.kind === 'bubble' && typeof d.size === 'string' && data.every((r) => numberAt(r, d.size as string) === null)) {
    warnings.push(`no row has a number at "${d.size}"`)
  }
  if (typeof d.label === 'string' && data.some((r) => brokenText(cellValue(r, d.label as string)) === 'NaN'))
    warnings.push('a label shows NaN')
  warnings.push(...unknownFieldKeys(keysOf(x, y, d.size, d.label, d.group, d.link), options.fieldKeys))
  return {
    line: `${d.kind} ${quote(d.title)} ${plural(drawn, 'point')} of ${x} × ${y}${d.quadrants ? ', quadrants' : ''}${d.trend ? ', trend' : ''}${handlers(d)}`,
    warnings,
  }
}

const valuesOf = (d: Declaration) =>
  (Array.isArray(d.values) ? (d.values as unknown[]) : []).map((v) =>
    typeof v === 'number' ? v : typeof d.y === 'string' ? cellValue(v, d.y) : undefined,
  )

function valuesLine(d: Declaration): Described {
  const values = valuesOf(d)
  const numbers = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const warnings: string[] = []
  if (numbers.length < (d.kind === 'sparkline' ? 2 : 1))
    warnings.push(d.kind === 'sparkline' ? 'fewer than 2 values: no trend' : 'no values')
  if (numbers.length < values.length)
    warnings.push(`${plural(values.length - numbers.length, 'value')} not a number, left out`)
  const name = d.kind === 'sparkline' ? quote(d.label ?? '') : quote(d.title)
  const told = numbers.length
    ? d.kind === 'sparkline'
      ? `: ${formatValue(numbers[0], d.format)} → ${formatValue(numbers[numbers.length - 1], d.format)}`
      : `, from ${formatValue(Math.min(...numbers), d.format)} to ${formatValue(Math.max(...numbers), d.format)}`
    : ''
  return { line: `${d.kind} ${name} ${plural(numbers.length, 'value')}${told}`, warnings }
}

const days = (list: readonly string[]) => {
  const sorted = list.filter((t) => /^\d{4}-\d{2}-\d{2}/.test(t)).sort()
  return sorted.length ? ` from ${sorted[0]!.slice(0, 10)} to ${sorted[sorted.length - 1]!.slice(0, 10)}` : ''
}

const CHART_DESCRIBERS: Record<string, Describer> = {
  scatter: scatterLine,
  bubble: scatterLine,
  sparkline: valuesLine,
  histogram: valuesLine,
  boxPlot: (d) => {
    const groups = rowsOf(d.groups)
    const warnings: string[] = []
    if (!groups.length) warnings.push('no groups')
    const empty = groups.filter((g) => !(Array.isArray(g.values) && g.values.some((v) => typeof v === 'number')))
    if (empty.length)
      warnings.push(
        `group ${quote(empty[0]!.label)} has no numbers${empty.length > 1 ? ` (and ${empty.length - 1} more)` : ''}`,
      )
    return {
      line: `boxPlot ${quote(d.title)} ${plural(groups.length, 'group')}${shortList(groups.map((g) => shownValue(g.label)))}`,
      warnings,
    }
  },
  heatmap: (d, options) => {
    const data = rowsOf(d.data)
    const keys = {
      x: typeof d.x === 'string' ? d.x : 'x',
      y: typeof d.y === 'string' ? d.y : 'y',
      value: typeof d.value === 'string' ? d.value : 'value',
    }
    const xs = new Set(data.map((r) => shownValue(cellValue(r, keys.x))))
    const ys = new Set(data.map((r) => shownValue(cellValue(r, keys.y))))
    const warnings: string[] = []
    if (!data.length) warnings.push('no cells')
    const missing = data.filter((r) => numberAt(r, keys.value) === null).length
    if (missing) warnings.push(`${plural(missing, 'cell')} without a number at "${keys.value}"`)
    warnings.push(...unknownFieldKeys(keysOf(keys.x, keys.y, keys.value), options.fieldKeys))
    return { line: `heatmap ${quote(d.title)} ${ys.size} × ${xs.size} cells`, warnings }
  },
  calendarHeatmap: (d) => {
    const data = rowsOf(d.data)
    const key = typeof d.x === 'string' ? d.x : 'date'
    const dates = data.map((r) => shownValue(cellValue(r, key)))
    const warnings: string[] = []
    if (!data.length) warnings.push('no days')
    const bad = dates.filter((t) => !/^\d{4}-\d{2}-\d{2}/.test(t)).length
    if (bad) warnings.push(`${plural(bad, 'row')} without a day at "${key}"`)
    return { line: `calendarHeatmap ${quote(d.title)} ${plural(data.length - bad, 'day')}${days(dates)}`, warnings }
  },
  gantt: (d) => {
    const data = rowsOf(d.data)
    const kinds = { task: 0, milestone: 0, gate: 0 }
    for (const r of data) kinds[r.kind === 'milestone' || r.kind === 'gate' ? r.kind : 'task'] += 1
    const ids = new Set(data.map((r) => String(r.id)))
    const warnings: string[] = []
    if (!data.length) warnings.push('nothing planned')
    const unknown = data
      .flatMap((r) => (Array.isArray(r.dependsOn) ? r.dependsOn : []))
      .filter((id) => !ids.has(String(id)))
    if (unknown.length)
      warnings.push(`dependsOn names ${plural(unknown.length, 'id')} not in the rows (${String(unknown[0])})`)
    const backwards = data.filter((r) => typeof r.end === 'string' && String(r.end) < String(r.start)).length
    if (backwards)
      warnings.push(`${plural(backwards, 'row')} ending before ${backwards === 1 ? 'it starts' : 'they start'}`)
    const told = Object.entries(kinds)
      .filter(([, n]) => n)
      .map(([k, n]) => plural(n, k))
    return {
      line: `gantt ${quote(d.title)} ${plural(data.length, 'row')}${told.length ? ` (${told.join(', ')})` : ''}${days(data.flatMap((r) => [String(r.start ?? ''), String(r.end ?? '')]))}${handlers(d)}`,
      warnings,
    }
  },
  timeline: (d) => {
    const data = rowsOf(d.data)
    return {
      line: `timeline ${quote(d.title)} ${plural(data.length, 'event')}${days(data.map((e) => String(e.date ?? '')))}${handlers(d)}`,
      warnings: data.length ? [] : ['no events'],
    }
  },
  gauge: (d) => gaugeLine(d),
  bullet: (d) => gaugeLine(d),
  sankey: (d) => {
    const data = rowsOf(d.data)
    const nodes = new Set(data.flatMap((l) => [String(l.from), String(l.to)]))
    const warnings: string[] = []
    if (!data.length) warnings.push('no flows')
    const self = data.filter((l) => String(l.from) === String(l.to)).length
    if (self) warnings.push(`${plural(self, 'flow')} from a node to itself, left out`)
    return {
      line: `sankey ${quote(d.title)} ${plural(data.length, 'flow')} between ${plural(nodes.size, 'node')}`,
      warnings,
    }
  },
  network: (d) => {
    const nodes = rowsOf(d.nodes)
    const edges = rowsOf(d.edges)
    const ids = new Set(nodes.map((n) => String(n.id)))
    const loose = edges.filter((e) => !ids.has(String(e.from)) || !ids.has(String(e.to))).length
    const warnings: string[] = []
    if (!nodes.length) warnings.push('no nodes')
    if (loose) warnings.push(`${plural(loose, 'edge')} naming a node that isn't there, left out`)
    return {
      line: `network ${quote(d.title)} ${plural(nodes.length, 'node')}, ${plural(edges.length, 'edge')}${handlers(d)}`,
      warnings,
    }
  },
}

function gaugeLine(d: Declaration): Described {
  const value = typeof d.value === 'number' ? d.value : null
  const min = typeof d.min === 'number' ? d.min : 0
  const max = typeof d.max === 'number' ? d.max : d.kind === 'gauge' ? 100 : null
  const warnings: string[] = []
  if (value !== null && max !== null && (value < min || value > max)) {
    warnings.push(
      `the value ${formatValue(value, d.format)} is outside ${formatValue(min, d.format)}–${formatValue(max, d.format)}`,
    )
  }
  const target = typeof d.target === 'number' ? `, target ${formatValue(d.target, d.format)}` : ''
  return {
    line: `${d.kind} ${quote(d.title)} ${formatValue(value, d.format)}${max !== null ? ` of ${formatValue(max, d.format)}` : ''}${target}`,
    warnings,
  }
}

function tableLine(d: Declaration, options: SnapshotOptions): Described {
  const rows = Array.isArray(d.rows) ? (d.rows as unknown[]) : []
  const columns = tableColumnsOf(d, rows)
  const keys = columns.map((c) => c.key)
  const warnings: string[] = []
  if (!rows.length) warnings.push('has no rows')
  if (rows.length > TABLE_ROWS) warnings.push(`only the first ${TABLE_ROWS} of ${rows.length} rows are shown`)
  if (rows.length >= 2) {
    for (const key of keys) {
      const empty = rows.filter((row) => isEmpty(cellValue(row, key))).length
      if (empty === rows.length) warnings.push(`column "${key}" is empty in every row`)
      else if (empty * 2 > rows.length) warnings.push(`column "${key}" is empty in ${empty} rows`)
    }
  }
  for (const key of keys) {
    const broken = rows.map((row) => brokenText(cellValue(row, key))).find((b) => b && b !== 'undefined')
    if (broken) warnings.push(`column "${key}" shows ${broken}`)
  }
  const named = (setting: unknown, what: string) => {
    const key = typeof setting === 'string' ? setting.replace(/^-/, '') : null
    if (key && rows.length && rows.every((row) => cellValue(row, key) === undefined))
      warnings.push(`${what} "${key}" is in no row`)
  }
  named(d.sort, 'the sort key')
  named(d.group, 'the group key')
  named(d.link, 'the link key')
  for (const c of columns) {
    if (c.link) named(c.link, `column "${c.key}"'s link key`)
    if (c.tone) named(c.tone.key, `column "${c.key}"'s tone key`)
  }
  for (const key of Object.keys((d.totals as Record<string, unknown>) ?? {})) {
    if (!keys.includes(key)) warnings.push(`totals name "${key}", which is no column`)
  }
  warnings.push(
    ...unknownFieldKeys(
      keysOf(...keys, typeof d.sort === 'string' ? d.sort.replace(/^-/, '') : null, d.group),
      options.fieldKeys,
    ),
  )
  const settings = [
    typeof d.sort === 'string' ? `sorted by ${d.sort}` : '',
    typeof d.pageSize === 'number' && rows.length > d.pageSize ? `${d.pageSize} a page` : '',
    d.search ? 'search' : '',
    typeof d.group === 'string' ? `grouped by ${d.group}` : '',
    d.totals
      ? `totals ${Object.entries(d.totals as Record<string, unknown>)
          .map(([k, v]) => `${String(v)} ${k}`)
          .join(', ')}`
      : '',
    d.select === 'many' ? 'rows picked for pgpm.selection' : '',
    typeof d.onRow === 'string' ? `onRow ${d.onRow}` : typeof d.link === 'string' ? `link ${d.link}` : '',
    Array.isArray(d.actions) ? `actions ${(d.actions as { name: string }[]).map((a) => a.name).join(', ')}` : '',
  ].filter(Boolean)
  return {
    line: `table${d.title ? ` ${quote(d.title)}` : ''} ${plural(rows.length, 'row')} × ${plural(keys.length, 'column')}${keys.length ? `: ${keys.slice(0, 8).join(', ')}${keys.length > 8 ? ' …' : ''}` : ''}${settings.length ? ` (${settings.join('; ')})` : ''}`,
    warnings,
  }
}

const broken = (value: unknown) => {
  const b = brokenText(value) ?? (typeof value === 'string' || isEmpty(value) ? null : brokenText(shownValue(value)))
  return b ? [`shows ${b}`] : []
}

const LAYOUT_DESCRIBERS: Record<string, Describer> = {
  columns: (d) => {
    const n = Array.isArray(d.children) ? d.children.length : 0
    return {
      line: `columns ${plural(n, 'child', 'children')}${Array.isArray(d.spans) ? ` (spans ${(d.spans as number[]).join('/')})` : ''}`,
      warnings: n ? [] : ['holds nothing'],
    }
  },
  card: (d) => ({
    line: `card${d.title !== undefined && d.title !== null ? ` ${quote(d.title)}` : ''}${Array.isArray(d.actions) ? ` (actions ${(d.actions as { name: string }[]).map((a) => a.name).join(', ')})` : ''}`,
    warnings: [...broken(d.title), ...(Array.isArray(d.children) && d.children.length ? [] : ['holds nothing'])],
  }),
  section: (d) => ({ line: `section ${quote(d.title)}`, warnings: broken(d.title) }),
  tabs: (d) => ({ line: `tabs "${String(d.name)}" ${plural(rowsOf(d.tabs).length, 'tab')}`, warnings: [] }),
  accordion: (d) => {
    const parts = rowsOf(d.items)
    const open = parts.filter((p) => p.open === true).map((p) => shownValue(p.label))
    return {
      line: `accordion "${String(d.name)}" ${plural(parts.length, 'part')}${open.length ? ` (open: ${open.join(', ')})` : ''}`,
      warnings: [],
    }
  },
  stat: (d) => {
    const value = typeof d.value === 'number' ? formatValue(d.value, d.format, d.unit) : shownValue(d.value)
    const delta =
      typeof d.delta === 'number'
        ? `, delta ${d.delta > 0 ? '+' : ''}${formatValue(d.delta, d.deltaFormat ?? d.format)}`
        : ''
    const trend = Array.isArray(d.trend) ? `, trend of ${plural(d.trend.length, 'value')}` : ''
    return {
      line: `stat ${quote(d.label)} = ${quote(value)}${delta}${trend}${typeof d.link === 'string' ? ` → ${d.link}` : ''}`,
      warnings: [...(isEmpty(d.value) ? ['shows nothing'] : []), ...broken(d.value), ...broken(d.label)],
    }
  },
  progress: (d) => progressLine(d),
  progressRing: (d) => progressLine(d),
  meters: (d) => {
    const items = rowsOf(d.items)
    const over = items.filter(
      (m) => typeof m.value === 'number' && m.value > (typeof m.max === 'number' ? m.max : 100),
    ).length
    return {
      line: `meters ${plural(items.length, 'item')}${shortList(items.map((m) => `${shownValue(m.label)} ${shownValue(m.value)}`))}`,
      warnings: [...(items.length ? [] : ['has no items']), ...(over ? [`${plural(over, 'item')} over its max`] : [])],
    }
  },
  callout: (d) => ({
    line: `callout${d.tone ? ` (${String(d.tone)})` : ''}${d.title ? ` ${quote(d.title)}:` : ''} ${quote(d.text)}`,
    warnings: broken(d.text),
  }),
  badge: (d) => ({ line: `badge ${quote(d.text)}${d.tone ? ` (${String(d.tone)})` : ''}`, warnings: broken(d.text) }),
  tagList: (d) => {
    const list = Array.isArray(d.list) ? (d.list as unknown[]).map(shownValue) : []
    return {
      line: `tagList ${plural(list.length, 'tag')}${shortList(list)}`,
      warnings: list.some((t) => brokenText(t)) ? ['a tag shows undefined or NaN'] : [],
    }
  },
  linkTo: (d) => ({ line: `linkTo ${quote(d.label)} → ${String(d.to)}`, warnings: broken(d.label) }),
  itemCard: (d) => {
    const item = d.item as Record<string, unknown> | string
    return {
      line: `itemCard ${typeof item === 'string' ? `id ${item}` : quote(`${shownValue(item.key)} ${shownValue(item.title)}`.trim())}`,
      warnings: [],
    }
  },
  itemCards: (d) => {
    const items = Array.isArray(d.items) ? d.items : []
    const max = typeof d.max === 'number' ? d.max : 24
    return {
      line: `itemCards ${plural(items.length, 'item')}${items.length > max ? ` (${max} shown)` : ''}`,
      warnings: items.length ? [] : ['has no items'],
    }
  },
  personChip: (d) => ({
    line: `personChip ${quote(typeof d.person === 'object' && d.person ? ((d.person as Record<string, unknown>).name ?? (d.person as Record<string, unknown>).title) : d.person)}${d.role ? ` (${String(d.role)})` : ''}`,
    warnings: [],
  }),
  avatars: (d) => ({
    line: `avatars ${plural(Array.isArray(d.people) ? d.people.length : 0, 'person', 'people')}`,
    warnings: [],
  }),
  image: (d) => ({ line: `image file ${String(d.file)}${d.alt ? ` ${quote(d.alt)}` : ''}`, warnings: [] }),
  activity: (d) => {
    const entries = rowsOf(d.entries)
    return {
      line: `activity ${plural(entries.length, 'entry', 'entries')}`,
      warnings: [
        ...(entries.length ? [] : ['has no entries']),
        ...(entries.some((e) => brokenText(e.what) || brokenText(e.who)) ? ['an entry shows undefined or NaN'] : []),
      ],
    }
  },
  empty: (d) => ({ line: `empty ${quote(d.text)}`, warnings: [] }),
  spacer: () => ({ line: 'spacer', warnings: [] }),
}

function progressLine(d: Declaration): Described {
  const max = typeof d.max === 'number' ? d.max : 100
  const value = typeof d.value === 'number' ? d.value : 0
  const warnings: string[] = []
  if (value > max)
    warnings.push(`the value ${formatValue(value, d.format)} is more than max ${formatValue(max, d.format)}`)
  if (value < 0) warnings.push('the value is less than 0')
  return {
    line: `${d.kind} ${quote(d.label)} ${formatValue(value, d.format)} of ${formatValue(max, d.format)}`,
    warnings,
  }
}

function inputLine(d: Declaration, options: SnapshotOptions): Described {
  const value =
    options.inputs && Object.hasOwn(options.inputs, d.name as string) ? options.inputs[d.name as string] : undefined
  const options_ = Array.isArray(d.options) ? ` (${plural(d.options.length, 'option')})` : ''
  const shown =
    d.kind === 'file'
      ? value
        ? Array.isArray(value)
          ? plural(value.length, 'file')
          : quote((value as { name?: string }).name)
        : 'none chosen'
      : value === undefined
        ? '…'
        : quote(value)
  return { line: `${d.kind} "${String(d.name)}" = ${shown}${options_}${d.required ? ' required' : ''}`, warnings: [] }
}

const BUILT_IN: Record<string, Describer> = {
  heading: (d) => ({
    line: `heading ${quote(d.text)}`,
    warnings: brokenText(String(d.text)) ? [`shows ${brokenText(String(d.text))}`] : [],
  }),
  text: (d) => ({
    line: `text ${quote(d.text)}`,
    warnings: brokenText(String(d.text)) ? [`shows ${brokenText(String(d.text))}`] : [],
  }),
  markdown: (d) => ({
    line: `markdown ${plural(String(d.text).split('\n').length, 'line')}`,
    warnings: brokenText(String(d.text)) ? [`shows ${brokenText(String(d.text))}`] : [],
  }),
  divider: () => ({ line: 'divider', warnings: [] }),
  value: (d) => {
    const warnings: string[] = []
    if (isEmpty(d.value)) warnings.push('shows nothing')
    const broken = brokenText(d.value) ?? (typeof d.value === 'string' ? null : brokenText(shownValue(d.value)))
    if (broken) warnings.push(`shows ${broken}`)
    return { line: `value ${quote(d.label)} = ${quote(d.value)}`, warnings }
  },
  table: tableLine,
  list: (d) => {
    const items = Array.isArray(d.items) ? d.items : []
    return { line: `list ${plural(items.length, 'item')}`, warnings: items.length ? [] : ['has no items'] }
  },
  pieChart: chartLine,
  barChart: chartLine,
  lineChart: chartLine,
  canvas: (d) => {
    const drawing = d.drawing as Drawing | undefined
    return {
      line: `canvas "${String(d.name)}" ${drawing?.width ?? '?'}×${drawing?.height ?? '?'}, ${plural(drawing?.commands.length ?? 0, 'command')}, ${plural(drawing?.regions.length ?? 0, 'region')}${d.onClick ? `, onClick ${String(d.onClick)}` : ''}`,
      warnings: drawing && !drawing.commands.length ? ['draws nothing'] : [],
    }
  },
  button: (d) => ({
    line: `button "${String(d.name)}" ${quote(d.label)}${d.style ? ` (${String(d.style)})` : ''}`,
    warnings: [],
  }),
  keep: (d) => ({ line: `keep "${String(d.name)}"`, warnings: [] }),
  // docs/25 §8.4: what the form edits, and keys that name no field.
  form: (d, options) => {
    const keys = Array.isArray(d.fields) ? d.fields.map(String) : []
    return {
      line: `form "${String(d.name)}" on item ${quote(d.item)}: ${keys.join(', ')} – Save presses "${String(d.name)}" with { item, patch }`,
      warnings: unknownFieldKeys(
        keys.map((k) => `fields.${k}`),
        options.fieldKeys,
      ),
    }
  },
}

for (const kind of [
  'textInput',
  'textarea',
  'number',
  'checkbox',
  'select',
  'radio',
  'date',
  'month',
  'object',
  'file',
  'multiSelect',
  'segmented',
  'toggle',
  'slider',
  'dateRange',
  'time',
  'datetime',
  'search',
  'rating',
  'person',
  'item',
  'tags',
]) {
  BUILT_IN[kind] = inputLine
}
for (const kind of [
  'columnChart',
  'areaChart',
  'comboChart',
  'donut',
  'rankedBars',
  'funnel',
  'waterfall',
  'radar',
  'treemap',
]) {
  BUILT_IN[kind] = chartLine
}
Object.assign(BUILT_IN, CHART_DESCRIBERS, LAYOUT_DESCRIBERS)

function describe(d: Declaration, options: SnapshotOptions): Described {
  const own = describers.get(d.kind) ?? BUILT_IN[d.kind]
  if (own) return own(d, options)
  const name =
    typeof d.title === 'string' ? ` ${quote(d.title)}` : typeof d.label === 'string' ? ` ${quote(d.label)}` : ''
  return { line: `${d.kind}${name}`, warnings: [] }
}

/** The screen as text, with its warnings inline (⚠) and listed. */
export function screenText(screen: readonly Declaration[], options: SnapshotOptions = {}): Snapshot {
  const lines: string[] = []
  const warnings: string[] = []
  let count = 0
  const names = new Set<string>()
  const walk = (list: readonly Declaration[], depth: number) => {
    for (const d of list) {
      count += 1
      const { line, warnings: own } = describe(d, options)
      const entry = elementEntry(d.kind)
      if ((entry?.input || entry?.press || entry?.named) && typeof d.name === 'string') {
        if (names.has(d.name)) own.push(`the name "${d.name}" is used by two elements: the second is left out`)
        names.add(d.name)
      }
      const text = `${'  '.repeat(depth)}${line}`
      lines.push(own.length ? `${text.padEnd(50)} ⚠ ${own.join('; ')}` : text)
      for (const w of own) warnings.push(`${d.kind}${d.line ? ` (line ${d.line})` : ''}: ${w}`)
      const parts = d.kind === 'tabs' ? d.tabs : d.kind === 'accordion' ? d.items : null
      if (Array.isArray(parts)) {
        for (const part of parts as { label?: unknown; children?: unknown }[]) {
          lines.push(`${'  '.repeat(depth + 1)}${d.kind === 'tabs' ? 'tab' : 'part'} ${quote(part.label)}`)
          if (Array.isArray(part.children)) walk(part.children as Declaration[], depth + 2)
        }
      } else if (entry?.nest) {
        for (const children of entry.nest.lists(d)) walk(children as Declaration[], depth + 1)
      } else if (Array.isArray(d.children)) walk(d.children as Declaration[], depth + 1)
    }
  }
  walk(screen, 0)
  for (const problem of options.problems ?? []) {
    warnings.push(`left out${problem.line ? ` (line ${problem.line})` : ''}: ${problem.text}`)
  }
  const head = `screen · ${plural(count, 'element')}${options.ms === null || options.ms === undefined ? '' : ` · ${options.ms} ms`}`
  return { text: [head, ...lines].join('\n'), warnings }
}
