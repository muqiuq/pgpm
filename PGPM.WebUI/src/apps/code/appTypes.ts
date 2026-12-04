import { membersOf, PRESS_MEMBERS, type AppMode } from '../api/members'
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
interface PgpmDialogue { messages: { role: "user" | "assistant"; text: string }[]; system?: string; model?: string; maxTokens?: number }
interface PgpmAiSettings { system?: string; model?: string; maxTokens?: number }
interface PgpmStream extends AsyncIterable<string> { readonly ok: boolean; readonly text: string; readonly error: string | null }
interface PgpmEntry { readonly key: string; readonly value: any; readonly by: { id: string; name: string } | null; readonly at: string | null }
interface PgpmCollection {
  /** The value, or null. */
  get(key: string): any
  has(key: string): boolean
  keys(): readonly string[]
  values(): readonly any[]
  entries(): readonly PgpmEntry[]
  readonly size: number
  /** Puts a JSON value by key; returns it. */
  set(key: string, value: any): any
  /** A new entry with a new key (never conflicts); returns the key. */
  add(value: any): string
  /** Removes an entry; false when there was none. */
  delete(key: string): boolean
}
interface PgpmStorage {
  (collection: string): PgpmCollection
  collections(): readonly string[]
  readonly usage: { readonly entries: number; readonly bytes: number; readonly maxEntries: number; readonly maxBytes: number }
}
interface PgpmConflict { readonly collection: string; readonly key: string; readonly yours: any; readonly theirs: any; readonly by: string | null; readonly at: string | null }
`

const indented = (declaration: string) => (declaration.startsWith('/**') ? `  ${declaration}` : declaration)

/**
 * The `pgpm` global of an app's mode and the datasets' rows: the same for every user. A run app's `pgpm` has no timers; a
 * live app's has no press abilities, which its handlers' `ev` has (docs/30 §8.4).
 */
export function apiDeclarations(mode: AppMode = 'run'): string {
  const api = membersOf(mode).map((member) => indented(member.declaration))
  const elements = ELEMENTS.filter((entry) => !API_NAMES.includes(entry.kind)).map(elementDeclaration)
  const press = PRESS_MEMBERS.map((member) => indented(member.declaration))
  return (
    `${ROWS}\ninterface PgpmPressEvent {\n${press.join('\n')}\n}\n` +
    `\ninterface Pgpm {\n${[...api, ...elements].join('\n')}\n}\n\ndeclare const pgpm: Pgpm\n`
  )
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
