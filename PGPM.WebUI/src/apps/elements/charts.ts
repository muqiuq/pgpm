import { isColourName, isFormat, TONES } from '@/components/charts/format'
import {
  absent,
  flagProblem,
  handlerProblem,
  isDay,
  isNumber,
  isPath,
  isRecord,
  isText,
  numberProblem,
  optionalText,
  textProblem,
  valueAt,
  type Declaration,
  type ElementEntry,
} from './checks'

/**
 * The charts beyond PLM's (docs/25-apps.md §6.2), and the settings PLM's three gain: every chart takes `(title, data,
 * settings)`; `data` is a list of rows. A category chart reads each row's label at `x` (default `label`) and its values at
 * `y` (default `value`; a list for several series) or `series` ([{ key, label, tone, type, axis }]); `link` names the row's
 * key that holds a PGPM path or an https URL to open, `onClick` the handler a click presses with `pgpm.point = { chart,
 * series, label, value, id }`. Colours are names only: a tone (neutral, info, success, warn, danger) or c0…c9.
 */

/** The most points a chart takes; a scatter more, since its points are small. */
export const MAX_POINTS = 500
export const MAX_SCATTER = 2000

const TONE_TEXT = `${TONES.join(', ')} or c0…c9`
const FORMAT_TEXT =
  "number, integer, decimal, percent (0.42 is 42 %), money (or 'money:EUR'), compact, date, datetime, month, days or hours"

export const CHART_SETTINGS = [
  'subtitle',
  'unit',
  'format',
  'tone',
  'x',
  'y',
  'series',
  'stacked',
  'marks',
  'onClick',
  'link',
  'height',
] as const

const colourProblem = (d: Declaration, key: string) =>
  absent(d[key]) || isColourName(d[key]) ? null : `${key} must be a colour name: ${TONE_TEXT}.`

const formatProblem = (d: Declaration, key = 'format') =>
  absent(d[key]) || isFormat(d[key]) ? null : `${key} must be ${FORMAT_TEXT}.`

const pathProblem = (d: Declaration, key: string) =>
  absent(d[key]) || isPath(d[key]) ? null : `${key} must be a key of the rows, such as 'status.name'.`

/** `link: 'url'` names the key; a row's value there is a PGPM path or an https URL. */
const linkProblem = (d: Declaration) => pathProblem(d, 'link')

/** A chart's rows: a list of objects, at most `max`. */
export function rowsProblem(data: unknown, max = MAX_POINTS, what = 'data'): string | null {
  if (!Array.isArray(data)) return `${what} must be a list of rows, such as [{ label: 'Food', value: 120 }].`
  if (data.length > max)
    return `${what} may have at most ${max} rows (it has ${data.length}): group or filter them first.`
  if (!data.every(isRecord)) return `each row of ${what} must be an object, such as { label: 'Food', value: 120 }.`
  return null
}

/** The series a category chart draws: from `series`, `y` (a key or a list), or `value`. */
export function seriesKeys(d: Declaration): string[] {
  if (Array.isArray(d.series)) {
    return d.series.map((s) => (isText(s) ? s : isRecord(s) && isText(s.key) ? s.key : '')).filter(Boolean)
  }
  if (Array.isArray(d.y)) return d.y.filter(isText)
  return [isText(d.y) ? d.y : 'value']
}

/** The key a category chart reads its labels at. */
export const labelKey = (d: Declaration) => (isText(d.x) ? d.x : 'label')

function seriesProblem(d: Declaration): string | null {
  if (absent(d.series)) return null
  if (!Array.isArray(d.series) || !d.series.length)
    return "series must be a list, such as [{ key: 'open', label: 'Open' }]."
  for (const s of d.series) {
    if (isText(s)) {
      if (!isPath(s)) return `${JSON.stringify(s)} is not a key of the rows.`
      continue
    }
    if (!isRecord(s) || !isPath(s.key))
      return "each series must be a key, or { key, label, tone, type, axis } with its key, such as 'open'."
    if (!absent(s.label) && !isText(s.label)) return 'a series label must be text.'
    if (!absent(s.tone) && !isColourName(s.tone)) return `a series tone must be a colour name: ${TONE_TEXT}.`
    if (!absent(s.type) && !['bar', 'line', 'area'].includes(s.type as string))
      return "a series type must be 'bar', 'line' or 'area'."
    if (!absent(s.axis) && !['left', 'right'].includes(s.axis as string))
      return "a series axis must be 'left' or 'right'."
  }
  return null
}

