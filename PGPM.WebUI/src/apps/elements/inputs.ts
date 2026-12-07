import { allItemTypes } from '@/domain/itemTypeFacts'
import { isFormat } from '@/components/charts/format'
import {
  absent,
  INPUT_SETTINGS,
  inputProblems,
  isDay,
  isNumber,
  isRecord,
  isText,
  nameProblem,
  numberProblem,
  optionalText,
  textValue,
  type Declaration,
  type ElementEntry,
} from './checks'

/**
 * The inputs beyond PLM's (docs/25-apps.md §6.4): each has `runs` and `onChange` as PLM's have, and each value a run gets is
 * plain data. A list or a range is kept as JSON text (the values store holds text, numbers and flags), so `value()` reads
 * either the text or, from an AI's probe, the list itself.
 */

const settingsOf = (...own: string[]) => [...own, ...INPUT_SETTINGS]

/** A value kept as JSON text, or given as it is. */
export function parsed(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw
  const text = raw.trim()
  if (!text || !'[{"'.includes(text[0]!)) return raw
  try {
    return JSON.parse(text)
  } catch {
    return raw
  }
}

function optionsProblem(options: unknown): string | null {
  if (!Array.isArray(options) || !options.length) return "its options must be a list, such as ['Food', 'Travel']."
  if (options.length > 500) return 'it may have at most 500 options.'
  if (!options.every((o) => isText(o) || isNumber(o))) return 'each option must be text or a number.'
  if (new Set(options.map(String)).size !== options.length) return 'no option may be there twice.'
  return null
}

const chosenOf = (d: Declaration | undefined, raw: unknown) =>
  (d?.options as unknown[] | undefined)?.find((o) => String(o) === String(raw ?? '')) ?? null

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const DATETIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/

/** The presets of a date range, as `dateRange` offers them, and the range each is today. */
export const RANGE_PRESETS = [
  '7d',
  '30d',
  '90d',
  'month',
  'quarter',
  'year',
  'lastMonth',
  'lastQuarter',
  'lastYear',
] as const

export function presetRange(preset: string, today = new Date()): { from: string; to: string } | null {
  const day = (at: Date) =>
    `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
  const back = (days: number) => {
    const at = new Date(today)
    at.setDate(at.getDate() - days + 1)
    return day(at)
  }
  const y = today.getFullYear()
  const m = today.getMonth()
  const q = Math.floor(m / 3) * 3
  switch (preset) {
    case '7d':
      return { from: back(7), to: day(today) }
    case '30d':
      return { from: back(30), to: day(today) }
    case '90d':
      return { from: back(90), to: day(today) }
    case 'month':
      return { from: day(new Date(y, m, 1)), to: day(new Date(y, m + 1, 0)) }
    case 'quarter':
      return { from: day(new Date(y, q, 1)), to: day(new Date(y, q + 3, 0)) }
    case 'year':
      return { from: `${y}-01-01`, to: `${y}-12-31` }
    case 'lastMonth':
      return { from: day(new Date(y, m - 1, 1)), to: day(new Date(y, m, 0)) }
    case 'lastQuarter':
      return { from: day(new Date(y, q - 3, 1)), to: day(new Date(y, q, 0)) }
    case 'lastYear':
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` }
    default:
      return null
  }
}

/** A range as the code gets it: `{ from, to }` of days, or null. */
export function rangeValue(raw: unknown): { from: string; to: string } | null {
  const value = parsed(raw)
  if (isText(value)) return presetRange(value)
  if (isRecord(value) && isDay(value.from) && isDay(value.to)) return { from: value.from, to: value.to }
  return null
}

const ITEM_TYPES = allItemTypes

