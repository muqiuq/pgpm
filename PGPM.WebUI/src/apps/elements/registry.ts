import { CHART_ENTRIES, MAX_POINTS, PLM_CHARTS } from './charts'
import { checkDrawing, type Drawing } from './drawing'
import { INPUT_ENTRIES } from './inputs'
import { LAYOUT_ENTRIES } from './layout'
import { TABLE_SETTINGS, tableProblems } from './tables'

/**
 * The elements an app's screen is made of, in one registry (docs/25-apps.md §5.4; PLM's `js/script/elements.js`, its 23
 * elements exactly, with their parameters, checks and messages). An app declares its screen on every run,
 * `pgpm.ui([pgpm.heading('…'), pgpm.number(…)])`, and AppScreen draws what the run declared.
 *
 * Each entry says everything there is to say about one element but how it looks, which is `render/` (one component per
 * kind, `render/components.ts`):
 *
 * - `kind`: its name. The helper inside the engine is `pgpm.<kind>`, and a declaration is `{ kind, …its parameters }`.
 * - `params`: the helper's arguments, in order. `settings`, when there, is last: an object of which only the keys the
 *   entry's `settings` names are kept.
 * - `input`: an element with a value, which the code gets in `pgpm.inputs` under its name; `press`: a button, which runs
 *   the handler of its name; `file`: an input whose value is a file chosen on the screen, held in memory only; `named`: a
 *   name no other element on the screen may share (a canvas, a kept value); `kept`: a value carried to the next run.
 * - `gives`: what it shows, or what the code gets, for the API reference.
 * - `check(d)`: what is wrong with a declaration, as sentences; none when nothing is.
 * - `initial(d)`: an input's raw value before anything is typed, from its `default`.
 * - `value(raw, d)`: a raw value as kept, turned into what the code gets.
 * - `normalise(d)`, `notes(d)`: as PLM's.
 *
 * The helpers inside the engine are generated from this list ({@link helpersSource}), and so is the reference
 * ({@link elementsReference}). So adding an element is one entry ({@link addElements}) and its component, and neither can
 * fall behind. Nothing here touches the page: the worker loads it for the helpers, and the tests for everything else.
 *
 * Beyond PLM (§6.4): every input has `runs` (a change runs the app, `input`; default true) and `onChange` (a change is a
 * press of that handler, which may write); `object` is a searchable picker of the rows of a type on the device.
 */

export {
  absent,
  INPUT_SETTINGS,
  inputProblems,
  isNumber,
  isText,
  nameProblem,
  NAME,
  textProblem,
  isDay,
  textValue,
  MONTH,
  type Declaration,
  type ElementEntry,
  type ElementGroup,
} from './checks'
import {
  absent,
  INPUT_SETTINGS,
  inputProblems,
  isNumber,
  isText,
  nameProblem,
  NAME,
  textProblem,
  isDay,
  textValue,
  MONTH,
  type Declaration,
  type ElementEntry,
} from './checks'

/** The most a value pgpm.keep() carries to the next run may be, as JSON. */
export const KEPT_BYTES = 16 * 1024

function keptProblem(value: unknown): string | null {
  if (absent(value)) return null
  let text: string | undefined
  try {
    text = JSON.stringify(value)
  } catch {
    return 'its value must be something JSON can hold.'
  }
  return text === undefined || text.length > KEPT_BYTES
    ? `its value may be at most ${KEPT_BYTES >> 10} KiB as JSON.`
    : null
}

