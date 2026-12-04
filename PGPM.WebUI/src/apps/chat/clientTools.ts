import { proposalLine, runForAgent, type AgentRunResult, type ProbeStep } from '@/apps/agent'
import type { LiveCheck } from '@/apps/agentLive'
import type { TypeProblem } from '@/apps/code/typecheck'
import { DATASETS, type DatasetName, type Proposal } from '@/apps/sandbox/app'
import { prepareProposals } from '@/apps/proposals/proposals'
import { AppDatasets, datasetUserOf, type DatasetUser } from '@/local/appData'
import type { StorageApp } from '@/apps/storage'
import type { PgpmDb } from '@/local/db'
import type { AppRow, FieldDefinitionRow, SectionRow } from '@/local/rows'
import type { ClientAnswer, ClientCall } from './types'

/**
 * The browser's tools of the apps' chat (docs/25-apps.md §9.2–§9.4): the run asks, this device answers, from its own data
 * – the server never sees the data but what a tool returns.
 *
 * - `check` (after every change) and `run_app`: the app as the device has it now – waiting a little for the version the
 *   change made to arrive by the sync –, run in the sandbox as an `open` run (`runForAgent`), probed when asked, and its
 *   code type-checked (layers 3–6 of §9.4).
 * - `sample_data`: a few rows of a dataset exactly as the code gets them, compact; texts cut; the fields of sections above
 *   the server's `Ai:MaxClearance` (and reports above it) left out (§9.10).
 *
 * A tool never throws: its answer is `{ok: false, error}`.
 */

export interface ToolDeps {
  db: () => PgpmDb
  user: () => DatasetUser
  run: typeof runForAgent
  typeCheck: (code: string, mode?: 'run' | 'live') => Promise<TypeProblem[]>
  /** A picture of the app's screen for models that see images (§9.4 layer 7, D-N4). */
  captureScreen: (appId: string) => Promise<string | null>
  sleep: (ms: number) => Promise<void>
  online: () => boolean
  /** The app's storage on this device, as a run is handed it (docs/29 §5): the AI's runs get a copy. */
  storage?: (app: StorageApp) => Promise<string | null>
}

/**
 * TODO (D-N4): draw the app's screen offscreen at 1280 px and answer it as a PNG (base64). Until then a run_app with
 * `screenshot` comes back without a picture, which the harness tells the model.
 */
export async function captureScreen(appId: string): Promise<string | null> {
  void appId
  return null
}

/** How long a check waits for the change's version to arrive on this device. */
export const VERSION_WAIT_MS = 5000

const MAX_ROWS = 20
const DEFAULT_ROWS = 10
const DEFAULT_TEXT = 300

/** The columns a sample shows when the model names none. */
export const DEFAULT_COLUMNS: Record<string, string[]> = {
  items: ['key', 'type', 'title', 'status.name', 'status.category', 'owner.name', 'template.name', 'fields'],
  milestones: ['item.key', 'title', 'isGate', 'due', 'status', 'decision', 'dod'],
  reports: ['item.key', 'type.name', 'title', 'date', 'needsAttention', 'reviewed', 'author.name'],
  requests: ['item.key', 'section.name', 'from.name', 'to.name', 'state', 'dueOn', 'createdAt'],
  assignments: ['item.key', 'milestone.title', 'person.name', 'role.name'],
  links: ['from.key', 'kind', 'to.key'],
  maps: ['name', 'kind', 'isTemplate', 'elements'],
  persons: ['name', 'email', 'department', 'jobTitle', 'isExternal'],
}

const SAMPLED = Object.keys(DEFAULT_COLUMNS)

const num = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

/** A path of a row: `status.name`, `fields.budget`. */
export function pathOf(row: unknown, path: string): unknown {
  let value: unknown = row
  for (const part of path.split('.')) {
    if (value === null || typeof value !== 'object') return undefined
    value = (value as Record<string, unknown>)[part]
  }
  return value
}