export const INPUT_ENTRIES: ElementEntry[] = [
  {
    kind: 'multiSelect',
    params: ['name', 'label', 'options', 'settings'],
    settings: settingsOf('default', 'required'),
    group: 'input',
    input: true,
    gives: 'a list of the options chosen ([] for none); default a list of options',
    check: (d) => [
      ...inputProblems(d),
      optionsProblem(d.options),
      absent(d.default) ||
      (Array.isArray(d.default) &&
        Array.isArray(d.options) &&
        d.default.every((v) => (d.options as unknown[]).map(String).includes(String(v))))
        ? null
        : 'default must be a list of options.',
    ],
    initial: (d) => JSON.stringify(Array.isArray(d.default) ? d.default : []),
    value: (raw, d) => {
      const list = parsed(raw)
      return Array.isArray(list) ? list.map((v) => chosenOf(d, v)).filter((v) => v !== null) : []
    },
  },
  {
    kind: 'segmented',
    params: ['name', 'label', 'options', 'settings'],
    settings: settingsOf('default', 'required'),
    group: 'input',
    input: true,
    gives: 'one of a few options as buttons side by side (a view switch); the option chosen, or null',
    check: (d) => [
      ...inputProblems(d),
      optionsProblem(d.options),
      Array.isArray(d.options) && d.options.length > 8
        ? 'a segmented choice takes at most 8 options: use select.'
        : null,
      absent(d.default) || (Array.isArray(d.options) && d.options.map(String).includes(String(d.default)))
        ? null
        : 'default must be one of the options.',
    ],
    initial: (d) => (absent(d.default) ? (Array.isArray(d.options) ? String(d.options[0]) : '') : String(d.default)),
    value: (raw, d) => chosenOf(d, raw),
  },
  {
    kind: 'toggle',
    params: ['name', 'label', 'settings'],
    settings: settingsOf('default'),
    group: 'input',
    input: true,
    gives: 'a switch: true or false',
    check: (d) => [
      ...inputProblems(d),
      absent(d.default) || typeof d.default === 'boolean' ? null : 'default must be true or false.',
    ],
    initial: (d) => d.default === true,
    value: (raw) => raw === true || raw === 'true',
  },
  {
    kind: 'slider',
    params: ['name', 'label', 'settings'],
    settings: settingsOf('min', 'max', 'step', 'default', 'range', 'format'),
    group: 'input',
    input: true,
    gives:
      'a number on a slider from min (0) to max (100) in steps (1); with range: true two handles and [low, high]; format writes it',
    check: (d) => [
      ...inputProblems(d),
      numberProblem(d, 'min'),
      numberProblem(d, 'max'),
      numberProblem(d, 'step'),
      isNumber(d.min) && isNumber(d.max) && d.min >= d.max ? 'min must be less than max.' : null,
      isNumber(d.step) && d.step <= 0 ? 'step must be more than 0.' : null,
      absent(d.range) || typeof d.range === 'boolean' ? null : 'range must be true or false.',
      absent(d.default) ||
      (d.range === true
        ? Array.isArray(d.default) && d.default.length === 2 && d.default.every(isNumber)
        : isNumber(d.default))
        ? null
        : d.range === true
          ? 'default must be [low, high].'
          : 'default must be a number.',
      absent(d.format) || isFormat(d.format) ? null : 'format must be a format such as number or percent.',
    ],
    initial: (d) => {
      const min = isNumber(d.min) ? d.min : 0
      const max = isNumber(d.max) ? d.max : 100
      if (d.range === true) return JSON.stringify(Array.isArray(d.default) ? d.default : [min, max])
      return isNumber(d.default) ? d.default : min
    },
    value: (raw, d) => {
      const value = parsed(raw)
      if (d?.range === true) {
        return Array.isArray(value) && value.length === 2 && value.every((v) => isNumber(Number(v)))
          ? value.map(Number)
          : null
      }
      const n = Number(value)
      return value === '' || value === null || !Number.isFinite(n) ? null : n
    },
  },
  {
    kind: 'dateRange',
    params: ['name', 'label', 'settings'],
    settings: settingsOf('default', 'presets', 'required'),
    group: 'input',
    input: true,
    gives: `{ from, to } as days (YYYY-MM-DD), or null; presets offered (${RANGE_PRESETS.join(', ')}; default 7d, 30d, quarter, year); default a preset or { from, to }`,
    check: (d) => [
      ...inputProblems(d),
      absent(d.presets) ||
      (Array.isArray(d.presets) && d.presets.every((p) => (RANGE_PRESETS as readonly unknown[]).includes(p)))
        ? null
        : `presets must be from ${RANGE_PRESETS.join(', ')}.`,
      absent(d.default) ||
      (isText(d.default) && (RANGE_PRESETS as readonly string[]).includes(d.default)) ||
      (isRecord(d.default) && isDay(d.default.from) && isDay(d.default.to))
        ? null
        : 'default must be a preset or { from, to } as days.',
    ],
    initial: (d) => (absent(d.default) ? '' : isText(d.default) ? d.default : JSON.stringify(d.default)),
    value: (raw) => rangeValue(raw),
  },
  {
    kind: 'time',
    params: ['name', 'label', 'settings'],
    settings: settingsOf('default', 'required'),
    group: 'input',
    input: true,
    gives: 'HH:MM, or null',
    check: (d) => [
      ...inputProblems(d),
      absent(d.default) || (isText(d.default) && TIME.test(d.default)) ? null : 'default must be a time as HH:MM.',
    ],
    initial: (d) => textValue(d.default),
    value: (raw) => (isText(raw) && TIME.test(raw) ? raw : null),
  },
  {
    kind: 'datetime',
    params: ['name', 'label', 'settings'],
    settings: settingsOf('default', 'required'),
    group: 'input',
    input: true,
    gives: "YYYY-MM-DDTHH:MM in the user's time, or null",
    check: (d) => [
      ...inputProblems(d),
      absent(d.default) || (isText(d.default) && DATETIME.test(d.default)) ? null : 'default must be YYYY-MM-DDTHH:MM.',
    ],
    initial: (d) => textValue(d.default),
    value: (raw) => (isText(raw) && DATETIME.test(raw.slice(0, 16)) ? raw.slice(0, 16) : null),
  },
  {
    kind: 'search',
    params: ['name', 'label', 'settings'],
    settings: settingsOf('default', 'placeholder'),
    group: 'input',
    input: true,
    gives: 'a search box: its text, the app running again 300 ms after typing stops',
    check: (d) => [
      ...inputProblems(d),
      absent(d.default) || isText(d.default) ? null : 'default must be text.',
      optionalText(d, 'placeholder'),
    ],
    initial: (d) => textValue(d.default),
    value: (raw) => textValue(raw),
  },
  {
    kind: 'rating',
    params: ['name', 'label', 'settings'],
    settings: settingsOf('default', 'required', 'na'),
    group: 'input',
    input: true,
    gives: "PGPM's rating 0–5: a number, 'na' (with na: true), or null",
    check: (d) => [
      ...inputProblems(d),
      absent(d.na) || typeof d.na === 'boolean' ? null : 'na must be true or false.',
      absent(d.default) ||
      (isNumber(d.default) && Number.isInteger(d.default) && d.default >= 0 && d.default <= 5) ||
      (d.default === 'na' && d.na === true)
        ? null
        : 'default must be a whole number from 0 to 5.',
    ],
    initial: (d) => (absent(d.default) ? '' : d.default),
    value: (raw) =>
      raw === 'na'
        ? 'na'
        : raw === '' || raw === null || raw === undefined
          ? null
          : Number.isFinite(Number(raw))
            ? Number(raw)
            : null,
  },
  {
    kind: 'person',
    params: ['name', 'label', 'settings'],
    settings: settingsOf('default', 'required'),
    group: 'input',
    input: true,
    gives: "a person's id, or null: searched among the persons on the device",
    check: (d) => [
      ...inputProblems(d),
      absent(d.default) || isText(d.default) ? null : "default must be a person's id.",
    ],
    initial: (d) => textValue(d.default),
    value: (raw) => (isText(raw) && raw ? raw : null),
  },
  {
    kind: 'item',
    params: ['name', 'label', 'settings'],
    settings: settingsOf('types', 'items', 'multiple', 'default', 'required'),
    group: 'input',
    input: true,
    gives:
      "an item's id (with multiple: true, a list), or null: searched among the items of types ['project'] on the device, or among items, the rows the code passes (filtered as it likes)",
    check: (d) => [
      ...inputProblems(d),
      absent(d.types) ||
      (Array.isArray(d.types) && d.types.every((t) => (ITEM_TYPES as readonly unknown[]).includes(t)))
        ? null
        : `types must be from ${ITEM_TYPES.join(', ')}.`,
      absent(d.items) ||
      (Array.isArray(d.items) && d.items.length <= 2000 && d.items.every((i) => isRecord(i) && isText(i.id)))
        ? null
        : 'items must be at most 2,000 rows with an id.',
      absent(d.multiple) || typeof d.multiple === 'boolean' ? null : 'multiple must be true or false.',
      absent(d.default) ||
      (d.multiple === true ? Array.isArray(d.default) && d.default.every(isText) : isText(d.default))
        ? null
        : d.multiple === true
          ? "default must be a list of items' ids."
          : "default must be an item's id.",
    ],
    normalise: (d) =>
      Array.isArray(d.items)
        ? {
            ...d,
            items: (d.items as Record<string, unknown>[]).map((i) => ({
              id: i.id,
              title: String(i.title ?? i.name ?? i.id),
              key: isText(i.key) ? i.key : null,
            })),
          }
        : d,
    initial: (d) => (d.multiple ? JSON.stringify(Array.isArray(d.default) ? d.default : []) : textValue(d.default)),
    value: (raw, d) => {
      if (d?.multiple) {
        const list = parsed(raw)
        return Array.isArray(list) ? list.filter(isText) : []
      }
      return isText(raw) && raw ? raw : null
    },
  },
  {
    kind: 'tags',
    params: ['name', 'label', 'settings'],
    settings: settingsOf('default', 'suggestions', 'required'),
    group: 'input',
    input: true,
    gives: 'a list of words typed or picked from suggestions; [] for none',
    check: (d) => [
      ...inputProblems(d),
      absent(d.default) || (Array.isArray(d.default) && d.default.every(isText))
        ? null
        : 'default must be a list of texts.',
      absent(d.suggestions) || (Array.isArray(d.suggestions) && d.suggestions.every(isText))
        ? null
        : 'suggestions must be a list of texts.',
    ],
    initial: (d) => JSON.stringify(Array.isArray(d.default) ? d.default : []),
    value: (raw) => {
      const list = parsed(raw)
      return Array.isArray(list) ? list.filter(isText) : []
    },
  },
  {
    // docs/25-apps.md §8.4 (D-N7): a form on a record, always a proposal.
    kind: 'form',
    params: ['name', 'settings'],
    settings: ['item', 'fields', 'submit', 'label'],
    group: 'input',
    input: true,
    gives:
      "an item's fields to edit with PGPM's own widgets (ratings, selects, persons, dates …): settings { item: its id, fields: [keys] (1–30), submit ('Save'), label }. Fields the user may not edit show read-only. Save is a press named like the form, with pgpm.inputs[name] = { item, patch: { fields: { key: value } } } holding what changed; its handler proposes it – pgpm.on(name, ({ inputs }) => pgpm.update(inputs[name].item, inputs[name].patch)). Editing runs nothing; a form's change is always a proposal",
    check: (d) => [
      nameProblem(d.name),
      isText(d.item) && d.item ? null : "item must be an item's id.",
      Array.isArray(d.fields) && d.fields.length >= 1 && d.fields.length <= 30 && d.fields.every(isText)
        ? null
        : "fields must be a list of 1 to 30 field keys, such as ['impact_score', 'business_value_chf'].",
      optionalText(d, 'submit'),
      optionalText(d, 'label'),
    ],
    initial: () => '',
    value: (raw) => {
      const v = parsed(raw)
      return isRecord(v) && isText(v.item) && isRecord(v.patch) ? v : null
    },
  },
]
