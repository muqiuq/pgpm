import { elementEntry, flattenScreen, type Declaration } from './elements/registry'
import { deviceLocale } from './format'
import { codeFrame, datasetsOf, interpret, runInput, type AppDefinition, type Locale, type RunRequest } from './runs'
import type { AppMode, AppPermissions, DatasetName, OutputLine, Proposal, RunError, StoredWrite } from './sandbox/app'
import { clampLimit, runSandbox, type SandboxOptions, type SandboxResult } from './sandbox/run'
import type { AppRunInput } from './sandbox/app'
import { screenText } from './snapshot'
import { MemoryAppStorage, writeLine } from './storage'

/**
 * The AI's run of an app (docs/25-apps.md §9.3 `run_app`, §9.4 layers 4–6): the code run in the sandbox as an `open` run,
 * exactly as the user's screen would run it, and what it shows described as text with its warnings; then, with `probe`,
 * inputs set and buttons pressed, step by step, **what they would propose captured and never applied**. The chat's
 * client tool calls this in the user's browser; the eval runner (§9.12) the same in Node, with its own sandbox.
 */

/**
 * One step of a probe: set inputs (runs the app as a change would), or press a button, a row, a canvas. A live app's
 * check (docs/30-live-apps.md §8.5) also waits on its virtual clock, changes the data, hides and shows the app, and says
 * what the next confirmation answers.
 */
export type ProbeStep =
  | { set: Record<string, string | number | boolean> }
  | { wait: number }
  | { data: 'changed' }
  | { hide: true }
  | { show: true }
  | { confirm: boolean }
  | { row: { table: string; index: number } }
  | {
      press: string
      row?: unknown
      selection?: unknown[]
      /** A canvas click, or a chart's (its onClick). */
      point?:
        | { canvas: string; x: number; y: number; region?: string }
        | {
            chart: string
            series?: string | null
            label?: string | number | null
            value?: number | null
            id?: string | null
          }
    }

export interface AgentRunRequest {
  code: string
  /** `live`: checked as a session on a virtual clock (agentLive.ts). */
  mode?: AppMode
  datasets: readonly DatasetName[]
  flags?: Partial<AppPermissions>
  timeLimit?: number
  probe?: readonly ProbeStep[]
}

export interface AgentEnv {
  /** A live app's session; without, the browser's worker (sandbox/sessionRun.ts). The evals open theirs in Node. */
  session?: import('./runner').RunnerEnv['session']
  /** How a live app's session waits here; without, as the browser can. */
  sessionMode?: () => import('./sandbox/wasi').WaitMode
  /** The datasets' JSON texts (local/appData.ts AppDatasets.textsOf). */
  data: (names: readonly DatasetName[]) => Promise<Partial<Record<DatasetName, string>>>
  /** The sandbox; without, the browser's (run.ts). The eval runner passes a Node one. */
  sandbox?: (request: { input: AppRunInput }, options: SandboxOptions) => Promise<SandboxResult>
  locale?: Locale
  /** This instance's field keys, for the warnings. */
  fieldKeys?: readonly string[]
  online?: boolean
  /** The run's clock (pgpm.today, pgpm.now); the eval pins it. */
  at?: Date
  /** The app's storage as the device has it (a snapshot's text): the runs get a copy, never saved (docs/29 §5). */
  storage?: () => Promise<string | null>
}

export interface StepResult {
  step: string
  status: 'ok' | 'error' | 'timeout' | 'unavailable'
  error: (RunError & { frame: string }) | null
  /** The lines of the screen that changed. */
  changes: string[]
  /** What the step would propose, one line each: never applied. */
  proposals: string[]
  /** The same proposals as data, for the device's check of them (clientTools). */
  proposed: Proposal[]
  /** Files the step would offer. */
  files: string[]
  /** What the step would write to the app's storage, one line each: on a copy, thrown away (docs/29 §5). */
  stored?: string[]
  nothing: boolean
}

export interface AgentRunResult {
  status: 'ok' | 'error' | 'timeout' | 'unavailable'
  ms: number | null
  error: (RunError & { frame: string }) | null
  output: OutputLine[]
  screenText: string
  warnings: string[]
  proposals: Proposal[]
  steps: StepResult[]
  /** How many elements of each kind, and the size of tables and charts. */
  elements: Record<string, number>
  /** The screen after the last step, as declared: for the eval's graders (§9.12), never sent to the model. */
  screen: Declaration[]
  /** What the opening run would write to the app's storage, one line each (docs/29 §5). */
  stored?: string[]
  /** Every write of the check, for the evals' graders: never sent to the model. */
  writes?: StoredWrite[]
}

