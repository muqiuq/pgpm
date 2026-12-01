import { isColourName, isFormat, TONES } from '@/components/charts/format'
import {
  absent,
  flagProblem,
  isNumber,
  isRecord,
  isTarget,
  isText,
  nameProblem,
  numberProblem,
  optionalText,
  textProblem,
  type Declaration,
  type ElementEntry,
} from './checks'

/**
 * Layout and content beyond PLM (docs/25-apps.md §6.1): containers whose children are elements (`columns`, `card`,
 * `section`, `tabs`, `accordion` – checked like top-level ones, see `nest`), figures (`stat`, `progress`, `progressRing`,
 * `meters`), words and marks (`callout`, `badge`, `tagList`, `linkTo`, `empty`, `spacer`, `activity`) and PGPM's own objects
 * (`itemCard`, `itemCards`, `personChip`, `avatars`, `image`). Colours are names only (a tone or c0…c9).
 */

const TONE_TEXT = `${TONES.join(', ')} or c0…c9`

/** The most children one container holds, and the deepest containers go. */
export const MAX_CHILDREN = 200
export const MAX_DEPTH = 6

const toneProblem = (d: Declaration, key = 'tone') =>
  absent(d[key]) || isColourName(d[key]) ? null : `${key} must be a colour name: ${TONE_TEXT}.`
const formatProblem = (d: Declaration, key = 'format') =>
  absent(d[key]) || isFormat(d[key]) ? null : `${key} must be a format such as number, percent, money or date.`
const spanProblem = (d: Declaration) =>
  absent(d.span) || (isNumber(d.span) && Number.isInteger(d.span) && d.span >= 1 && d.span <= 12)
    ? null
    : 'span must be a whole number from 1 to 12 (of the 12 columns of a row).'

function childrenProblem(children: unknown, what = 'children'): string | null {
  if (!Array.isArray(children)) return `${what} must be a list of elements, such as [pgpm.stat({ … }), pgpm.text('…')].`
  if (children.length > MAX_CHILDREN) return `${what} may hold at most ${MAX_CHILDREN} elements.`
  if (!children.every(isRecord)) return `each of ${what} must be an element, such as pgpm.text('…').`
  return null
}

/** A container with one list, `children`. */
const nestChildren: ElementEntry['nest'] = {
  lists: (d) => [Array.isArray(d.children) ? (d.children as unknown[]) : []],
  withLists: (d, lists) => ({ ...d, children: lists[0] ?? [] }),
}

/** A container with labelled parts, each with its `children` (tabs, the accordion's items). */
const nestParts = (key: string): ElementEntry['nest'] => ({
  lists: (d) =>
    Array.isArray(d[key])
      ? (d[key] as unknown[]).map((p) => (isRecord(p) && Array.isArray(p.children) ? p.children : []))
      : [],
  withLists: (d, lists) => ({
    ...d,
    [key]: (d[key] as Record<string, unknown>[]).map((part, i) => ({ ...part, children: lists[i] ?? [] })),
  }),
})

function partsProblem(d: Declaration, key: string, what: string): string | null {
  const parts = d[key]
  if (!Array.isArray(parts) || !parts.length)
    return `${key} must be a list of { label, children }, such as [{ label: 'Open', children: [ … ] }].`
  if (parts.length > 20) return `${what} may have at most 20 parts.`
  for (const part of parts) {
    if (!isRecord(part) || !(isText(part.label) || isNumber(part.label))) return `each part of ${key} needs a label.`
    const problem = childrenProblem(part.children, `${what}'s children`)
    if (problem) return problem
  }
  return null
}

/** A person or an item as the code passes it: its row (from pgpm.data), or its id. */
const rowOrId = (value: unknown) =>
  isText(value) || (isRecord(value) && (isText(value.id) || isText(value.name) || isText(value.title)))

/** The keys of an item row a card shows, so that the screen doesn't carry the whole row (its fields). */
export const CARD_KEYS = [
  'id',
  'key',
  'type',
  'title',
  'url',
  'status',
  'statusLine',
  'owner',
  'template',
  'updatedAt',
  'description',
] as const