/** Every string of a value cut to `max` characters (with an ellipsis). */
function cutTexts(value: unknown, max: number): unknown {
  if (typeof value === 'string') return value.length > max ? `${value.slice(0, max)}…` : value
  if (Array.isArray(value)) return value.map((v) => cutTexts(v, max))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cutTexts(v, max)]))
  }
  return value
}

/** One value as a sample line shows it: text as it is, objects as JSON, nothing as ''. */
function cell(value: unknown, max: number): string {
  if (value === null || value === undefined) return ''
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  const flat = text.replace(/\s+/g, ' ')
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

const alive = <T>(rows: T[]) => rows.filter((r) => (r as { deleted?: boolean }).deleted !== true)

/** The field keys whose sections are above `maxClearance` (the server's `Ai:MaxClearance`): their values never go out. */
async function confidentialKeys(db: PgpmDb, maxClearance: number): Promise<Set<string>> {
  const [sections, fields] = await Promise.all([
    db.synced('sections').toArray() as unknown as Promise<SectionRow[]>,
    db.synced('field_definitions').toArray() as unknown as Promise<FieldDefinitionRow[]>,
  ])
  const above = new Set(
    alive(sections)
      .filter((s) => (s.level ?? 1) > maxClearance)
      .map((s) => s.id),
  )
  return new Set(
    alive(fields)
      .filter((f) => above.has(f.sectionId))
      .map((f) => f.key),
  )
}

/** `sample_data` (§9.3): rows of a dataset as the code gets them, compact, without what may not leave the device. */
export async function sampleData(
  args: Record<string, unknown>,
  deps: ToolDeps,
  datasets: AppDatasets,
): Promise<{ text: string; rows: number }> {
  const name = String(args.dataset ?? '')
  if (!SAMPLED.includes(name)) {
    throw new Error(`No dataset "${name}": ${SAMPLED.join(', ')}.`)
  }
  const limit = Math.min(MAX_ROWS, Math.max(1, Math.round(num(args.limit, DEFAULT_ROWS))))
  const maxText = Math.max(20, Math.round(num(args.maxTextChars, DEFAULT_TEXT)))
  const maxClearance = num(args.maxClearance, 1)
  const where =
    args.where && typeof args.where === 'object' && !Array.isArray(args.where)
      ? (args.where as Record<string, unknown>)
      : {}
  const columns =
    Array.isArray(args.columns) && args.columns.length
      ? args.columns.map((c) => String(c)).slice(0, 20)
      : DEFAULT_COLUMNS[name]!
  const hidden = await confidentialKeys(deps.db(), maxClearance)
  let rows = JSON.parse(await datasets.text(name as DatasetName)) as Record<string, unknown>[]
  if (name === 'reports') rows = rows.filter((r) => num(r.level, 1) <= maxClearance)
  rows = rows.filter((row) =>
    Object.entries(where).every(([path, wanted]) => {
      const value = pathOf(row, path)
      return value === wanted || (value !== null && value !== undefined && String(value) === String(wanted))
    }),
  )
  const total = rows.length
  const shown = rows.slice(0, limit).map((row) => {
    if (row.fields && typeof row.fields === 'object') {
      const fields = Object.fromEntries(Object.entries(row.fields as object).filter(([key]) => !hidden.has(key)))
      row = { ...row, fields }
    }
    return cutTexts(row, maxText)
  })
  const lines = [
    `${name}: ${shown.length} of ${total} row${total === 1 ? '' : 's'}${hidden.size ? ' (confidential fields left out)' : ''}`,
    columns.join(' | '),
    ...shown.map((row) => columns.map((c) => cell(pathOf(row, c), maxText)).join(' | ')),
  ]
  return { text: lines.join('\n'), rows: shown.length }
}

/**
 * The datasets as the AI's runs get them (§9.10): the fields of sections above the server's `Ai:MaxClearance` left out of
 * the items, and the reports above it left out – so neither a sample nor the screen of a run the model reads can hold
 * them. The user's own runs have everything.
 */
export function capTexts(
  texts: Partial<Record<DatasetName, string>>,
  hidden: ReadonlySet<string>,
  maxClearance: number,
): Partial<Record<DatasetName, string>> {
  const out = { ...texts }
  if (out.items && hidden.size) {
    const rows = JSON.parse(out.items) as Record<string, unknown>[]
    out.items = JSON.stringify(
      rows.map((row) =>
        row.fields && typeof row.fields === 'object'
          ? {
              ...row,
              fields: Object.fromEntries(Object.entries(row.fields as object).filter(([key]) => !hidden.has(key))),
            }
          : row,
      ),
    )
  }
  if (out.reports) {
    const rows = JSON.parse(out.reports) as Record<string, unknown>[]
    out.reports = JSON.stringify(rows.filter((r) => num(r.level, 1) <= maxClearance))
  }
  return out
}

async function appRow(db: PgpmDb, appId: string): Promise<AppRow | null> {
  const row = (await db.synced('apps').get(appId)) as unknown as AppRow | undefined
  return row && !row.deleted ? row : null
}

/** `check` and `run_app` (§9.4 layers 3–6): the app as this device has it, run and described for the model. */
export async function checkApp(
  appId: string,
  args: Record<string, unknown>,
  deps: ToolDeps,
  datasets: AppDatasets,
): Promise<Record<string, unknown>> {
  const db = deps.db()
  const wanted = num(args.version, 0)
  let row = await appRow(db, appId)
  for (let waited = 0; row && wanted && row.version < wanted && waited < VERSION_WAIT_MS; waited += 100) {
    await deps.sleep(100)
    row = await appRow(db, appId)
  }
  if (!row) throw new Error("The app isn't on this device (deleted, or no access).")
  const notes: string[] = []
  if (wanted && row.version < wanted) {
    notes.push(`This device has v${row.version} of the app, not v${wanted} yet: this is the run of v${row.version}.`)
  }
  const fields = alive((await db.synced('field_definitions').toArray()) as unknown as FieldDefinitionRow[])
  const probe = Array.isArray(args.probe) ? (args.probe as ProbeStep[]) : undefined
  // The server's cap (§9.10); without one (an older server) nothing is left out.
  const maxClearance = typeof args.maxClearance === 'number' ? args.maxClearance : null
  const hidden = maxClearance === null ? new Set<string>() : await confidentialKeys(db, maxClearance)
  if (hidden.size) {
    notes.push(
      'The fields of confidential sections are left out of this run, so you never see their values; the user’s own runs have them.',
    )
  }
  const result: AgentRunResult = await deps.run(
    {
      code: row.code,
      mode: row.mode === 'live' ? 'live' : 'run',
      datasets: row.datasets.filter((d): d is DatasetName => (DATASETS as readonly string[]).includes(d)),
      // A live app's questions to the AI get the checks' stub answer, free (docs/30 §8.5): its AI flag as it is.
      flags: { write: row.write, saveNew: row.saveNew, delete: row.delete, ai: row.mode === 'live' && row.ai },
      timeLimit: typeof row.settings?.timeLimit === 'number' ? row.settings.timeLimit : undefined,
      probe,
    },
    {
      data: async (names) => {
        const texts = await datasets.textsOf(names)
        return maxClearance === null ? texts : capTexts(texts, hidden, maxClearance)
      },
      fieldKeys: fields.map((f) => f.key),
      online: deps.online(),
      // The app's storage as this device has it, copied: what the runs write is listed, never saved (docs/29 §5).
      storage: deps.storage
        ? () =>
            deps.storage!({
              id: row.id,
              datasets: row.datasets as DatasetName[],
              flags: { write: row.write, saveNew: row.saveNew, delete: row.delete, ai: row.ai },
            }).catch(() => null)
        : undefined,
    },
  )
  let types: TypeProblem[] = []
  try {
    types = await deps.typeCheck(row.code, row.mode === 'live' ? 'live' : 'run')
  } catch {
    notes.push('The type check could not run on this device.')
  }
  const image = args.screenshot === true ? await deps.captureScreen(appId).catch(() => null) : null
  return {
    version: row.version,
    status: result.status,
    ms: result.ms,
    error: result.error,
    typeErrors: types.slice(0, 20).map((t) => ({ line: t.line, column: t.column, message: t.message })),
    screenText: result.screenText,
    warnings: [...notes, ...result.warnings],
    proposals: await checkedLines(db, result.proposals),
    ...(result.stored?.length || result.steps.some((s) => s.stored?.length)
      ? {
          stored: result.stored ?? [],
          storageNote: 'Writes to storage in these runs go to a copy and are thrown away.',
        }
      : {}),
    steps: await Promise.all(
      result.steps.map(async ({ proposed, ...s }) => ({
        ...s,
        proposals: await checkedLines(db, proposed),
        error: s.error ? `${s.error.message}${s.error.line ? ` (line ${s.error.line})` : ''}` : null,
      })),
    ),
    output: result.output.map((l) => `${l.level}: ${l.text}${l.line ? ` (line ${l.line})` : ''}`),
    elements: result.elements,
    ...liveFields(result),
    ...(image ? { image } : {}),
  }
}

/** What a live app's check adds (docs/30 §8.5): the server formats it after the screen (AppHarness FormatRun). */
function liveFields(result: AgentRunResult): Record<string, unknown> {
  const live = result as AgentRunResult & Partial<LiveCheck>
  if (live.mode !== 'live') return {}
  return {
    mode: 'live',
    engine: live.engine,
    timeline: live.timeline,
    timers: live.timers,
    openCalls: live.openCalls,
    slowSteps: live.slowSteps,
    memoryMiB: live.memoryMiB,
  }
}

/**
 * What a run would propose, one line each, checked as *Apply* checks it on this device (proposals.ts): a proposal PGPM
 * would refuse says so and why – a choice that isn't an option, a field one can't edit –, so the AI fixes it before the
 * user ever presses the button.
 */
async function checkedLines(db: PgpmDb, proposals: readonly Proposal[]): Promise<string[]> {
  if (!proposals.length) return []
  let prepared: Awaited<ReturnType<typeof prepareProposals>> = []
  try {
    prepared = await prepareProposals(db, proposals)
  } catch {
    return proposals.map(proposalLine)
  }
  const refusal = new Map(prepared.map((p) => [p.index, p.refusal]))
  return proposals.map((p, i) => {
    const why = refusal.get(i)
    return why ? `${proposalLine(p)} — WOULD BE REFUSED: ${why}` : proposalLine(p)
  })
}

/** The answers to one `client_call`, in its order: one datasets cache for all of them. */
export async function answerCalls(
  appId: string,
  calls: readonly ClientCall[],
  deps: ToolDeps,
): Promise<ClientAnswer[]> {
  const datasets = new AppDatasets(deps.db(), deps.user)
  const answers: ClientAnswer[] = []
  for (const call of calls) {
    try {
      const args = call.arguments ?? {}
      if (call.name === 'sample_data') {
        answers.push({ id: call.id, ok: true, result: await sampleData(args, deps, datasets) })
      } else if (call.name === 'check' || call.name === 'run_app') {
        answers.push({ id: call.id, ok: true, result: await checkApp(appId, args, deps, datasets) })
      } else {
        answers.push({ id: call.id, ok: false, error: `This device has no tool called ${call.name}.` })
      }
    } catch (e) {
      answers.push({ id: call.id, ok: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return answers
}

/** The tools' default dependencies: the device's database, the session's user, the sandbox, Monaco's type check. */
export async function defaultToolDeps(): Promise<ToolDeps> {
  const [{ localDb }, { useSession }, { typeCheck }] = await Promise.all([
    import('@/local/db'),
    import('@/stores/session'),
    import('@/apps/code/typecheck'),
  ])
  const session = useSession()
  const { deviceAppStorage } = await import('@/apps/deviceStores')
  const storage = deviceAppStorage(localDb, session)
  return {
    storage: (app) => storage.snapshot(app),
    db: localDb,
    user: () => datasetUserOf(session.user),
    run: runForAgent,
    typeCheck,
    captureScreen,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    online: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
  }
}
