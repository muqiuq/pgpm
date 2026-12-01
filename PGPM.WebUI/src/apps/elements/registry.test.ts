import { describe, expect, it } from 'vitest'
import {
  addElements,
  API_NAMES,
  checkElement,
  ELEMENTS,
  elementEntry,
  elementsReference,
  elementValue,
  helpersSource,
  initialValue,
  isEmptyValue,
  tableColumns,
  type Declaration,
} from './registry'

/** PLM's 23 elements, their checks and the helpers generated from them (docs/25-apps.md §5.4). */

const PLM_ELEMENTS = [
  'heading',
  'text',
  'markdown',
  'divider',
  'value',
  'table',
  'list',
  'pieChart',
  'barChart',
  'lineChart',
  'canvas',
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
  'button',
  'keep',
]

const problems = (raw: object) => checkElement(raw).problems

describe('the element registry (PLM’s 23)', () => {
  it('has every element of PLM’s scripts, and no API name among them', () => {
    const kinds = ELEMENTS.map((e) => e.kind)
    for (const kind of PLM_ELEMENTS) expect(kinds).toContain(kind)
    // P32's (§6) beside them: each kind once, none an API name (row and link are: columns and linkTo instead).
    expect(new Set(kinds).size).toBe(kinds.length)
    for (const kind of kinds) expect(API_NAMES as readonly string[]).not.toContain(kind)
  })

  it('generates a helper per element, and a reference line each', () => {
    const source = helpersSource()
    for (const kind of PLM_ELEMENTS) expect(source).toContain(`${kind}: function ${kind}(`)
    // The source is a function that hands out the helpers, as the engine calls it.
    const helpers = new Function(`return ${source}`)()(
      (kind: string, fields: object, settings: object | undefined) => ({
        kind,
        ...fields,
        ...settings,
      }),
    )
    expect(helpers.number('n', 'Number', { min: 1 })).toEqual({ kind: 'number', name: 'n', label: 'Number', min: 1 })
    expect(elementsReference().split('\n')).toHaveLength(ELEMENTS.length)
    expect(elementsReference()).toContain('pgpm.select(name, label, options, { default, required, runs, onChange })')
  })

  it('keeps only the keys an element knows, and checks them as PLM does', () => {
    const { declaration } = checkElement({ kind: 'heading', text: 'Hi', colour: 'red', line: 3 })
    expect(declaration).toEqual({ kind: 'heading', text: 'Hi' })
    expect(problems({ kind: 'heading' })).toEqual(['text must be text.'])
    expect(problems({ kind: 'nope' })).toEqual(['there is no element called "nope".'])
    expect(problems({ kind: 'select', name: '1x', options: [] })).toEqual([
      'its name must be a word like month: letters, digits, _ and $, not starting with a digit.',
      "its options must be a list, such as ['Food', 'Travel'].",
    ])
    expect(problems({ kind: 'select', name: 'a', options: ['x', 'x'] })).toEqual(['no option may be there twice.'])
    expect(problems({ kind: 'number', name: 'n', min: 3, max: 1 })).toEqual(['min is more than max.'])
    expect(problems({ kind: 'date', name: 'd', default: '2026-02-30' })).toEqual([
      "default must be a day as YYYY-MM-DD, 'today' or 'yesterday'.",
    ])
    expect(problems({ kind: 'pieChart', title: 'P', data: [{ label: 'a', value: -1 }] })).toEqual([
      "a pie chart's values may not be less than 0.",
    ])
    // An empty chart is drawn with its empty state (P32, §6.2); data that is no list is still refused.
    expect(problems({ kind: 'barChart', title: 'B', data: [] })).toEqual([])
    expect(problems({ kind: 'barChart', title: 'B', data: 'x' })[0]).toContain('data must be a list')
    expect(problems({ kind: 'button', name: 'run', label: 'Run' })[0]).toContain("run is the Run button's own name")
    expect(problems({ kind: 'keep', name: 'k', value: 'x'.repeat(20000) })).toEqual([
      'its value may be at most 16 KiB as JSON.',
    ])
    expect(problems({ kind: 'object', name: 'o', type: 'receipt' })[0]).toContain('type must be one of')
    expect(problems({ kind: 'form', name: 'f', item: 'p1', fields: ['impact_score'] })).toEqual([])
    expect(problems({ kind: 'form', name: 'f', fields: [] })).toEqual([
      "item must be an item's id.",
      "fields must be a list of 1 to 30 field keys, such as ['impact_score', 'business_value_chf'].",
    ])
  })

  it('checks PGPM’s input settings: runs and onChange', () => {
    expect(problems({ kind: 'textInput', name: 't', runs: false, onChange: 'go' })).toEqual([])
    expect(problems({ kind: 'textInput', name: 't', runs: 'no' })).toEqual(['runs must be true or false.'])
    expect(problems({ kind: 'checkbox', name: 'c', onChange: 'run' })[0]).toContain('onChange must be the name')
  })

  it('turns raw values into what the code gets', () => {
    const number: Declaration = { kind: 'number', name: 'n', default: 2 }
    expect(initialValue(number)).toBe('2')
    expect(elementValue(number, ' 7.5 ')).toBe(7.5)
    expect(elementValue(number, '')).toBeNull()
    const select: Declaration = { kind: 'select', name: 's', options: [1, 2] }
    expect(elementValue(select, '2')).toBe(2)
    expect(elementValue(select, '3')).toBeNull()
    expect(elementValue({ kind: 'month', name: 'm' }, '2026-13')).toBeNull()
    expect(isEmptyValue(false)).toBe(true)
    expect(isEmptyValue(0)).toBe(false)
  })

  it('lists a table’s columns as the rows have them', () => {
    expect(tableColumns([{ a: 1 }, { b: 2, a: 3 }])).toEqual(['a', 'b'])
    expect(tableColumns([[1, 2, 3]])).toEqual(['0', '1', '2'])
  })

  it('takes more elements, never twice and never an API name', () => {
    const extra = { kind: 'spark', params: ['data'], group: 'chart' as const, gives: 'a sparkline', check: () => [] }
    addElements(extra)
    expect(elementEntry('spark')).toBe(extra)
    expect(() => addElements(extra)).toThrow(/already/)
    expect(() => addElements({ ...extra, kind: 'sum' })).toThrow(/API/)
    ELEMENTS.splice(ELEMENTS.indexOf(extra), 1)
  })
})
