/**
 * The members of `pgpm`, each described once (docs/30-live-apps.md §8.1): the modes it exists in, the line the AI's
 * reference gives it (reference.ts → generated/app-api.md), and its TypeScript declaration for Monaco and the AI's type
 * check (code/appTypes.ts). The API's names (elements/registry.ts API_NAMES), the lint's names (app-api.json) and the
 * types all come from here, and a test holds the list to what the sandbox builds in each mode (sandbox/engine.test.ts),
 * so a member added here reaches the AI, the editor and the lint at once.
 *
 * A live app's press handler gets `ev` (docs/30 §6.4): {@link PRESS_MEMBERS} describe it the same way.
 */

/** How an app runs: a run per event (docs/25 §5.2), or a session (docs/30 §4). */
export type AppMode = 'run' | 'live'

export interface Member {
  name: string
  /** The modes the member exists in; a name may have one entry per mode when it differs between them. */
  modes: readonly AppMode[]
  /** Its line in the reference: what it is and how it is called. */
  text: string
  /** Its declaration in `interface Pgpm` (with its JSDoc): what the type check holds code to. */
  declaration: string
}

const BOTH: readonly AppMode[] = ['run', 'live']
const RUN: readonly AppMode[] = ['run']
const LIVE: readonly AppMode[] = ['live']

const LIVE_UI: Member = {
  name: 'ui',
  modes: LIVE,
  text: 'pgpm.ui([elements]): sets the screen by hand; a live app draws with pgpm.render() instead, which the session calls after every step.',
  declaration:
    '/** Sets the screen by hand (a live app draws with pgpm.render). */\n  ui(elements: ReadonlyArray<PgpmElement | null | undefined | false>): void',
}

const LIVE_ON: Member = {
  name: 'on',
  modes: LIVE,
  text: "pgpm.on(name, async (ev) => { … }): what a press does – a button, a canvas or chart click, a table row action, an input with onChange. The handler gets the press's ev, the only way to propose changes, download, ask the AI or confirm; its abilities end when the handler's promise settles, so await inside it. Reserved names: pgpm.on('data' | 'input' | 'visible' | 'hidden' | 'stop', fn) – the data changed, an input without onChange changed (fn gets its name), the app was shown or hidden, the session ends (1 s at most).",
  declaration:
    '/** A press handler (gets the press’s ev), or a reserved event: data, input (gets the input’s name), visible, hidden, stop. */\n  on(name: "data" | "visible" | "hidden" | "stop", handler: () => any): void\n  on(name: "input", handler: (changed: string) => any): void\n  on(name: string, handler: (ev: PgpmPressEvent) => any): void',
}

const LIVE_TRIGGER: Member = {
  name: 'trigger',
  modes: LIVE,
  text: "pgpm.trigger: what started the step that runs now – 'open', 'press', 'input', 'data', 'timer', 'reply' (an answer arrived), 'visible', 'hidden', 'online', 'stop'.",
  declaration:
    '/** What started the step that runs now. */\n  readonly trigger: "open" | "press" | "input" | "data" | "timer" | "reply" | "visible" | "hidden" | "online" | "stop"',
}

