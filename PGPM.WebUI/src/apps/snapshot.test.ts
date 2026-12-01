import { describe, expect, it } from 'vitest'
import { brokenText, cellValue, nearest, screenText } from './snapshot'
import type { Declaration } from './elements/registry'

/** The screen as text, with its data warnings (docs/25-apps.md §9.4, layer 5). */

describe('the screen as text', () => {
  it('writes one line per element, its facts, and its warnings', () => {
    const screen: Declaration[] = [
      { kind: 'heading', text: 'Portfolio', line: 1 },
      { kind: 'value', label: 'Active projects', value: 42, line: 2 },
      { kind: 'value', label: 'Late', value: null, line: 3 },
      {
        kind: 'barChart',
        title: 'By phase',
        data: [
          { label: 'Idea', value: 3 },
          { label: 'undefined', value: 1 },
        ],
        line: 4,
      },
      { kind: 'select', name: 'phase', label: 'Phase', options: ['all', 'PoC'], line: 5 },
    ]
    const { text, warnings } = screenText(screen, { ms: 212, inputs: { phase: 'all' } })
    const lines = text.split('\n')
    expect(lines[0]).toBe('screen · 5 elements · 212 ms')
    expect(lines[1]).toBe('heading "Portfolio"')
    expect(lines[2]).toBe('value "Active projects" = "42"')
    expect(lines[3]).toContain('⚠ shows nothing')
    expect(lines[4]).toContain('barChart "By phase" 2 points: Idea 3, undefined 1')
    expect(lines[4]).toContain('⚠ label "undefined" ×1')
    expect(lines[5]).toBe('select "phase" = "all" (2 options)')
    expect(warnings).toEqual(['value (line 3): shows nothing', 'barChart (line 4): label "undefined" ×1'])
  })

  it('warns of a table’s empty columns, keys that name no field, and rows cut', () => {
    const rows = Array.from({ length: 4 }, (_, i) => ({
      key: `P-${i}`,
      owner: { name: i ? null : 'Anna' },
      fields: { feasibility_index: i },
    }))
    const { warnings } = screenText(
      [{ kind: 'table', rows, columns: ['key', 'owner.name', 'fields.feasibility'], line: 7 }],
      { fieldKeys: ['feasibility_index', 'impact_score'] },
    )
    expect(warnings).toEqual([
      'table (line 7): column "owner.name" is empty in 3 rows',
      'table (line 7): column "fields.feasibility" is empty in every row',
      'table (line 7): "fields.feasibility" is not a field (did you mean fields.feasibility_index?)',
    ])
    const many = screenText([{ kind: 'table', rows: Array.from({ length: 5001 }, () => ({ a: 1 })) }])
    expect(many.warnings[0]).toContain('only the first 5000 of 5001 rows are shown')
  })

  it('indents the children of layout elements, and lists what was left out', () => {
    const { text, warnings } = screenText(
      [{ kind: 'card', title: 'Late', children: [{ kind: 'text', text: 'NaN days' }] }],
      { problems: [{ text: 'pgpm.value(): label must be text.', line: 9 }] },
    )
    expect(text.split('\n').slice(1)).toEqual(['card "Late"', '  text "NaN days"'.padEnd(50) + ' ⚠ shows NaN'])
    expect(warnings).toContain('left out (line 9): pgpm.value(): label must be text.')
  })
})

