import { elementEntry, type Declaration } from './elements/registry'
import { formatRules, timeOf } from './format'
import { checkScreen, collectInputs, keptValues, type Problem } from './screen'
import type { StoredWrite } from './sandbox/app'
import type { Point } from './elements/drawing'
import type {
  AppMode,
  AppOutcome,
  AppPermissions,
  AppRunInput,
  DatasetName,
  OfferedFile,
  OutputLine,
  Proposal,
  RunError,
  Trigger,
} from './sandbox/app'
import { ALWAYS, SERVER_DATASETS } from './sandbox/app'
import type { SandboxResult } from './sandbox/run'

/**
 * One run, from the inputs to what the screen shows after it (docs/25-apps.md §5.2; PLM's `scriptInput` and
 * `runFromOutcome`): shared by the runner behind the screen (runner.ts) and the AI's runs of an app (agent.ts), so that the
 * AI sees exactly what the user would.
 */

/** An app as a run needs it. */
export interface AppDefinition {
  id: string
  code: string
  datasets: readonly DatasetName[]
  flags: AppPermissions
  /** Seconds, 3–60 (run.ts clampLimit): per run, or per step of a live app. */
  timeLimit: number
  /** `live`: a session while the app is shown (docs/30-live-apps.md §4); a run per event otherwise. */
  mode?: AppMode
  /** A live app's timers go on while it isn't shown (docs/30 §6.10). */
  background?: boolean
}

/** Why a run runs, and what was pressed. */
export interface RunRequest {
  trigger: Trigger
  button?: string
  changed?: string | null
  /** A canvas click, or a chart's ({ chart, series, label, value, id }). */
  point?: Point | Record<string, unknown> | null
  row?: unknown
  selection?: unknown[]
}

export interface Locale {
  timeZone: string
  language: string
  currency?: string
}

/** The datasets a run reads: the app's, and the ones every app gets. */
export const datasetsOf = (app: Pick<AppDefinition, 'datasets'>): DatasetName[] => [
  ...new Set([...app.datasets, ...ALWAYS]),
]

/** What one run is handed (app.ts stdin), from the app, the screen's state and the data. */
export function runInput(
  app: AppDefinition,
  request: RunRequest,
  state: {
    screen: readonly Declaration[]
    values: Record<string, unknown>
    kept: Record<string, unknown>
    files?: ReadonlyMap<string, unknown>
    context?: { type: string; id: string } | null
  },
  data: Partial<Record<DatasetName, string>>,
  { locale, online, at = new Date() }: { locale: Locale; online: boolean; at?: Date },
): { input: AppRunInput; missing: string[] } {
  const { inputs, missing } = collectInputs(state.screen, state.values, state.kept, state.files)
  const time = timeOf(locale.timeZone, at)
  return {
    input: {
      code: app.code,
      trigger: request.trigger,
      button: request.button ?? 'run',
      changed: request.changed ?? null,
      point: request.point ?? null,
      row: request.row,
      selection: request.selection ?? [],
      context: state.context ?? null,
      inputs,
      online,
      permissions: app.flags,
      data,
      unavailable: datasetsOf(app).filter((name) => SERVER_DATASETS.includes(name) && data[name] === undefined),
      today: time.today,
      now: time.now,
      timeZone: locale.timeZone,
      language: locale.language,
      format: formatRules(locale.language, locale.currency),
    },
    missing,
  }
}

/** When a run came to nothing at all. */
export const NOTHING_NOTE =
  'The run finished without a screen: pgpm.ui() was never called, and nothing was printed or proposed.'

export const timeoutNote = (limit: number) =>
  `Stopped after ${limit} s, this app’s time limit. An endless loop, or does it need longer?`

/** What a run comes to, as the screen shows it. */
export interface RunResult {
  /** `null`: nothing to keep (stopped, or the engine could not run): the screen stays as it was. */
  status: 'ok' | 'error' | 'timeout' | null
  ms: number | null
  screen: Declaration[]
  output: OutputLine[]
  error: RunError | null
  proposals: Proposal[]
  files: OfferedFile[]
  /** The values pgpm.keep() carried, by name: a good run's, otherwise the ones before. */
  kept: Record<string, unknown>
  questions: number
  /** Why nothing was kept: Stop, an engine that could not run. */
  message: string
  /** The elements left out of the screen, with why (the snapshot's warnings). */
  problems: Problem[]
  /** What a good run wrote to the app's storage (docs/29 §4.3); a failed run's writes are dropped. */
  stored: StoredWrite[]
}

const outputLines = (output: readonly OutputLine[]) => output.slice(0, 500)

/** The kept values of a screen's `keep` declarations. */
export const keptOf = (screen: readonly Declaration[]) =>
  Object.fromEntries(keptValues(screen).map((d) => [d.name as string, d.value ?? null]))

/**
 * A sandbox result as the screen takes it (PLM's runFromOutcome): the screen the run declared, checked; a run that failed
 * keeps the one before, its inputs still there. An element left out is the run's error. A run that
 * failed offers no proposals and no files, and carries no kept values: the last good run's stay.
 */
