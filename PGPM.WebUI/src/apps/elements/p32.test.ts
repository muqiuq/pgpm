import { describe, expect, it } from 'vitest'
import { checkScreen, collectInputs, keptValues, normaliseValues, screenInputs } from '../screen'
import { presetRange, rangeValue } from './inputs'
import { MAX_DEPTH } from './layout'
import {
  checkElement,
  elementEntry,
  elementsReference,
  elementValue,
  ELEMENTS,
  flattenScreen,
  helpersSource,
  initialValue,
  type Declaration,
} from './registry'

/** The elements beyond PLM's (docs/25-apps.md §6): their checks, their values, and containers on a screen. */

const problems = (raw: object) => checkElement(raw).problems
const P32 = [
  ['columns', 'card', 'section', 'tabs', 'accordion'],
  ['stat', 'progress', 'progressRing', 'meters', 'callout', 'badge', 'tagList', 'linkTo', 'itemCard', 'itemCards'],
  ['personChip', 'avatars', 'image', 'activity', 'empty', 'spacer'],
  [
    'columnChart',
    'areaChart',
    'comboChart',
    'donut',
    'rankedBars',
    'funnel',
    'waterfall',
    'radar',
    'scatter',
    'bubble',
  ],
  [
    'sparkline',
    'histogram',
    'boxPlot',
    'heatmap',
    'calendarHeatmap',
    'gantt',
    'timeline',
    'gauge',
    'bullet',
    'treemap',
  ],
  ['sankey', 'network'],
  [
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
  ],
].flat()

