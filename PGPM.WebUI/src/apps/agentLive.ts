import type { Point } from './elements/drawing'
import { flattenScreen, type Declaration } from './elements/registry'
import { VirtualClock } from './live'
import { AppRunner, type RunnerEnv } from './runner'
import { codeFrame, type AppDefinition } from './runs'
import type { AgentEnv, AgentRunRequest, AgentRunResult, ProbeStep, StepResult } from './agent'
import { agentStorage, proposalLine, storedLines, trimOutput } from './agent'
import { clampLimit } from './sandbox/run'
import type { WaitMode } from './sandbox/wasi'
import { screenText } from './snapshot'
import { MemoryScreenCache, MemoryValuesStore } from './stores'

/**
 * The AI's check of a live app (docs/30-live-apps.md §8.5): the app's session as the user's screen runs it – the same
 * runner and live controller – on a **virtual clock**, so `{ wait: 60000 }` fires a minute of timers in milliseconds and
 * in order. Questions to the AI get a stub answer, confirmations the probe's answer (true unless it said otherwise), and
 * nothing is applied, downloaded or sent. What it shows is described as for a run app, with a timeline of its steps.
 */

/** What a live app's check adds to a run's (§8.5). */
export interface LiveCheck {
  mode: 'live'
  engine: WaitMode | 'node' | null
  /** At most 10 steps: when, what started them, the screen lines they changed, an error. */
  timeline: { at: number; event: string; changes: string[]; note?: string }[]
  timers: ({ every: number } | { after: number })[]
  openCalls: number
  slowSteps: { at: number; ms: number; event: string }[]
  memoryMiB: number
}

/** How a live check opens its session: the browser's worker, or the evals' in this thread. */
export type LiveSessionOpener = NonNullable<RunnerEnv['session']>

const TIMELINE = 10
const SLOW_MS = 1000