export function interpret(
  ran: SandboxResult,
  { previous, kept, limit }: { previous: readonly Declaration[]; kept: Record<string, unknown>; limit: number },
): RunResult {
  const nothing = (message: string): RunResult => ({
    status: null,
    ms: null,
    screen: [...previous],
    output: [],
    error: null,
    proposals: [],
    files: [],
    kept,
    questions: 0,
    message,
    problems: [],
    stored: [],
  })
  if (ran.status === 'stopped') return nothing('Stopped. Nothing was kept.')
  if (ran.status === 'unavailable') return nothing(ran.message || 'The app engine could not be started.')
  if (ran.status === 'timeout') {
    const note = timeoutNote(limit)
    return {
      status: 'timeout',
      ms: ran.ms,
      screen: [...previous],
      output: [{ level: 'note', text: note }],
      error: { message: note, line: null, column: null },
      proposals: [],
      files: [],
      kept,
      questions: 0,
      message: note,
      problems: [],
      stored: [],
    }
  }
  if (ran.status !== 'done') return nothing('Stopped. Nothing was kept.')
  const outcome: AppOutcome = ran.outcome
  if (outcome.status === 'unavailable') return nothing(outcome.message || 'The app could not be run.')
  const declared = Array.isArray(outcome.ui) ? checkScreen(outcome.ui) : null
  const found: OutputLine[] = (declared?.problems ?? []).map((p) => ({
    level: 'error',
    text: p.text,
    line: p.line,
    column: null,
  }))
  const remarks: OutputLine[] = (declared?.notes ?? []).map((n) => ({
    level: 'note',
    text: n.text,
    line: n.line,
    column: null,
  }))
  const status = outcome.status === 'ok' && !found.length ? 'ok' : 'error'
  // A failed run keeps the last good screen (docs/25 §5.2; PLM shows what the run declared before it failed): only
  // without one before, the first run of new code say, is the part it declared shown.
  const screen =
    status === 'ok'
      ? (declared?.screen ?? [])
      : previous.length || !declared
        ? [...previous]
        : declared.screen.filter((d) => !elementEntry(d.kind)?.kept)
  const staged = outcome.proposals ?? []
  const proposals = status === 'ok' ? staged : []
  const dropped = staged.length - proposals.length
  const discarded: OutputLine[] = dropped
    ? [{ level: 'note', text: `${dropped} proposal${dropped === 1 ? '' : 's'} discarded because the run failed.` }]
    : []
  const offered = outcome.files ?? []
  const files = status === 'ok' ? offered : []
  const unoffered = offered.length - files.length
  const withheld: OutputLine[] = unoffered
    ? [{ level: 'note', text: `${unoffered} file${unoffered === 1 ? '' : 's'} discarded because the run failed.` }]
    : []
  const printed = outcome.output ?? []
  const empty: OutputLine[] =
    status === 'ok' && !declared && !printed.length && !staged.length && !offered.length
      ? [{ level: 'note', text: NOTHING_NOTE }]
      : []
  const error =
    status === 'error'
      ? (outcome.error ??
        (found[0] ? { message: found[0].text, line: found[0].line ?? null, column: null } : null) ?? {
          message: 'The run failed.',
          line: null,
          column: null,
        })
      : null
  return {
    status,
    ms: ran.ms,
    screen,
    output: outputLines([...printed, ...found, ...remarks, ...discarded, ...withheld, ...empty]),
    error,
    proposals,
    files,
    kept: status === 'ok' ? keptOf(screen) : kept,
    questions: outcome.questions ?? 0,
    message: '',
    problems: declared?.problems ?? [],
    stored: status === 'ok' ? (outcome.stored ?? []) : [],
  }
}

/** Whether a run's Output opens by itself: when it failed, or left nothing but notes (PLM's outputOpens). */
export const outputOpens = (result: Pick<RunResult, 'status' | 'screen' | 'output'>) =>
  result.status !== 'ok' ||
  (!result.screen.length && !!result.output.length && result.output.every((line) => line.level === 'note'))

/** One sentence for a screen reader when a run ends. */
export function runAnnouncement(result: RunResult): string {
  if (result.status === null) return result.message
  if (result.status === 'timeout') return result.error?.message ?? 'Stopped at the time limit.'
  if (result.status === 'error') {
    return `Failed: ${result.error?.message ?? 'the run failed'}${result.error?.line ? ` (line ${result.error.line})` : ''}.`
  }
  const proposed = result.proposals.length
  return `Finished${result.ms === null ? '' : ` in ${result.ms} ms`}${proposed ? `, ${proposed} change${proposed === 1 ? '' : 's'} proposed` : ''}.`
}

/**
 * Lines of code around a line, numbered, the line itself marked and its column under it: what the AI and the failure
 * strip show of an error (docs/25 §9.4).
 */
export function codeFrame(code: string, line: number | null, column: number | null = null, around = 2): string {
  if (!line) return ''
  const lines = code.split('\n')
  const from = Math.max(1, line - around)
  const to = Math.min(lines.length, line + around)
  const width = String(to).length
  const out: string[] = []
  for (let n = from; n <= to; n++) {
    out.push(`${n === line ? '>' : ' '} ${String(n).padStart(width)} | ${lines[n - 1] ?? ''}`)
    if (n === line && column) out.push(`  ${' '.repeat(width)} | ${' '.repeat(Math.max(0, column - 1))}^`)
  }
  return out.join('\n')
}