describe('the lines of P32’s elements (§6)', () => {
  it('writes a chart’s series and settings, and warns of keys that name nothing', () => {
    const { text, warnings } = screenText(
      [
        {
          kind: 'columnChart',
          title: 'Load',
          data: [
            { m: 'Jan', open: 3, done: null },
            { m: 'Feb', open: 1, done: null },
          ],
          x: 'm',
          y: ['open', 'done'],
          stacked: true,
          onClick: 'drill',
          line: 2,
        },
        {
          kind: 'scatter',
          title: 'Matrix',
          data: [{ f: { a: 1, b: 2 } }, { f: { a: 1 } }],
          x: 'f.a',
          y: 'fields.impakt',
          line: 3,
        },
        {
          kind: 'gantt',
          title: 'Plan',
          data: [{ id: 't', start: '2026-11-02', end: '2026-11-01', dependsOn: ['x'] }],
          line: 4,
        },
        { kind: 'gauge', title: 'Health', value: 120, target: 80, line: 5 },
      ],
      { fieldKeys: ['impact'] },
    )
    const lines = text.split('\n')
    expect(lines[1]).toContain(
      'columnChart "Load" 2 points × 2 series (open, done): Jan 3/, Feb 1/, stacked, onClick drill',
    )
    expect(warnings).toContain('columnChart (line 2): no row has a value at "done"')
    expect(lines[2]).toContain('scatter "Matrix" 0 points of f.a × fields.impakt')
    expect(warnings).toContain('scatter (line 3): no points')
    expect(warnings).toContain('scatter (line 3): "fields.impakt" is not a field (did you mean fields.impact?)')
    expect(lines[3]).toContain('gantt "Plan" 1 row (1 task) from 2026-11-01 to 2026-11-02')
    expect(warnings).toContain('gantt (line 4): dependsOn names 1 id not in the rows (x)')
    expect(warnings).toContain('gantt (line 4): 1 row ending before it starts')
    expect(lines[4]).toContain('gauge "Health" 120 of 100, target 80')
    expect(warnings).toContain('gauge (line 5): the value 120 is outside 0–100')
  })

  it('writes a table’s settings and warns of keys in no row', () => {
    const { text, warnings } = screenText([
      {
        kind: 'table',
        title: 'Projects',
        rows: [
          { key: 'P-1', budget: 3 },
          { key: 'P-2', budget: 4 },
        ],
        columns: ['key', { key: 'budget', format: 'money' }],
        sort: '-budget',
        group: 'phase',
        totals: { budget: 'sum', cost: 'sum' },
        select: 'many',
        onRow: 'open',
        line: 8,
      },
    ])
    expect(text.split('\n')[1]).toContain(
      'table "Projects" 2 rows × 2 columns: key, budget (sorted by -budget; grouped by phase; totals sum budget, sum cost; rows picked for pgpm.selection; onRow open) ⚠',
    )
    expect(warnings).toEqual([
      'table (line 8): the group key "phase" is in no row',
      'table (line 8): totals name "cost", which is no column',
    ])
  })

  it('indents tabs’ and an accordion’s parts under their labels, and writes figures and inputs', () => {
    const { text, warnings } = screenText(
      [
        {
          kind: 'tabs',
          name: 'view',
          tabs: [
            {
              label: 'Numbers',
              children: [{ kind: 'stat', label: 'Budget', value: 1200, format: 'integer', delta: 5 }],
            },
            { label: 'Words', children: [{ kind: 'callout', text: 'undefined left', tone: 'warn' }] },
          ],
        },
        { kind: 'progress', label: 'Done', value: 120, line: 3 },
        { kind: 'multiSelect', name: 'm', label: 'M', options: ['a', 'b'] },
        { kind: 'columns', children: [{ kind: 'search', name: 'm', label: 'Q' }] },
      ],
      { inputs: { m: ['a'] } },
    )
    expect(text.split('\n').slice(1, 6)).toEqual([
      'tabs "view" 2 tabs',
      '  tab "Numbers"',
      '    stat "Budget" = "1,200", delta +5'.replace('1,200', new Intl.NumberFormat(undefined).format(1200)),
      '  tab "Words"',
      '    callout (warn) "undefined left"'.padEnd(50) + ' ⚠ shows undefined',
    ])
    expect(text).toContain('multiSelect "m" = "[\\"a\\"]" (2 options)')
    expect(warnings).toContain('progress (line 3): the value 120 is more than max 100')
    expect(warnings).toContain('search: the name "m" is used by two elements: the second is left out')
  })
})

describe('its helpers', () => {
  it('reads a key, or a path where the row has no such key', () => {
    expect(cellValue({ 'a.b': 1, a: { b: 2 } }, 'a.b')).toBe(1)
    expect(cellValue({ a: { b: 2 } }, 'a.b')).toBe(2)
    expect(cellValue({ a: null }, 'a.b')).toBeUndefined()
  })

  it('finds the nearest key, or none that is far', () => {
    expect(nearest('impact_scor', ['impact_score', 'value'])).toBe('impact_score')
    expect(nearest('xyz', ['impact_score'])).toBeNull()
  })

  it('tells broken text', () => {
    expect(brokenText('3 undefined')).toBe('undefined')
    expect(brokenText('[object Object]')).toBe('[object Object]')
    expect(brokenText(Number.NaN)).toBe('NaN')
    expect(brokenText('Undefined behaviour')).toBeNull()
  })
})