/** The storage the AI's runs use: a copy of the device's, or an empty one. */
export async function agentStorage(env: Pick<AgentEnv, 'storage'>, appId: string): Promise<MemoryAppStorage> {
  const text = await env.storage?.().catch(() => null)
  return text ? MemoryAppStorage.fromSnapshot(text, appId) : new MemoryAppStorage()
}

const STORED_LINES = 20
/** The writes since `from`, one line each, at most 20. */
export const storedLines = (store: MemoryAppStorage, from: number): string[] => {
  const lines = store.written.slice(from).map(writeLine)
  return lines.length > STORED_LINES
    ? [...lines.slice(0, STORED_LINES), `… ${lines.length - STORED_LINES} more`]
    : lines
}

const MAX_OUTPUT = 50

/** The output, deduplicated, head and tail kept (§9.4 layer 4). */
export function trimOutput(output: readonly OutputLine[]): OutputLine[] {
  const seen = new Map<string, number>()
  const kept: OutputLine[] = []
  for (const line of output) {
    const key = `${line.level}:${line.text}`
    const count = seen.get(key) ?? 0
    seen.set(key, count + 1)
    if (!count) kept.push(line)
  }
  const said = kept.map((line) => {
    const n = seen.get(`${line.level}:${line.text}`) ?? 1
    return n > 1 ? { ...line, text: `${line.text} (×${n})` } : line
  })
  if (said.length <= MAX_OUTPUT) return said
  const head = said.slice(0, MAX_OUTPUT / 2)
  const tail = said.slice(-MAX_OUTPUT / 2 + 1)
  return [...head, { level: 'note', text: `… ${said.length - head.length - tail.length} lines left out …` }, ...tail]
}

/** A proposal as one line: what it would change. */
export function proposalLine(p: Proposal): string {
  const fields = (record: Record<string, unknown>) =>
    Object.entries(record)
      .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
      .join(', ')
  switch (p.kind) {
    case 'create':
      return `would create a ${p.type} (${p.temp_id}) { ${fields(p.fields)} }`
    case 'update':
      return `would update ${p.id}: { ${fields(p.patch)} }`
    case 'delete':
      return `would delete ${p.id} (to the Trash)`
    case 'link':
      return `would link ${p.a} → ${p.relation ?? 'related'} → ${p.b}`
    case 'unlink':
      return `would unlink ${p.a} and ${p.b}${p.relation ? ` (${p.relation})` : ''}`
  }
}

function countElements(screen: readonly Declaration[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const d of flattenScreen(screen)) {
    counts[d.kind] = (counts[d.kind] ?? 0) + 1
    if (d.kind === 'table' && Array.isArray(d.rows)) counts['table rows'] = (counts['table rows'] ?? 0) + d.rows.length
    if (Array.isArray(d.data)) counts['chart points'] = (counts['chart points'] ?? 0) + d.data.length
  }
  return counts
}

const statusOf = (ran: SandboxResult, status: 'ok' | 'error' | 'timeout' | null) =>
  ran.status === 'unavailable' || status === null ? 'unavailable' : status

