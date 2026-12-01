import { API_NAMES, ELEMENTS, type ElementEntry } from '../elements/registry'

/**
 * The types of an app's code (docs/25-apps.md §7.3, §7.4, D11), built from the element registry and the `pgpm` API, so
 * that they always say what the sandbox has: Monaco's TypeScript service checks the code against them (`checkJs`) for
 * the code view's suggestions and underlines, and for the AI's type check (§9.4 layer 3). A second part is the user's:
 * `items[].fields` with this instance's keys and their types, so that `p.fields.` suggests `business_value_chf`.
 *
 * Loose where JavaScript is loose (arguments are `any` unless the element says), strict where a mistake hides: names of
 * the API and of elements, the settings keys of each element, the datasets' members, the field keys.
 */

/** A field as the catalogue has it, for the user's part. */
export interface FieldType {
  key: string
  label: string
  type: string
  options?: readonly string[]
}

const PARAM_TYPES: Record<string, string> = {
  name: 'string',
  label: 'string | number',
  title: 'string | number',
  text: 'string | number',
}

/** An element helper's declaration: its params, the settings as known keys (a misspelled one is an error). */
function elementDeclaration(entry: ElementEntry): string {
  const params = entry.params.map((param) => {
    if (param === 'settings') {
      const keys = (entry.settings ?? []).map((k) => `${JSON.stringify(k)}?: any`).join('; ')
      return `settings?: { ${keys} }`
    }
    return `${param}?: ${PARAM_TYPES[param] ?? 'any'}`
  })
  const doc = entry.gives.replaceAll('*/', '* /')
  return `  /** ${doc} */\n  ${entry.kind}(${params.join(', ')}): PgpmElement`
}

const API_DECLARATIONS: Record<string, string> = {
  ui: '/** Declares the screen: called once per run with the elements, in order. */\n  ui(elements: ReadonlyArray<PgpmElement | null | undefined | false>): void',
  on: '/** A handler for a button, a click or an input with onChange: it runs when that is pressed. */\n  on(name: string, handler: (event: { inputs: Record<string, any>; button: string; point: any }) => any): void',
  inputs:
    '/** The inputs’ values by name, and what pgpm.keep() kept. */\n  readonly inputs: Readonly<Record<string, any>>',
  pressed:
    '/** What started a press run: "run", a button’s name, a click’s onClick name; null otherwise. */\n  readonly pressed: string | null',
  point: '/** A click on a canvas or a chart: where, and what. */\n  readonly point: any',
  trigger:
    '/** Why the app runs: opened, an input changed, the data changed, or a press (only a press may write). */\n  readonly trigger: "open" | "input" | "data" | "press"',
  changed: '/** The input whose change started this run. */\n  readonly changed: string | null',
  row: '/** The table row a press came from. */\n  readonly row: any',
  selection: '/** The rows selected in a table with select: "many". */\n  readonly selection: readonly any[]',
  context:
    '/** The item the app was opened with (Open with). */\n  readonly context: { type: string; id: string } | null',
  permissions:
    '/** The app’s flags. */\n  readonly permissions: { readonly write: boolean; readonly saveNew: boolean; readonly delete: boolean; readonly ai: boolean }',
  online: '  readonly online: boolean',
  data: '/** The datasets the app reads (its settings name them). */\n  readonly data: PgpmData',
  catalogue: '/** Types, statuses, sections, fields, templates, report types, roles. */\n  readonly catalogue: any',
  me: '/** The user. */\n  readonly me: { userId: string; personId: string | null; name: string; groups: string[]; rights: Record<string, string>; clearance: number }',
  get: '/** A row by id from the datasets read; or a path of an object: get(row, "status.name"). */\n  get(id: string): any\n  get(object: any, path: string): any',
  links:
    '/** The links from an item, worded from its side (needs the links dataset). */\n  links(id: string): { to: PgpmItemRef; kind: string; label: string }[]',
  today: '/** Today in the user’s time zone: YYYY-MM-DD. */\n  readonly today: string',
  now: '/** Now, ISO. */\n  readonly now: string',
  timeZone: '  readonly timeZone: string',
  language: '  readonly language: string',
  format:
    '/** Text formatted as the elements format it. */\n  readonly format: { number(value: any, settings?: any): string; money(value: any, settings?: any): string; percent(value: any, settings?: any): string; date(value: any, settings?: any): string; duration(value: any, settings?: any): string }',
  groupBy:
    '/** Rows by a key (a path or a function). */\n  groupBy<T>(rows: readonly T[], key: string | ((row: T, index: number) => any)): Record<string, T[]>',
  countBy:
    '/** [{ label, value }] for a chart: how many of each key, the most first. */\n  countBy<T>(rows: readonly T[], key: string | ((row: T, index: number) => any)): { label: string; value: number }[]',
  sum: '  sum<T>(rows: readonly T[], key?: string | ((row: T, index: number) => any)): number',
  avg: '  avg<T>(rows: readonly T[], key?: string | ((row: T, index: number) => any)): number | null',
  min: '  min<T>(rows: readonly T[], key?: string | ((row: T, index: number) => any)): any',
  max: '  max<T>(rows: readonly T[], key?: string | ((row: T, index: number) => any)): any',
  unique: '  unique<T>(rows: readonly T[], key?: string | ((row: T, index: number) => any)): any[]',
  sortBy:
    '  sortBy<T>(rows: readonly T[], key: string | ((row: T, index: number) => any), direction?: "asc" | "desc"): T[]',
  daysBetween: '/** Days from one YYYY-MM-DD to another. */\n  daysBetween(from: string, to: string): number',
  addDays: '  addDays(day: string, days: number): string',
  startOfWeek: '  startOfWeek(day: string): string',
  startOfMonth: '  startOfMonth(day: string): string',
  create:
    '/** Proposes a new object (a press of an app that writes); its provisional id. */\n  create(type: string, fields: Record<string, any>): string',
  update:
    '/** Proposes a change (a press of an app that writes). */\n  update(id: string, patch: Record<string, any>): void',
  delete: '/** Proposes a deletion (to the Trash; needs the Delete flag). */\n  delete(id: string): void',
  link: '  link(from: string, to: string, kind?: string): void',
  unlink: '  unlink(from: string, to: string, kind?: string): void',
  download:
    '/** Offers a file from this press. */\n  download(name: string, content: string | Uint8Array | ArrayBuffer, settings?: { mime?: string }): void',
  ai: '/** Asks the AI (a press of an app with the AI flag); never throws. */\n  ai(prompt: string, settings?: { system?: string; model?: string; maxTokens?: number }): { ok: boolean; text: string; error: string | null }',
  drawing: '/** A recorded drawing for pgpm.canvas(). */\n  drawing(width: number, height: number): any',
}

