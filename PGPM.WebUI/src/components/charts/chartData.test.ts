import { describe, expect, it } from 'vitest'
import { barLayout, chartSummary, lineLayout, pieSlices, shareText } from './chartData'

/** PLM's pie, bar and line charts, as PGPM draws them (docs/25-apps.md §5.4). */

describe('the simple charts', () => {
  it('cuts a pie from the top, clockwise, leaving out the zeros', () => {
    const slices = pieSlices([
      { label: 'a', value: 1 },
      { label: 'b', value: 0 },
      { label: 'c', value: 1 },
    ])
    expect(slices.map((s) => s.index)).toEqual([0, 2])
    expect(slices[0]!.path).toBe('M0 0L0.0000 -1.0000A1 1 0 0 1 0.0000 1.0000Z')
    expect(pieSlices([{ label: 'all', value: 3 }])).toEqual([{ index: 0, path: null, whole: true }])
  })

  it('grows a negative bar left from the zero line', () => {
    const layout = barLayout([
      { label: 'up', value: 3 },
      { label: 'down', value: -1 },
    ])
    expect(layout.zero).toBe(25)
    expect(layout.bars).toEqual([
      { left: 25, width: 75, negative: false },
      { left: 0, width: 25, negative: true },
    ])
  })

  it('labels at most six points beneath a line', () => {
    const data = Array.from({ length: 24 }, (_, i) => ({ label: `m${i}`, value: i }))
    const layout = lineLayout(data)
    expect(layout.labelled.length).toBeLessThanOrEqual(6)
    expect(layout.labelled.at(-1)).toBe(23)
    expect(layout.grid).toEqual([23, 11.5, 0])
  })

  it('tells a screen reader what it shows', () => {
    expect(chartSummary('Pie', 'Spending', [{ label: 'Food', value: 120 }], 'CHF')).toBe(
      'Pie chart, Spending: Food 120 CHF',
    )
    expect(shareText(1, 3)).toBe('33.3 %')
  })
})