describe('the elements of P32', () => {
  it('are each in the registry, with a helper and a reference line that says what each gives', () => {
    const source = helpersSource()
    for (const kind of P32) {
      expect(elementEntry(kind), kind).not.toBeNull()
      expect(source).toContain(`${kind}: function ${kind}(`)
      expect(elementEntry(kind)!.gives.length, kind).toBeGreaterThan(10)
    }
    expect(elementsReference()).toContain('pgpm.stat({ label, value, format')
    expect(ELEMENTS.filter((e) => e.group === 'chart').map((e) => e.kind)).toContain('pieChart')
  })

  it('accept good declarations', () => {
    const good: Declaration[] = [
      { kind: 'columns', children: [{ kind: 'text', text: 'a' }], spans: [8, 4], gap: 'large' },
      { kind: 'card', title: 'Late', children: [], actions: [{ name: 'refresh', label: 'Refresh' }], tone: 'warn' },
      { kind: 'tabs', name: 'view', tabs: [{ label: 'Open', children: [] }] },
      { kind: 'accordion', name: 'more', items: [{ label: 'Details', children: [], open: true }] },
      {
        kind: 'stat',
        label: 'Budget',
        value: 1200,
        format: 'money:EUR',
        delta: -0.1,
        deltaFormat: 'percent',
        trend: [1, 2],
        link: '/projects',
      },
      { kind: 'progress', label: 'Done', value: 40 },
      { kind: 'meters', items: [{ label: 'A', value: 3, max: 5, tone: 'c2' }] },
      { kind: 'callout', text: '**Careful**', tone: 'danger', title: 'Note' },
      { kind: 'badge', text: 'Late', tone: 'danger' },
      { kind: 'linkTo', label: 'Docs', to: 'https://example.org/docs' },
      { kind: 'itemCard', item: { id: 'x', title: 'Pilot', status: { name: 'Open' } } },
      { kind: 'avatars', people: ['Anna Muster', { name: 'Ben' }] },
      { kind: 'activity', entries: [{ at: '2026-11-30', who: 'Anna', what: 'closed P-1', link: '/projects/1' }] },
      { kind: 'columnChart', title: 'C', data: [{ label: 'a', open: 1, done: 2 }], y: ['open', 'done'], stacked: true },
      { kind: 'scatter', title: 'S', data: [{ a: 1, b: 2 }], x: 'a', y: 'b', quadrants: { x: 0, y: 0 } },
      {
        kind: 'gantt',
        title: 'G',
        data: [{ id: 1, label: 'x', start: '2026-11-01', end: '2026-11-05' }],
        today: false,
      },
      { kind: 'gauge', title: 'H', value: 72, bands: [{ to: 50, tone: 'danger' }] },
      { kind: 'sankey', title: 'F', data: [{ from: 'a', to: 'b', value: 3 }] },
      { kind: 'network', title: 'N', nodes: [{ id: 'a' }], edges: [] },
      { kind: 'multiSelect', name: 'm', label: 'M', options: ['a', 'b'], default: ['a'] },
      { kind: 'slider', name: 's', label: 'S', range: true, default: [10, 20] },
      { kind: 'dateRange', name: 'd', label: 'D', presets: ['30d', 'year'], default: '30d' },
      { kind: 'rating', name: 'r', label: 'R', na: true, default: 'na' },
      { kind: 'item', name: 'i', label: 'I', types: ['project'], multiple: true, default: [] },
      { kind: 'tags', name: 't', label: 'T', suggestions: ['x'] },
    ]
    for (const d of good) expect(problems(d), d.kind).toEqual([])
  })

  it('refuse bad ones, saying what to do', () => {
    expect(problems({ kind: 'columns', children: 'x' })[0]).toContain('children must be a list of elements')
    expect(problems({ kind: 'columns', children: [], spans: [13] })[0]).toContain(
      'spans must be a list of whole numbers',
    )
    expect(problems({ kind: 'card', children: [], tone: '#ff0000' })[0]).toContain('tone must be a colour name')
    expect(problems({ kind: 'tabs', name: 'v', tabs: [] })[0]).toContain('tabs must be a list of { label, children }')
    expect(problems({ kind: 'stat', label: 'x', link: 'javascript:alert(1)' })[0]).toContain('link must be a PGPM path')
    expect(problems({ kind: 'linkTo', label: 'x', to: 'http://insecure.example' })[0]).toContain('https URL')
    expect(problems({ kind: 'columnChart', title: 'C', data: [{ label: 'a', value: 'many' }] })[0]).toContain(
      'the value at value must be a number',
    )
    expect(problems({ kind: 'columnChart', title: 'C', data: [{ label: 'a', n: 1 }] })[0]).toContain(
      'name the key with y',
    )
    const many = Array.from({ length: 501 }, (_, i) => ({ label: String(i), value: i }))
    expect(problems({ kind: 'lineChart', title: 'L', data: many })[0]).toContain('at most 500 rows')
    const scatter = Array.from({ length: 2000 }, (_, i) => ({ a: i, b: i }))
    expect(problems({ kind: 'scatter', title: 'S', data: scatter, x: 'a', y: 'b' })).toEqual([])
    expect(problems({ kind: 'scatter', title: 'S', data: [...scatter, { a: 1, b: 1 }], x: 'a', y: 'b' })[0]).toContain(
      'at most 2000 rows',
    )
    expect(problems({ kind: 'gantt', title: 'G', data: [{ id: 1, start: '1.11.2026' }] })[0]).toContain(
      'start as a day',
    )
    expect(problems({ kind: 'segmented', name: 's', label: 'S', options: 'abcdefghi'.split('') })[0]).toContain(
      'at most 8',
    )
    expect(problems({ kind: 'slider', name: 's', label: 'S', min: 5, max: 1 })[0]).toContain(
      'min must be less than max',
    )
    expect(problems({ kind: 'dateRange', name: 'd', label: 'D', presets: ['week'] })[0]).toContain(
      'presets must be from',
    )
    expect(problems({ kind: 'rating', name: 'r', label: 'R', default: 6 })[0]).toContain('0 to 5')
    expect(problems({ kind: 'item', name: 'i', label: 'I', types: ['widget'] })[0]).toContain('types must be from')
  })

  it('keep a card’s item slim: its card keys and the fields asked for', () => {
    const { declaration } = checkElement({
      kind: 'itemCard',
      item: {
        id: 'x',
        title: 'Pilot',
        status: { id: 's', name: 'Open', category: 'open', color: '#fff' },
        fields: { budget: 3, secret: 1 },
        access: 'all',
      },
      fields: ['fields.budget'],
    })
    expect(declaration!.item).toEqual({
      id: 'x',
      title: 'Pilot',
      status: { id: 's', name: 'Open', category: 'open' },
      fields: { budget: 3 },
    })
  })
})

