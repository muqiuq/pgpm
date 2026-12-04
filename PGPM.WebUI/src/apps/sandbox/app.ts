import type { AppMode } from '../api/members'
import { DRAWING_SPEC, normalisePoint, type Point } from '../elements/drawing'
import { helpersSource } from '../elements/registry'
import { apiSource } from './api.js'
import { driverSource } from './driver.js'
import type { Driver, EngineLimits, Ran } from './engine'
import { prologueSource } from './prologue.js'
import { recorderSource } from './recorder.js'

/**
 * The app's driver out here (docs/25-apps.md §5.1–§5.3; PLM's `js/sandbox/drivers/script.js`): the limits, what goes in
 * on standard input, the driver's source with its arguments, and what a run comes to, held to the limits again whatever
 * ran inside. No DOM and no fetching: the worker and the Node tests load it.
 */

/** The fixed limits (PLM's, with the screen raised for tables: docs/25 §5.4, §6.3). */
export const LIMITS = {
  // A ceiling, not an allocation: the engine's memory grows as QuickJS asks for it.
  memoryKiB: 256 * 1024,
  // With more, runaway recursion takes the browser's stack under the WebAssembly with it.
  stackKiB: 128,
  // PLM measured: a run fails once its input passes about a fifth of the engine's memory.
  inputBytes: 32 * 1024 * 1024,
  // The answer is one line of ASCII JSON: the screen, the proposals and the output.
  answerBytes: 6 * 1024 * 1024,
  streamBytes: 16 * 1024 * 1024 + 4096,
  outputLines: 500,
  outputChars: 1000,
  proposals: 1000,
  proposalBytes: 2 * 1024 * 1024,
  // 64 KiB in PLM; an app's tables need more (docs/25 §5.4: 2 MiB, about 5,000 rows).
  screenBytes: 2 * 1024 * 1024,
  drawingBytes: 256 * 1024,
  questions: 10,
  promptChars: 256 * 1024,
  fileBytes: 16 * 1024 * 1024,
  downloads: 10,
  downloadBytes: 16 * 1024 * 1024,
} satisfies EngineLimits & Record<string, number>

export type AppLimits = typeof LIMITS

/** A live app's own limits (docs/30-live-apps.md §6.6–§6.8, §6.10, §7.1). */
export const LIVE = {
  /** A timer waits at least this long; shorter ones are raised to it with a note. */
  minTimerMs: 1000,
  maxTimers: 20,
  /** Host calls (the AI, confirmations) waiting at once. */
  maxCalls: 16,
  /** pgpm.notify()'s text. */
  noticeChars: 200,
  /** The messages of a dialogue with the AI (ev.ai.ask({ messages })). */
  maxMessages: 40,
} as const

/**
 * An app's storage (docs/29-app-storage.md §4.4): fixed, and checked with the same numbers on the server
 * (`AppStorageLimits`). Bytes are the values' JSON text.
 */
export const STORAGE = {
  /** One entry's value. */
  valueBytes: 64 * 1024,
  shared: { entries: 10_000, bytes: 8 * 1024 * 1024 },
  mine: { entries: 2_000, bytes: 2 * 1024 * 1024 },
  /** Per app and scope. */
  collections: 50,
  collectionChars: 64,
  keyChars: 200,
  /** What one run, or one step of a live app, may write. */
  writes: 1000,
  writeBytes: 2 * 1024 * 1024,
} as const

export type StorageScope = 'shared' | 'mine'

/** An entry as a run is handed it. `by`: who last wrote a shared entry. */
export interface StorageEntry {
  key: string
  value: unknown
  by: { id: string; name: string } | null
  at: string | null
  /** The value's JSON text's length. */
  bytes: number
}

/** A shared entry this user's change didn't get through to (docs/29 §4.5): `pgpm.conflicts`. */
export interface StorageConflict {
  collection: string
  key: string
  yours: unknown
  theirs: unknown
  by: string | null
  at: string | null
}

/** What a run is handed of the app's storage (docs/29 §4.2): built on the device, as JSON text, once per change. */
export interface StorageSnapshot {
  shared: Record<string, StorageEntry[]>
  mine: Record<string, StorageEntry[]>
  usage: Record<StorageScope, { entries: number; bytes: number }>
  conflicts: StorageConflict[]
  /** Whether this user may write the shared entries, and why not (docs/29 §6). */
  canShare: boolean
  why: string | null
  me: { id: string; name: string } | null
}

