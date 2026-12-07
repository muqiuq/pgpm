import { keyBetween } from '@/domain/fractional'
import { columnOf, parseColumns, type TaskColumn } from '@/domain/taskColumns'
import type { PgpmDb } from './db'
import { rowsOfIds } from './listLookups'
import type { Repo } from './repo'
import type { ItemRow, Stored } from './rows'

/**
 * Tasks on the device (doc 32 §7): below an item whose tasks are switched on, below another task (a subtask), or on their
 * own. Read by the `parentItemId` index for the ids shown (doc 35: never every task); written as patches of the item, offline
 * too. The server couples a task's tick and its board's done column, so a change of either sends just that one.
 */

/** An item's ancestors, the root first (doc 32 §6.3: the header's path); those not on the device end it. */
export async function ancestorsOf(db: PgpmDb, item: Pick<ItemRow, 'parentItemId'>): Promise<Stored<ItemRow>[]> {
  const chain: Stored<ItemRow>[] = []
  let at = item.parentItemId
  for (let n = 0; at && n <= 4; n++) {
    const row = (await db.synced('items').get(at)) as unknown as Stored<ItemRow> | undefined
    if (!row || row.deleted) break
    chain.unshift(row)
    at = row.parentItemId
  }
  return chain
}

/** An item's children of a type (its tasks, a task's subtasks), live, in their order. */
export async function childrenOf(db: PgpmDb, parentId: string, type = 'task'): Promise<Stored<ItemRow>[]> {
  const rows = (await db
    .synced('items')
    .where('parentItemId')
    .equals(parentId)
    .toArray()) as unknown as Stored<ItemRow>[]
  return rows.filter((r) => !r.deleted && r.type === type).sort(bySortKey)
}

export function bySortKey(
  a: Pick<ItemRow, 'sortKey' | 'createdAt' | 'id'>,
  b: Pick<ItemRow, 'sortKey' | 'createdAt' | 'id'>,
) {
  const ka = a.sortKey ?? ''
  const kb = b.sortKey ?? ''
  if (ka !== kb) return ka < kb ? -1 : 1
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1
}

/** The direct subtasks' progress of each of these tasks (decision #13: direct subtasks only), by the index. */
export async function subtaskProgress(
  db: PgpmDb,
  taskIds: readonly string[],
): Promise<Map<string, { done: number; total: number }>> {
  const rows = (await rowsOfIds(db, 'items', 'parentItemId', taskIds)) as unknown as ItemRow[]
  const progress = new Map<string, { done: number; total: number }>()
  for (const row of rows) {
    if (row.deleted || row.type !== 'task' || !row.parentItemId) continue
    const p = progress.get(row.parentItemId) ?? { done: 0, total: 0 }
    p.total++
    if (row.taskDone) p.done++
    progress.set(row.parentItemId, p)
  }
  return progress
}

/** The board a top-level task is on: its parent's columns (the built-in three for a standalone task). */
export function boardColumns(parent: Pick<ItemRow, 'taskColumns'> | null | undefined): TaskColumn[] {
  return parseColumns(parent?.taskColumns)
}

/** A top-level task: one whose parent is no task (or that has none). */
export function isTopLevel(task: Pick<ItemRow, 'parentItemId'>, parentType: string | null | undefined): boolean {
  return !task.parentItemId || parentType !== 'task'
}

export function createTask(
  repo: Repo,
  values: { title: string; parentItemId: string | null; after?: string | null },
): Promise<Stored<ItemRow>> {
  return repo.create<ItemRow>('items', {
    type: 'task',
    title: values.title.trim(),
    parentItemId: values.parentItemId,
    sortKey: keyBetween(values.after ?? null, null),
  } as Partial<ItemRow>) as Promise<Stored<ItemRow>>
}

/** Ticks a task (or opens it again): the server moves it to the done column, or out of it. */
export function setDone(repo: Repo, task: Pick<ItemRow, 'id' | 'taskDone'>, done: boolean): Promise<void> {
  return repo.patch('items', task.id, { taskDone: done }, { old: { taskDone: !!task.taskDone } })
}

/** Moves a task to a column (and a place in it), one patch: the server ticks or opens it by the column. */
export function moveTask(
  repo: Repo,
  task: Pick<ItemRow, 'id' | 'taskColumn' | 'sortKey'>,
  column: string,
  sortKey?: string | null,
): Promise<void> {
  const values: Record<string, unknown> = { taskColumn: column }
  if (sortKey !== undefined) values.sortKey = sortKey
  return repo.patch('items', task.id, values)
}

/** The column a task shows in on its board. */
export function taskColumn(task: Pick<ItemRow, 'taskColumn'>, columns: readonly TaskColumn[]): TaskColumn {
  return columnOf(columns, task.taskColumn)
}