function marksProblem(d: Declaration): string | null {
  if (absent(d.marks)) return null
  if (!Array.isArray(d.marks)) return "marks must be a list, such as [{ y: 50, label: 'Target' }]."
  for (const m of d.marks) {
    if (!isRecord(m)) return 'each mark must be { y, label }, { x, label } or a band { from, to, label }.'
    const at = [m.x, m.y, m.from, m.to].filter((v) => !absent(v))
    if (!at.length || !at.every((v) => isNumber(v) || isDay(v)))
      return 'a mark needs y or x (a number), or from and to.'
    if (!absent(m.label) && !isText(m.label)) return 'a mark label must be text.'
    if (!absent(m.tone) && !isColourName(m.tone)) return `a mark tone must be a colour name: ${TONE_TEXT}.`
  }
  return null
}

/** Values that aren't numbers where a series reads them (null and missing are allowed: a gap). */
function valuesProblem(d: Declaration, rows: Record<string, unknown>[]): string | null {
  const keys = seriesKeys(d)
  for (const key of keys) {
    const bad = rows.find((row) => {
      const v = valueAt(row, key)
      return !absent(v) && !isNumber(v)
    })
    if (bad) return `the value at ${key} must be a number (one row has ${JSON.stringify(valueAt(bad, key))}).`
  }
  if (rows.length && keys.every((key) => rows.every((row) => absent(valueAt(row, key))))) {
    return `no row has a number at ${keys.join(' or ')}: name the key with y, such as { y: 'count' }.`
  }
  return null
}

/** A plan's or a line's days and its rule for today. */
const spanProblems = (d: Declaration) => [
  absent(d.from) || isDay(d.from) ? null : 'from must be a day as YYYY-MM-DD.',
  absent(d.to) || isDay(d.to) ? null : 'to must be a day as YYYY-MM-DD.',
  flagProblem(d, 'today'),
]

/** What every chart checks: the title, the common settings. */
const common = (d: Declaration) => [
  textProblem(d, 'title'),
  optionalText(d, 'subtitle'),
  optionalText(d, 'unit'),
  formatProblem(d),
  colourProblem(d, 'tone'),
  handlerProblem(d, 'onClick'),
  linkProblem(d),
  numberProblem(d, 'height'),
]

function categoryProblems(d: Declaration, { pie = false, max = MAX_POINTS } = {}): (string | null)[] {
  const rows = rowsProblem(d.data, max)
  const list = rows ? [] : (d.data as Record<string, unknown>[])
  const values = rows ? null : valuesProblem(d, list)
  return [
    ...common(d),
    rows,
    values,
    pathProblem(d, 'x'),
    absent(d.y) || isPath(d.y) || (Array.isArray(d.y) && d.y.length > 0 && d.y.every(isPath))
      ? null
      : "y must be the key of the values, such as 'count', or a list of keys.",
    seriesProblem(d),
    absent(d.stacked) || typeof d.stacked === 'boolean' || d.stacked === 'percent'
      ? null
      : "stacked must be true, false or 'percent'.",
    marksProblem(d),
    pie && !rows && list.some((row) => (valueAt(row, seriesKeys(d)[0]!) as number) < 0)
      ? `a ${d.kind === 'donut' ? 'donut' : 'pie chart'}'s values may not be less than 0.`
      : null,
  ]
}

const chart = (
  kind: string,
  gives: string,
  check: (d: Declaration) => (string | null)[],
  settings: readonly string[] = CHART_SETTINGS,
  params: readonly string[] = ['title', 'data', 'settings'],
): ElementEntry => ({ kind, params, settings, group: 'chart', gives, check })

const AXES =
  ' Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height.'

/** PLM's three, with P32's settings. */
export const PLM_CHARTS: ElementEntry[] = [
  chart(
    'pieChart',
    `a pie with a legend of shares; data [{ label, value }], values 0 or more, at most ${MAX_POINTS}.${AXES}`,
    (d) => categoryProblems(d, { pie: true }),
  ),
  chart(
    'barChart',
    `bars across, one per row, longest values furthest; grouped or stacked (stacked: true or 'percent') with several series; a value may be less than 0.${AXES}`,
    (d) => categoryProblems(d),
  ),
  chart(
    'lineChart',
    `a line through the values in their order, such as months; several series as several lines.${AXES}`,
    (d) => categoryProblems(d),
  ),
]