/** A run's write, as it comes out (docs/29 §4.3): applied only after a good run, checked again on the device. */
export interface StoredWrite {
  scope: StorageScope
  collection: string
  key: string
  op: 'set' | 'delete'
  value: unknown
  /** Whether the entry was there when the run read it, and (shared entries) its value then: compare-and-set. */
  existed: boolean
  old: unknown
  line: number | null
}

/** How an app runs: a run per event (docs/25 §5.2), or a session (docs/30 §4). */
export type { AppMode }

/** The datasets an app may read (docs/25 §5.5), in the order the code view lists them. */
export const DATASETS = [
  'items',
  'milestones',
  'reports',
  'requests',
  'assignments',
  'links',
  'maps',
  'persons',
  'catalogue',
  'me',
  // docs/25 P37: the server's, online only, each with its page's right.
  'history',
  'audit',
  'mcpLog',
  'aiUsage',
  'directory',
  'system',
] as const

export type DatasetName = (typeof DATASETS)[number]

/** The datasets only the server has (docs/25 P37): fetched online with the viewer's rights. */
export const SERVER_DATASETS: readonly DatasetName[] = ['history', 'audit', 'mcpLog', 'aiUsage', 'directory', 'system']

/** The datasets every app gets, named or not. */
export const ALWAYS: readonly DatasetName[] = ['catalogue', 'me']

/** What `pgpm.create(type, …)` takes (P34 checks the rest). */
export const CREATABLE = ['note', 'idea', 'lead', 'project', 'report', 'milestone'] as const

/** The relations of item links, worded from each end (local/items.ts `relations`). */
export const RELATIONS: Record<string, { label: string; inverse: string }> = {
  contributes_to: { label: 'contributes to', inverse: 'is contributed to by' },
  learning_of: { label: 'is a learning of', inverse: 'has the learning' },
  depends_on: { label: 'depends on', inverse: 'is needed by' },
  related: { label: 'is related to', inverse: 'is related to' },
}

/** The members a row has that no proposal may set: the synced columns, the computed ones and the keys. */
export const STORE_OWNED = [
  'id',
  'seq',
  'rev',
  'deleted',
  'deleteBatchId',
  'createdAt',
  'createdBy',
  'updatedAt',
  'updatedBy',
  'access',
  'number',
  'key',
  'url',
]

/** What `pgpm.ai()` answers as its error (PLM's AI_ERRORS). */
export const AI_ERRORS = ['offline', 'not_configured', 'budget', 'rate_limited', 'denied', 'failed'] as const

/** What `pgpm.download()` takes (PLM's DOWNLOAD_SPEC). */
export const DOWNLOAD_SPEC = {
  nameChars: 100,
  forbidden: '[/\\\\:*?"<>|\\u0000-\\u001f\\u007f-\\u009f]',
  mime: '^[A-Za-z0-9][\\w!#$&^.+-]*/[A-Za-z0-9][\\w!#$&^.+-]*$',
  mimeChars: 100,
}

export const DOWNLOAD_TYPES: Record<string, string> = {
  json: 'application/json',
  csv: 'text/csv',
  txt: 'text/plain',
  md: 'text/markdown',
  xml: 'application/xml',
  html: 'text/html',
  svg: 'image/svg+xml',
}

const FORBIDDEN_IN_NAMES = new RegExp(DOWNLOAD_SPEC.forbidden)
const MIME_TYPE = new RegExp(DOWNLOAD_SPEC.mime)

export const isDownloadName = (name: unknown): name is string =>
  typeof name === 'string' &&
  name.length > 0 &&
  name.length <= DOWNLOAD_SPEC.nameChars &&
  name[0] !== '.' &&
  !FORBIDDEN_IN_NAMES.test(name)

export const isDownloadMime = (mime: unknown): mime is string =>
  typeof mime === 'string' && mime.length <= DOWNLOAD_SPEC.mimeChars && MIME_TYPE.test(mime)

/** The MIME type of a file the app named none for: by its extension, otherwise by whether it is text. */
export function downloadMime(name: string, text: boolean): string {
  const extension = /\.([^.]+)$/.exec(String(name ?? ''))?.[1]?.toLowerCase()
  if (extension && Object.hasOwn(DOWNLOAD_TYPES, extension)) return DOWNLOAD_TYPES[extension]!
  return text ? 'text/plain' : 'application/octet-stream'
}