describe('the values of the inputs beyond PLM’s', () => {
  const value = (d: Declaration, raw: unknown) => elementValue(d, raw)

  it('are plain data, lists and ranges kept as JSON text', () => {
    const multi: Declaration = { kind: 'multiSelect', name: 'm', options: ['a', 'b', 3] }
    expect(initialValue(multi)).toBe('[]')
    expect(value(multi, '["a","3","x"]')).toEqual(['a', 3])
    expect(
      value(
        { kind: 'segmented', name: 's', options: ['x', 'y'] },
        initialValue({ kind: 'segmented', name: 's', options: ['x', 'y'] }),
      ),
    ).toBe('x')
    expect(value({ kind: 'toggle', name: 't' }, 'true')).toBe(true)
    const slider: Declaration = { kind: 'slider', name: 's', range: true, min: 0, max: 10 }
    expect(value(slider, initialValue(slider))).toEqual([0, 10])
    expect(value({ kind: 'slider', name: 's' }, '')).toBeNull()
    expect(value({ kind: 'time', name: 't' }, '25:00')).toBeNull()
    expect(value({ kind: 'datetime', name: 't' }, '2026-11-30T14:05:33')).toBe('2026-11-30T14:05')
    expect(value({ kind: 'rating', name: 'r' }, '')).toBeNull()
    expect(value({ kind: 'rating', name: 'r' }, 4)).toBe(4)
    expect(value({ kind: 'item', name: 'i', multiple: true }, '["a","b"]')).toEqual(['a', 'b'])
    expect(value({ kind: 'tags', name: 't' }, ['x', 1])).toEqual(['x'])
  })

  it('give a date range’s preset as days', () => {
    const today = new Date(2026, 10, 30)
    expect(presetRange('7d', today)).toEqual({ from: '2026-11-24', to: '2026-11-30' })
    expect(presetRange('quarter', today)).toEqual({ from: '2026-10-01', to: '2026-12-31' })
    expect(presetRange('lastQuarter', today)).toEqual({ from: '2026-07-01', to: '2026-09-30' })
    expect(presetRange('lastYear', today)).toEqual({ from: '2025-01-01', to: '2025-12-31' })
    expect(rangeValue('{"from":"2026-01-01","to":"2026-01-31"}')).toEqual({ from: '2026-01-01', to: '2026-01-31' })
    expect(rangeValue('')).toBeNull()
  })
})

describe('containers on a screen', () => {
  const screen = [
    {
      kind: 'columns',
      line: 1,
      children: [
        {
          kind: 'card',
          title: 'Filters',
          line: 2,
          children: [{ kind: 'search', name: 'q', label: 'Search', line: 3 }],
        },
        {
          kind: 'tabs',
          name: 'view',
          line: 4,
          tabs: [
            { label: 'Chart', children: [{ kind: 'value', line: 5 }] },
            { label: 'Table', children: [{ kind: 'toggle', name: 'all', label: 'All', default: true, line: 6 }] },
          ],
        },
      ],
    },
    { kind: 'keep', name: 'k', value: 1, line: 7 },
  ]

  it('checks the children like the screen’s, leaving out what has a problem', () => {
    const { screen: checked, problems } = checkScreen(screen)
    expect(problems).toEqual([{ text: 'pgpm.value(): label must be text. It is left out of the screen.', line: 5 }])
    const tabs = (checked[0]!.children as Declaration[])[1]!
    expect((tabs.tabs as { children: unknown[] }[])[0]!.children).toEqual([])
    expect(flattenScreen(checked).map((d) => d.kind)).toEqual(['columns', 'card', 'search', 'tabs', 'toggle', 'keep'])
    expect(screenInputs(checked).map((d) => d.name)).toEqual(['q', 'all'])
    expect(keptValues(checked).map((d) => d.name)).toEqual(['k'])
    const { inputs } = collectInputs(checked, { q: 'pil' }, {})
    expect(inputs).toEqual({ q: 'pil', all: true })
  })

  it('refuses a name used twice, inside containers too', () => {
    const { problems } = checkScreen([
      { kind: 'textInput', name: 'q', line: 1 },
      { kind: 'card', children: [{ kind: 'search', name: 'q', label: 'Q', line: 2 }], line: 3 },
      { kind: 'tabs', name: 'q', tabs: [{ label: 'A', children: [] }], line: 4 },
    ])
    expect(problems.map((p) => p.line)).toEqual([2, 4])
    expect(problems[0]!.text).toContain('the name q is used twice')
  })

  it('goes at most so deep', () => {
    let deep: Declaration = { kind: 'text', text: 'deep' }
    for (let i = 0; i <= MAX_DEPTH; i++) deep = { kind: 'card', children: [deep] }
    const { problems } = checkScreen([deep])
    expect(problems[0]!.text).toContain(`containers may go at most ${MAX_DEPTH} deep`)
  })

  it('keeps a list or a range as its JSON text among the values', () => {
    expect(normaliseValues({ m: ['a'], r: { from: '2026-01-01' }, n: null, t: 'x' })).toEqual({
      m: '["a"]',
      r: '{"from":"2026-01-01"}',
      t: 'x',
    })
  })
})