export const CHART_ENTRIES: ElementEntry[] = [
  chart(
    'columnChart',
    `columns up, one per row (grouped, stacked or 100 % with several series; negatives below 0).${AXES}`,
    (d) => categoryProblems(d),
  ),
  chart('areaChart', `a filled line per series over the categories, stacked: true stacks them.${AXES}`, (d) =>
    categoryProblems(d),
  ),
  chart(
    'comboChart',
    `columns and a line together, on two axes: series [{ key: 'count', type: 'bar' }, { key: 'rate', type: 'line', axis: 'right' }]; rightFormat writes the right axis.${AXES}`,
    (d) => [...categoryProblems(d), formatProblem(d, 'rightFormat')],
    [...CHART_SETTINGS, 'rightFormat'],
  ),
  chart(
    'donut',
    `a ring of parts of a whole, at most 6 parts reads well; center writes text in the middle (default the total).${AXES}`,
    (d) => [...categoryProblems(d, { pie: true }), optionalText(d, 'center')],
    [...CHART_SETTINGS, 'center'],
  ),
  chart(
    'rankedBars',
    `the top rows as bars across, largest first; top (default 10) of them, the rest summed as Other.${AXES}`,
    (d) => [...categoryProblems(d), numberProblem(d, 'top')],
    [...CHART_SETTINGS, 'top'],
  ),
  chart('funnel', `stages that narrow, in their order, each with its share of the stage before.${AXES}`, (d) =>
    categoryProblems(d),
  ),
  chart(
    'waterfall',
    `how a total is made up: each row's value adds to (or takes from) the running total; a row with total: true is a total bar from 0.${AXES}`,
    (d) => categoryProblems(d),
  ),
  chart(
    'radar',
    `several ratings at once: a row per axis (its label at x), a polygon per series; max is the edge (default the largest value).${AXES} max.`,
    (d) => [...categoryProblems(d), numberProblem(d, 'max')],
    [...CHART_SETTINGS, 'max'],
  ),
  chart(
    'scatter',
    `two scores against each other, a point per row: x and y name the numbers, label the text beside a point, group its colour; quadrants { x, y, labels: { tl, tr, bl, br } } splits it like the matrix map, trend: true draws the trend line; xLabel, yLabel, xFormat, yFormat; at most ${MAX_SCATTER} points.`,
    (d) => scatterProblems(d),
    SCATTER_SETTINGS(),
  ),
  chart(
    'bubble',
    `a scatter whose point sizes are a third value (size names it); the same settings as scatter; at most ${MAX_SCATTER} points.`,
    (d) => [
      ...scatterProblems(d),
      isPath(d.size) ? null : "size must be the key of the bubbles' sizes, such as 'fields.budget'.",
    ],
    SCATTER_SETTINGS(),
  ),
  chart(
    'sparkline',
    'a trend in little space, no axes: values a list of numbers (or rows with y naming the number); label names it for a screen reader.',
    (d) => [
      Array.isArray(d.values) && d.values.length <= MAX_POINTS && d.values.every((v) => isNumber(v) || isRecord(v))
        ? null
        : `values must be a list of at most ${MAX_POINTS} numbers.`,
      optionalText(d, 'label'),
      colourProblem(d, 'tone'),
      pathProblem(d, 'y'),
      formatProblem(d),
    ],
    ['label', 'tone', 'y', 'format'],
    ['values', 'settings'],
  ),
  chart(
    'histogram',
    'how numbers are spread: values a list of numbers (or rows with y naming the number), grouped in bins (bins: their number, default about √n); format, unit, tone, marks.',
    (d) => [
      textProblem(d, 'title'),
      Array.isArray(d.values) &&
      d.values.length <= 20000 &&
      d.values.every((v) => isNumber(v) || isRecord(v) || v === null)
        ? null
        : 'values must be a list of at most 20,000 numbers (or rows with y naming the number).',
      numberProblem(d, 'bins'),
      pathProblem(d, 'y'),
      formatProblem(d),
      colourProblem(d, 'tone'),
      marksProblem(d),
      optionalText(d, 'subtitle'),
    ],
    ['subtitle', 'bins', 'y', 'format', 'unit', 'tone', 'marks'],
    ['title', 'values', 'settings'],
  ),
  chart(
    'boxPlot',
    'distributions side by side: groups [{ label, values: [numbers] }]; a box from the first to the third quartile, the median, whiskers, outliers; format.',
    (d) => [
      textProblem(d, 'title'),
      Array.isArray(d.groups) &&
      d.groups.length <= 100 &&
      d.groups.every((g) => isRecord(g) && (isText(g.label) || isNumber(g.label)) && Array.isArray(g.values))
        ? null
        : 'groups must be a list of at most 100 { label, values: [numbers] }.',
      formatProblem(d),
      optionalText(d, 'subtitle'),
    ],
    ['subtitle', 'format', 'unit'],
    ['title', 'groups', 'settings'],
  ),
  chart(
    'heatmap',
    'a value per pair of categories: data [{ x, y, value }] (or keys named by x, y and value); a cell coloured by its value; format.',
    (d) => [...common(d), rowsProblem(d.data, 2000), pathProblem(d, 'x'), pathProblem(d, 'y'), pathProblem(d, 'value')],
    ['subtitle', 'x', 'y', 'value', 'format', 'unit'],
  ),
  chart(
    'calendarHeatmap',
    "activity per day: data [{ date: 'YYYY-MM-DD', value }] (or keys named by x and value); weeks across, Monday first; from and to (default the data's days, at most a year).",
    (d) => [
      textProblem(d, 'title'),
      rowsProblem(d.data, 2000),
      absent(d.from) || isDay(d.from) ? null : 'from must be a day as YYYY-MM-DD.',
      absent(d.to) || isDay(d.to) ? null : 'to must be a day as YYYY-MM-DD.',
      pathProblem(d, 'x'),
      pathProblem(d, 'value'),
      formatProblem(d),
      optionalText(d, 'subtitle'),
    ],
    ['subtitle', 'x', 'value', 'from', 'to', 'format', 'unit'],
  ),
  chart(
    'gantt',
    "a plan: data [{ id, label, start, end, kind: 'task' | 'milestone' | 'gate', group, tone, done, dependsOn: [ids], url }] with days as YYYY-MM-DD (a milestone or gate needs only start); today's rule (today: false leaves it out), dependency arrows; from, to, link, onClick.",
    (d) => [
      textProblem(d, 'title'),
      rowsProblem(d.data),
      ...(Array.isArray(d.data)
        ? [
            (d.data as unknown[]).every((r) => isRecord(r) && isDay(String(r.start ?? '').slice(0, 10)))
              ? null
              : 'each row needs start as a day (YYYY-MM-DD).',
            (d.data as unknown[]).every((r) => !isRecord(r) || absent(r.end) || isDay(String(r.end).slice(0, 10)))
              ? null
              : 'end must be a day (YYYY-MM-DD).',
          ]
        : []),
      handlerProblem(d, 'onClick'),
      linkProblem(d),
      optionalText(d, 'subtitle'),
      ...spanProblems(d),
    ],
    ['subtitle', 'from', 'to', 'today', 'onClick', 'link'],
    ['title', 'data', 'settings'],
  ),
  chart(
    'timeline',
    "what happened when: data [{ date: 'YYYY-MM-DD', label, detail, tone, id, url }] as dots on a line of days; from, to, today, link, onClick.",
    (d) => [
      textProblem(d, 'title'),
      rowsProblem(d.data),
      Array.isArray(d.data) &&
      (d.data as unknown[]).every((e) => isRecord(e) && isDay(String(e.date ?? '').slice(0, 10)))
        ? null
        : 'each event needs date as a day (YYYY-MM-DD).',
      handlerProblem(d, 'onClick'),
      linkProblem(d),
      optionalText(d, 'subtitle'),
      ...spanProblems(d),
    ],
    ['subtitle', 'from', 'to', 'today', 'onClick', 'link'],
  ),
  chart(
    'gauge',
    'one value on a half ring from min (default 0) to max (default 100), coloured bands [{ to, tone }], target as a tick; format, tone.',
    (d) => gaugeProblems(d),
    ['subtitle', 'min', 'max', 'target', 'bands', 'format', 'unit', 'tone'],
    ['title', 'value', 'settings'],
  ),
  chart(
    'bullet',
    'one value as a bar against its target and its bands [{ to, tone }], from min (default 0) to max (default the larger of value and target); format, tone.',
    (d) => gaugeProblems(d),
    ['subtitle', 'min', 'max', 'target', 'bands', 'format', 'unit', 'tone'],
    ['title', 'value', 'settings'],
  ),
  chart(
    'treemap',
    'value by part: a rectangle per row as large as its value (y, default value), labelled at x (default label), coloured by group (a key); format, link, onClick.',
    (d) => [...common(d), rowsProblem(d.data), pathProblem(d, 'group'), pathProblem(d, 'x'), pathProblem(d, 'y')],
    [...CHART_SETTINGS, 'group'],
  ),
  chart(
    'sankey',
    'flows: data [{ from, to, value }] between named nodes, in columns by their longest path (a cycle is left out); format, unit.',
    (d) => [
      textProblem(d, 'title'),
      rowsProblem(d.data),
      Array.isArray(d.data) &&
      (d.data as unknown[]).every(
        (l) =>
          isRecord(l) && (isText(l.from) || isNumber(l.from)) && (isText(l.to) || isNumber(l.to)) && isNumber(l.value),
      )
        ? null
        : 'each row must be { from, to, value }, its value a number.',
      formatProblem(d),
      optionalText(d, 'subtitle'),
    ],
    ['subtitle', 'format', 'unit'],
  ),
  chart(
    'network',
    'nodes [{ id, label, group, tone, size, url }] and edges [{ from, to, label }] in a force layout; link, onClick.',
    (d) => [
      textProblem(d, 'title'),
      rowsProblem(d.nodes, MAX_POINTS, 'nodes'),
      rowsProblem(d.edges, 4 * MAX_POINTS, 'edges'),
      Array.isArray(d.nodes) && (d.nodes as unknown[]).every((n) => isRecord(n) && (isText(n.id) || isNumber(n.id)))
        ? null
        : 'each node needs an id.',
      handlerProblem(d, 'onClick'),
      linkProblem(d),
      optionalText(d, 'subtitle'),
    ],
    ['subtitle', 'onClick', 'link'],
    ['title', 'nodes', 'edges', 'settings'],
  ),
]