const ROWS = `
interface PgpmItemRef { id: string; key: string; type: string; title: string; url?: string }
interface PgpmRef { id: string | null; name: string | null }
interface PgpmItem {
  id: string; key: string; type: "note" | "idea" | "lead" | "project" | "initiative"; title: string; url: string
  description: string | null
  status: { id: string; name: string; category: "open" | "active" | "closed" } | null
  statusLine: string | null
  owner: PgpmRef
  template: { id: string; name: string } | null
  access: "read" | "report" | "edit" | "manage"
  createdAt: string; updatedAt: string; closedAt: string | null
  origin: PgpmItemRef | null
  lead: any
  fields: PgpmFields
  [more: string]: any
}
interface PgpmMilestone {
  id: string; item: PgpmItemRef; title: string; kind: "milestone" | "gate"; isGate: boolean; due: string | null
  status: string; done: boolean; doneAt: string | null; decision: string | null; dod: { done: number; total: number }; url: string
}
interface PgpmReport {
  id: string; item: PgpmItemRef; type: { id: string; name: string } | null; title: string; short: string | null; date: string | null
  needsAttention: boolean; reviewed: boolean; reviewedAt: string | null; author: PgpmRef; level: number; createdAt: string; url: string
}
interface PgpmRequest {
  id: string; item: PgpmItemRef; section: { id: string; name: string | null }; from: PgpmRef; to: PgpmRef; state: string
  dueOn: string | null; createdAt: string; doneAt: string | null; url: string
}
interface PgpmAssignment {
  id: string; item: PgpmItemRef | null; milestone: { id: string; title: string } | null; person: PgpmRef; role: PgpmRef | null
}
interface PgpmLink { id: string; from: PgpmItemRef; to: PgpmItemRef; kind: "contributes_to" | "learning_of" | "depends_on" | "related" }
interface PgpmMap { id: string; name: string; kind: string; isTemplate: boolean; elements: number; items: string[]; url: string }
interface PgpmPerson { id: string; name: string; email: string | null; department: string | null; isExternal: boolean }
interface PgpmData {
  readonly items: readonly PgpmItem[]
  readonly milestones: readonly PgpmMilestone[]
  readonly reports: readonly PgpmReport[]
  readonly requests: readonly PgpmRequest[]
  readonly assignments: readonly PgpmAssignment[]
  readonly links: readonly PgpmLink[]
  readonly maps: readonly PgpmMap[]
  readonly persons: readonly PgpmPerson[]
}
interface PgpmElement { readonly kind: string; readonly [key: string]: unknown }
`

/** The `pgpm` global and the datasets' rows: the same for every user. */
export function apiDeclarations(): string {
  const api = API_NAMES.map((name) => {
    const declaration = API_DECLARATIONS[name] ?? `  readonly ${name}: any`
    return declaration.startsWith('/**') ? `  ${declaration}` : declaration
  })
  const elements = ELEMENTS.filter((entry) => !(API_NAMES as readonly string[]).includes(entry.kind)).map(
    elementDeclaration,
  )
  return `${ROWS}\ninterface Pgpm {\n${[...api, ...elements].join('\n')}\n}\n\ndeclare const pgpm: Pgpm\n`
}

const FIELD_TYPES: Record<string, string> = {
  number: 'number | null',
  rating: 'number | null',
  score: 'number | null',
  date: 'string | null',
  person: 'string | null',
  multiselect: 'string[] | null',
  checkbox: 'boolean | null',
}

/** The user's part: `items[].fields` with this instance's keys (as the user sees them). */
export function fieldDeclarations(fields: readonly FieldType[]): string {
  const lines = fields.map((f) => {
    const type =
      f.type === 'select' && f.options?.length
        ? `${f.options.map((o) => JSON.stringify(o)).join(' | ')} | null`
        : (FIELD_TYPES[f.type] ?? 'string | null')
    return `  /** ${f.label.replaceAll('*/', '* /')} (${f.type}) */\n  ${JSON.stringify(f.key)}?: ${type}`
  })
  return `interface PgpmFields {\n${lines.join('\n')}\n}\n`
}
