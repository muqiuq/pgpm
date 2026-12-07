import { describe, expect, it } from 'vitest'
import type { ItemRow, StatusRow } from '@/local/rows'
import { canMoveTo, cardsOf, statusColumns } from './boards'

const status = (id: string, extra: Partial<StatusRow> = {}) =>
  ({
    id,
    itemType: 'project',
    name: id,
    color: '#000000',
    category: 'open',
    sortOrder: 1,
    isArchived: false,
    deleted: false,
    ...extra,
  }) as StatusRow
const project = (extra: Partial<ItemRow> = {}) =>
  ({ id: 'p1', type: 'project', title: 'P', statusId: 'idea', access: 'edit', ...extra }) as ItemRow

/** A list's board (doc 32 §8): the statuses as columns, a move by the status select's rules. */
describe('boards (doc 32 §8)', () => {
  const statuses = [
    status('idea', { sortOrder: 1 }),
    status('mvp', { sortOrder: 2 }),
    status('closed', { sortOrder: 3, category: 'closed' }),
    status('old', { sortOrder: 4, isArchived: true }),
  ]

  it('has a column per status in order, the closed ones folded, an archived one only while in use', () => {
    expect(statusColumns(statuses, 'project', [project()]).map((c) => [c.key, !!c.folded])).toEqual([
      ['idea', false],
      ['mvp', false],
      ['closed', true],
    ])
    expect(statusColumns(statuses, 'project', [project({ statusId: 'old' })]).map((c) => c.key)).toContain('old')
    expect(cardsOf([project({ statusId: 'mvp' })])[0]!.column).toBe('mvp')
    expect(cardsOf([{ ...project(), type: 'task', taskDone: true } as ItemRow])[0]!.column).toBe('done')
  })

  it('moves only what the status select may change', () => {
    const rules = { statuses, templates: new Map([['t1', { statusIds: ['idea'] }]]), statusRight: true }
    expect(canMoveTo(project(), 'mvp', rules)).toBe(true)
    expect(canMoveTo(project({ access: 'read' }), 'mvp', rules)).toMatch('only read')
    expect(canMoveTo(project({ projectTemplateId: 't1' }), 'mvp', rules)).toMatch('template')
    expect(canMoveTo(project(), 'mvp', { ...rules, statusRight: false })).toMatch('Triage')
    expect(canMoveTo({ ...project(), type: 'task', access: 'report' } as ItemRow, 'done', rules)).toBe(true)
  })
})