/** Runs an app for the AI, and probes it. Never applies, downloads or asks anything. */
export async function runForAgent(request: AgentRunRequest, env: AgentEnv): Promise<AgentRunResult> {
  if (request.mode === 'live') {
    const { runLiveForAgent } = await import('./agentLive')
    return runLiveForAgent(request, env)
  }
  const app: AppDefinition = {
    id: 'agent',
    code: request.code,
    datasets: request.datasets,
    // The AI's runs never reach the AI (P36): only a person's press does.
    flags: { write: false, saveNew: false, delete: false, ai: false, ...request.flags },
    timeLimit: clampLimit(request.timeLimit ?? 10),
  }
  app.flags.ai = false
  const sandbox = env.sandbox ?? runSandbox
  const locale = env.locale ?? deviceLocale()
  const data = await env.data(datasetsOf(app))
  const store = await agentStorage(env, app.id)
  const state = {
    screen: [] as Declaration[],
    values: {} as Record<string, unknown>,
    kept: {} as Record<string, unknown>,
  }

  const once = async (run: RunRequest) => {
    const { input, missing } = runInput(app, run, state, data, { locale, online: env.online ?? false, at: env.at })
    if (run.trigger === 'press' && missing.length) {
      return { missing, ran: null, result: null, stored: [] as string[] }
    }
    input.storage = await store.snapshot(app)
    const ran = await sandbox({ input }, { seconds: app.timeLimit })
    const result = interpret(ran, { previous: state.screen, kept: state.kept, limit: app.timeLimit })
    const from = store.written.length
    let refused: string[] = []
    if (result.status === 'ok' && result.stored.length) {
      const applied = await store.apply(app, result.stored, { press: run.trigger === 'press' })
      refused = applied.refused.map((r) => `not saved: ${r.scope} ${r.collection} “${r.key}” – ${r.reason}`)
    }
    return { missing, ran, result, inputs: input.inputs, stored: [...storedLines(store, from), ...refused] }
  }

  const framed = (error: RunError | null) =>
    error ? { ...error, frame: codeFrame(request.code, error.line, error.column) } : null

  const first = await once({ trigger: 'open' })
  const result = first.result!
  if (result.status === 'ok' || result.status === 'error') {
    state.screen = result.screen
    state.kept = result.kept
  }
  const snapshot = screenText(state.screen, {
    ms: result.ms,
    inputs: first.inputs,
    fieldKeys: env.fieldKeys,
    problems: result.problems,
  })

  const steps: StepResult[] = []
  let inputsNow = first.inputs
  for (const step of request.probe ?? []) {
    const before = screenText(state.screen, { inputs: inputsNow }).text.split('\n').slice(1)
    let run: RunRequest
    let label: string
    if ('set' in step) {
      Object.assign(state.values, step.set)
      const names = Object.keys(step.set)
      label = `set ${names.map((n) => `${n} = ${JSON.stringify(step.set[n])}`).join(', ')}`
      const input = flattenScreen(state.screen).find((d) => d.name === names[0] && elementEntry(d.kind)?.input)
      if (input?.onChange) run = { trigger: 'press', button: String(input.onChange), changed: names[0] }
      else if (input?.runs === false) {
        steps.push({
          step: label,
          status: 'ok',
          error: null,
          changes: [],
          proposals: [],
          proposed: [],
          files: [],
          nothing: true,
        })
        continue
      } else run = { trigger: 'input', changed: names[0] ?? null }
    } else if (!('press' in step)) {
      if ('row' in step) {
        const table = flattenScreen(state.screen).find(
          (d) => d.kind === 'table' && (d.name === step.row.table || d.title === step.row.table),
        )
        const rows = Array.isArray(table?.rows) ? table.rows : []
        const row = rows[step.row.index]
        if (table && typeof table.onRow === 'string' && row !== undefined) {
          label = `row ${step.row.index} of ${step.row.table}`
          run = { trigger: 'press', button: table.onRow, row }
        } else {
          steps.push({
            step: `row ${step.row.index} of ${step.row.table}`,
            status: 'error',
            error: { message: 'No such table row, or the table has no onRow.', line: null, column: null, frame: '' },
            changes: [],
            proposals: [],
            proposed: [],
            files: [],
            nothing: true,
          })
          continue
        }
      } else {
        // Waiting, data, hiding and confirming are a live app's (§8.5): a run app has no clock to move.
        steps.push({
          step: Object.keys(step)[0] ?? 'step',
          status: 'ok',
          error: null,
          changes: [],
          proposals: [],
          proposed: [],
          files: [],
          nothing: true,
        })
        continue
      }
    } else {
      label = `press ${step.press}${step.row !== undefined ? ' (a row)' : ''}`
      run = {
        trigger: 'press',
        button: step.press,
        row: step.row,
        selection: step.selection,
        point: step.point ? ('canvas' in step.point ? { region: null, ...step.point } : step.point) : null,
      }
    }
    const done = await once(run)
    if (!done.result || !done.ran) {
      steps.push({
        step: label,
        status: 'error',
        error: {
          message: `A required input is empty: ${done.missing.join(', ')}. Nothing ran.`,
          line: null,
          column: null,
          frame: '',
        },
        changes: [],
        proposals: [],
        proposed: [],
        files: [],
        nothing: true,
      })
      continue
    }
    const r = done.result
    if (r.status === 'ok' || r.status === 'error') {
      state.screen = r.screen
      state.kept = r.kept
    }
    inputsNow = done.inputs ?? inputsNow
    const after = screenText(state.screen, { inputs: inputsNow }).text.split('\n').slice(1)
    const changes = after.filter((line) => !before.includes(line)).slice(0, 10)
    const proposals = r.proposals.map(proposalLine)
    steps.push({
      step: label,
      status: statusOf(done.ran, r.status),
      error: framed(r.error),
      changes,
      proposals,
      proposed: r.proposals,
      files: r.files.map((f) => f.name),
      ...(done.stored.length ? { stored: done.stored } : {}),
      nothing: !changes.length && !proposals.length && !r.files.length && !done.stored.length,
    })
  }

  return {
    status: statusOf(first.ran!, result.status),
    ms: result.ms,
    error: framed(
      result.error ?? (result.status === null ? { message: result.message, line: null, column: null } : null),
    ),
    output: trimOutput(result.output),
    screenText: snapshot.text,
    warnings: snapshot.warnings,
    proposals: result.proposals,
    steps,
    elements: countElements(state.screen),
    screen: state.screen,
    ...(first.stored.length ? { stored: first.stored } : {}),
    writes: store.written,
  }
}
