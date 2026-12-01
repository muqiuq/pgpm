import { describe, expect, it } from 'vitest'
import { colourClass, formatValue, isFormat } from './format'
import {
  bands,
  boxStats,
  calendarWeeks,
  dayNumber,
  dayText,
  forceLayout,
  histogram,
  niceExtent,
  sankey,
  squarify,
  stack,
  trend,
} from './geometry'
import { tableCsv } from './spec'

/** The apps' charts' arithmetic (docs/25-apps.md §6.2): scales, stacks, bins, the treemap, the sankey, the force layout. */

describe('scales', () => {
  it('rounds an extent to nice ticks, 0 included unless asked otherwise', () => {
    const e = niceExtent(3, 97)
    expect([e.min, e.max]).toEqual([0, 100])
    expect(e.ticks[0]).toBe(0)
    expect(e.ticks.at(-1)).toBe(100)
    const steps = new Set(e.ticks.slice(1).map((t, i) => t - e.ticks[i]!))
    expect(steps.size).toBe(1)
    expect(niceExtent(-12, 30).min).toBeLessThanOrEqual(-12)
    expect(niceExtent(-12, 30).ticks).toContain(0)
    expect(niceExtent(52, 58, { zero: false }).min).toBeGreaterThan(0)
    expect(niceExtent(0, 0)).toMatchObject({ min: 0, max: 1 })
    expect(niceExtent(Number.NaN, 5).min).toBe(0)
  })

  it('places bands with their padding', () => {
    const b = bands(4, 400, 0.5)
    expect(b.slot).toBe(100)
    expect(b.width).toBe(50)
    expect(b.start(1)).toBe(125)
  })

  it('stacks positives up and negatives down, and to 1 as percent', () => {
    const { segments, min, max } = stack([
      [2, 3, -1],
      [1, null, -4],
    ])
    expect(segments[0]).toEqual([
      [0, 2],
      [2, 5],
      [-1, 0],
    ])
    expect(min).toBe(-4)
    expect(max).toBe(5)
    const percent = stack([[1, 3]], true)
    expect(percent.segments[0]![1]).toEqual([0.25, 1])
    expect(percent.max).toBe(1)
  })

  it('fits a trend line', () => {
    const t = trend([
      { x: 0, y: 1 },
      { x: 1, y: 3 },
      { x: 2, y: 5 },
    ])!
    expect(t.slope).toBeCloseTo(2)
    expect(t.intercept).toBeCloseTo(1)
    expect(trend([{ x: 1, y: 1 }])).toBeNull()
  })
})

describe('distributions', () => {
  it('bins values in bins of one width that hold every value', () => {
    const values = Array.from({ length: 100 }, (_, i) => i)
    const bins = histogram(values, 10)
    expect(bins.reduce((sum, b) => sum + b.count, 0)).toBe(100)
    expect(bins[0]!.from).toBeLessThanOrEqual(0)
    expect(bins.at(-1)!.to).toBeGreaterThan(99)
    expect(histogram([5, 5, 5])).toEqual([{ from: 5, to: 5, count: 3 }])
    expect(histogram([])).toEqual([])
  })

  it('finds quartiles, whiskers and outliers', () => {
    const s = boxStats([1, 2, 3, 4, 5, 6, 7, 8, 100])!
    expect(s.median).toBe(5)
    expect(s.q1).toBe(3)
    expect(s.q3).toBe(7)
    expect(s.outliers).toEqual([100])
    expect(s.max).toBe(8)
    expect(boxStats([])).toBeNull()
  })
})

describe('the treemap', () => {
  it('fills the box with rectangles as large as their values', () => {
    const box = { x: 0, y: 0, width: 300, height: 200 }
    const values = [6, 6, 4, 3, 2, 2, 1]
    const rects = squarify(values, box)
    const total = values.reduce((a, b) => a + b, 0)
    rects.forEach((r, i) => {
      expect(r).not.toBeNull()
      expect(r!.width * r!.height).toBeCloseTo((values[i]! / total) * 300 * 200, 0)
      expect(r!.x).toBeGreaterThanOrEqual(-0.001)
      expect(r!.y + r!.height).toBeLessThanOrEqual(200.001)
    })
    expect(squarify([0, 5], box)[0]).toBeNull()
  })
})