/** The output's levels: what the code printed, and the notes the page adds from outside it. */
export const OUTPUT_LEVELS = ['log', 'warn', 'error', 'note'] as const
export type OutputLevel = (typeof OUTPUT_LEVELS)[number]

export const PROPOSAL_KINDS = ['create', 'update', 'delete', 'link', 'unlink'] as const

export type Trigger = 'open' | 'input' | 'data' | 'press'

export interface AppPermissions {
  write: boolean
  saveNew: boolean
  delete: boolean
  ai: boolean
}

/** The user's formats, worked out on the page from Intl (format.ts): the engine has no Intl. */
export interface FormatRules {
  decimal: string
  group: string
  currency: string
  dateOrder: 'dmy' | 'mdy' | 'ymd'
  dateSeparator: string
  months: string[]
}

/** What one run is handed. `data` holds each dataset as its JSON text, built once (local/appData.ts). */
export interface AppRunInput {
  code: string
  /** `live`: the input starts a session (docs/30 §6); the run's own fields are its opening's. */
  mode?: AppMode
  /** Which engine a session waits in (`jspi`, `asyncify`, `node`): `pgpm.session.engine`. */
  engine?: string | null
  trigger: Trigger
  /** The handler pressed: `run`, a button, a canvas's or an input's `onChange`. */
  button?: string
  /** The input whose change started the run. */
  changed?: string | null
  point?: Point | Record<string, unknown> | null
  row?: unknown
  selection?: unknown[]
  context?: { type: string; id: string } | null
  inputs?: Record<string, unknown>
  online?: boolean
  permissions?: Partial<AppPermissions>
  data?: Partial<Record<DatasetName, string>>
  /**
   * The server's datasets the app reads that couldn't be had (offline, no answer): reading one stops the run with *needs
   * a connection*, the rest of the app runs on the device's data (doc 28 M4).
   */
  unavailable?: DatasetName[]
  today?: string
  now?: string
  timeZone?: string
  language?: string
  format?: Partial<FormatRules>
  /** The app's storage, a {@link StorageSnapshot} as JSON text (docs/29 §4.2); none: empty, nothing shared. */
  storage?: string
}

export interface OutputLine {
  level: OutputLevel
  text: string
  line?: number | null
  column?: number | null
  stack?: string
}

export interface RunError {
  message: string
  line: number | null
  column: number | null
}

export type Proposal =
  | { kind: 'create'; type: string; temp_id: string; fields: Record<string, unknown>; line: number | null }
  | { kind: 'update'; id: string; patch: Record<string, unknown>; line: number | null }
  | { kind: 'delete'; id: string; line: number | null }
  | { kind: 'link' | 'unlink'; a: string; b: string; relation: string | null; line: number | null }

export interface OfferedFile {
  name: string
  mime: string
  text?: string
  base64?: string
  /** A live app's press that offered it (`ev.download`). */
  press?: number
}

export interface AppOutcome {
  status: 'ok' | 'error' | 'unavailable'
  ui: unknown[] | null
  output: OutputLine[]
  proposals: Proposal[]
  files: OfferedFile[]
  error: RunError | null
  questions: number
  message?: string
  /** What a good run wrote to the app's storage (docs/29 §4.3). */
  stored?: StoredWrite[]
}

// --- what goes in --------------------------------------------------------------------------------------------------

const plainObject = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

/** A dataset's text as handed in: JSON of a list or an object, or nothing. */
const datasetText = (text: unknown): string | null => {
  if (typeof text !== 'string') return null
  const first = text.trimStart()[0]
  return first === '[' || first === '{' ? text : null
}

/**
 * What goes in on standard input, as one JSON document on one line, which the driver parses before the app runs. The
 * datasets are JSON already (built once per change, local/appData.ts) and go in as they are, never serialised again.
 * JSON written whole has no line break in it, so the line ends where the document does; the lines after it are the
 * answers to the app's questions. What JSON cannot say throws here, so the run is refused before the engine starts.
 */
