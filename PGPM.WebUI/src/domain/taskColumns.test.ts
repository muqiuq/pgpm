import { describe, expect, it } from 'vitest'
import { BUILT_IN_COLUMNS, columnOf, columnsError, newColumnKey, parseColumns } from './taskColumns'
import { itemTabs } from './itemTypes'

/** A task board's columns (doc 32 §7.2), the server's rules (PGPM/Items/TaskColumns.cs). */
describe('task board columns (doc 32 §7.2)', () => {
  it('are the built-in three until an editor changes them', () => {
    expect(parseColumns(null).map((c) => c.name)).toEqual(['To do', 'In progress', 'Done'])
    expect(parseColumns('not json')).toEqual(BUILT_IN_COLUMNS)
    expect(
      parseColumns('[{"key":"a","name":"Open"},{"key":"b","name":"Shipped","done":true}]').map((c) => c.key),
    ).toEqual(['a', 'b'])
  })

  it('keep their rules: names and keys unique, one done column at most, at most 12', () => {
    expect(columnsError([])).toMatch('1 to 12')
    expect(
      columnsError([
        { key: 'a', name: 'A' },
        { key: 'a', name: 'B' },
      ]),
    ).toMatch('key once')
    expect(
      columnsError([
        { key: 'a', name: 'Same' },
        { key: 'b', name: 'same' },
      ]),
    ).toMatch('name once')
    expect(
      columnsError([
        { key: 'a', name: 'A', done: true },
        { key: 'b', name: 'B', done: true },
      ]),
    ).toMatch('One done column')
    expect(columnsError([{ key: 'Bad Key', name: 'A' }])).toMatch('key is')
    expect(columnsError(Array.from({ length: 13 }, (_, i) => ({ key: `k${i}`, name: `N${i}` })))).toMatch('1 to 12')
    expect(columnsError([...BUILT_IN_COLUMNS])).toBeNull()
  })

  it('put a task with an unknown key in the first column, and make new keys unique', () => {
    expect(columnOf(BUILT_IN_COLUMNS, 'gone').key).toBe('todo')
    expect(
      newColumnKey([
        { key: 'c4', name: 'x' },
        { key: 'c2', name: 'y' },
        { key: 'c3', name: 'z' },
      ]),
    ).toBe('c5')
  })

  it('give an item a Tasks tab only while its tasks are switched on (doc 32 §7.1)', () => {
    expect(itemTabs('project', { item: { tasksEnabled: false } })).not.toContain('tasks')
    expect(itemTabs('project', { item: { tasksEnabled: true } })).toContain('tasks')
    expect(itemTabs('task', { item: { tasksEnabled: true } })).not.toContain('tasks')
    expect(itemTabs('project')).toContain('tasks')
  })
})
