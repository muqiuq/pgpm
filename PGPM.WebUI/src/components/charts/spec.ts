/**
 * What the apps' charts draw (docs/25-apps.md §6.2), as the page hands it to them: checked and normalised from an element's
 * declaration (apps/render/chartSpec.ts), so the components only draw. Every chart has its table (*Show as table*, the CSV)
 * and its summary for a screen reader from the same rows.
 */

/** How a value is written. */
export type Fmt = (value: unknown) => string

/** What a click on a mark is about: the press's `pgpm.point`, or what a link opens. */
export interface Picked {
  chart: string
  series: string | null
  label: string
  value: number | null
  id: string | null
  /** A PGPM path or an https URL the mark links to. */
  link: string | null
}

/** A target line or band (`marks`), on the value axis (y) or the category/x axis (x). */
export interface Mark {
  axis: 'x' | 'y'
  at: number | null
  from: number | null
  to: number | null
  label: string
  colour: string
}

export interface ChartTable {
  columns: string[]
  rows: (string | number | null)[][]
}

export interface LegendEntry {
  label: string
  colour: string
}

/** The frame's part of every chart. */
export interface ChartCommon {
  kind: string
  title: string
  subtitle: string
  summary: string
  table: ChartTable
  legend: LegendEntry[]
  /** Marks can be clicked (a press or a link). */
  clickable: boolean
  empty: string | null
  /** The drawing's height in px, where the kind lets it be set (`height`, the category charts). */
  height: number | null
}

export interface CategorySeries {
  key: string
  label: string
  colour: string
  /** In a combo chart: drawn as bars or a line, on the left or the right axis. */
  type: 'bar' | 'line' | 'area'
  axis: 'left' | 'right'
}

export interface CategoryDatum {
  label: string
  values: (number | null)[]
  id: string | null
  link: string | null
}

export interface CategorySpec extends ChartCommon {
  shape: 'category'
  orient: 'column' | 'bar'
  series: CategorySeries[]
  data: CategoryDatum[]
  stacked: false | 'stack' | 'percent'
  marks: Mark[]
  fmt: Fmt
  fmtRight: Fmt
  /** Waterfall: each bar floats from the running total; `total` bars stand on 0. */
  waterfall: boolean[] | null
}

export interface PieSpec extends ChartCommon {
  shape: 'pie'
  inner: number
  center: string
  data: { label: string; value: number; colour: string; id: string | null; link: string | null }[]
  fmt: Fmt
}

export interface ScatterSpec extends ChartCommon {
  shape: 'scatter'
  points: {
    x: number
    y: number
    size: number | null
    label: string
    colour: string
    id: string | null
    link: string | null
    group: string | null
  }[]
  xLabel: string
  yLabel: string
  xFmt: Fmt
  yFmt: Fmt
  quadrants: { x: number; y: number; labels: { tl: string; tr: string; bl: string; br: string } } | null
  trend: boolean
  labels: boolean
  marks: Mark[]
}

export interface SparkSpec extends ChartCommon {
  shape: 'spark'
  values: number[]
  colour: string
  fmt: Fmt
}

export interface BoxSpec extends ChartCommon {
  shape: 'box'
  groups: {
    label: string
    colour: string
    stats: import('./geometry').BoxStats
  }[]
  fmt: Fmt
}

export interface HeatSpec extends ChartCommon {
  shape: 'heat'
  xs: string[]
  ys: string[]
  cells: { x: number; y: number; value: number | null; label: string }[]
  min: number
  max: number
  fmt: Fmt
  calendar: boolean
}

export interface GanttSpec extends ChartCommon {
  shape: 'gantt'
  rows: {
    id: string
    label: string
    group: string | null
    start: number
    end: number
    kind: 'task' | 'milestone' | 'gate'
    colour: string
    done: boolean
    link: string | null
  }[]
  dependencies: { from: string; to: string }[]
  from: number
  to: number
  today: number | null
}

export interface TimelineSpec extends ChartCommon {
  shape: 'timeline'
  events: {
    day: number
    date: string
    label: string
    detail: string
    colour: string
    link: string | null
    id: string | null
  }[]
  from: number
  to: number
  today: number | null
}

export interface FunnelSpec extends ChartCommon {
  shape: 'funnel'
  steps: { label: string; value: number; colour: string; id: string | null; link: string | null }[]
  fmt: Fmt
}

export interface GaugeSpec extends ChartCommon {
  shape: 'gauge' | 'bullet'
  value: number
  min: number
  max: number
  target: number | null
  bands: { to: number; colour: string }[]
  colour: string
  fmt: Fmt
}

export interface RadarSpec extends ChartCommon {
  shape: 'radar'
  axes: string[]
  series: { label: string; colour: string; values: (number | null)[] }[]
  max: number
  fmt: Fmt
}

export interface TreemapSpec extends ChartCommon {
  shape: 'treemap'
  items: {
    label: string
    value: number
    group: string | null
    colour: string
    id: string | null
    link: string | null
  }[]
  fmt: Fmt
}

export interface SankeySpec extends ChartCommon {
  shape: 'sankey'
  links: { from: string; to: string; value: number }[]
  fmt: Fmt
}

export interface NetworkSpec extends ChartCommon {
  shape: 'network'
  nodes: { id: string; label: string; colour: string; size: number; link: string | null; group: string | null }[]
  edges: { from: string; to: string; label: string }[]
}

export type ChartSpec =
  | CategorySpec
  | PieSpec
  | ScatterSpec
  | SparkSpec
  | BoxSpec
  | HeatSpec
  | GanttSpec
  | TimelineSpec
  | FunnelSpec
  | GaugeSpec
  | RadarSpec
  | TreemapSpec
  | SankeySpec
  | NetworkSpec

/** A table's CSV: quoted where needed, a header line, one line per row. */
export function tableCsv(table: ChartTable): string {
  const cell = (value: unknown) => {
    const text = value === null || value === undefined ? '' : String(value)
    return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return [table.columns.map(cell).join(','), ...table.rows.map((row) => row.map(cell).join(','))].join('\n')
}