export function stdin(input: AppRunInput): string {
  const permissions = plainObject(input.permissions)
  const write = permissions.write === true
  const head = JSON.stringify({
    code: String(input.code ?? ''),
    mode: input.mode === 'live' ? 'live' : 'run',
    engine: typeof input.engine === 'string' ? input.engine : null,
    trigger: input.trigger ?? 'open',
    button: typeof input.button === 'string' && input.button ? input.button : 'run',
    changed: typeof input.changed === 'string' ? input.changed : null,
    point: normalisePoint(input.point),
    row: input.row === undefined ? null : input.row,
    selection: Array.isArray(input.selection) ? input.selection : [],
    context: input.context ?? null,
    inputs: plainObject(input.inputs),
    online: input.online === true,
    unavailable: Array.isArray(input.unavailable)
      ? input.unavailable.filter((name) => (DATASETS as readonly string[]).includes(name))
      : [],
    permissions: {
      write,
      saveNew: write && permissions.saveNew === true,
      delete: permissions.delete === true,
      ai: permissions.ai === true,
    },
    today: input.today ?? null,
    now: input.now ?? null,
    timeZone: input.timeZone ?? 'UTC',
    language: input.language ?? 'en',
    format: plainObject(input.format),
  })
  return `${head.slice(0, -1)},"data":${datasetsJson(input.data)},"storage":${storageText(input.storage)}}\n`
}

/** The storage snapshot's text as handed in: a JSON object, or the empty one. */
function storageText(text: unknown): string {
  return typeof text === 'string' && text.trimStart()[0] === '{' ? text : '{}'
}

/** The datasets as one JSON object, from their texts as they are (never parsed and written again). */
function datasetsJson(data: unknown): string {
  const given = plainObject(data)
  const parts: string[] = []
  for (const name of DATASETS) {
    const text = datasetText(given[name])
    if (text !== null) parts.push(`${JSON.stringify(name)}:${text}`)
  }
  return `{${parts.join(',')}}`
}

/** An event of a live app's session (docs/30 §6.2), as the page sends it; the time comes with every one. */
export type SessionEvent = { now?: string; today?: string; online?: boolean; inputs?: Record<string, unknown> } & (
  | {
      type: 'press'
      press: number
      button: string
      changed?: string | null
      point?: Point | Record<string, unknown> | null
      row?: unknown
      selection?: unknown[]
    }
  | { type: 'input'; changed: string }
  | { type: 'timer'; id: number }
  | {
      type: 'reply'
      id: number
      part?: string
      done?: boolean
      ok?: boolean
      text?: string | null
      error?: string | null
      message?: string
      value?: unknown
    }
  | {
      type: 'data'
      data: Partial<Record<DatasetName, string>>
      unavailable?: DatasetName[]
      /** The storage, when it changed (docs/30 §7.3): a snapshot's JSON text. */
      storage?: string
    }
  | { type: 'visible' | 'hidden' | 'online' | 'stop' }
)

/** One event as the line the driver reads: JSON on one line; a data change's datasets go in as their texts. */
export function eventLine(event: SessionEvent): string {
  if (event.type !== 'data') {
    const { point, ...rest } = event as SessionEvent & { point?: unknown }
    return JSON.stringify(event.type === 'press' ? { ...rest, point: normalisePoint(point as never) } : rest)
  }
  const { data, unavailable, storage, ...rest } = event
  const head = JSON.stringify({
    ...rest,
    unavailable: Array.isArray(unavailable)
      ? unavailable.filter((name) => (DATASETS as readonly string[]).includes(name))
      : [],
  })
  const store = storage === undefined ? '' : `,"storage":${storageText(storage)}`
  return `${head.slice(0, -1)},"data":${datasetsJson(data)}${store}}`
}

/**
 * The driver's source: the driver itself, called with the run's mark, the caps on its answer, the prologue, the API, the
 * screen's helpers, the drawings' recorder, and the API's constants. The same for every app; only the mark differs.
 */
