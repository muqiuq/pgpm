/**
 * The columns of a task board (doc 32 §7.2): a field of the item the tasks belong to (`items.taskColumns`), the built-in
 * three when none. The server's `PGPM/Items/TaskColumns.cs` has the same rules: 1–12 columns, names 1–40 characters and
 * unique on the board, keys 1–12 of `[a-z0-9_-]` and unique, at most one done column.
 */
export interface TaskColumn {
  key: string
  name: string
  color?: string | null
  done?: boolean
}

export const BUILT_IN_COLUMNS: readonly TaskColumn[] = [
  { key: 'todo', name: 'To do' },
  { key: 'doing', name: 'In progress' },
  { key: 'done', name: 'Done', done: true },
]

export const MAX_COLUMNS = 12
const KEY = /^[a-z0-9_-]{1,12}$/
const COLOR = /^#[0-9a-fA-F]{6}$/

/** What is wrong with a board's columns, or null. */
export function columnsError(columns: readonly TaskColumn[]): string | null {
  if (columns.length < 1 || columns.length > MAX_COLUMNS) return `1 to ${MAX_COLUMNS} columns.`
  if (columns.some((c) => !KEY.test(c.key))) return 'A column’s key is 1 to 12 of a–z, 0–9, _ and -.'
  if (columns.some((c) => !c.name.trim() || c.name.trim().length > 40)) return 'A column’s name is 1 to 40 characters.'
  if (columns.some((c) => c.color && !COLOR.test(c.color))) return 'A colour is #rrggbb.'
  if (new Set(columns.map((c) => c.key)).size !== columns.length) return 'Each key once.'
  if (new Set(columns.map((c) => c.name.trim().toLowerCase())).size !== columns.length) return 'Each name once.'
  if (columns.filter((c) => c.done).length > 1) return 'One done column at most.'
  return null
}

/** A board's columns from the stored value: the built-in three for none (or a value that breaks a rule). */
export function parseColumns(json: string | null | undefined): TaskColumn[] {
  if (!json) return [...BUILT_IN_COLUMNS]
  try {
    const value = JSON.parse(json) as TaskColumn[]
    return Array.isArray(value) && !columnsError(value) ? value : [...BUILT_IN_COLUMNS]
  } catch {
    return [...BUILT_IN_COLUMNS]
  }
}

/** The column a task shows in: its own when the board has it, else the first. */
export function columnOf(columns: readonly TaskColumn[], key: string | null | undefined): TaskColumn {
  return columns.find((c) => c.key === key) ?? columns[0]!
}

/** A new column's key: short, unique on the board. */
export function newColumnKey(columns: readonly TaskColumn[]): string {
  for (let n = columns.length + 1; ; n++) {
    const key = `c${n}`
    if (!columns.some((c) => c.key === key)) return key
  }
}