/** Every member of `pgpm`, in the reference's order. */
export const MEMBERS: readonly Member[] = [
  {
    name: 'ui',
    modes: RUN,
    text: 'pgpm.ui([elements]): the screen, called once per run with the elements in order (null/false entries are skipped).',
    declaration:
      '/** Declares the screen: called once per run with the elements, in order. */\n  ui(elements: ReadonlyArray<PgpmElement | null | undefined | false>): void',
  },
  LIVE_UI,
  {
    name: 'on',
    modes: RUN,
    text: 'pgpm.on(name, handler): what a press does – a button, a canvas or chart click, a table row action, an input with onChange. The handler gets { inputs, button, point }; writes, downloads and pgpm.ai work only here.',
    declaration:
      '/** A handler for a button, a click or an input with onChange: it runs when that is pressed. */\n  on(name: string, handler: (event: { inputs: Record<string, any>; button: string; point: any }) => any): void',
  },
  LIVE_ON,
  {
    name: 'inputs',
    modes: BOTH,
    text: 'pgpm.inputs: the inputs’ values by name (what the user typed or chose; a default until then), and what pgpm.keep() kept.',
    declaration:
      '/** The inputs’ values by name, and what pgpm.keep() kept. */\n  readonly inputs: Readonly<Record<string, any>>',
  },
  {
    name: 'pressed',
    modes: RUN,
    text: "pgpm.pressed: the name of what was pressed in a press run ('run', a button, a click's onClick); null otherwise.",
    declaration:
      '/** What started a press run: "run", a button’s name, a click’s onClick name; null otherwise. */\n  readonly pressed: string | null',
  },
  {
    name: 'point',
    modes: RUN,
    text: 'pgpm.point: a click on a canvas ({ canvas, x, y, region }) or a chart ({ chart, series, label, value, id }).',
    declaration: '/** A click on a canvas or a chart: where, and what. */\n  readonly point: any',
  },
  {
    name: 'trigger',
    modes: RUN,
    text: "pgpm.trigger: why the app runs – 'open' (opened, code saved), 'input' (an input changed), 'data' (the data changed), 'press'. Only 'press' may write.",
    declaration:
      '/** Why the app runs: opened, an input changed, the data changed, or a press (only a press may write). */\n  readonly trigger: "open" | "input" | "data" | "press"',
  },
  LIVE_TRIGGER,
  {
    name: 'changed',
    modes: BOTH,
    text: 'pgpm.changed: the input whose change started this run.',
    declaration: '/** The input whose change started this run. */\n  readonly changed: string | null',
  },
  {
    name: 'row',
    modes: RUN,
    text: 'pgpm.row: the table row a press came from (onRow, a row action).',
    declaration: '/** The table row a press came from. */\n  readonly row: any',
  },
  {
    name: 'selection',
    modes: RUN,
    text: "pgpm.selection: the rows ticked in a table with select: 'many', in the press that follows.",
    declaration: '/** The rows selected in a table with select: "many". */\n  readonly selection: readonly any[]',
  },
  {
    name: 'context',
    modes: BOTH,
    text: 'pgpm.context: { type, id } when the app was opened from an item (Open with); null otherwise.',
    declaration:
      '/** The item the app was opened with (Open with). */\n  readonly context: { type: string; id: string } | null',
  },
  {
    name: 'permissions',
    modes: BOTH,
    text: 'pgpm.permissions: { write, saveNew, delete, ai } – the app’s flags, which only a person sets.',
    declaration:
      '/** The app’s flags. */\n  readonly permissions: { readonly write: boolean; readonly saveNew: boolean; readonly delete: boolean; readonly ai: boolean }',
  },
  {
    name: 'online',
    modes: BOTH,
    text: 'pgpm.online: whether the device is online.',
    declaration: '  readonly online: boolean',
  },
  {
    name: 'data',
    modes: BOTH,
    text: 'pgpm.data.<dataset>: the rows of the datasets the app reads (its datasets setting names them); reading one it doesn’t name stops the run with a clear error.',
    declaration: '/** The datasets the app reads (its settings name them). */\n  readonly data: PgpmData',
  },
  {
    name: 'catalogue',
    modes: BOTH,
    text: 'pgpm.catalogue: { types, statuses, sections, fields, templates, reportTypes, roles } as the user sees them – always there.',
    declaration: '/** Types, statuses, sections, fields, templates, report types, roles. */\n  readonly catalogue: any',
  },
  {
    name: 'me',
    modes: BOTH,
    text: 'pgpm.me: { userId, personId, name, groups, rights, clearance } – always there.',
    declaration:
      '/** The user. */\n  readonly me: { userId: string; personId: string | null; name: string; groups: string[]; rights: Record<string, string>; clearance: number }',
  },
  {
    name: 'get',
    modes: BOTH,
    text: "pgpm.get(id): a row of the datasets read, by id; pgpm.get(object, 'a.b.c'): a value by path (null on the way stays null).",
    declaration:
      '/** A row by id from the datasets read; or a path of an object: get(row, "status.name"). */\n  get(id: string): any\n  get(object: any, path: string): any',
  },
  {
    name: 'links',
    modes: BOTH,
    text: 'pgpm.links(id): the links from an item, worded from its side: [{ to, kind, label }] (needs the links dataset).',
    declaration:
      '/** The links from an item, worded from its side (needs the links dataset). */\n  links(id: string): { to: PgpmItemRef; kind: string; label: string }[]',
  },
  {
    name: 'today',
    modes: BOTH,
    text: 'pgpm.today: today in the user’s time zone, YYYY-MM-DD (QuickJS’s clock is UTC: use this, not new Date()).',
    declaration: '/** Today in the user’s time zone: YYYY-MM-DD. */\n  readonly today: string',
  },
  {
    name: 'now',
    modes: BOTH,
    text: 'pgpm.now: now, ISO 8601.',
    declaration: '/** Now, ISO. */\n  readonly now: string',
  },
  {
    name: 'timeZone',
    modes: BOTH,
    text: 'pgpm.timeZone: the user’s time zone (Europe/Zurich).',
    declaration: '  readonly timeZone: string',
  },
  {
    name: 'language',
    modes: BOTH,
    text: 'pgpm.language: the user’s language (de-CH).',
    declaration: '  readonly language: string',
  },
  {
    name: 'format',
    modes: BOTH,
    text: 'pgpm.format.number/money/percent/date/duration(value, settings?): text as the elements format it, in the user’s language (QuickJS has no Intl).',
    declaration:
      '/** Text formatted as the elements format it. */\n  readonly format: { number(value: any, settings?: any): string; money(value: any, settings?: any): string; percent(value: any, settings?: any): string; date(value: any, settings?: any): string; duration(value: any, settings?: any): string }',
  },
  {
    name: 'groupBy',
    modes: BOTH,
    text: "pgpm.groupBy(rows, key): { [key]: rows } – key a path ('status.name') or a function.",
    declaration:
      '/** Rows by a key (a path or a function). */\n  groupBy<T>(rows: readonly T[], key: string | ((row: T, index: number) => any)): Record<string, T[]>',
  },
  {
    name: 'countBy',
    modes: BOTH,
    text: "pgpm.countBy(rows, key): [{ label, value }] for a chart – how many of each key, the most first; empty keys as '(none)'.",
    declaration:
      '/** [{ label, value }] for a chart: how many of each key, the most first. */\n  countBy<T>(rows: readonly T[], key: string | ((row: T, index: number) => any)): { label: string; value: number }[]',
  },
  {
    name: 'sum',
    modes: BOTH,
    text: 'pgpm.sum(rows, key?): the sum (null and non-numbers skipped).',
    declaration: '  sum<T>(rows: readonly T[], key?: string | ((row: T, index: number) => any)): number',
  },
  {
    name: 'avg',
    modes: BOTH,
    text: 'pgpm.avg(rows, key?): the average, or null.',
    declaration: '  avg<T>(rows: readonly T[], key?: string | ((row: T, index: number) => any)): number | null',
  },
  {
    name: 'min',
    modes: BOTH,
    text: 'pgpm.min(rows, key?): the smallest value, or null.',
    declaration: '  min<T>(rows: readonly T[], key?: string | ((row: T, index: number) => any)): any',
  },
  {
    name: 'max',
    modes: BOTH,
    text: 'pgpm.max(rows, key?): the largest value, or null.',
    declaration: '  max<T>(rows: readonly T[], key?: string | ((row: T, index: number) => any)): any',
  },
  {
    name: 'unique',
    modes: BOTH,
    text: 'pgpm.unique(rows, key?): the distinct values, in order of appearance.',
    declaration: '  unique<T>(rows: readonly T[], key?: string | ((row: T, index: number) => any)): any[]',
  },
  {
    name: 'sortBy',
    modes: BOTH,
    text: "pgpm.sortBy(rows, key, 'asc' | 'desc'?): a sorted copy.",
    declaration:
      '  sortBy<T>(rows: readonly T[], key: string | ((row: T, index: number) => any), direction?: "asc" | "desc"): T[]',
  },
  {
    name: 'daysBetween',
    modes: BOTH,
    text: 'pgpm.daysBetween(from, to): days from one YYYY-MM-DD to another (negative when to is earlier).',
    declaration: '/** Days from one YYYY-MM-DD to another. */\n  daysBetween(from: string, to: string): number',
  },
  {
    name: 'addDays',
    modes: BOTH,
    text: 'pgpm.addDays(day, n): YYYY-MM-DD n days later.',
    declaration: '  addDays(day: string, days: number): string',
  },
  {
    name: 'startOfWeek',
    modes: BOTH,
    text: 'pgpm.startOfWeek(day): the Monday of its week.',
    declaration: '  startOfWeek(day: string): string',
  },
  {
    name: 'startOfMonth',
    modes: BOTH,
    text: 'pgpm.startOfMonth(day): the first of its month.',
    declaration: '  startOfMonth(day: string): string',
  },
  {
    name: 'create',
    modes: RUN,
    text: "pgpm.create(type, fields): proposes a new object – note, idea, lead, project ({ title, description, status, statusLine, fields: { key: value } }), report ({ item, type, title, short, date }), milestone ({ item, title, due, kind }); returns a provisional id ('new:1') for update/link in the same press.",
    declaration:
      '/** Proposes a new object (a press of an app that writes); its provisional id. */\n  create(type: string, fields: Record<string, any>): string',
  },
  {
    name: 'update',
    modes: RUN,
    text: 'pgpm.update(id, patch): proposes a change – an item ({ title, description, status, statusLine, fields: { key: value } }), a milestone ({ title, due, done }), a criterion ({ state: open|done|na, note }), a report ({ reviewed, reviewNote }).',
    declaration:
      '/** Proposes a change (a press of an app that writes). */\n  update(id: string, patch: Record<string, any>): void',
  },
  {
    name: 'delete',
    modes: RUN,
    text: 'pgpm.delete(id): proposes deleting an item, milestone or report (to the Trash; needs the Delete flag).',
    declaration: '/** Proposes a deletion (to the Trash; needs the Delete flag). */\n  delete(id: string): void',
  },
  {
    name: 'link',
    modes: RUN,
    text: "pgpm.link(from, to, kind?): proposes a link – kind 'contributes_to' | 'learning_of' | 'depends_on' | 'related' (default).",
    declaration: '  link(from: string, to: string, kind?: string): void',
  },
  {
    name: 'unlink',
    modes: RUN,
    text: 'pgpm.unlink(from, to, kind?): proposes removing a link (needs the Delete flag).',
    declaration: '  unlink(from: string, to: string, kind?: string): void',
  },
  {
    name: 'download',
    modes: RUN,
    text: 'pgpm.download(name, content, { mime }?): offers a file from this press (CSV, JSON, text; at most 10 files, 16 MiB).',
    declaration:
      '/** Offers a file from this press. */\n  download(name: string, content: string | Uint8Array | ArrayBuffer, settings?: { mime?: string }): void',
  },
  {
    name: 'ai',
    modes: RUN,
    text: 'pgpm.ai(prompt, { system, model, maxTokens }?): asks the AI in a press of an app with the AI flag, for users with AI: Use; returns { ok, text, error } and never throws (at most 10 per run).',
    declaration:
      '/** Asks the AI (a press of an app with the AI flag); never throws. */\n  ai(prompt: string, settings?: { system?: string; model?: string; maxTokens?: number }): { ok: boolean; text: string; error: string | null }',
  },
  {
    name: 'drawing',
    modes: BOTH,
    text: 'pgpm.drawing(width, height): a recorded Canvas 2D drawing for pgpm.canvas() – rect, path, arc, text, transforms; colours by theme name.',
    declaration: '/** A recorded drawing for pgpm.canvas(). */\n  drawing(width: number, height: number): any',
  },
  {
    name: 'mode',
    modes: BOTH,
    text: "pgpm.mode: 'run' (the app runs once per event) or 'live' (a session that stays open while the app is shown).",
    declaration: '/** How the app runs. */\n  readonly mode: "run" | "live"',
  },
  {
    name: 'render',
    modes: LIVE,
    text: 'pgpm.render(() => [elements]): how a live app draws – the session calls it after every step (opening, presses, inputs, timers, data changes, answers) and shows what it returns; keep the state in top-level variables and let render read it.',
    declaration:
      '/** How a live app draws: called after every step; returns the screen. */\n  render(draw: () => ReadonlyArray<PgpmElement | null | undefined | false> | void): void',
  },
  {
    name: 'every',
    modes: LIVE,
    text: 'pgpm.every(ms, fn): calls fn every ms milliseconds while the app is shown (at least 1,000; at most 20 timers); returns an id for pgpm.cancel. A timer reads and redraws – it never writes or asks the AI.',
    declaration:
      '/** Calls fn every ms (at least 1,000) while the app is shown; an id for cancel. */\n  every(ms: number, fn: () => any): number',
  },
  {
    name: 'after',
    modes: LIVE,
    text: 'pgpm.after(ms, fn): calls fn once, ms milliseconds from now (at least 1,000); returns an id for pgpm.cancel.',
    declaration:
      '/** Calls fn once, ms from now (at least 1,000); an id for cancel. */\n  after(ms: number, fn: () => any): number',
  },
  {
    name: 'sleep',
    modes: LIVE,
    text: 'await pgpm.sleep(ms): waits ms milliseconds (at least 1,000) – inside a handler, between steps of a flow.',
    declaration: '/** Waits ms (at least 1,000). */\n  sleep(ms: number): Promise<void>',
  },
  {
    name: 'cancel',
    modes: LIVE,
    text: 'pgpm.cancel(id): stops a timer of pgpm.every or pgpm.after; false when it had ended.',
    declaration: '/** Stops a timer. */\n  cancel(id: number): boolean',
  },
  {
    name: 'notify',
    modes: LIVE,
    text: 'pgpm.notify(text): a short notice on the user’s screen and a dot on the app (at most one a minute) – for a live app that runs in the background.',
    declaration: '/** A short notice for the user (at most one a minute). */\n  notify(text: string): void',
  },
  {
    name: 'shared',
    modes: RUN,
    text: "pgpm.shared('votes'): a collection of JSON entries all users of the app share – get(key), has(key), keys(), values(), entries() ([{ key, value, by, at }]), size; set(key, value), add(value) → a new key, delete(key). Reads work in every run and see the run's own writes; writes only in a press, and saved only when the run ends well. Two users who set the same key at once conflict (the later one is refused, see pgpm.conflicts); add() never conflicts – use it for what many users write (votes, comments). pgpm.shared.collections(), pgpm.shared.usage ({ entries, bytes, maxEntries: 10000, maxBytes: 8 MB }). An app that reads PGPM data (any dataset but catalogue and me) writes shared entries only with its Write flag, for users with Apps that write: Use.",
    declaration:
      '/** Collections all users of the app share: read in every run, written in a press. */\n  readonly shared: PgpmStorage',
  },
  {
    name: 'shared',
    modes: LIVE,
    text: "pgpm.shared('votes'): the collections all users of the app share, to read (as in a run app: get, has, keys, values, entries, size, collections(), usage); written only in a press, through ev.shared('votes').set/add/delete. Changes by others arrive as a data step (render shows them).",
    declaration:
      '/** Collections all users of the app share: read here, written through a press’s ev.shared. */\n  readonly shared: PgpmStorage',
  },
  {
    name: 'mine',
    modes: BOTH,
    text: "pgpm.mine('prefs'): a collection only this user has in this app, as pgpm.shared, written in any run (or any step of a live app): get, set, add, delete, … (2,000 entries, 2 MB per user). For data the app owns – a user's filters, drafts, follow-ups; pgpm.keep is for a screen's small state.",
    declaration:
      '/** Collections only this user has in this app: read and written in any run. */\n  readonly mine: PgpmStorage',
  },
  {
    name: 'conflicts',
    modes: BOTH,
    text: 'pgpm.conflicts: the shared entries this user set that someone else had changed first, so theirs stayed – [{ collection, key, yours, theirs, by, at }]; handed to the next run once, to merge or to say so.',
    declaration:
      '/** Shared entries whose change was refused because someone changed them first. */\n  readonly conflicts: readonly PgpmConflict[]',
  },
  {
    name: 'session',
    modes: LIVE,
    text: "pgpm.session: { startedAt, steps, engine } – when the session started, how many steps it has run, and the engine ('jspi', 'asyncify').",
    declaration:
      '/** The session: when it started, its steps, its engine. */\n  readonly session: { readonly startedAt: string | null; readonly steps: number; readonly engine: string | null }',
  },
]