export function source(mark: string, limits: AppLimits = LIMITS): string {
  const caps = JSON.stringify({
    answerBytes: limits.answerBytes,
    outputLines: limits.outputLines,
    outputChars: limits.outputChars,
    proposals: limits.proposals,
    proposalBytes: limits.proposalBytes,
    screenBytes: limits.screenBytes,
    drawingBytes: limits.drawingBytes,
    questions: limits.questions,
    promptChars: limits.promptChars,
    downloads: limits.downloads,
    downloadBytes: limits.downloadBytes,
  })
  const constants = JSON.stringify({
    storeOwned: STORE_OWNED,
    aiErrors: AI_ERRORS,
    drawing: DRAWING_SPEC,
    download: DOWNLOAD_SPEC,
    datasets: DATASETS,
    creatable: CREATABLE,
    relations: RELATIONS,
    live: LIVE,
    storage: STORAGE,
  })
  return (
    `(${driverSource()})(${JSON.stringify(mark)}, ${caps}, ${prologueSource()}, ${apiSource()}, ${helpersSource()}, ` +
    `${recorderSource()}, ${constants});\n`
  )
}

// --- what a run comes to -------------------------------------------------------------------------------------------

const MIB = 1024 * 1024
const mib = (bytes: number) => `${(bytes / MIB).toFixed(1)} MiB`

/** Why an input is too large, naming the datasets that make it so, largest first. */
function sizeMessage(input: AppRunInput, limits: AppLimits): string {
  const named = Object.entries(plainObject(input.data))
    .filter(([, text]) => typeof text === 'string')
    .map(([name, text]) => [name, (text as string).length] as const)
    .sort((a, b) => b[1] - a[1])
    .map(([name, bytes]) => `${name} ${mib(bytes)}`)
  return (
    `The datasets are more than the ${mib(limits.inputBytes)} a run may be handed` +
    `${named.length ? ` (${named.join(', ')})` : ''}. Use fewer datasets, or a smaller file.`
  )
}

/**
 * A run's outcome, from what the sandbox saw of it (engine.ts, runDriver): `ok` and `error` from the driver's answer,
 * read again here; `unavailable` when nothing of the app ran.
 */
export function outcome(ran: Ran, input: AppRunInput = { code: '', trigger: 'open' }, limits = LIMITS): AppOutcome {
  const unavailable = (message: string): AppOutcome => ({
    status: 'unavailable',
    ui: null,
    output: [],
    proposals: [],
    files: [],
    error: null,
    questions: 0,
    message,
  })
  if ('refused' in ran) {
    if (ran.refused === 'input') return unavailable(`The app’s input could not be handed to the engine: ${ran.detail}`)
    if (ran.refused === 'size') return unavailable(sizeMessage(input, limits))
    return unavailable(ran.message)
  }
  const questions = Number.isInteger(ran.questions) && ran.questions > 0 ? ran.questions : 0
  if ('answer' in ran) return { ...readAnswer(ran.answer, limits), files: readFiles(ran.files, limits), questions }
  // QuickJS out of memory may throw null, having no memory left to make an error of.
  const died = !ran.died || ran.died === 'null' ? 'out of memory, most likely' : ran.died
  if (ran.progress !== 'started') {
    return unavailable(
      `The engine stopped before the app ran: ${died}. Its datasets may be more than it can read: use fewer.`,
    )
  }
  const rejected = /^Possibly unhandled promise rejection: (.*)$/s.exec(died)
  const message = rejected
    ? `A promise failed and nothing caught it: ${rejected[1]}`
    : `The engine itself stopped: ${died}`
  return {
    status: 'error',
    ui: null,
    proposals: [],
    files: [],
    error: { message, line: null, column: null },
    output: [{ level: 'error', text: message, line: null, column: null }],
    questions,
  }
}

const fitText = (text: unknown, limit: number) => {
  const whole = String(text ?? '')
  if (whole.length <= limit) return whole
  let end = limit - 1
  if (/[\uD800-\uDBFF]/.test(whole[end - 1] ?? '')) end -= 1
  return `${whole.slice(0, end)}…`
}
const position = (n: unknown) => (Number.isInteger(n) && (n as number) > 0 ? (n as number) : null)