export async function runLiveForAgent(
  request: AgentRunRequest,
  env: AgentEnv & { session?: LiveSessionOpener; sessionMode?: () => WaitMode },
): Promise<AgentRunResult & LiveCheck> {
  const start = env.at ?? new Date()
  const clock = new VirtualClock(start)
  let confirmNext = true
  const app: AppDefinition = {
    id: 'agent',
    code: request.code,
    datasets: request.datasets,
    flags: { write: false, saveNew: false, delete: false, ai: false, ...request.flags },
    timeLimit: clampLimit(request.timeLimit ?? 10),
    mode: 'live',
    background: false,
  }
  // The app's storage, a copy: what the session writes is listed, never saved (docs/29 §5).
  const store = await agentStorage(env, app.id)
  // The checks' questions get the stub answer (the app's AI flag as it is, so the code's own checks of it run).
  const runner = new AppRunner(app, {
    storage: store,
    data: (names) => env.data(names),
    screens: new MemoryScreenCache(),
    values: new MemoryValuesStore(),
    locale: env.locale ? () => env.locale! : undefined,
    online: () => env.online ?? false,
    clock,
    keepTimeline: true,
    stubAi: true,
    session: env.session,
    sessionMode: env.sessionMode,
    confirm: async () => {
      const answer = confirmNext
      confirmNext = true
      return answer
    },
  })
  const failureNow = () => runner.failure.value
  const notices: string[] = []
  runner.env.notify = (_id, text) => notices.push(text)
  await runner.open()
  const live = runner.live.value!
  await live.settled()

  const framed = (error: { message: string; line: number | null; column: number | null } | null) =>
    error ? { ...error, frame: codeFrame(request.code, error.line, error.column) } : null
  const lines = (screen: readonly Declaration[]) => screenText(screen, {}).text.split('\n').slice(1)

  const firstScreen = runner.screen.value
  const firstFailure = runner.failure.value
  const firstStored = storedLines(store, 0)
  const snapshot = screenText(firstScreen, { fieldKeys: env.fieldKeys })
  const steps: StepResult[] = []

  for (const step of request.probe ?? []) {
    if (live.status.value.state === 'ended') break
    const before = lines(runner.screen.value)
    runner.proposals.value = []
    runner.files.value = []
    runner.failure.value = null
    const writtenBefore = store.written.length
    let label: string
    if ('wait' in step) {
      label = `wait ${Math.round(step.wait / 100) / 10} s`
      await clock.advance(Math.max(0, Math.min(step.wait, 3_600_000)), () => live.settled())
    } else if ('set' in step) {
      label = `set ${Object.entries(step.set)
        .map(([n, v]) => `${n} = ${JSON.stringify(v)}`)
        .join(', ')}`
      for (const [name, value] of Object.entries(step.set)) await runner.change(name, value, true)
    } else if ('data' in step) {
      label = 'data changed'
      await live.sendData()
    } else if ('hide' in step) {
      label = 'hidden'
      runner.setVisible(false)
    } else if ('show' in step) {
      label = 'shown'
      runner.setVisible(true)
    } else if ('confirm' in step) {
      confirmNext = step.confirm === true
      steps.push(quiet(`the next confirmation answers ${confirmNext ? 'yes' : 'no'}`))
      continue
    } else if ('row' in step && !('press' in step)) {
      const table = flattenScreen(runner.screen.value).find(
        (d) => d.kind === 'table' && (d.name === step.row.table || d.title === step.row.table),
      )
      const rows = Array.isArray(table?.rows) ? table.rows : []
      const row = rows[step.row.index]
      if (!table || typeof table.onRow !== 'string' || row === undefined) {
        steps.push(
          problem(`row ${step.row.index} of ${step.row.table}`, 'No such table row, or the table has no onRow.'),
        )
        continue
      }
      label = `row ${step.row.index} of ${step.row.table}`
      await runner.press(table.onRow, { row })
    } else {
      label = `press ${step.press}${step.row !== undefined ? ' (a row)' : ''}`
      await runner.press(step.press, {
        row: step.row,
        selection: step.selection,
        point: (step.point
          ? 'canvas' in step.point
            ? { region: null, ...step.point }
            : step.point
          : null) as Point | null,
      })
    }
    await live.settled()
    const after = lines(runner.screen.value)
    const changes = after.filter((line) => !before.includes(line)).slice(0, 10)
    const proposals = runner.proposals.value.map(proposalLine)
    const stored = storedLines(store, writtenBefore)
    // Read anew: the step's events may have set it since it was cleared above.
    const failure = failureNow()
    steps.push({
      step: label,
      status: failure ? (failure.status === 'timeout' ? 'timeout' : 'error') : 'ok',
      error: framed(failure),
      changes,
      proposals,
      proposed: runner.proposals.value,
      files: runner.files.value.map((f) => f.name),
      ...(stored.length ? { stored } : {}),
      nothing: !changes.length && !proposals.length && !runner.files.value.length && !stored.length,
    })
  }

  // The timeline: the steps that drew, what each changed, from the screen before.
  const timeline: LiveCheck['timeline'] = []
  let shown: readonly Declaration[] = []
  let quietTimers = 0
  let quietestRun = 0
  for (const entry of live.timeline) {
    let changes: string[] = []
    if (entry.screen) {
      const was = lines(shown)
      changes = lines(entry.screen).filter((line) => !was.includes(line))
      // What the screen's text sums up (a markdown's lines, a chart's points) may change under the same line: say so.
      if (!changes.length) changes = contentChanges(shown, entry.screen)
      shown = entry.screen
    }
    if (entry.event === 'timer') {
      quietTimers = changes.length ? 0 : quietTimers + 1
      quietestRun = Math.max(quietestRun, quietTimers)
    }
    if (timeline.length < TIMELINE && (changes.length || entry.error || entry.event !== 'timer')) {
      timeline.push({
        at: entry.at,
        event: entry.event,
        changes: changes.slice(0, 10),
        ...(entry.error ? { note: entry.error } : {}),
      })
    }
  }
  const status = live.status.value
  const warnings = [...snapshot.warnings]
  if (quietestRun >= 3) warnings.push('the screen didn’t change in 3 timer steps in a row: does the app tick?')
  if (status.pressing.size)
    warnings.push(`a press handler was still waiting at the end (${[...status.pressing].join(', ')})`)
  if (runner.output.value.some((line) => /less than the 1000 ms a timer waits/.test(line.text))) {
    warnings.push('an interval was raised to 1,000 ms')
  }
  if (status.state === 'ended' && status.ended) warnings.push(`the session ended: ${status.ended}`)
  if (notices.length) warnings.push(`notices: ${notices.slice(0, 3).join(' | ')}`)

  const firstError = firstFailure ?? (status.state === 'ended' ? runner.failure.value : null)
  const result: AgentRunResult & LiveCheck = {
    status: firstError
      ? firstError.status === 'timeout'
        ? 'timeout'
        : firstError.status === 'unavailable'
          ? 'unavailable'
          : 'error'
      : 'ok',
    ms: live.timeline[0]?.ms ?? null,
    error: framed(firstError),
    output: trimOutput(runner.output.value),
    screenText: screenText(runner.screen.value, { fieldKeys: env.fieldKeys }).text,
    warnings,
    proposals: [],
    steps,
    elements: Object.fromEntries(
      Object.entries(
        flattenScreen(runner.screen.value).reduce<Record<string, number>>((counts, d) => {
          counts[d.kind] = (counts[d.kind] ?? 0) + 1
          return counts
        }, {}),
      ),
    ),
    screen: runner.screen.value,
    ...(firstStored.length ? { stored: firstStored } : {}),
    writes: store.written,
    mode: 'live',
    engine: status.engine,
    timeline,
    timers: live.timerList().map((t) => (t.repeat ? { every: t.ms } : { after: t.ms })),
    openCalls: status.waiting ? 1 : 0,
    slowSteps: live.timeline
      .filter((t) => t.ms > SLOW_MS)
      .slice(0, 5)
      .map((t) => ({ at: t.at, ms: t.ms, event: t.event })),
    memoryMiB: Math.round((status.memoryBytes / 1048576) * 10) / 10,
  }
  runner.dispose()
  return result
}

/** The elements whose content changed while the screen's text of them stayed the same, as one line each. */
function contentChanges(before: readonly Declaration[], after: readonly Declaration[]): string[] {
  const was = flattenScreen(before)
  const now = flattenScreen(after)
  const out: string[] = []
  now.forEach((d, i) => {
    const old = was[i]
    if (old && old.kind === d.kind && JSON.stringify({ ...old, line: 0 }) !== JSON.stringify({ ...d, line: 0 })) {
      const said = typeof d.text === 'string' ? `: ${d.text.slice(-60)}` : ''
      out.push(`${d.kind} ${i + 1} changed${said}`)
    }
  })
  return out.slice(0, 10)
}

const quiet = (step: string): StepResult => ({
  step,
  status: 'ok',
  error: null,
  changes: [],
  proposals: [],
  proposed: [],
  files: [],
  nothing: true,
})

const problem = (step: string, message: string): StepResult => ({
  ...quiet(step),
  status: 'error',
  error: { message, line: null, column: null, frame: '' },
})

export type { ProbeStep }
