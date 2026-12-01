import { chartSummary } from '@/components/charts/chartData'
import { colourClass, formatterOf, isColourName } from '@/components/charts/format'
import { boxStats, calendarWeeks, dayNumber, dayText, histogram } from '@/components/charts/geometry'
import type {
  CategorySeries,
  CategorySpec,
  ChartCommon,
  ChartSpec,
  ChartTable,
  Fmt,
  LegendEntry,
  Mark,
} from '@/components/charts/spec'
import { isNumber, isRecord, isTarget, isText, valueAt, type Declaration } from '../elements/checks'
import { labelKey, seriesKeys } from '../elements/charts'

/**
 * An app's chart declaration as its component draws it (docs/25-apps.md §6.2): the rows read at the keys the settings name,
 * the series with their colours, the marks, the links, the table and the summary. Pure: chartSpec.test.ts checks it.
 */

type Row = Record<string, unknown>

const KIND_WORDS: Record<string, string> = {
  pieChart: 'Pie',
  barChart: 'Bar',
  columnChart: 'Column',
  lineChart: 'Line',
  areaChart: 'Area',
  comboChart: 'Combo',
  donut: 'Donut',
  rankedBars: 'Ranked bar',
  funnel: 'Funnel',
  waterfall: 'Waterfall',
  radar: 'Radar',
  scatter: 'Scatter',
  bubble: 'Bubble',
  histogram: 'Histogram',
  boxPlot: 'Box plot',
  heatmap: 'Heat map',
  calendarHeatmap: 'Calendar',
  gantt: 'Gantt',
  timeline: 'Timeline',
  gauge: 'Gauge',
  bullet: 'Bullet',
  treemap: 'Treemap',
  sankey: 'Sankey',
  network: 'Network',
  sparkline: 'Sparkline',
}

const text = (value: unknown) => (value === null || value === undefined ? '' : String(value))
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRecord) : [])
const num = (value: unknown): number | null => (isNumber(value) ? value : null)

function today(): number {
  const at = new Date()
  return dayNumber(
    `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`,
  )
}

/** What a row links to: the value at the `link` key, when it is a PGPM path or an https URL. */
const linkOf = (d: Declaration, row: Row) => {
  if (!isText(d.link)) return null
  const target = valueAt(row, d.link)
  return isTarget(target) ? target : null
}

const idOf = (row: Row) => (isText(row.id) || isNumber(row.id) ? String(row.id) : null)

function marksOf(d: Declaration): Mark[] {
  return rowsOf(d.marks).map((m, i) => {
    const axis = m.x !== undefined && m.y === undefined ? 'x' : 'y'
    const pick = (v: unknown) => (isNumber(v) ? v : isText(v) ? dayNumber(v) : null)
    return {
      axis,
      at: pick(axis === 'x' ? m.x : m.y),
      from: pick(m.from),
      to: pick(m.to),
      label: text(m.label),
      colour: isColourName(m.tone) ? colourClass(m.tone) : colourClass('c9', i),
    }
  })
}

function common(d: Declaration, partial: Partial<ChartCommon>): ChartCommon {
  return {
    kind: d.kind,
    title: text(d.title),
    subtitle: text(d.subtitle),
    summary: '',
    table: { columns: [], rows: [] },
    legend: [],
    clickable: isText(d.onClick) || isText(d.link),
    empty: null,
    height: isNumber(d.height) ? Math.max(120, Math.min(800, Math.round(d.height))) : null,
    ...partial,
  }
}

const describe = (d: Declaration, told: string) =>
  `${KIND_WORDS[d.kind] ?? d.kind} chart${d.title ? `, ${text(d.title)}` : ''}: ${told}`