describe('the sankey', () => {
  it('puts each node in the column of its longest path, and drops a cycle', () => {
    const {
      nodes,
      bands: flows,
      dropped,
    } = sankey(
      [
        { from: 'Ideas', to: 'Assessed', value: 40 },
        { from: 'Assessed', to: 'Projects', value: 12 },
        { from: 'Ideas', to: 'Projects', value: 3 },
        { from: 'Projects', to: 'Ideas', value: 1 },
      ],
      { width: 600, height: 300 },
    )
    const column = Object.fromEntries(nodes.map((n) => [n.name, n.column]))
    expect(column).toEqual({ Ideas: 0, Assessed: 1, Projects: 2 })
    expect(dropped).toBe(1)
    expect(flows).toHaveLength(3)
    for (const n of nodes) expect(n.y + n.height).toBeLessThanOrEqual(300.001)
  })
})

describe('the force layout', () => {
  const nodes = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))
  const edges = [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'a' },
    { from: 'd', to: 'e' },
  ]

  it('lands the same graph the same way, inside the box', () => {
    const one = forceLayout(nodes, edges, { width: 400, height: 300 })
    const two = forceLayout(nodes, edges, { width: 400, height: 300 })
    expect(one).toEqual(two)
    for (const p of one) {
      expect(p.x).toBeGreaterThanOrEqual(12)
      expect(p.x).toBeLessThanOrEqual(388)
      expect(p.y).toBeGreaterThanOrEqual(12)
      expect(p.y).toBeLessThanOrEqual(288)
    }
  })

  it('keeps linked nodes nearer than unlinked ones', () => {
    const at = Object.fromEntries(forceLayout(nodes, edges, { width: 400, height: 300 }).map((p) => [p.id, p]))
    const distance = (a: string, b: string) => Math.hypot(at[a]!.x - at[b]!.x, at[a]!.y - at[b]!.y)
    expect(distance('d', 'e')).toBeLessThan(Math.max(distance('a', 'd'), distance('a', 'e'), distance('b', 'e')))
    expect(forceLayout([], [], { width: 10, height: 10 })).toEqual([])
  })
})

describe('days', () => {
  it('lays days out in weeks, Monday first', () => {
    const weeks = calendarWeeks('2026-11-04', '2026-11-16')
    expect(weeks[0]).toEqual([null, null, '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08'])
    expect(weeks).toHaveLength(3)
    expect(weeks[2]![0]).toBe('2026-11-16')
    expect(weeks[2]![1]).toBeNull()
    expect(calendarWeeks('2026-11-16', '2026-11-04')).toEqual([])
  })

  it('counts days both ways', () => {
    expect(dayText(dayNumber('2026-11-30'))).toBe('2026-11-30')
    expect(dayNumber('2026-12-01') - dayNumber('2026-11-30')).toBe(1)
  })
})

describe('formats and colours', () => {
  it('writes values as pgpm.format does', () => {
    expect(formatValue(0.42, 'percent')).toMatch(/42/)
    expect(formatValue(1200, 'money')).toMatch(/CHF/)
    expect(formatValue(1200, 'money:EUR')).toMatch(/€|EUR/)
    expect(formatValue(3, 'days')).toBe('3\u00a0d')
    expect(formatValue(null, 'number')).toBe('')
    expect(formatValue('text', 'number')).toBe('text')
    expect(isFormat('money:USD')).toBe(true)
    expect(isFormat('money:usd')).toBe(false)
  })

  it('gives colours by name only', () => {
    expect(colourClass('warn')).toBe('chart-tone-warn')
    expect(colourClass('c3')).toBe('chart-c3')
    expect(colourClass('#ff0000', 12)).toBe('chart-c2')
  })

  it('writes a table as CSV', () => {
    expect(
      tableCsv({
        columns: ['Label', 'Value'],
        rows: [
          ['a, b', 1],
          ['say "hi"', null],
        ],
      }),
    ).toBe('Label,Value\n"a, b",1\n"say ""hi""",')
  })
})
