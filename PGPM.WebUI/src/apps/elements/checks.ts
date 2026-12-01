/**
 * What the element checks share (docs/25-apps.md §5.4, §6): the declaration's shape, the registry entry's, and the small
 * checks every entry uses. Its own module, so that the entries of P32 (layout.ts, charts.ts, inputs.ts) and the registry
 * that gathers them import it without importing each other.
 */

/** A declaration as a run made it: its kind, its fields and settings, and the line it was declared on. */
export type Declaration = { kind: string; line?: number | null } & Record<string, unknown>

export type ElementGroup = 'display' | 'chart' | 'drawing' | 'input' | 'press' | 'kept' | 'layout'

export interface ElementEntry {
  kind: string
  params: readonly string[]
  settings?: readonly string[]
  group: ElementGroup
  input?: boolean
  press?: boolean
  file?: boolean
  named?: boolean
  kept?: boolean
  gives: string
  check: (d: Declaration) => (string | null)[]
  initial?: (d: Declaration) => unknown
  value?: (raw: unknown, d: Declaration) => unknown
  normalise?: (d: Declaration) => Declaration
  notes?: (d: Declaration) => (string | null)[]
  /**
   * A container's lists of child elements (P32's layout, §6.1): where they are in the declaration (`children`, each tab's
   * `children`), so that the screen checks them like top-level ones and puts the checked lists back.
   */
  nest?: {
    lists: (d: Declaration) => unknown[][]
    withLists: (d: Declaration, lists: Declaration[][]) => Declaration
  }
}

// --- what the checks share -----------------------------------------------------------------------------------------

/** An input's or a button's name: what the code reads it by, as `inputs.month`. */
export const NAME = /^[A-Za-z_$][\w$]*$/

export const isText = (value: unknown): value is string => typeof value === 'string'
export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
export const absent = (value: unknown): value is null | undefined => value === undefined || value === null

/** What is wrong with a name, or null. `__proto__` is no key an object can be read by. */
export function nameProblem(name: unknown): string | null {
  if (!isText(name) || !NAME.test(name) || name === '__proto__') {
    return 'its name must be a word like month: letters, digits, _ and $, not starting with a digit.'
  }
  return null
}

/** The problems every input has in common: its name, its label, `required`, and PGPM's `runs` and `onChange`. */
export function inputProblems(d: Declaration): (string | null)[] {
  return [
    nameProblem(d.name),
    absent(d.label) || isText(d.label) ? null : 'its label must be text.',
    absent(d.required) || typeof d.required === 'boolean' ? null : 'required must be true or false.',
    absent(d.runs) || typeof d.runs === 'boolean' ? null : 'runs must be true or false.',
    absent(d.onChange) || (!nameProblem(d.onChange) && d.onChange !== 'run')
      ? null
      : "onChange must be the name of a handler, such as 'filter', and not run, which is Run's.",
  ]
}

/** The settings every input has beyond its own: PGPM's (§6.4). */
export const INPUT_SETTINGS = ['runs', 'onChange'] as const

export const textProblem = (d: Declaration, key = 'text') =>
  isText(d[key]) || isNumber(d[key]) ? null : `${key} must be text.`

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/** A real day, not only one shaped like it: 2026-02-30 is none. */
export const isDay = (text: unknown): text is string => {
  if (!isText(text) || !DAY.test(text)) return false
  const at = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === text
}

/** The value of a text box: text, '' when nothing is there. */
export const textValue = (raw: unknown) => (absent(raw) ? '' : String(raw))

/** A value at a key, or at a dotted path where the row has no such key (`status.name`), as tables and charts read rows. */
export function valueAt(row: unknown, key: string): unknown {
  if (row === null || typeof row !== 'object') return undefined
  const record = row as Record<string, unknown>
  if (Object.hasOwn(record, key)) return record[key]
  if (!key.includes('.')) return undefined
  let at: unknown = record
  for (const part of key.split('.')) {
    if (at === null || typeof at !== 'object') return undefined
    at = (at as Record<string, unknown>)[part]
  }
  return at
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** A key or path a setting names (`x: 'status.name'`). */
export const isPath = (value: unknown): value is string =>
  isText(value) && /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(value)

/** A setting that must be true or false, when given. */
export const flagProblem = (d: Declaration, key: string) =>
  absent(d[key]) || typeof d[key] === 'boolean' ? null : `${key} must be true or false.`

/** A setting that must be a number, when given. */
export const numberProblem = (d: Declaration, key: string) =>
  absent(d[key]) || isNumber(d[key]) ? null : `${key} must be a number.`

/** A setting that must be text, when given. */
export const optionalText = (d: Declaration, key: string) =>
  absent(d[key]) || isText(d[key]) || isNumber(d[key]) ? null : `${key} must be text.`

/** A handler's name, when given: a press of it, never Run's. */
export const handlerProblem = (d: Declaration, key: string) =>
  absent(d[key]) || (!nameProblem(d[key]) && d[key] !== 'run')
    ? null
    : `${key} must be the name of a handler, such as 'open', and not run, which is Run's.`

/** A PGPM path (`/projects/…`) or an https URL. */
export const isTarget = (value: unknown): value is string =>
  isText(value) && (/^\/(?!\/)/.test(value) || /^https:\/\/[^\s]+$/i.test(value))