/** The series of a category chart: from `series`, `y` or `value`, each with its colour, type and axis. */
function seriesOf(d: Declaration): CategorySeries[] {
  const given = Array.isArray(d.series) ? d.series : null
  const keys = seriesKeys(d)
  const one = keys.length === 1
  return keys.map((key, i) => {
    const spec = given?.find((s) => (isText(s) ? s === key : isRecord(s) && s.key === key))
    const own = isRecord(spec) ? spec : {}
    const type =
      own.type === 'bar' || own.type === 'line' || own.type === 'area'
        ? own.type
        : d.kind === 'lineChart'
          ? 'line'
          : d.kind === 'areaChart'
            ? 'area'
            : d.kind === 'comboChart' && i > 0
              ? 'line'
              : 'bar'
    return {
      key,
      label: isText(own.label) ? own.label : one && d.title ? text(d.title) : key.split('.').pop()!,
      colour: colourClass(isColourName(own.tone) ? own.tone : one ? (d.tone ?? null) : null, i),
      type,
      axis: own.axis === 'right' ? 'right' : 'left',
    }
  })
}

function categoryTable(
  labelHead: string,
  series: CategorySeries[],
  data: CategorySpec['data'],
  fmt: Fmt,
  fmtRight: Fmt,
): ChartTable {
  return {
    columns: [labelHead, ...series.map((s) => s.label)],
    rows: data.map((d) => [
      d.label,
      ...d.values.map((v, i) => (v === null ? null : (series[i]!.axis === 'right' ? fmtRight : fmt)(v))),
    ]),
  }
}

function category(d: Declaration): CategorySpec {
  const fmt = formatterOf(d.format, d.unit)
  const fmtRight = formatterOf(d.rightFormat ?? d.format, d.unit)
  const series = seriesOf(d)
  const xKey = labelKey(d)
  let rows = rowsOf(d.data)
  let data = rows.map((row) => ({
    label: text(valueAt(row, xKey)),
    values: series.map((s) => num(valueAt(row, s.key))),
    id: idOf(row),
    link: linkOf(d, row),
  }))
  let waterfall: boolean[] | null = null
  if (d.kind === 'rankedBars') {
    const top = isNumber(d.top) ? Math.max(1, Math.round(d.top)) : 10
    const sorted = [...data].sort((a, b) => (b.values[0] ?? 0) - (a.values[0] ?? 0))
    data = sorted.slice(0, top)
    const rest = sorted.slice(top)
    if (rest.length) {
      data.push({
        label: `Other (${rest.length})`,
        values: [rest.reduce((sum, r) => sum + (r.values[0] ?? 0), 0)],
        id: null,
        link: null,
      })
    }
    rows = []
  }
  if (d.kind === 'waterfall') waterfall = rowsOf(d.data).map((row) => row.total === true)
  const shown = data
    .slice(0, 20)
    .map((p) => `${p.label} ${p.values.map((v) => fmt(v)).join(' / ')}`)
    .join(', ')
  const legend: LegendEntry[] = series.length > 1 ? series.map((s) => ({ label: s.label, colour: s.colour })) : []
  return {
    ...common(d, {
      summary: describe(d, `${shown}${data.length > 20 ? ` and ${data.length - 20} more` : ''}`),
      table: categoryTable(xKey === 'label' ? 'Label' : xKey, series, data, fmt, fmtRight),
      legend,
      empty: data.length ? null : 'No data to show.',
    }),
    shape: 'category',
    orient: d.kind === 'barChart' || d.kind === 'rankedBars' ? 'bar' : 'column',
    series,
    data,
    stacked: d.stacked === 'percent' ? 'percent' : d.stacked === true ? 'stack' : false,
    marks: marksOf(d),
    fmt,
    fmtRight,
    waterfall,
  }
}