export const LAYOUT_ENTRIES: ElementEntry[] = [
  {
    kind: 'columns',
    params: ['children', 'settings'],
    settings: ['spans', 'gap', 'align'],
    group: 'layout',
    gives:
      "elements side by side in 12 columns, wrapping; spans [6, 6] (or a child's own span) gives each its width, equal by default; on a narrow screen they stack; gap 'small' | 'large', align 'top' | 'center' | 'stretch'",
    check: (d) => [
      childrenProblem(d.children),
      absent(d.spans) || (Array.isArray(d.spans) && d.spans.every((s) => isNumber(s) && s >= 1 && s <= 12))
        ? null
        : 'spans must be a list of whole numbers from 1 to 12.',
      absent(d.gap) || ['small', 'normal', 'large'].includes(d.gap as string)
        ? null
        : "gap must be 'small', 'normal' or 'large'.",
      absent(d.align) || ['top', 'center', 'stretch'].includes(d.align as string)
        ? null
        : "align must be 'top', 'center' or 'stretch'.",
    ],
    nest: nestChildren,
  },
  {
    kind: 'card',
    params: ['title', 'children', 'settings'],
    settings: ['subtitle', 'span', 'actions', 'tone', 'fullscreen'],
    group: 'layout',
    gives:
      'a panel with a title around its children; subtitle; span (1–12) inside columns; actions [{ name, label }] are buttons in its corner (presses); ⋯ has Full screen (fullscreen: false leaves it out); tone colours its edge',
    check: (d) => [
      absent(d.title) || isText(d.title) || isNumber(d.title) ? null : 'title must be text.',
      childrenProblem(d.children),
      optionalText(d, 'subtitle'),
      spanProblem(d),
      toneProblem(d),
      flagProblem(d, 'fullscreen'),
      absent(d.actions) ||
      (Array.isArray(d.actions) &&
        d.actions.length <= 5 &&
        d.actions.every(
          (a) => isRecord(a) && !nameProblem(a.name) && a.name !== 'run' && (isText(a.label) || absent(a.label)),
        ))
        ? null
        : "actions must be at most 5 { name, label }, each name a handler's.",
    ],
    nest: nestChildren,
  },
  {
    kind: 'section',
    params: ['title', 'children', 'settings'],
    settings: ['subtitle', 'span'],
    group: 'layout',
    gives: 'a heading and its children below it, without a panel; subtitle; span inside columns',
    check: (d) => [textProblem(d, 'title'), childrenProblem(d.children), optionalText(d, 'subtitle'), spanProblem(d)],
    nest: nestChildren,
  },
  {
    kind: 'tabs',
    params: ['name', 'tabs', 'settings'],
    settings: ['span'],
    group: 'layout',
    named: true,
    gives:
      'tabs [{ label, children }], one shown at a time; the tab chosen is kept for the user under name (a change runs nothing)',
    check: (d) => [nameProblem(d.name), partsProblem(d, 'tabs', 'tabs'), spanProblem(d)],
    initial: () => 0,
    nest: nestParts('tabs'),
  },
  {
    kind: 'accordion',
    params: ['name', 'items', 'settings'],
    settings: ['span'],
    group: 'layout',
    named: true,
    gives: 'parts [{ label, children, open }] that fold open and shut; what is open is kept for the user under name',
    check: (d) => [nameProblem(d.name), partsProblem(d, 'items', 'accordion'), spanProblem(d)],
    initial: (d) =>
      JSON.stringify(
        Array.isArray(d.items)
          ? (d.items as unknown[]).flatMap((p, i) => (isRecord(p) && p.open === true ? [i] : []))
          : [],
      ),
    nest: nestParts('items'),
  },
  {
    kind: 'stat',
    params: ['settings'],
    settings: ['label', 'value', 'format', 'unit', 'delta', 'deltaFormat', 'tone', 'trend', 'hint', 'link', 'span'],
    group: 'display',
    gives:
      'a KPI tile: pgpm.stat({ label, value, format, unit, delta (the change, shown with an arrow), deltaFormat, tone, trend: [numbers] (a sparkline), hint, link (a PGPM path), span })',
    check: (d) => [
      textProblem(d, 'label'),
      absent(d.value) || isNumber(d.value) || isText(d.value) ? null : 'value must be a number or text.',
      formatProblem(d),
      formatProblem(d, 'deltaFormat'),
      optionalText(d, 'unit'),
      numberProblem(d, 'delta'),
      toneProblem(d),
      absent(d.trend) || (Array.isArray(d.trend) && d.trend.length <= 500 && d.trend.every(isNumber))
        ? null
        : 'trend must be a list of numbers.',
      optionalText(d, 'hint'),
      absent(d.link) || isTarget(d.link) ? null : "link must be a PGPM path, such as '/projects', or an https URL.",
      spanProblem(d),
    ],
  },
  {
    kind: 'progress',
    params: ['label', 'value', 'settings'],
    settings: ['max', 'format', 'tone'],
    group: 'display',
    gives: 'a progress bar: value of max (default 100), its share written beside it; format writes value and max; tone',
    check: (d) => [
      textProblem(d, 'label'),
      isNumber(d.value) ? null : 'value must be a number.',
      numberProblem(d, 'max'),
      formatProblem(d),
      toneProblem(d),
    ],
  },
  {
    kind: 'progressRing',
    params: ['label', 'value', 'settings'],
    settings: ['max', 'format', 'tone'],
    group: 'display',
    gives: 'a ring filled to value of max (default 100), the share in its middle; format, tone',
    check: (d) => [
      textProblem(d, 'label'),
      isNumber(d.value) ? null : 'value must be a number.',
      numberProblem(d, 'max'),
      formatProblem(d),
      toneProblem(d),
    ],
  },
  {
    kind: 'meters',
    params: ['items', 'settings'],
    settings: ['format'],
    group: 'display',
    gives: 'several progress bars in a list: items [{ label, value, max, tone }]; format',
    check: (d) => [
      Array.isArray(d.items) &&
      d.items.length <= 100 &&
      d.items.every((m) => isRecord(m) && (isText(m.label) || isNumber(m.label)) && isNumber(m.value))
        ? null
        : 'items must be at most 100 { label, value, max, tone }, value a number.',
      formatProblem(d),
    ],
  },
  {
    kind: 'callout',
    params: ['text', 'settings'],
    settings: ['title', 'tone'],
    group: 'display',
    gives:
      'a box that stands out: text (Markdown), title, tone (info by default; warn and danger for what needs attention)',
    check: (d) => [textProblem(d), optionalText(d, 'title'), toneProblem(d)],
  },
  {
    kind: 'badge',
    params: ['text', 'tone'],
    group: 'display',
    gives: "a small label in a colour of meaning: pgpm.badge('Late', 'danger')",
    check: (d) => [textProblem(d), toneProblem(d)],
  },
  {
    kind: 'tagList',
    params: ['list', 'settings'],
    settings: ['tone'],
    group: 'display',
    gives: 'small labels in a row: list of texts; tone',
    check: (d) => [
      Array.isArray(d.list) && d.list.length <= 100 && d.list.every((t) => isText(t) || isNumber(t))
        ? null
        : 'list must be at most 100 texts.',
      toneProblem(d),
    ],
  },
  {
    kind: 'linkTo',
    params: ['label', 'to'],
    group: 'display',
    gives:
      "a link: to a PGPM path ('/projects/…', a row's url) opens in place; an https URL shows its host and opens in a new tab",
    check: (d) => [
      textProblem(d, 'label'),
      isTarget(d.to) ? null : "to must be a PGPM path, such as '/projects', or an https URL.",
    ],
  },
  {
    kind: 'itemCard',
    params: ['item', 'settings'],
    settings: ['fields', 'span'],
    group: 'display',
    gives:
      "an item's card as PGPM draws it (key, type, status, title, owner, status line), opening the item: item is a row of pgpm.data.items, or its id; fields ['fields.budget'] adds values",
    check: (d) => [
      rowOrId(d.item) ? null : 'item must be a row of pgpm.data.items, or its id.',
      absent(d.fields) || (Array.isArray(d.fields) && d.fields.length <= 6 && d.fields.every(isText))
        ? null
        : 'fields must be at most 6 keys.',
      spanProblem(d),
    ],
    normalise: (d) => ({ ...d, item: slimItem(d.item, d.fields) }),
  },
  {
    kind: 'itemCards',
    params: ['items', 'settings'],
    settings: ['fields', 'max'],
    group: 'display',
    gives:
      'item cards in a grid: items, rows of pgpm.data.items (or ids); max (default 24) shown, then a count of the rest; fields',
    check: (d) => [
      Array.isArray(d.items) && d.items.length <= 500 && d.items.every(rowOrId)
        ? null
        : 'items must be at most 500 rows of pgpm.data.items, or ids.',
      numberProblem(d, 'max'),
      absent(d.fields) || (Array.isArray(d.fields) && d.fields.length <= 6 && d.fields.every(isText))
        ? null
        : 'fields must be at most 6 keys.',
    ],
    normalise: (d) => ({
      ...d,
      items: Array.isArray(d.items) ? (d.items as unknown[]).map((i) => slimItem(i, d.fields)) : d.items,
    }),
  },
  {
    kind: 'personChip',
    params: ['person', 'settings'],
    settings: ['role'],
    group: 'display',
    gives: "a person's chip (initials, name, and role): person is a row of pgpm.data.persons, { name }, or an id",
    check: (d) => [
      rowOrId(d.person) ? null : 'person must be a row of pgpm.data.persons, { name }, or an id.',
      optionalText(d, 'role'),
    ],
  },
  {
    kind: 'avatars',
    params: ['people', 'settings'],
    settings: ['max'],
    group: 'display',
    gives:
      'people as overlapping initials, their names in the tooltip: people are rows, names or ids; max (default 8) then +n',
    check: (d) => [
      Array.isArray(d.people) && d.people.length <= 500 && d.people.every(rowOrId)
        ? null
        : 'people must be a list of at most 500 rows, names or ids.',
      numberProblem(d, 'max'),
    ],
  },
  {
    kind: 'image',
    params: ['file', 'settings'],
    settings: ['height', 'alt'],
    group: 'display',
    gives:
      "a picture from the device's files: file is a file's id (an item's cover, an attachment); height in px (default 160); alt",
    check: (d) => [
      isText(d.file) ? null : "file must be a file's id.",
      numberProblem(d, 'height'),
      optionalText(d, 'alt'),
    ],
  },
  {
    kind: 'activity',
    params: ['entries', 'settings'],
    settings: ['max'],
    group: 'display',
    gives:
      'a feed, newest first as given: entries [{ at (a date or time), who, what, link }]; max (default 20) then a count',
    check: (d) => [
      Array.isArray(d.entries) &&
      d.entries.length <= 500 &&
      d.entries.every((e) => isRecord(e) && (isText(e.what) || isNumber(e.what)))
        ? null
        : 'entries must be at most 500 { at, who, what, link }, each with what.',
      numberProblem(d, 'max'),
    ],
  },
  {
    kind: 'empty',
    params: ['text'],
    group: 'display',
    gives: "what a part shows when there is nothing: pgpm.empty('No late milestones.')",
    check: (d) => [textProblem(d)],
  },
  {
    kind: 'spacer',
    params: ['settings'],
    settings: ['size'],
    group: 'display',
    gives: "room between elements: size 'small' | 'normal' | 'large'",
    check: (d) => [
      absent(d.size) || ['small', 'normal', 'large'].includes(d.size as string)
        ? null
        : "size must be 'small', 'normal' or 'large'.",
    ],
  },
]

/** An item row as a card needs it: its keys of {@link CARD_KEYS}, nested ones as name and id only, and the fields asked for. */
export function slimItem(item: unknown, fields?: unknown): unknown {
  if (!isRecord(item)) return item
  const slim: Record<string, unknown> = {}
  for (const key of CARD_KEYS) {
    const value = item[key]
    if (value === undefined) continue
    slim[key] = isRecord(value) ? { id: value.id, name: value.name, category: value.category } : value
  }
  if (typeof slim.description === 'string' && slim.description.length > 240)
    slim.description = `${slim.description.slice(0, 239)}…`
  if (Array.isArray(fields) && isRecord(item.fields)) {
    const own: Record<string, unknown> = {}
    for (const key of fields) {
      if (typeof key !== 'string') continue
      const k = key.replace(/^fields\./, '')
      own[k] = (item.fields as Record<string, unknown>)[k]
    }
    slim.fields = own
  }
  return slim
}
