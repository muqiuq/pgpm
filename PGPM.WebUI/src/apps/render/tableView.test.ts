import { describe, expect, it } from 'vitest'
import { tableColumnsOf, tableProblems } from '../elements/tables'
import { cellText, compareValues, sortOf, tableRowsCsv, tableTotals, tableView } from './tableView'

/** A table that acts (docs/25-apps.md §6.3): search, sort, groups, pages, totals, CSV. */

const rows = [
  { id: 'a', key: 'P-1', status: { name: 'Open' }, budget: 300, risk: 'high' },
  { id: 'b', key: 'P-2', status: { name: 'Done' }, budget: null, risk: 'low' },
  { id: 'c', key: 'P-10', status: { name: 'Open' }, budget: 100, risk: 'low' },
  { id: 'd', key: 'P-3', status: { name: 'Open' }, budget: 50, risk: 'high' },
]
const columns = tableColumnsOf(
  {
    kind: 'table',
    columns: [
      'key',
      { key: 'status.name', label: 'Status', cell: 'badge', tone: { key: 'risk', map: { high: 'danger' } } },
      { key: 'budget', format: 'money' },
    ],
  },
  rows,
)

describe('the columns', () => {
  it('reads keys and column objects, or the rows’ keys', () => {
    expect(columns.map((c) => [c.key, c.label, c.cell])).toEqual([
      ['key', 'key', 'text'],
      ['status.name', 'Status', 'badge'],
      ['budget', 'budget', 'text'],
    ])
    expect(columns[1]!.tone).toEqual({ key: 'risk', map: { high: 'danger' } })
    expect(tableColumnsOf({ kind: 'table' }, [{ a: 1 }, { b: 2, a: 3 }]).map((c) => c.key)).toEqual(['a', 'b'])
  })

  it('refuses what a table can’t do', () => {
    const bad = (settings: object) => tableProblems({ kind: 'table', rows, ...settings }).filter(Boolean)
    expect(bad({})).toEqual([])
    expect(bad({ columns: [{ label: 'x' }] })[0]).toContain('needs its key')
    expect(bad({ columns: [{ key: 'a', cell: 'chart' }] })[0]).toContain("a column's cell must be one of")
    expect(bad({ columns: [{ key: 'a', tone: { key: 'risk', map: { high: '#f00' } } }] })[0]).toContain('colour names')
    expect(bad({ pageSize: 0 })[0]).toContain('pageSize must be from 1 to 500')
    expect(bad({ totals: { budget: 'median' } })[0]).toContain('totals must be')
    expect(bad({ onRow: 'open', link: 'url' })[0]).toContain('onRow or link, not both')
    expect(bad({ actions: [{ name: 'run' }] })[0]).toContain('actions must be')
    expect(bad({ sort: '-status.name', select: 'many', frozenColumns: 2, stickyHeader: true })).toEqual([])
  })
})

const field = (row: unknown, key: string) => (row as Record<string, unknown>)[key]

describe('the view of the rows', () => {
  it('sorts by the declared key, numbers in text by their size, nothing last both ways', () => {
    expect(sortOf('-budget')).toEqual({ key: 'budget', desc: true })
    const byKey = tableView(rows, columns, { sort: sortOf('key') })
    expect(byKey.rows.map((r) => field(r.row, 'key'))).toEqual(['P-1', 'P-2', 'P-3', 'P-10'])
    const desc = tableView(rows, columns, { sort: sortOf('-budget') })
    expect(desc.rows.map((r) => field(r.row, 'id'))).toEqual(['a', 'c', 'd', 'b'])
    const asc = tableView(rows, columns, { sort: sortOf('budget') })
    expect(asc.rows.map((r) => field(r.row, 'id'))).toEqual(['d', 'c', 'a', 'b'])
    expect(compareValues(null, 1)).toBe(1)
  })

  it('searches the shown text of every column', () => {
    expect(tableView(rows, columns, { query: 'done' }).rows.map((r) => field(r.row, 'id'))).toEqual(['b'])
    expect(tableView(rows, columns, { query: 'p-1' }).rows.map((r) => field(r.row, 'id'))).toEqual(['a', 'c'])
  })

  it('groups rows under headings with their counts, across pages', () => {
    const view = tableView(rows, columns, { group: 'status.name', pageSize: 2, page: 1 })
    expect(view.pages).toBe(2)
    expect(view.rows.map((r) => r.group)).toEqual(['Open', 'Open', 'Open', 'Done'])
    // The second page opens with the last of Open (its heading again) and then Done.
    expect(view.page.map((p) => p.heading)).toEqual([
      { group: 'Open', count: 3 },
      { group: 'Done', count: 1 },
    ])
  })

  it('pages, and keeps the page within the pages', () => {
    const many = Array.from({ length: 250 }, (_, i) => ({ n: i }))
    const view = tableView(many, tableColumnsOf({ kind: 'table' }, many), { pageSize: 100, page: 7 })
    expect(view.pages).toBe(3)
    expect(view.pageIndex).toBe(2)
    expect(view.page).toHaveLength(50)
    expect(view.page[0]!.row.key).toBe('i:200')
  })

  it('sums, averages and counts what the search leaves', () => {
    const view = tableView(rows, columns, { query: 'open' })
    const totals = tableTotals(view.rows, columns, { budget: 'sum', key: 'count' })
    expect(totals.key).toBe('3')
    expect(totals.budget).toMatch(/450/)
    expect(tableTotals(view.rows, columns, { budget: 'avg' }).budget).toMatch(/150/)
  })

  it('writes the cells and the CSV', () => {
    expect(cellText({ name: 'Open' }, { format: null })).toBe('Open')
    expect(cellText({ key: 'P-1', title: 'Pilot' }, { format: null })).toBe('P-1 Pilot')
    expect(cellText(0.5, { format: 'percent' })).toMatch(/50/)
    const csv = tableRowsCsv(tableView(rows.slice(0, 2), columns, {}).rows, columns)
    expect(csv.split('\n')).toEqual(['key,Status,budget', 'P-1,Open,300', 'P-2,Done,'])
  })
})