/** The members of a live press's `ev` (docs/30 §6.4, §7). */
export const PRESS_MEMBERS: readonly Omit<Member, 'modes'>[] = [
  {
    name: 'button',
    text: "ev.button: what was pressed – a button's name, a click's onClick, a row action, an input's onChange.",
    declaration: '  readonly button: string',
  },
  {
    name: 'point',
    text: 'ev.point: a click on a canvas or a chart, as pgpm.point is in a run app.',
    declaration: '  readonly point: any',
  },
  { name: 'row', text: 'ev.row: the table row the press came from.', declaration: '  readonly row: any' },
  {
    name: 'selection',
    text: "ev.selection: the rows ticked in a table with select: 'many'.",
    declaration: '  readonly selection: readonly any[]',
  },
  {
    name: 'changed',
    text: 'ev.changed: the input whose onChange made this press.',
    declaration: '  readonly changed: string | null',
  },
  {
    name: 'inputs',
    text: 'ev.inputs: the inputs’ values as the press found them.',
    declaration: '  readonly inputs: Readonly<Record<string, any>>',
  },
  {
    name: 'create',
    text: 'ev.create(type, fields): proposes a new object, as pgpm.create does in a run app (the Write flag); its provisional id.',
    declaration:
      '/** Proposes a new object; its provisional id. */\n  create(type: string, fields: Record<string, any>): string',
  },
  {
    name: 'update',
    text: 'ev.update(id, patch): proposes a change, as pgpm.update does in a run app.',
    declaration: '/** Proposes a change. */\n  update(id: string, patch: Record<string, any>): void',
  },
  {
    name: 'delete',
    text: 'ev.delete(id): proposes a deletion (the Delete flag).',
    declaration: '  delete(id: string): void',
  },
  {
    name: 'link',
    text: 'ev.link(from, to, kind?): proposes a link.',
    declaration: '  link(from: string, to: string, kind?: string): void',
  },
  {
    name: 'unlink',
    text: 'ev.unlink(from, to, kind?): proposes removing a link (the Delete flag).',
    declaration: '  unlink(from: string, to: string, kind?: string): void',
  },
  {
    name: 'download',
    text: 'ev.download(name, content, { mime }?): offers a file from this press (at most 10, 16 MiB).',
    declaration:
      '/** Offers a file from this press. */\n  download(name: string, content: string | Uint8Array | ArrayBuffer, settings?: { mime?: string }): void',
  },
  {
    name: 'ai',
    text: "ev.ai.ask(prompt, { system, model, maxTokens }?) or ev.ai.ask({ messages: [{ role: 'user' | 'assistant', text }], system?, model?, maxTokens? }): a promise of { ok, text, error } – never rejected (the AI flag, AI: Use; 10 per press). ev.ai.stream(the same): the answer as it is written – for await (const part of answer) { … }, then answer.ok, answer.text, answer.error.",
    declaration:
      '/** Asks the AI: ask() for the whole answer, stream() for its parts as they come. */\n  readonly ai: { ask(prompt: string | PgpmDialogue, settings?: PgpmAiSettings): Promise<{ ok: boolean; text: string | null; error: string | null }>; stream(prompt: string | PgpmDialogue, settings?: PgpmAiSettings): PgpmStream }',
  },
  {
    name: 'shared',
    text: "ev.shared('votes'): the shared collection, to write in this press – set(key, value), add(value) → a new key, delete(key), and the reads of pgpm.shared; saved when the step ends. add() never conflicts.",
    declaration: '/** The shared collection, written in this press. */\n  shared(collection: string): PgpmCollection',
  },
  {
    name: 'confirm',
    text: 'await ev.confirm(text, { ok, cancel, danger }?): asks the user to confirm; true or false.',
    declaration:
      '/** Asks the user to confirm; true or false. */\n  confirm(text: string, settings?: { ok?: string; cancel?: string; danger?: boolean }): Promise<boolean>',
  },
]

/** The members `pgpm` has in a mode. */
export const membersOf = (mode: AppMode): Member[] => MEMBERS.filter((m) => m.modes.includes(mode))

/** The names `pgpm` has in a mode (besides the elements). */
export const apiNamesOf = (mode: AppMode): string[] => [...new Set(membersOf(mode).map((m) => m.name))]

/** Every name `pgpm` has in either mode: an element may take none of them. */
export const ALL_API_NAMES: readonly string[] = [...new Set(MEMBERS.map((m) => m.name))]

/** A name that exists in one mode only, with that mode; absent for names of both. */
export function onlyIn(name: string): AppMode | null {
  const modes = new Set(MEMBERS.filter((m) => m.name === name).flatMap((m) => m.modes))
  if (modes.size !== 1) return null
  return [...modes][0]!
}