function SCATTER_SETTINGS(): readonly string[] {
  return [
    'subtitle',
    'x',
    'y',
    'size',
    'label',
    'group',
    'tone',
    'quadrants',
    'trend',
    'labels',
    'xLabel',
    'yLabel',
    'xFormat',
    'yFormat',
    'marks',
    'onClick',
    'link',
  ]
}

function scatterProblems(d: Declaration): (string | null)[] {
  const rows = rowsProblem(d.data, MAX_SCATTER)
  const list = rows ? [] : (d.data as Record<string, unknown>[])
  const x = isPath(d.x) ? d.x : null
  const y = isPath(d.y) ? d.y : null
  return [
    textProblem(d, 'title'),
    rows,
    x ? null : "x must be the key of the first score, such as 'fields.feasibility_index'.",
    y ? null : "y must be the key of the second score, such as 'fields.impact_score'.",
    x && y && list.length && !list.some((r) => isNumber(valueAt(r, x)) && isNumber(valueAt(r, y)))
      ? `no row has numbers at both ${x} and ${y}.`
      : null,
    pathProblem(d, 'label'),
    pathProblem(d, 'group'),
    colourProblem(d, 'tone'),
    absent(d.quadrants) ||
    (isRecord(d.quadrants) &&
      isNumber(d.quadrants.x) &&
      isNumber(d.quadrants.y) &&
      (absent(d.quadrants.labels) || isRecord(d.quadrants.labels)))
      ? null
      : 'quadrants must be { x, y, labels: { tl, tr, bl, br } }: where the split is on each axis.',
    flagProblem(d, 'trend'),
    flagProblem(d, 'labels'),
    optionalText(d, 'xLabel'),
    optionalText(d, 'yLabel'),
    formatProblem(d, 'xFormat'),
    formatProblem(d, 'yFormat'),
    marksProblem(d),
    handlerProblem(d, 'onClick'),
    linkProblem(d),
    optionalText(d, 'subtitle'),
  ]
}

function gaugeProblems(d: Declaration): (string | null)[] {
  return [
    textProblem(d, 'title'),
    isNumber(d.value) ? null : 'value must be a number.',
    numberProblem(d, 'min'),
    numberProblem(d, 'max'),
    numberProblem(d, 'target'),
    isNumber(d.min) && isNumber(d.max) && d.min >= d.max ? 'min must be less than max.' : null,
    absent(d.bands) ||
    (Array.isArray(d.bands) &&
      d.bands.every((b) => isRecord(b) && isNumber(b.to) && (absent(b.tone) || isColourName(b.tone))))
      ? null
      : `bands must be a list of { to, tone }, tone a colour name: ${TONE_TEXT}.`,
    formatProblem(d),
    colourProblem(d, 'tone'),
    optionalText(d, 'subtitle'),
    optionalText(d, 'unit'),
  ]
}
