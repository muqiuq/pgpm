import { describe, expect, it } from 'vitest'
import type {
  CategorySpec,
  GanttSpec,
  HeatSpec,
  NetworkSpec,
  PieSpec,
  ScatterSpec,
  TreemapSpec,
} from '@/components/charts/spec'
import { chartSpec } from './chartSpec'

/** An app's chart declaration as its component draws it (docs/25-apps.md §6.2). */

describe('category charts', () => {
  it('reads PLM’s { label, value } rows as they were', () => {
    const spec = chartSpec({ kind: 'barChart', title: 'By phase', data: [{ label: 'Idea', value: 3 }] }) as CategorySpec
    expect(spec.shape).toBe('category')
    expect(spec.orient).toBe('bar')
    expect(spec.data).toEqual([{ label: 'Idea', values: [3], id: null, link: null }])
    expect(spec.legend).toEqual([])
    expect(spec.table).toEqual({ columns: ['Label', 'By phase'], rows: [['Idea', '3']] })
    expect(spec.summary).toBe('Bar chart, By phase: Idea 3')
    expect(spec.clickable).toBe(false)
  })

  it('reads several series at keys, stacked to 100 %, with marks, colours by name and links', () => {
    const spec = chartSpec({
      kind: 'columnChart',
      title: 'Load',
      data: [
        { month: '2026-01', open: 3, done: 1, url: '/projects' },
        { month: '2026-02', open: null, done: 4, url: 'javascript:alert(1)' },
      ],
      x: 'month',
      series: [{ key: 'open', tone: 'warn' }, 'done'],
      stacked: 'percent',
      marks: [{ y: 0.5, label: 'Half' }],
      link: 'url',
    }) as CategorySpec
    expect(spec.orient).toBe('column')
    expect(spec.stacked).toBe('percent')
    expect(spec.series.map((s) => [s.key, s.colour])).toEqual([
      ['open', 'chart-tone-warn'],
      ['done', 'chart-c1'],
    ])
    expect(spec.data[1]!.values).toEqual([null, 4])
    expect(spec.data.map((d) => d.link)).toEqual(['/projects', null])
    expect(spec.legend).toHaveLength(2)
    expect(spec.marks[0]).toMatchObject({ axis: 'y', at: 0.5, label: 'Half' })
    expect(spec.clickable).toBe(true)
  })

  it('draws a combo’s second series as a line on the right axis', () => {
    const spec = chartSpec({
      kind: 'comboChart',
      title: 'Ideas and rate',
      data: [{ label: 'Q1', count: 10, rate: 0.2 }],
      series: [{ key: 'count' }, { key: 'rate', axis: 'right' }],
      rightFormat: 'percent',
    }) as CategorySpec
    expect(spec.series.map((s) => [s.type, s.axis])).toEqual([
      ['bar', 'left'],
      ['line', 'right'],
    ])
    expect(spec.table.rows[0]![2]).toMatch(/20/)
  })

  it('keeps the top rows of ranked bars and sums the rest as Other', () => {
    const data = Array.from({ length: 13 }, (_, i) => ({ label: `P${i}`, value: i }))
    const spec = chartSpec({ kind: 'rankedBars', title: 'Top', data, top: 10 }) as CategorySpec
    expect(spec.data).toHaveLength(11)
    expect(spec.data[0]!.label).toBe('P12')
    expect(spec.data[10]).toMatchObject({ label: 'Other (3)', values: [0 + 1 + 2] })
  })

  it('marks a waterfall’s totals and bins a histogram', () => {
    const waterfall = chartSpec({
      kind: 'waterfall',
      title: 'Budget',
      data: [
        { label: 'Start', value: 100, total: true },
        { label: 'Cut', value: -20 },
      ],
    }) as CategorySpec
    expect(waterfall.waterfall).toEqual([true, false])
    const histogram = chartSpec({
      kind: 'histogram',
      title: 'Scores',
      values: [1, 2, 2, 3, 9],
      bins: 4,
    }) as CategorySpec
    expect(histogram.kind).toBe('histogram')
    expect(histogram.data.reduce((sum, d) => sum + (d.values[0] ?? 0), 0)).toBe(5)
  })

  it('says why it is empty', () => {
    expect(chartSpec({ kind: 'lineChart', title: 'L', data: [] }).empty).toBe('No data to show.')
    expect(chartSpec({ kind: 'radar', title: 'R', data: [{ label: 'a', value: 1 }] }).empty).toContain('at least 3')
  })
})