/** `YYYY-MM-DD` of a day on this device's calendar, `days` from today. */
function localDay(days = 0): string {
  const at = new Date()
  at.setDate(at.getDate() + days)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

/** `YYYY-MM` of a month on this device's calendar, `months` from this one. */
function localMonth(months = 0): string {
  const at = new Date()
  at.setDate(1)
  at.setMonth(at.getMonth() + months)
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`
}

const DAY_DEFAULTS: Record<string, () => string> = { today: () => localDay(0), yesterday: () => localDay(-1) }
const MONTH_DEFAULTS: Record<string, () => string> = { current: () => localMonth(0), previous: () => localMonth(-1) }

/** A value as a screen shows it: text as it is, a number as JavaScript writes it, the rest as JSON. */
export function shownValue(value: unknown): string {
  if (absent(value)) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value) ?? ''
  } catch {
    return String(value)
  }
}

/** The options of a select or radio as declared: text, or numbers, each once. */
function optionsProblem(options: unknown): string | null {
  if (!Array.isArray(options) || !options.length) return "its options must be a list, such as ['Food', 'Travel']."
  if (!options.every((option) => isText(option) || isNumber(option))) return 'each option must be text or a number.'
  if (new Set(options.map(String)).size !== options.length) return 'no option may be there twice.'
  return null
}

// --- a file chosen on the screen --------------------------------------------------------------------------------------

export const FILE_AS = ['text', 'base64'] as const
export const FILE_ENCODINGS = ['auto', 'utf-8', 'windows-1252'] as const

/** One part of an `accept`: an extension, `.json`, or a MIME type, `text/csv` or `text/*`. */
const ACCEPT_PART = /^(\.[^\s,./\\][^\s,/\\]*|[a-z0-9][\w.+-]*\/(\*|[a-z0-9][\w.+-]*))$/

/** The parts of an `accept`, as the browser's own takes them, lowercased. */
export const acceptParts = (accept: unknown) =>
  (isText(accept) ? accept.split(',') : []).map((part) => part.trim().toLowerCase()).filter(Boolean)

// --- charts -------------------------------------------------------------------------------------------------------------

/** Data points a chart takes at the most (docs/25 §6.2): past that, group or filter them first. */
export const CHART_POINTS = MAX_POINTS

export interface ChartDatum {
  label: string | number
  value: number
}

// --- the object picker ------------------------------------------------------------------------------------------------

/** What `pgpm.object(name, label, type)` picks from: the rows of a type on the device. */
export const OBJECT_TYPES = [
  'note',
  'idea',
  'lead',
  'project',
  'initiative',
  'item',
  'milestone',
  'report',
  'person',
  'map',
] as const

// --- the registry -----------------------------------------------------------------------------------------------------

const inputSettings = (...own: string[]) => [...own, ...INPUT_SETTINGS]

const ENTRIES: ElementEntry[] = [
  // --- display ---
  {
    kind: 'heading',
    params: ['text'],
    group: 'display',
    gives: 'a heading',
    check: (d) => [textProblem(d)],
  },
  {
    kind: 'text',
    params: ['text'],
    group: 'display',
    gives: 'a paragraph; its line breaks are kept',
    check: (d) => [textProblem(d)],
  },
  {
    kind: 'markdown',
    params: ['text'],
    group: 'display',
    gives: "Markdown, as PGPM's texts have it; a link to a PGPM path opens in place",
    check: (d) => [textProblem(d)],
  },
  {
    kind: 'divider',
    params: [],
    group: 'display',
    gives: 'a line across',
    check: () => [],
  },
  {
    kind: 'value',
    params: ['label', 'value'],
    group: 'display',
    gives: 'a result: a label and its value',
    check: (d) => [textProblem(d, 'label')],
  },
  {
    kind: 'table',
    params: ['rows', 'columns', 'settings'],
    settings: TABLE_SETTINGS,
    group: 'display',
    gives:
      "a table: rows of objects (or of lists) and its columns – keys or paths ('status.name'), or { key, label, format, " +
      'width, align, link, cell: text|badge|progress|sparkline|person|date-relative|item, tone: { key, map } }; settings: sort ' +
      "('-value'), pageSize (25), search: true, group (a key), totals { key: 'sum'|'avg'|'count' }, stickyHeader, frozenColumns, " +
      "select: 'many' (pgpm.selection in the next press), onRow (a press with pgpm.row), link (a key with a path), actions " +
      '[{ name, label }] per row, title; Download CSV; at most 5,000 rows',
    check: (d) => tableProblems(d),
  },
  {
    kind: 'list',
    params: ['items'],
    group: 'display',
    gives: 'a list of items',
    check: (d) => [Array.isArray(d.items) ? null : 'items must be a list.'],
  },

  // --- charts (with P32's settings, charts.ts) ---
  ...PLM_CHARTS,

  // --- drawings ---
  {
    kind: 'canvas',
    params: ['name', 'drawing', 'settings'],
    settings: ['alt', 'onClick'],
    group: 'drawing',
    named: true,
    gives:
      'a drawing pgpm.drawing() made, at its size and smaller on a narrow screen; alt says what it shows; ' +
      'with onClick, a click runs that handler with point { canvas, x, y, region }',
    normalise: (d) => ({ ...d, drawing: checkDrawing(d.drawing).drawing ?? d.drawing }),
    check: (d) => [
      nameProblem(d.name),
      checkDrawing(d.drawing).problem,
      absent(d.alt) || isText(d.alt) ? null : 'alt must be text.',
      absent(d.onClick) || (!nameProblem(d.onClick) && d.onClick !== 'run')
        ? null
        : "onClick must be the name of a handler, such as 'place', and not run, which is Run's.",
    ],
    notes: (d) => [
      String(d.alt ?? '').trim() ? null : 'it has no alt, so a screen reader calls it only “Drawing”.',
      !absent(d.onClick) && !(d.drawing as Drawing).regions.length
        ? 'it can be clicked, but has no regions, so nobody without a pointer can use it: g.region() marks a place to click.'
        : null,
    ],
  },

  // --- inputs ---
  {
    kind: 'textInput',
    params: ['name', 'label', 'settings'],
    settings: inputSettings('default', 'required'),
    group: 'input',
    input: true,
    gives: 'a string',
    check: (d) => [...inputProblems(d), absent(d.default) || isText(d.default) ? null : 'default must be text.'],
    initial: (d) => textValue(d.default),
    value: textValue,
  },
  {
    kind: 'textarea',
    params: ['name', 'label', 'settings'],
    settings: inputSettings('default', 'required'),
    group: 'input',
    input: true,
    gives: 'a string, of several lines',
    check: (d) => [...inputProblems(d), absent(d.default) || isText(d.default) ? null : 'default must be text.'],
    initial: (d) => textValue(d.default),
    value: textValue,
  },
  {
    kind: 'number',
    params: ['name', 'label', 'settings'],
    settings: inputSettings('default', 'required', 'min', 'max', 'step'),
    group: 'input',
    input: true,
    gives: 'a number, or null',
    check: (d) => [
      ...inputProblems(d),
      ...['min', 'max', 'step'].map((key) => (absent(d[key]) || isNumber(d[key]) ? null : `${key} must be a number.`)),
      isNumber(d.min) && isNumber(d.max) && d.min > d.max ? 'min is more than max.' : null,
      isNumber(d.step) && d.step <= 0 ? 'step must be more than 0.' : null,
      absent(d.default) || isNumber(d.default) ? null : 'default must be a number.',
    ],
    initial: (d) => (isNumber(d.default) ? String(d.default) : ''),
    value: (raw) => {
      if (absent(raw) || String(raw).trim() === '') return null
      const number = Number(raw)
      return Number.isFinite(number) ? number : null
    },
  },
  {
    kind: 'checkbox',
    params: ['name', 'label', 'settings'],
    settings: inputSettings('default', 'required'),
    group: 'input',
    input: true,
    gives: 'true or false; required, it must be ticked',
    check: (d) => [
      ...inputProblems(d),
      absent(d.default) || typeof d.default === 'boolean' ? null : 'default must be true or false.',
    ],
    initial: (d) => d.default === true,
    value: (raw) => raw === true,
  },
  {
    kind: 'select',
    params: ['name', 'label', 'options', 'settings'],
    settings: inputSettings('default', 'required'),
    group: 'input',
    input: true,
    gives: 'the option chosen, or null',
    check: (d) => [
      ...inputProblems(d),
      optionsProblem(d.options),
      absent(d.default) || (Array.isArray(d.options) && d.options.map(String).includes(String(d.default)))
        ? null
        : 'default must be one of the options.',
    ],
    initial: (d) => (absent(d.default) ? '' : String(d.default)),
    value: (raw, d) =>
      (d?.options as unknown[] | undefined)?.find((option) => String(option) === String(raw ?? '')) ?? null,
  },
  {
    kind: 'radio',
    params: ['name', 'label', 'options', 'settings'],
    settings: inputSettings('default', 'required'),
    group: 'input',
    input: true,
    gives: 'the option chosen, or null',
    check: (d) => [
      ...inputProblems(d),
      optionsProblem(d.options),
      absent(d.default) || (Array.isArray(d.options) && d.options.map(String).includes(String(d.default)))
        ? null
        : 'default must be one of the options.',
    ],
    initial: (d) => (absent(d.default) ? '' : String(d.default)),
    value: (raw, d) =>
      (d?.options as unknown[] | undefined)?.find((option) => String(option) === String(raw ?? '')) ?? null,
  },
  {
    kind: 'date',
    params: ['name', 'label', 'settings'],
    settings: inputSettings('default', 'required'),
    group: 'input',
    input: true,
    gives: "YYYY-MM-DD, or null; default may be 'today' or 'yesterday'",
    check: (d) => [
      ...inputProblems(d),
      absent(d.default) || isDay(d.default) || (isText(d.default) && Object.hasOwn(DAY_DEFAULTS, d.default))
        ? null
        : "default must be a day as YYYY-MM-DD, 'today' or 'yesterday'.",
    ],
    initial: (d) =>
      isText(d.default) && Object.hasOwn(DAY_DEFAULTS, d.default) ? DAY_DEFAULTS[d.default]!() : textValue(d.default),
    value: (raw) => (isDay(raw) ? raw : null),
  },
  {
    kind: 'month',
    params: ['name', 'label', 'settings'],
    settings: inputSettings('default', 'required'),
    group: 'input',
    input: true,
    gives: "YYYY-MM, or null; default may be 'current' or 'previous'",
    check: (d) => [
      ...inputProblems(d),
      absent(d.default) ||
      (isText(d.default) && MONTH.test(d.default)) ||
      (isText(d.default) && Object.hasOwn(MONTH_DEFAULTS, d.default))
        ? null
        : "default must be a month as YYYY-MM, 'current' or 'previous'.",
    ],
    initial: (d) =>
      isText(d.default) && Object.hasOwn(MONTH_DEFAULTS, d.default)
        ? MONTH_DEFAULTS[d.default]!()
        : textValue(d.default),
    value: (raw) => (isText(raw) && MONTH.test(raw) ? raw : null),
  },
  {
    kind: 'object',
    params: ['name', 'label', 'type', 'settings'],
    settings: inputSettings('default', 'required'),
    group: 'input',
    input: true,
    gives: `the id of the row chosen, or null; type one of ${OBJECT_TYPES.join(', ')}, searched on the device`,
    check: (d) => [
      ...inputProblems(d),
      isText(d.type) && (OBJECT_TYPES as readonly string[]).includes(d.type)
        ? null
        : `type must be one of ${OBJECT_TYPES.join(', ')}.`,
      absent(d.default) || isText(d.default) ? null : "default must be a row's id.",
    ],
    initial: (d) => textValue(d.default),
    value: (raw) => (isText(raw) && raw ? raw : null),
  },
  {
    kind: 'file',
    params: ['name', 'label', 'settings'],
    // No default: a file is chosen on the screen, again at each opening.
    settings: inputSettings('accept', 'required', 'multiple', 'as', 'encoding'),
    group: 'input',
    input: true,
    file: true,
    gives:
      "the file chosen on the screen, held in memory only: as text { name, mime, size, encoding, text }, with as: 'base64' " +
      '{ name, mime, size, base64 }; null with none chosen, and with multiple a list, [] with none; ' +
      "accept as '.json,.csv' or 'text/*'; encoding 'auto' (UTF-8, else Windows-1252), 'utf-8' or 'windows-1252'",
    check: (d) => [
      ...inputProblems(d),
      absent(d.accept) || (isText(d.accept) && acceptParts(d.accept).every((part) => ACCEPT_PART.test(part)))
        ? null
        : "accept must be extensions or MIME types, such as '.json,.csv' or 'text/*'.",
      absent(d.multiple) || typeof d.multiple === 'boolean' ? null : 'multiple must be true or false.',
      absent(d.as) || (FILE_AS as readonly unknown[]).includes(d.as) ? null : "as must be 'text' or 'base64'.",
      absent(d.encoding) || (FILE_ENCODINGS as readonly unknown[]).includes(d.encoding)
        ? null
        : "encoding must be 'auto', 'utf-8' or 'windows-1252'.",
    ],
    initial: () => null,
    value: (file, d) =>
      d?.multiple
        ? Array.isArray(file)
          ? file
          : []
        : file !== null && typeof file === 'object' && !Array.isArray(file)
          ? file
          : null,
  },

  // --- presses ---
  {
    kind: 'button',
    params: ['name', 'label', 'settings'],
    settings: ['style'],
    group: 'press',
    press: true,
    gives: "a press: runs the handler pgpm.on(name, …); style 'primary' or 'danger'",
    check: (d) => [
      nameProblem(d.name),
      d.name === 'run' ? "run is the Run button's own name; pgpm.on('run', …) handles that button." : null,
      textProblem(d, 'label'),
      absent(d.style) || ['primary', 'danger'].includes(d.style as string)
        ? null
        : "style must be 'primary' or 'danger'.",
    ],
  },

  // --- carried to the next run ---
  {
    kind: 'keep',
    params: ['name', 'value'],
    group: 'kept',
    named: true,
    kept: true,
    gives:
      `nothing on the screen: value, anything JSON holds up to ${KEPT_BYTES >> 10} KiB, is pgpm.inputs[name] on the ` +
      'next run; a run that fails keeps the values before it',
    check: (d) => [nameProblem(d.name), keptProblem(d.value)],
  },
]

/**
 * The names `pgpm` has besides the elements (api.js): an element may not take one. A test holds this list to what the
 * API builds.
 */
export const API_NAMES = [
  'ui',
  'on',
  'inputs',
  'pressed',
  'point',
  'trigger',
  'changed',
  'row',
  'selection',
  'context',
  'permissions',
  'online',
  'data',
  'catalogue',
  'me',
  'get',
  'links',
  'today',
  'now',
  'timeZone',
  'language',
  'format',
  'groupBy',
  'countBy',
  'sum',
  'avg',
  'min',
  'max',
  'unique',
  'sortBy',
  'daysBetween',
  'addDays',
  'startOfWeek',
  'startOfMonth',
  'create',
  'update',
  'delete',
  'link',
  'unlink',
  'download',
  'ai',
  'drawing',
] as const

/** Every element: PLM's 23 first, then P32's layout and content, charts and inputs (§6). */
export const ELEMENTS: ElementEntry[] = [...ENTRIES, ...LAYOUT_ENTRIES, ...CHART_ENTRIES, ...INPUT_ENTRIES]

const BY_KIND = new Map(ELEMENTS.map((entry) => [entry.kind, entry]))

/**
 * More elements (P32 and later): each a kind no element and no API name has. Their components are registered with
 * `registerRenderer` (render/components.ts).
 */
export function addElements(...entries: ElementEntry[]): void {
  for (const entry of entries) {
    if (BY_KIND.has(entry.kind)) throw new Error(`There is an element called ${entry.kind} already.`)
    if ((API_NAMES as readonly string[]).includes(entry.kind)) throw new Error(`${entry.kind} is a name of pgpm's API.`)
    if (!NAME.test(entry.kind)) throw new Error(`${entry.kind} is no element's name.`)
    ELEMENTS.push(entry)
    BY_KIND.set(entry.kind, entry)
  }
}

/** Every declaration of a screen, the containers' children too (P32's layout), depth first. */
export function flattenScreen(screen: readonly Declaration[]): Declaration[] {
  const out: Declaration[] = []
  const walk = (list: readonly unknown[]) => {
    for (const d of list) {
      if (!d || typeof d !== 'object') continue
      out.push(d as Declaration)
      const nest = elementEntry((d as Declaration).kind)?.nest
      if (nest) for (const children of nest.lists(d as Declaration)) walk(children)
    }
  }
  walk(screen)
  return out
}

/** The entry of a kind, or null. */
export const elementEntry = (kind: unknown): ElementEntry | null =>
  typeof kind === 'string' ? (BY_KIND.get(kind) ?? null) : null

/** A helper's arguments that are fields of its declaration: all but `settings`. */
const fieldsOf = (entry: ElementEntry) => entry.params.filter((key) => key !== 'settings')

/** The keys a declaration of an entry keeps: its kind, its fields and its settings. */
const keptKeys = (entry: ElementEntry) => ['kind', ...fieldsOf(entry), ...(entry.settings ?? [])]

/** A table's columns when none are named: the keys of its rows as they first appear, or the places of a list's. */
export function tableColumns(rows: readonly unknown[]): string[] {
  const keys: string[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    const own = Array.isArray(row) ? row.map((_, index) => String(index)) : Object.keys(row as object)
    for (const key of own) {
      if (seen.has(key)) continue
      seen.add(key)
      keys.push(key)
    }
  }
  return keys
}

/**
 * One declaration as the screen keeps it, with what is wrong with it: only the keys its entry knows, so nothing else a
 * run put there is kept; and, for one that is fine, what is worth saying of it in the Output.
 */
export function checkElement(raw: unknown): { declaration: Declaration | null; problems: string[]; notes: string[] } {
  const given = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
  const entry = given ? elementEntry(given.kind) : null
  if (!entry || !given) {
    return {
      declaration: null,
      problems: [`there is no element called ${JSON.stringify((given?.kind as unknown) ?? null)}.`],
      notes: [],
    }
  }
  let declaration: Declaration = { kind: entry.kind }
  for (const key of keptKeys(entry)) {
    if (Object.hasOwn(given, key) && given[key] !== undefined && given[key] !== null) declaration[key] = given[key]
  }
  declaration.kind = entry.kind
  if (entry.normalise) declaration = entry.normalise(declaration)
  const problems = entry.check(declaration).filter((p): p is string => !!p)
  return {
    declaration,
    problems,
    notes: problems.length ? [] : (entry.notes?.(declaration) ?? []).filter((n): n is string => !!n),
  }
}

/** How an element is named in a problem: `pgpm.number('age')`, or `pgpm.heading()`. */
export const describeElement = (d: unknown) => {
  const x = (d ?? {}) as Record<string, unknown>
  return `pgpm.${String(x.kind ?? '?')}(${typeof x.name === 'string' ? `'${x.name}'` : ''})`
}

/** The raw value an input starts with, before anything is typed into it. */
export function initialValue(d: Declaration): unknown {
  const entry = elementEntry(d?.kind)
  return entry?.initial ? entry.initial(d) : ''
}

/** What the code gets for one input: its value, from the raw value kept for it. */
export function elementValue(d: Declaration, raw: unknown): unknown {
  const entry = elementEntry(d?.kind)
  return entry?.value ? entry.value(raw, d) : null
}

/** Nothing there: what a required input may not be. A required checkbox must be ticked. */
export const isEmptyValue = (value: unknown) =>
  value === null || value === '' || value === false || (Array.isArray(value) && value.length === 0)

// --- inside the engine --------------------------------------------------------------------------------------------------

/**
 * The helpers inside the engine, `pgpm.heading(text)` and the rest, as JavaScript source: a function that is given
 * `declare(kind, fields, settings, settingKeys)` and answers an object of them, one per entry. Generated, so an entry is
 * all it takes to add one.
 */
export function helpersSource(): string {
  const helpers = ELEMENTS.map((entry) => {
    const fields = fieldsOf(entry)
      .map((key) => `${JSON.stringify(key)}: ${key}`)
      .join(', ')
    const settings = entry.params.includes('settings') ? 'settings' : 'undefined'
    return (
      `    ${entry.kind}: function ${entry.kind}(${entry.params.join(', ')}) {\n` +
      `      return declare(${JSON.stringify(entry.kind)}, { ${fields} }, ${settings}, ` +
      `${JSON.stringify(entry.settings ?? [])});\n    },`
    )
  })
  return `(function elements(declare) {\n  'use strict';\n  return {\n${helpers.join('\n')}\n  };\n})`
}

/** How a helper is called, as the reference writes it: `pgpm.number(name, label, { default, required, … })`. */
const signature = (entry: ElementEntry) =>
  `pgpm.${entry.kind}(${entry.params.map((key) => (key === 'settings' ? `{ ${(entry.settings ?? []).join(', ')} }` : key)).join(', ')})`

/** The elements, one line each, for the code view's help and the AI: how each is called, and what it shows or gives. */
export function elementsReference(): string {
  return ELEMENTS.map((entry) => `${signature(entry)}: ${entry.gives}`).join('\n')
}