/** The driver's answer, checked and capped again out here: what makes the limits hold whatever ran inside. */
export function readAnswer(answer: unknown, limits = LIMITS): Omit<AppOutcome, 'files' | 'questions'> {
  const said = plainObject(answer)
  const output: OutputLine[] = (Array.isArray(said.output) ? said.output : [])
    .filter(
      (entry): entry is Record<string, unknown> =>
        !!entry && typeof entry === 'object' && (OUTPUT_LEVELS as readonly unknown[]).includes(entry.level),
    )
    .slice(0, limits.outputLines)
    .map((entry) => ({
      level: entry.level as OutputLevel,
      text: fitText(entry.text, limits.outputChars),
      ...(Object.hasOwn(entry, 'line') ? { line: position(entry.line), column: position(entry.column) } : {}),
      ...(typeof entry.stack === 'string' && entry.stack ? { stack: fitText(entry.stack, limits.outputChars) } : {}),
    }))
  const proposals = (Array.isArray(said.proposals) ? said.proposals : [])
    .filter(
      (proposal): proposal is Proposal =>
        !!proposal &&
        typeof proposal === 'object' &&
        (PROPOSAL_KINDS as readonly unknown[]).includes((proposal as Proposal).kind),
    )
    .slice(0, limits.proposals)
  const failed = said.error
  const error =
    failed && typeof failed === 'object'
      ? {
          message: fitText((failed as RunError).message, limits.outputChars) || 'Error',
          line: position((failed as RunError).line),
          column: position((failed as RunError).column),
        }
      : null
  return {
    status: error ? 'error' : 'ok',
    ui: Array.isArray(said.ui) ? said.ui : null,
    output,
    proposals,
    error,
    stored: readStored(said.stored),
  }
}

/**
 * The writes a run or step made, read again out here: well-formed ones only, within the limits of one run (docs/29 §4.4).
 * The device checks them once more against what it holds when it applies them (local/storage.ts).
 */