describe('the other kinds', () => {
  it('keeps PLM’s pie summary and gives a donut its total in the middle', () => {
    const pie = chartSpec({
      kind: 'pieChart',
      title: 'Split',
      data: [
        { label: 'A', value: 1 },
        { label: 'B', value: 3 },
      ],
    }) as PieSpec
    expect(pie.summary).toBe('Pie chart, Split: A 1, B 3')
    expect(pie.inner).toBe(0)
    const donut = chartSpec({
      kind: 'donut',
      title: 'D',
      data: [{ label: 'A', value: 1200 }],
      format: 'integer',
    }) as PieSpec
    expect(donut.inner).toBeGreaterThan(0)
    expect(donut.center).toMatch(/1.?200/)
  })

  it('leaves out a scatter’s rows without both numbers, colours its groups and splits its quadrants', () => {
    const spec = chartSpec({
      kind: 'scatter',
      title: 'Matrix',
      data: [
        { title: 'A', f: { x: 1, y: 2 }, team: 'Red', id: 'a' },
        { title: 'B', f: { x: 3, y: null }, team: 'Blue' },
        { title: 'C', f: { x: 5, y: 1 }, team: 'Blue', id: 'c' },
      ],
      x: 'f.x',
      y: 'f.y',
      label: 'title',
      group: 'team',
      quadrants: { x: 2.5, y: 1.5, labels: { tr: 'Do now' } },
      trend: true,
    }) as ScatterSpec
    expect(spec.points.map((p) => p.id)).toEqual(['a', 'c'])
    expect(spec.legend.map((l) => l.label)).toEqual(['Red', 'Blue'])
    expect(spec.quadrants).toMatchObject({ x: 2.5, y: 1.5, labels: { tr: 'Do now', tl: '' } })
    expect(spec.labels).toBe(true)
  })

  it('plans a gantt in days, with its dependencies and a link per row', () => {
    const spec = chartSpec({
      kind: 'gantt',
      title: 'Plan',
      data: [
        { id: 't1', label: 'Build', start: '2026-11-02', end: '2026-11-20', url: '/projects/1' },
        { id: 'm1', label: 'Go live', start: '2026-11-25', kind: 'milestone', dependsOn: ['t1'] },
      ],
      today: false,
    }) as GanttSpec
    expect(spec.rows[0]!.end - spec.rows[0]!.start).toBe(18)
    expect(spec.rows[1]).toMatchObject({ kind: 'milestone' })
    expect(spec.rows[1]!.end).toBe(spec.rows[1]!.start)
    expect(spec.rows[0]!.link).toBe('/projects/1')
    expect(spec.dependencies).toEqual([{ from: 't1', to: 'm1' }])
    expect(spec.today).toBeNull()
    expect(spec.from).toBeLessThan(spec.rows[0]!.start)
  })

  it('lays a calendar heat map out in weeks and sums a day’s values', () => {
    const spec = chartSpec({
      kind: 'calendarHeatmap',
      title: 'Activity',
      data: [
        { date: '2026-11-02', value: 2 },
        { date: '2026-11-02T10:00:00Z', value: 3 },
        { date: '2026-11-10', value: 1 },
      ],
      from: '2026-11-02',
      to: '2026-11-15',
    }) as HeatSpec
    expect(spec.calendar).toBe(true)
    expect(spec.cells.find((c) => c.label === '2026-11-02')!.value).toBe(5)
    expect(spec.max).toBe(5)
    expect(spec.table.rows).toHaveLength(2)
  })

  it('leaves out a treemap’s parts of 0 and a network’s edges to nodes that aren’t there', () => {
    const tree = chartSpec({
      kind: 'treemap',
      title: 'T',
      data: [
        { label: 'a', value: 3, p: 'X' },
        { label: 'b', value: 0, p: 'X' },
      ],
      group: 'p',
    }) as TreemapSpec
    expect(tree.items.map((i) => i.label)).toEqual(['a'])
    const network = chartSpec({
      kind: 'network',
      title: 'N',
      nodes: [{ id: 1, label: 'One' }, { id: 2 }],
      edges: [
        { from: 1, to: 2 },
        { from: 1, to: 3 },
      ],
    }) as NetworkSpec
    expect(network.nodes.map((n) => n.label)).toEqual(['One', '2'])
    expect(network.edges).toHaveLength(1)
  })

  it('writes a gauge against its target', () => {
    const spec = chartSpec({
      kind: 'gauge',
      title: 'Health',
      value: 72,
      target: 80,
      bands: [{ to: 50, tone: 'danger' }],
    })
    expect(spec.summary).toBe('Gauge chart, Health: 72 of 100, target 80')
  })
})
