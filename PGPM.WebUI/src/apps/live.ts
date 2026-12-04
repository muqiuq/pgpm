import { shallowRef } from 'vue'
import type { Declaration } from './elements/registry'
import type { Point } from './elements/drawing'
import { deviceLocale } from './format'
import { datasetsOf, keptOf, runInput, type AppDefinition } from './runs'
import { checkScreen, collectInputs, screenInputs } from './screen'
import type { OfferedFile, OutputLine, SessionCall, SessionEvent, SessionStep } from './sandbox/app'
import type { SessionEnd, SessionHandle } from './sandbox/sessionRun'
import type { WaitMode } from './sandbox/wasi'
import type { AppRunner } from './runner'
import { timeOf } from './format'

/**
 * A live app behind its screen (docs/30-live-apps.md §6): the session, and what the page does for it – its timers
 * (§6.7), what it asks the user (§7.2), its notices (§6.10), the data changes (§6.9), the app shown and hidden, and each
 * step onto the runner's screen. The runner (runner.ts) hands a live app's events here; its refs are the screen's either
 * way, so AppScreen draws a live app as it draws a run app.
 */

/** The time a session's timers follow: the real one, or a virtual one the AI's checks move on (docs/30 §8.5). */
export interface LiveClock {
  now(): Date
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export const realClock: LiveClock = {
  now: () => new Date(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/** A clock that moves only when told: timers due on the way fire in order, each once the session took the last. */
export class VirtualClock implements LiveClock {
  private at: number
  private next = 0
  private readonly due = new Map<number, { at: number; fn: () => void }>()

  constructor(start: Date) {
    this.at = start.getTime()
  }

  now = () => new Date(this.at)

  setTimeout = (fn: () => void, ms: number) => {
    this.next += 1
    this.due.set(this.next, { at: this.at + Math.max(0, ms), fn })
    return this.next
  }

  clearTimeout = (handle: unknown) => {
    this.due.delete(handle as number)
  }

  /** Moves on by `ms`, firing what comes due on the way, and waiting for `settled` after each. */
  async advance(ms: number, settled: () => Promise<void>): Promise<void> {
    const end = this.at + ms
    for (;;) {
      let first: [number, { at: number; fn: () => void }] | null = null
      for (const entry of this.due) if (entry[1].at <= end && (!first || entry[1].at < first[1].at)) first = entry
      if (!first) break
      this.due.delete(first[0])
      this.at = Math.max(this.at, first[1].at)
      first[1].fn()
      await settled()
    }
    this.at = end
  }
}

/** What the session's status line shows (docs/30 §6.11). */
export interface LiveStatus {
  state: 'starting' | 'running' | 'ended'
  engine: WaitMode | null
  startedAt: Date | null
  steps: number
  timers: number
  /** A question to the AI waiting for its answer: since when, which model. */
  waiting: { since: number; model: string } | null
  memoryBytes: number
  /** The buttons whose handlers run. */
  pressing: ReadonlySet<string>
  /** Why it ended, in a sentence; null while it runs or after Stop. */
  ended: string | null
}

const initialStatus = (): LiveStatus => ({
  state: 'starting',
  engine: null,
  startedAt: null,
  steps: 0,
  timers: 0,
  waiting: null,
  memoryBytes: 0,
  pressing: new Set(),
  ended: null,
})

/** How long data changes settle before a live app is told (§6.9). */
export const LIVE_DATA_SETTLE_MS = 2000
/** Notices of one app: at most one a minute (§6.10). */
export const NOTICE_EVERY_MS = 60_000
/** How often a changing screen is kept as the device's last (docs/25 §5.2). */
export const KEEP_SCREEN_MS = 10_000
/** The Output keeps the last lines (§6.11). */
export const OUTPUT_RING = 500

/** One step as the AI's checks see it (docs/30 §8.5): when, what started it, what it changed. */
export interface TimelineEntry {
  at: number
  event: string
  screen: Declaration[] | null
  error: string | null
  ms: number
}

export class LiveController {
  readonly status = shallowRef<LiveStatus>(initialStatus())
  /** Each step, for the AI's checks (only kept with `keepTimeline`). */
  readonly timeline: TimelineEntry[] = []

  private handle: SessionHandle | null = null
  private generation = 0
  private presses = 0
  /** Steps' storage writes being saved. */
  private saving = 0
  /** The storage handed in had conflicts: done with once a step read it well. */
  private conflictsHanded = false
  private sent = 0
  private received = 0
  private idleWaiters: (() => void)[] = []
  private visible = true
  private readonly timers = new Map<
    number,
    { ms: number; repeat: boolean; handle: unknown; due: boolean; sent: boolean }
  >()
  private readonly waitingCalls = new Map<number, string>()
  private dataTimer: unknown = null
  private lastNotice = -Infinity
  private lastKept = ''
  private screenKeptAt = 0
  private openedAt = 0

  constructor(
    private readonly runner: AppRunner,
    private readonly clock: LiveClock = realClock,
    private readonly keepTimeline = false,
  ) {}

  private get app(): AppDefinition {
    return this.runner.app.value!
  }

  private get env() {
    return this.runner.env
  }

  private patch(change: Partial<LiveStatus>) {
    this.status.value = { ...this.status.value, ...change }
  }

  private time() {
    const locale = this.env.locale?.() ?? deviceLocale()
    const t = timeOf(locale.timeZone, this.clock.now())
    return { now: t.now, today: t.today, online: this.env.online?.() ?? navigatorOnline() }
  }

  private inputs() {
    const files = new Map([...this.runner.fileInputs.value].map(([name, f]) => [name, f.value]))
    return collectInputs(this.runner.screen.value, this.runner.values.value, this.runner.kept.value, files).inputs
  }

  /** Starts the session (again): the top level runs once, then the app waits for its events. */
  async start(code?: string): Promise<void> {
    this.end()
    const generation = ++this.generation
    const app = this.app
    this.status.value = initialStatus()
    this.timeline.length = 0
    this.presses = 0
    this.sent = 0
    this.received = 0
    const data = await this.env.data(datasetsOf(app), (name) => {
      this.runner.preparing.value = name
    })
    const storage = await this.runner.storageText()
    this.runner.preparing.value = null
    if (generation !== this.generation) return
    const files = new Map([...this.runner.fileInputs.value].map(([name, f]) => [name, f.value]))
    const locale = this.env.locale?.() ?? deviceLocale()
    const { input } = runInput(
      { ...app, code: code ?? app.code },
      { trigger: 'open' },
      {
        screen: this.runner.screen.value,
        values: this.runner.values.value,
        kept: this.runner.kept.value,
        files,
        context: this.env.context ?? null,
      },
      data,
      { locale, online: this.env.online?.() ?? navigatorOnline(), at: this.clock.now() },
    )
    if (storage !== undefined) input.storage = storage
    this.conflictsHanded = storage?.includes('"conflicts":[{') === true
    const ai = app.flags.ai ? (this.env.ai?.() ?? null) : null
    const mode = this.env.sessionMode?.() ?? (await import('./sandbox/spawn')).sessionMode()
    const open = this.env.session ?? (await import('./sandbox/sessionRun')).openSession
    this.openedAt = this.clock.now().getTime()
    const handle = await open(
      { input, ai, stubAi: this.env.stubAi === true },
      { seconds: app.timeLimit, mode },
      {
        started: () => {
          if (generation !== this.generation) return
          this.patch({ state: 'running', startedAt: this.clock.now() })
        },
        step: (step, ms, memory) => {
          if (generation === this.generation) this.onStep(step, ms, memory, code !== undefined)
        },
        waiting: (call, waiting, model) => {
          if (generation === this.generation) this.onWaiting(call, waiting, model)
        },
        file: (file) => {
          if (generation === this.generation) this.onFile(file)
        },
        ended: (end) => {
          if (generation === this.generation) this.onEnded(end)
        },
      },
    )
    if (generation !== this.generation) {
      handle.kill()
      return
    }
    this.handle = handle
    this.patch({ engine: handle.engine })
    if (this.runner.phase.value !== 'ready') this.runner.phase.value = 'ready'
  }

  private send(event: SessionEvent) {
    if (!this.handle || this.status.value.state === 'ended') return false
    this.sent += 1
    this.handle.send({ ...this.time(), ...event })
    return true
  }

  /** A press: a button, a click, a row action, an input's onChange. While its handler runs, the same press waits. */
  press(button: string, extra: { point?: Point | null; row?: unknown; selection?: unknown[] } = {}, changed?: string) {
    if (this.status.value.pressing.has(button)) return
    // Only a press asks the AI: it asks with the access the page has now, not the one the session started with.
    if (this.app.flags.ai) this.handle?.setAccess(this.env.ai?.() ?? null)
    this.presses += 1
    const sent = this.send({
      type: 'press',
      press: this.presses,
      button,
      changed: changed ?? null,
      point: extra.point ?? null,
      row: extra.row,
      selection: extra.selection ?? [],
      inputs: this.inputs(),
    })
    if (sent) this.patch({ pressing: new Set([...this.status.value.pressing, button]) })
  }

  /** An input changed (its value is the runner's already): a press of its onChange, or an `input` event. */
  inputChanged(name: string) {
    const d = screenInputs(this.runner.screen.value).find((one) => one.name === name)
    if (!d) return
    if (typeof d.onChange === 'string') this.press(d.onChange, {}, name)
    else if (d.runs !== false) this.send({ type: 'input', changed: name, inputs: this.inputs() })
  }

  /** The data changed: the app is told 2 s after the last change, while it is shown or runs in the background. */
  dataChanged() {
    if (this.dataTimer !== null) this.clock.clearTimeout(this.dataTimer)
    this.dataTimer = this.clock.setTimeout(() => {
      this.dataTimer = null
      void this.sendData()
    }, LIVE_DATA_SETTLE_MS)
  }

  /** A data change at once (the AI's `{ data: 'changed' }`). */
  async sendData(): Promise<void> {
    const generation = this.generation
    const data = await this.env.data(datasetsOf(this.app), () => {})
    const storage = await this.runner.storageText()
    if (generation !== this.generation) return
    if (storage?.includes('"conflicts":[{')) this.conflictsHanded = true
    this.send({ type: 'data', data, ...(storage !== undefined ? { storage } : {}) })
  }

  setVisible(visible: boolean) {
    if (visible === this.visible) return
    this.visible = visible
    this.send({ type: visible ? 'visible' : 'hidden' })
    if (visible) {
      // Timers that came due while hidden fire once, now; a one-off one is done with it.
      for (const [id, timer] of [...this.timers]) {
        if (!timer.due) continue
        timer.due = false
        if (!timer.repeat) this.timers.delete(id)
        this.fire(id)
      }
    }
  }

  /** Stop: the app's pgpm.on('stop') runs (1 s at most), then the session ends. */
  stop() {
    if (!this.handle || this.status.value.state === 'ended') return
    this.handle.stop()
  }

  /** Ends the session at once, quietly: a new start, the page left. */
  end() {
    this.generation += 1
    this.handle?.kill()
    this.handle = null
    for (const timer of this.timers.values()) this.clock.clearTimeout(timer.handle)
    this.timers.clear()
    this.waitingCalls.clear()
    if (this.dataTimer !== null) this.clock.clearTimeout(this.dataTimer)
    this.dataTimer = null
    this.releaseIdle()
  }

  /** The timers set now: their interval or delay (the AI's checks report them). */
  timerList(): { ms: number; repeat: boolean }[] {
    return [...this.timers.values()].map((t) => ({ ms: t.ms, repeat: t.repeat }))
  }

  /**
   * Resolves once the app is quiet: every event sent has had its step, no press's handler runs, no answer is awaited
   * (the AI's checks wait for this before their next step; at most `ms`).
   */
  async settled(ms = 5000): Promise<void> {
    const until = performance.now() + ms
    while (performance.now() < until && this.status.value.state !== 'ended') {
      await this.idle()
      await new Promise((resolve) => setTimeout(resolve, 0))
      const s = this.status.value
      if (this.sent <= this.received - 1 && s.pressing.size === 0 && s.waiting === null && this.saving === 0) return
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }

  /** Resolves once every event sent has had its step (the AI's checks wait for it before the next). */
  idle(): Promise<void> {
    if (this.sent <= this.received - 1 || this.status.value.state === 'ended') return Promise.resolve()
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  private releaseIdle() {
    const waiters = this.idleWaiters
    this.idleWaiters = []
    for (const w of waiters) w()
  }

  // --- what a step brings ---

  private onStep(step: SessionStep, ms: number, memoryBytes: number, unsaved: boolean) {
    this.received += 1
    const runner = this.runner
    // Timers set and cleared.
    for (const id of step.timers.clear) {
      const timer = this.timers.get(id)
      if (timer) this.clock.clearTimeout(timer.handle)
      this.timers.delete(id)
    }
    for (const t of step.timers.set) this.schedule(t.id, t.ms, t.repeat)
    if (step.event === 'timer') for (const timer of this.timers.values()) timer.sent = false
    // The screen, checked as a run's is.
    const lines: OutputLine[] = []
    if (step.ui !== null) {
      const declared = checkScreen(step.ui)
      runner.screen.value = declared.screen
      for (const p of declared.problems) lines.push({ level: 'error', text: p.text, line: p.line, column: null })
      for (const n of declared.notes) lines.push({ level: 'note', text: n.text, line: n.line, column: null })
    }
    const output = [...step.output, ...lines]
    if (output.length) {
      runner.output.value = [...runner.output.value, ...output].slice(-OUTPUT_RING)
      if (output.some((line) => line.level === 'error')) runner.outputOpen.value = true
    }
    // A failure is the step's: the strip shows it, and the session goes on (unless it was the top level's).
    if (step.error) runner.failure.value = { ...step.error, status: 'error' }
    else if (step.event === 'press' || step.event === 'input') runner.failure.value = null
    // Presses that ended: their proposals replace the last ones, as a run's do.
    let pressing = this.status.value.pressing
    for (const press of step.presses) {
      if (pressing.has(press.button)) {
        pressing = new Set(pressing)
        ;(pressing as Set<string>).delete(press.button)
      }
      if (press.status === 'ok' && press.proposals.length) {
        runner.proposals.value = press.proposals
        runner.taken.value = new Set()
      }
    }
    for (const call of step.calls) void this.answer(call)
    // The step's writes to the app's storage, saved as it ends (docs/30 §7.3); a step that ended the session saves none.
    // What wasn't saved, the app learns with a data step: its view of the storage is the device's again.
    if (step.stored.length && !step.fatal) {
      const generation = this.generation
      this.saving += 1
      void this.runner
        .saveStored(step.stored, true)
        .then((refused) => {
          if (refused && generation === this.generation) void this.sendData()
        })
        .finally(() => (this.saving -= 1))
    }
    if (this.conflictsHanded && !step.error && (step.event === 'open' || step.event === 'data')) {
      this.conflictsHanded = false
      void this.env.storage?.conflictsTaken?.(this.app.id).catch(() => undefined)
    }
    for (const text of step.notify) this.notify(text)
    // What pgpm.keep() kept follows the user, as a good run's does.
    const kept = keptOf(runner.screen.value)
    const keptText = JSON.stringify(kept)
    if (keptText !== this.lastKept && !step.error) {
      this.lastKept = keptText
      runner.kept.value = kept
      void runner.saveValuesNow()
    }
    this.patch({
      steps: this.status.value.steps + 1,
      timers: step.open.timers,
      memoryBytes,
      pressing,
    })
    if (step.event === 'data') runner.updatedAt.value = this.clock.now()
    if (this.keepTimeline) {
      this.timeline.push({
        at: this.clock.now().getTime() - this.openedAt,
        event: step.event,
        screen: step.ui !== null ? runner.screen.value : null,
        error: step.error?.message ?? null,
        ms,
      })
    }
    // The device's last screen, now and then while it changes (not the code view's unsaved text).
    const now = this.clock.now().getTime()
    if (!unsaved && step.ui !== null && now - this.screenKeptAt >= KEEP_SCREEN_MS) {
      this.screenKeptAt = now
      this.keepScreen()
    }
    if (this.sent <= this.received - 1) this.releaseIdle()
  }

  private keepScreen() {
    const runner = this.runner
    const last = {
      at: this.clock.now().toISOString(),
      ms: null,
      trigger: 'open' as const,
      button: 'run',
      status: runner.failure.value ? ('error' as const) : ('ok' as const),
      screen: runner.screen.value,
      output: runner.output.value.slice(-50),
      error: runner.failure.value
        ? {
            message: runner.failure.value.message,
            line: runner.failure.value.line,
            column: runner.failure.value.column,
          }
        : null,
    }
    runner.lastRun.value = last
    void this.env.screens.set(this.app.id, last).catch(() => undefined)
  }

  private schedule(id: number, ms: number, repeat: boolean) {
    const existing = this.timers.get(id)
    if (existing) this.clock.clearTimeout(existing.handle)
    const timer = { ms, repeat, handle: null as unknown, due: false, sent: false }
    timer.handle = this.clock.setTimeout(() => this.ring(id), ms)
    this.timers.set(id, timer)
  }

  /** A timer came due: fired now, or held until the app is shown again (unless it runs in the background). */
  private ring(id: number) {
    const timer = this.timers.get(id)
    if (!timer) return
    if (timer.repeat) timer.handle = this.clock.setTimeout(() => this.ring(id), timer.ms)
    else this.timers.delete(id)
    if (!this.visible && !this.app.background) {
      if (timer.repeat) timer.due = true
      else this.timers.set(id, { ...timer, due: true })
      return
    }
    this.fire(id)
  }

  /** No backlog: a timer whose last firing the session hasn't taken yet doesn't fire again (§6.7). */
  private fire(id: number) {
    const timer = this.timers.get(id)
    if (timer?.sent) return
    if (timer) timer.sent = true
    this.send({ type: 'timer', id })
  }

  private async answer(call: SessionCall) {
    if (call.kind !== 'confirm') return
    const asked = this.env.confirm
    let value = false
    if (asked) {
      try {
        value = await asked({ text: call.text, ok: call.ok, cancel: call.cancel, danger: call.danger })
      } catch {
        value = false
      }
    }
    this.send({ type: 'reply', id: call.id, done: true, value })
  }

  private notify(text: string) {
    const now = this.clock.now().getTime()
    if (now - this.lastNotice < NOTICE_EVERY_MS) return
    this.lastNotice = now
    this.env.notify?.(this.app.id, text)
  }

  private onWaiting(call: number, waiting: boolean, model?: string) {
    if (waiting) this.waitingCalls.set(call, model ?? '')
    else this.waitingCalls.delete(call)
    const first = [...this.waitingCalls.values()][0]
    this.patch({
      waiting: first === undefined ? null : (this.status.value.waiting ?? { since: performance.now(), model: first }),
    })
  }

  private onFile(file: OfferedFile) {
    this.runner.files.value = [...this.runner.files.value.filter((f) => f.name !== file.name), file]
  }

  private onEnded(end: SessionEnd) {
    for (const timer of this.timers.values()) this.clock.clearTimeout(timer.handle)
    this.timers.clear()
    this.handle = null
    const runner = this.runner
    let ended: string | null = null
    if (end.status === 'timeout') {
      ended = `The app stopped: one step (${end.event}) ran longer than ${end.seconds} s.`
      runner.failure.value = { message: ended, line: null, column: null, status: 'timeout' }
    } else if (end.status === 'unavailable') {
      ended = end.message
      runner.failure.value = { message: end.message, line: null, column: null, status: 'unavailable' }
    } else if (end.status === 'done' && end.outcome.status !== 'ok') {
      ended = end.outcome.error?.message ?? end.outcome.message ?? 'The app ended.'
      runner.failure.value = {
        ...(end.outcome.error ?? { message: ended, line: null, column: null }),
        status: 'error',
      }
      if (end.outcome.output.length) {
        runner.output.value = [...runner.output.value, ...end.outcome.output].slice(-OUTPUT_RING)
        runner.outputOpen.value = true
      }
    }
    this.patch({ state: 'ended', ended, waiting: null, pressing: new Set(), timers: 0 })
    this.keepScreen()
    this.releaseIdle()
  }
}

const navigatorOnline = () => (typeof navigator === 'undefined' ? false : navigator.onLine)