export function readStored(list: unknown): StoredWrite[] {
  const out: StoredWrite[] = []
  let bytes = 0
  for (const raw of Array.isArray(list) ? list : []) {
    if (out.length >= STORAGE.writes) break
    const w = plainObject(raw)
    if (w.scope !== 'shared' && w.scope !== 'mine') continue
    if (typeof w.collection !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(w.collection)) continue
    if (typeof w.key !== 'string' || w.key.length < 1 || w.key.length > STORAGE.keyChars) continue
    if (w.op !== 'set' && w.op !== 'delete') continue
    const size = w.op === 'set' ? JSON.stringify(w.value ?? null).length : 0
    if (size > STORAGE.valueBytes || bytes + size > STORAGE.writeBytes) continue
    bytes += size
    out.push({
      scope: w.scope,
      collection: w.collection,
      key: w.key,
      op: w.op,
      value: w.op === 'set' ? (w.value ?? null) : null,
      existed: w.existed === true,
      old: w.old ?? null,
      line: position(w.line),
    })
  }
  return out
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

/** The files a run offered (pgpm.download), from their lines, checked again out here. */
export function readFiles(lines: unknown, limits = LIMITS): OfferedFile[] {
  const files: OfferedFile[] = []
  const names = new Set<string>()
  let written = 0
  for (const line of Array.isArray(lines) ? lines : []) {
    if (files.length >= limits.downloads) break
    if (typeof line !== 'string') continue
    written += line.length
    if (written > limits.downloadBytes) break
    let said: Record<string, unknown>
    try {
      said = plainObject(JSON.parse(line))
    } catch {
      continue
    }
    const { name, mime, text, base64, press } = said
    const asText = Object.hasOwn(said, 'text')
    if (asText === Object.hasOwn(said, 'base64')) continue
    if (
      asText ? typeof text !== 'string' : typeof base64 !== 'string' || base64.length % 4 !== 0 || !BASE64.test(base64)
    ) {
      continue
    }
    if (!isDownloadName(name) || names.has(name) || (mime !== null && !isDownloadMime(mime))) continue
    names.add(name)
    const type = (mime as string | null) ?? downloadMime(name, asText)
    const by = Number.isInteger(press) ? { press: press as number } : {}
    files.push(
      asText
        ? { name, mime: type, text: text as string, ...by }
        : { name, mime: type, base64: base64 as string, ...by },
    )
  }
  return files
}

/** The app's driver, as engine.ts runs it. */
export const appDriver: Driver<AppRunInput, AppLimits, AppOutcome> = { LIMITS, stdin, source, outcome }

// --- a live app's steps (docs/30 §6.2) -----------------------------------------------------------------------------

/** A host call a step made: a question to the AI, or a confirmation. */
export type SessionCall =
  | { id: number; kind: 'ai'; press: number; stream: boolean; question: Record<string, unknown> }
  | {
      id: number
      kind: 'confirm'
      press: number
      text: string
      ok: string | null
      cancel: string | null
      danger: boolean
    }

export interface SessionPress {
  id: number
  button: string
  status: 'ok' | 'error'
  proposals: Proposal[]
}

/** One step of a session, checked and capped out here as an answer is. */
export interface SessionStep {
  n: number
  event: string
  /** The top level failed, or the step could not be written: the session ends with it. */
  fatal: boolean
  /** The step's first error, at its line (a handler that threw); the session goes on unless `fatal`. */
  error: RunError | null
  /** The screen, when the step drew a different one; null when it stayed as it was. */
  ui: unknown[] | null
  output: OutputLine[]
  presses: SessionPress[]
  calls: SessionCall[]
  cancel: number[]
  timers: { set: { id: number; ms: number; repeat: boolean }[]; clear: number[] }
  notify: string[]
  /** What the step wrote to the app's storage (docs/30 §7.3): applied when the step is taken. */
  stored: StoredWrite[]
  open: { calls: number; timers: number }
}

const ints = (list: unknown): number[] =>
  (Array.isArray(list) ? list : []).filter((n): n is number => Number.isInteger(n) && (n as number) > 0)

/** A step's line, read again out here: whatever ran inside, only what fits the limits reaches the page. */
export function readStep(json: string, limits = LIMITS): SessionStep | null {
  let said: Record<string, unknown>
  try {
    said = plainObject(JSON.parse(json))
  } catch {
    return null
  }
  const { output, error } = readAnswer({ output: said.output, error: said.error }, limits)
  const presses: SessionPress[] = (Array.isArray(said.presses) ? said.presses : [])
    .map((p) => plainObject(p))
    .filter((p) => Number.isInteger(p.id))
    .map((p) => ({
      id: p.id as number,
      button: String(p.button ?? ''),
      status: p.status === 'ok' ? 'ok' : 'error',
      proposals: readAnswer({ proposals: p.proposals }, limits).proposals,
    }))
  const calls: SessionCall[] = []
  for (const raw of Array.isArray(said.calls) ? said.calls : []) {
    const c = plainObject(raw)
    if (!Number.isInteger(c.id) || !Number.isInteger(c.press)) continue
    if (c.kind === 'ai' && c.question && typeof c.question === 'object') {
      calls.push({
        id: c.id as number,
        kind: 'ai',
        press: c.press as number,
        stream: c.stream === true,
        question: plainObject(c.question),
      })
    } else if (c.kind === 'confirm' && typeof c.text === 'string') {
      calls.push({
        id: c.id as number,
        kind: 'confirm',
        press: c.press as number,
        text: fitText(c.text, 500),
        ok: typeof c.ok === 'string' ? fitText(c.ok, 40) : null,
        cancel: typeof c.cancel === 'string' ? fitText(c.cancel, 40) : null,
        danger: c.danger === true,
      })
    }
  }
  const timers = plainObject(said.timers)
  const open = plainObject(said.open)
  return {
    n: Number.isInteger(said.n) ? (said.n as number) : 0,
    event: typeof said.event === 'string' ? fitText(said.event, 40) : 'unknown',
    fatal: said.fatal === true,
    error,
    ui: Array.isArray(said.ui) ? said.ui : null,
    output,
    presses,
    calls: calls.slice(0, LIVE.maxCalls),
    cancel: ints(said.cancel),
    timers: {
      set: (Array.isArray(timers.set) ? timers.set : [])
        .map((t) => plainObject(t))
        .filter((t) => Number.isInteger(t.id) && typeof t.ms === 'number' && t.ms >= LIVE.minTimerMs)
        .slice(0, LIVE.maxTimers)
        .map((t) => ({ id: t.id as number, ms: Math.round(t.ms as number), repeat: t.repeat === true })),
      clear: ints(timers.clear),
    },
    notify: (Array.isArray(said.notify) ? said.notify : [])
      .filter((t): t is string => typeof t === 'string')
      .slice(0, 5)
      .map((t) => fitText(t, LIVE.noticeChars)),
    stored: readStored(said.stored),
    open: {
      calls: Number.isInteger(open.calls) ? (open.calls as number) : 0,
      timers: Number.isInteger(open.timers) ? (open.timers as number) : 0,
    },
  }
}