/** The spec of a chart declaration. */
export function chartSpec(d: Declaration): ChartSpec {
  const fmt = formatterOf(d.format, d.unit)
  switch (d.kind) {
    case 'pieChart':
    case 'donut': {
      const key = seriesKeys(d)[0]!
      const xKey = labelKey(d)
      const data = rowsOf(d.data).map((row, i) => ({
        label: text(valueAt(row, xKey)),
        value: num(valueAt(row, key)) ?? 0,
        colour: colourClass(isColourName(row.tone) ? row.tone : null, i),
        id: idOf(row),
        link: linkOf(d, row),
      }))
      const total = data.reduce((sum, p) => sum + Math.max(0, p.value), 0)
      return {
        ...common(d, {
          summary: chartSummary(
            d.kind === 'pieChart' ? 'Pie' : 'Donut',
            text(d.title),
            data,
            isText(d.unit) ? d.unit : null,
          ),
          table: { columns: ['Label', 'Value'], rows: data.map((p) => [p.label, fmt(p.value)]) },
          empty: data.some((p) => p.value > 0) ? null : 'No data to show.',
        }),
        shape: 'pie',
        inner: d.kind === 'donut' ? 0.58 : 0,
        center: d.kind === 'donut' ? (isText(d.center) ? d.center : fmt(total)) : '',
        data,
        fmt,
      }
    }
    case 'funnel': {
      const key = seriesKeys(d)[0]!
      const xKey = labelKey(d)
      const steps = rowsOf(d.data).map((row, i) => ({
        label: text(valueAt(row, xKey)),
        value: num(valueAt(row, key)) ?? 0,
        colour: colourClass(isColourName(row.tone) ? row.tone : (d.tone ?? null), isColourName(d.tone) ? 0 : i),
        id: idOf(row),
        link: linkOf(d, row),
      }))
      return {
        ...common(d, {
          summary: describe(d, steps.map((s) => `${s.label} ${fmt(s.value)}`).join(', ')),
          table: { columns: ['Stage', 'Value'], rows: steps.map((s) => [s.label, fmt(s.value)]) },
          empty: steps.length ? null : 'No data to show.',
        }),
        shape: 'funnel',
        steps,
        fmt,
      }
    }
    case 'radar': {
      const series = seriesOf(d)
      const xKey = labelKey(d)
      const rows = rowsOf(d.data)
      const axes = rows.map((row) => text(valueAt(row, xKey)))
      const values = series.map((s) => rows.map((row) => num(valueAt(row, s.key))))
      const max = isNumber(d.max) ? d.max : Math.max(1, ...values.flat().filter((v): v is number => v !== null))
      return {
        ...common(d, {
          summary: describe(d, axes.map((a, i) => `${a} ${values.map((v) => fmt(v[i])).join(' / ')}`).join(', ')),
          table: {
            columns: ['Axis', ...series.map((s) => s.label)],
            rows: axes.map((a, i) => [a, ...values.map((v) => fmt(v[i]))]),
          },
          legend: series.length > 1 ? series.map((s) => ({ label: s.label, colour: s.colour })) : [],
          empty: axes.length >= 3 ? null : 'A radar needs at least 3 axes (rows).',
        }),
        shape: 'radar',
        axes,
        series: series.map((s, i) => ({ label: s.label, colour: s.colour, values: values[i]! })),
        max,
        fmt,
      }
    }
    case 'scatter':
    case 'bubble': {
      const x = text(d.x)
      const y = text(d.y)
      const xFmt = formatterOf(d.xFormat ?? d.format)
      const yFmt = formatterOf(d.yFormat ?? d.format)
      const groups: string[] = []
      const points = rowsOf(d.data)
        .map((row) => {
          const px = num(valueAt(row, x))
          const py = num(valueAt(row, y))
          if (px === null || py === null) return null
          const group = isText(d.group) ? text(valueAt(row, d.group)) || null : null
          if (group !== null && !groups.includes(group)) groups.push(group)
          return {
            x: px,
            y: py,
            size: d.kind === 'bubble' && isText(d.size) ? num(valueAt(row, d.size)) : null,
            label: isText(d.label) ? text(valueAt(row, d.label)) : '',
            colour: group !== null ? colourClass(null, groups.indexOf(group)) : colourClass(d.tone ?? null, 0),
            id: idOf(row),
            link: linkOf(d, row),
            group,
          }
        })
        .filter((p): p is NonNullable<typeof p> => p !== null)
      const q = isRecord(d.quadrants) ? d.quadrants : null
      const labels = q && isRecord(q.labels) ? q.labels : {}
      return {
        ...common(d, {
          summary: describe(d, `${points.length} points of ${text(d.xLabel) || x} against ${text(d.yLabel) || y}`),
          table: {
            columns: [
              'Label',
              text(d.xLabel) || x,
              text(d.yLabel) || y,
              ...(d.kind === 'bubble' ? [text(d.size)] : []),
            ],
            rows: points.map((p) => [
              p.label || p.id || '',
              xFmt(p.x),
              yFmt(p.y),
              ...(d.kind === 'bubble' ? [p.size] : []),
            ]),
          },
          legend: groups.map((g, i) => ({ label: g, colour: colourClass(null, i) })),
          empty: points.length ? null : `No row has numbers at both ${x} and ${y}.`,
        }),
        shape: 'scatter',
        points,
        xLabel: text(d.xLabel),
        yLabel: text(d.yLabel),
        xFmt,
        yFmt,
        quadrants: q
          ? {
              x: q.x as number,
              y: q.y as number,
              labels: { tl: text(labels.tl), tr: text(labels.tr), bl: text(labels.bl), br: text(labels.br) },
            }
          : null,
        trend: d.trend === true,
        labels: d.labels !== false && points.length <= 40 && isText(d.label),
        marks: marksOf(d),
      }
    }
    case 'sparkline': {
      const values = (Array.isArray(d.values) ? d.values : [])
        .map((v) => (isNumber(v) ? v : isRecord(v) && isText(d.y) ? num(valueAt(v, d.y)) : null))
        .filter((v): v is number => v !== null)
      return {
        ...common(d, {
          title: text(d.label),
          summary: describe({ ...d, title: d.label }, values.map((v) => fmt(v)).join(', ')),
          table: { columns: ['#', 'Value'], rows: values.map((v, i) => [i + 1, fmt(v)]) },
          empty: values.length >= 2 ? null : 'Not enough values for a trend.',
        }),
        shape: 'spark',
        values,
        colour: colourClass(d.tone ?? null, 0),
        fmt,
      }
    }
    case 'histogram': {
      const values = (Array.isArray(d.values) ? d.values : [])
        .map((v) => (isNumber(v) ? v : isRecord(v) && isText(d.y) ? num(valueAt(v, d.y)) : null))
        .filter((v): v is number => v !== null)
      const bins = histogram(values, isNumber(d.bins) ? d.bins : undefined)
      const binned = {
        ...d,
        kind: 'histogram',
        data: bins.map((b) => ({ label: `${fmt(b.from)}–${fmt(b.to)}`, value: b.count })),
        x: 'label',
        y: 'value',
        format: 'integer',
        unit: null,
      }
      const spec = category(binned as Declaration)
      return {
        ...spec,
        kind: 'histogram',
        orient: 'column',
        fmt: formatterOf('integer'),
        empty: values.length ? null : 'No values to show.',
      }
    }
    case 'boxPlot': {
      const groups = rowsOf(d.groups)
        .map((g, i) => {
          const stats = boxStats((Array.isArray(g.values) ? g.values : []).filter(isNumber))
          return stats
            ? { label: text(g.label), colour: colourClass(isColourName(g.tone) ? g.tone : null, i), stats }
            : null
        })
        .filter((g): g is NonNullable<typeof g> => g !== null)
      return {
        ...common(d, {
          summary: describe(d, groups.map((g) => `${g.label} median ${fmt(g.stats.median)}`).join(', ')),
          table: {
            columns: ['Group', 'Count', 'Min', 'Q1', 'Median', 'Q3', 'Max'],
            rows: groups.map((g) => [
              g.label,
              g.stats.count,
              fmt(g.stats.min),
              fmt(g.stats.q1),
              fmt(g.stats.median),
              fmt(g.stats.q3),
              fmt(g.stats.max),
            ]),
          },
          empty: groups.length ? null : 'No values to show.',
        }),
        shape: 'box',
        groups,
        fmt,
      }
    }
    case 'heatmap': {
      const xKey = isText(d.x) ? d.x : 'x'
      const yKey = isText(d.y) ? d.y : 'y'
      const vKey = isText(d.value) ? d.value : 'value'
      const xs: string[] = []
      const ys: string[] = []
      const rows = rowsOf(d.data)
      const cells = rows.map((row) => {
        const x = text(valueAt(row, xKey))
        const y = text(valueAt(row, yKey))
        if (!xs.includes(x)) xs.push(x)
        if (!ys.includes(y)) ys.push(y)
        return { x: xs.indexOf(x), y: ys.indexOf(y), value: num(valueAt(row, vKey)), label: `${y} · ${x}` }
      })
      const values = cells.map((c) => c.value).filter((v): v is number => v !== null)
      return {
        ...common(d, {
          summary: describe(d, `${ys.length} × ${xs.length} cells`),
          table: {
            columns: ['Row', 'Column', 'Value'],
            rows: cells.map((c) => [ys[c.y]!, xs[c.x]!, c.value === null ? null : fmt(c.value)]),
          },
          empty: cells.length ? null : 'No data to show.',
        }),
        shape: 'heat',
        xs,
        ys,
        cells,
        min: values.length ? Math.min(...values) : 0,
        max: values.length ? Math.max(...values) : 1,
        fmt,
        calendar: false,
      }
    }
    case 'calendarHeatmap': {
      const dateKey = isText(d.x) ? d.x : 'date'
      const vKey = isText(d.value) ? d.value : 'value'
      const byDay = new Map<string, number>()
      for (const row of rowsOf(d.data)) {
        const day = text(valueAt(row, dateKey)).slice(0, 10)
        const v = num(valueAt(row, vKey))
        if (day && v !== null) byDay.set(day, (byDay.get(day) ?? 0) + v)
      }
      const days = [...byDay.keys()].sort()
      const to = isText(d.to) ? d.to : (days[days.length - 1] ?? dayText(today()))
      const fromDefault = days[0] && dayNumber(to) - dayNumber(days[0]) <= 366 ? days[0] : dayText(dayNumber(to) - 364)
      const from = isText(d.from) ? d.from : fromDefault
      const weeks = calendarWeeks(from, to)
      const fmtMonth = new Intl.DateTimeFormat(undefined, { month: 'short', timeZone: 'UTC' })
      const xs = weeks.map((week) => {
        const first = week.find((day) => day !== null)
        return first && Number(first.slice(8, 10)) <= 7 ? fmtMonth.format(new Date(`${first}T12:00:00Z`)) : ''
      })
      const cells = weeks.flatMap((week, x) =>
        week.flatMap((day, y) => (day === null ? [] : [{ x, y, value: byDay.get(day) ?? null, label: day }])),
      )
      const values = cells.map((c) => c.value).filter((v): v is number => v !== null)
      return {
        ...common(d, {
          summary: describe(d, `${values.length} days with values from ${from} to ${to}`),
          table: {
            columns: ['Day', 'Value'],
            rows: days.filter((day) => day >= from && day <= to).map((day) => [day, fmt(byDay.get(day)!)]),
          },
          empty: weeks.length ? null : 'No days to show.',
        }),
        shape: 'heat',
        xs,
        ys: ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'],
        cells,
        min: values.length ? Math.min(...values) : 0,
        max: values.length ? Math.max(...values) : 1,
        fmt,
        calendar: true,
      }
    }
    case 'gantt': {
      const rows = rowsOf(d.data).map((row, i) => {
        const start = dayNumber(text(row.start).slice(0, 10))
        const kind = row.kind === 'milestone' || row.kind === 'gate' ? row.kind : 'task'
        const end = kind === 'task' && isText(row.end) ? Math.max(start, dayNumber(row.end.slice(0, 10))) : start
        return {
          id: idOf(row) ?? `row-${i}`,
          label: text(row.label ?? row.title),
          group: isText(row.group) ? row.group : null,
          start,
          end,
          kind: kind as 'task' | 'milestone' | 'gate',
          colour: colourClass(
            isColourName(row.tone) ? row.tone : kind === 'gate' ? 'warn' : null,
            kind === 'milestone' ? 4 : 0,
          ),
          done: row.done === true,
          link: linkOf(d, row) ?? (isTarget(row.url) ? row.url : null),
        }
      })
      const deps = rowsOf(d.data).flatMap((row, i) =>
        (Array.isArray(row.dependsOn) ? row.dependsOn : []).map((from) => ({ from: String(from), to: rows[i]!.id })),
      )
      const starts = rows.map((r) => r.start).filter(Number.isFinite)
      const ends = rows.map((r) => r.end).filter(Number.isFinite)
      const from = isText(d.from) ? dayNumber(d.from) : Math.min(...starts) - 3
      const to = isText(d.to) ? dayNumber(d.to) : Math.max(...ends) + 3
      return {
        ...common(d, {
          summary: describe(d, `${rows.length} rows from ${dayText(from)} to ${dayText(to)}`),
          table: {
            columns: ['Row', 'Kind', 'Start', 'End', 'Done'],
            rows: rows.map((r) => [
              r.label,
              r.kind,
              dayText(r.start),
              r.kind === 'task' ? dayText(r.end) : null,
              r.done ? 'yes' : 'no',
            ]),
          },
          empty: rows.length ? null : 'Nothing planned to show.',
        }),
        shape: 'gantt',
        rows,
        dependencies: deps,
        from: Number.isFinite(from) ? from : today(),
        to: Number.isFinite(to) ? to : today() + 30,
        today: d.today === false ? null : today(),
      }
    }
    case 'timeline': {
      const events = rowsOf(d.data)
        .map((e) => ({
          day: dayNumber(text(e.date).slice(0, 10)),
          date: text(e.date).slice(0, 10),
          label: text(e.label ?? e.title),
          detail: text(e.detail),
          colour: colourClass(isColourName(e.tone) ? e.tone : null, 0),
          link: linkOf(d, e) ?? (isTarget(e.url) ? e.url : null),
          id: idOf(e),
        }))
        .sort((a, b) => a.day - b.day)
      const from = isText(d.from) ? dayNumber(d.from) : (events[0]?.day ?? today()) - 2
      const to = isText(d.to) ? dayNumber(d.to) : (events[events.length - 1]?.day ?? today()) + 2
      return {
        ...common(d, {
          summary: describe(
            d,
            events
              .slice(0, 20)
              .map((e) => `${e.date} ${e.label}`)
              .join(', '),
          ),
          table: { columns: ['Date', 'Event', 'Detail'], rows: events.map((e) => [e.date, e.label, e.detail]) },
          empty: events.length ? null : 'No events to show.',
        }),
        shape: 'timeline',
        events,
        from,
        to,
        today: d.today === false ? null : today(),
      }
    }
    case 'gauge':
    case 'bullet': {
      const value = num(d.value) ?? 0
      const target = num(d.target)
      const min = num(d.min) ?? 0
      const max = num(d.max) ?? (d.kind === 'gauge' ? 100 : Math.max(value, target ?? 0, min + 1) * 1.1)
      return {
        ...common(d, {
          summary: describe(d, `${fmt(value)} of ${fmt(max)}${target !== null ? `, target ${fmt(target)}` : ''}`),
          table: {
            columns: ['', 'Value'],
            rows: [
              ['Value', fmt(value)],
              ...(target !== null ? [['Target', fmt(target)] as (string | number | null)[]] : []),
              ['Max', fmt(max)],
            ],
          },
        }),
        shape: d.kind,
        value,
        min,
        max,
        target,
        bands: rowsOf(d.bands).map((b) => ({
          to: num(b.to) ?? max,
          colour: colourClass(isColourName(b.tone) ? b.tone : 'neutral'),
        })),
        colour: colourClass(d.tone ?? 'info'),
        fmt,
      }
    }
    case 'treemap': {
      const key = seriesKeys(d)[0]!
      const xKey = labelKey(d)
      const groups: string[] = []
      const items = rowsOf(d.data)
        .map((row) => {
          const group = isText(d.group) ? text(valueAt(row, d.group)) || null : null
          if (group !== null && !groups.includes(group)) groups.push(group)
          return {
            label: text(valueAt(row, xKey)),
            value: num(valueAt(row, key)) ?? 0,
            group,
            colour: group !== null ? colourClass(null, groups.indexOf(group)) : colourClass(d.tone ?? null, 0),
            id: idOf(row),
            link: linkOf(d, row),
          }
        })
        .filter((i) => i.value > 0)
      return {
        ...common(d, {
          summary: describe(
            d,
            items
              .slice(0, 20)
              .map((i) => `${i.label} ${fmt(i.value)}`)
              .join(', '),
          ),
          table: {
            columns: ['Label', ...(groups.length ? ['Group'] : []), 'Value'],
            rows: items.map((i) => [i.label, ...(groups.length ? [i.group] : []), fmt(i.value)]),
          },
          legend: groups.map((g, i) => ({ label: g, colour: colourClass(null, i) })),
          empty: items.length ? null : 'No values more than 0 to show.',
        }),
        shape: 'treemap',
        items,
        fmt,
      }
    }
    case 'sankey': {
      const links = rowsOf(d.data)
        .map((l) => ({ from: text(l.from), to: text(l.to), value: num(l.value) ?? 0 }))
        .filter((l) => l.value > 0)
      return {
        ...common(d, {
          summary: describe(
            d,
            links
              .slice(0, 20)
              .map((l) => `${l.from} → ${l.to} ${fmt(l.value)}`)
              .join(', '),
          ),
          table: { columns: ['From', 'To', 'Value'], rows: links.map((l) => [l.from, l.to, fmt(l.value)]) },
          empty: links.length ? null : 'No flows to show.',
        }),
        shape: 'sankey',
        links,
        fmt,
      }
    }
    case 'network': {
      const groups: string[] = []
      const nodes = rowsOf(d.nodes).map((n) => {
        const group = isText(n.group) ? n.group : null
        if (group !== null && !groups.includes(group)) groups.push(group)
        return {
          id: String(n.id),
          label: text(n.label ?? n.title ?? n.id),
          colour: colourClass(isColourName(n.tone) ? n.tone : null, group !== null ? groups.indexOf(group) : 0),
          size: num(n.size) ?? 1,
          link: linkOf(d, n),
          group,
        }
      })
      const ids = new Set(nodes.map((n) => n.id))
      const edges = rowsOf(d.edges)
        .map((e) => ({ from: String(e.from), to: String(e.to), label: text(e.label) }))
        .filter((e) => ids.has(e.from) && ids.has(e.to))
      return {
        ...common(d, {
          summary: describe(d, `${nodes.length} nodes, ${edges.length} links`),
          table: {
            columns: ['From', 'To', 'Link'],
            rows: edges.map((e) => [
              nodes.find((n) => n.id === e.from)!.label,
              nodes.find((n) => n.id === e.to)!.label,
              e.label,
            ]),
          },
          legend: groups.map((g, i) => ({ label: g, colour: colourClass(null, i) })),
          empty: nodes.length ? null : 'No nodes to show.',
        }),
        shape: 'network',
        nodes,
        edges,
      }
    }
    default:
      return category(d)
  }
}
