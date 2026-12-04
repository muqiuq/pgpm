import { computed, ref, shallowRef } from 'vue'
import type { Declaration } from './elements/registry'
import type { Point } from './elements/drawing'
import { deviceLocale } from './format'
import {
  datasetsOf,
  interpret,
  outputOpens,
  runAnnouncement,
  runInput,
  type AppDefinition,
  type Locale,
  type RunRequest,
  type RunResult,
} from './runs'
import type { AiAccess } from './sandbox/ai'
import type { DatasetName, OfferedFile, OutputLine, Proposal, RunError, StoredWrite, Trigger } from './sandbox/app'
import { clampLimit, MIN_RUNNING_MS, runSandbox, type SandboxOptions, type SandboxResult } from './sandbox/run'
import type { AppRunInput } from './sandbox/app'
import { declaredFiles, normaliseValues, readFile, screenInputs, type ReadFile } from './screen'
import { emptyValues, type AppValuesStore, type LastRun, type ScreenCache } from './stores'
import { LiveController, realClock, type LiveClock } from './live'
import type { SessionCallbacks, SessionHandle, SessionOptions } from './sandbox/sessionRun'
import type { WaitMode } from './sandbox/wasi'
import { refusedLine, type AppStorage, type StorageRefusal } from './storage'

/**
 * What runs an app behind its screen (docs/25-apps.md §5.2): PLM's presses, plus runs of the app's own.
 *
 * | Trigger | When | May write, download, ask the AI |
 * |---|---|---|
 * | `open` | the app opens; the code is saved; *Run* in the code view | no |
 * | `input` | an input changed (`pgpm.changed` names it) | no |
 * | `data` | the data changed, 2 s after the last change, while the app is visible | no |
 * | `press` | *Run*, a button, a canvas click, an input's `onChange` | yes, with the flags |
 *
 * The last screen appears at once on opening (per device, {@link ScreenCache}), then the `open` run replaces it. Input
 * values and `keep` values are per user ({@link AppValuesStore}). A run that fails keeps the last good screen, with the
 * failure strip. A run started by the app itself that times out three times in a row stops re-running on data changes
 * until the next opening. PLM's running state: a press shows Stop, dims after 300 ms, at least 250 ms.
 */

/** What the runner needs from its surroundings. */
export interface RunnerEnv {
  /** The datasets' JSON texts; `onBuild` names one that has to be built first (*Preparing data…*). */
  data: (
    names: readonly DatasetName[],
    onBuild: (name: DatasetName) => void,
  ) => Promise<Partial<Record<DatasetName, string>>>
  /** Follows the datasets' tables; calls `onChange` when one changes. Returns the unsubscribe. */
  watch?: (names: readonly DatasetName[], onChange: () => void) => () => void
  screens: ScreenCache
  values: AppValuesStore
  sandbox?: (request: { input: AppRunInput; ai?: AiAccess | null }, options: SandboxOptions) => Promise<SandboxResult>
  locale?: () => Locale
  online?: () => boolean
  /** What `pgpm.ai()` needs, when the app has the AI flag and the user *AI: Use*; null otherwise. */
  ai?: () => AiAccess | null
  context?: { type: string; id: string } | null
  /** A live app's session (docs/30-live-apps.md §6); without, the browser's worker (sandbox/sessionRun.ts). */
  session?: (
    request: { input: AppRunInput; ai?: AiAccess | null; stubAi?: boolean },
    options: SessionOptions,
    callbacks: SessionCallbacks,
  ) => Promise<SessionHandle>
  /** How a session waits here; without, as the browser can (spawn.ts sessionMode). */
  sessionMode?: () => WaitMode
  /** What a live app's `ev.confirm()` asks the user: true or false. */
  confirm?: (question: { text: string; ok: string | null; cancel: string | null; danger: boolean }) => Promise<boolean>
  /** A live app's `pgpm.notify()`. */
  notify?: (appId: string, text: string) => void
  /** The time a live app's timers follow; the real one without (docs/30 §8.5). */
  clock?: LiveClock
  /** Keep each step of a live app for the AI's checks. */
  keepTimeline?: boolean
  /** The AI's checks: a live app's questions to the AI get a stub answer, free (docs/30 §8.5). */
  stubAi?: boolean
  /** The app's storage (docs/29-app-storage.md §4.2); without, the app has none and its writes go nowhere. */
  storage?: AppStorage
}

export interface RunningState {
  trigger: Trigger
  button: string
  /** performance.now() when the press was made. */
  since: number
  /** The engine's clock, once it started. */
  clock: { elapsed: () => number } | null
  /** Waiting for the AI: since when, and which model. */
  waiting: { since: number; model: string } | null
  /** A press dims the old screen after 300 ms; a run of the app's own never does. */
  dim: boolean
  controller: AbortController
}

export interface FileInputState {
  value: ReadFile | ReadFile[] | null
  problem: string | null
  reading: boolean
}

/** How long data changes settle before the app runs again (§5.2). */
export const DATA_SETTLE_MS = 2000
/** A press dims the old screen after this. */
export const DIM_AFTER_MS = 300
/** Runs started by the app itself that time out in a row before it stops re-running on data changes. */
export const MAX_TIMEOUTS = 3

export class AppRunner {
  readonly app = shallowRef<AppDefinition>()
  readonly screen = shallowRef<Declaration[]>([])
  readonly lastRun = shallowRef<LastRun | null>(null)
  readonly output = shallowRef<OutputLine[]>([])
  readonly outputOpen = ref(false)
  readonly proposals = shallowRef<Proposal[]>([])
  readonly files = shallowRef<OfferedFile[]>([])
  readonly taken = shallowRef<ReadonlySet<string>>(new Set())
  readonly fileInputs = shallowRef<ReadonlyMap<string, FileInputState>>(new Map())
  readonly values = shallowRef<Record<string, string | number | boolean>>({})
  readonly kept = shallowRef<Record<string, unknown>>({})
  /** `loading`: the values and the last screen; `preparing`: datasets being built for the first run. */
  readonly phase = ref<'loading' | 'preparing' | 'ready'>('loading')
  readonly preparing = ref<DatasetName | null>(null)
  readonly running = shallowRef<RunningState | null>(null)
  /**
   * The last run failed: the strip above the last good screen. `connection`: it failed for want of a connection (a
   * server's dataset), which no change of the code fixes (doc 28 M6).
   */
  readonly failure = shallowRef<
    (RunError & { status: 'error' | 'timeout' | 'unavailable'; connection?: boolean }) | null
  >(null)
  readonly announcement = ref('')
  /** Data changes no longer run the app (three timeouts in a row). */
  readonly dataStopped = ref(false)
  /** When the data last brought a run: *Updated 14:32*. */
  readonly updatedAt = ref<Date | null>(null)
  /** Writes to the app's storage the last run made that weren't saved (docs/29 §4.5): the strip names them. */
  readonly storageRefused = shallowRef<StorageRefusal[]>([])
  /** What the last good run (or live step) wrote to the app's storage. */
  readonly stored = shallowRef<StoredWrite[]>([])

  /** Proposals not applied, or files not downloaded: leaving asks first. */
  readonly unfinished = computed(
    () => this.proposals.value.length > 0 || this.files.value.some((f) => !this.taken.value.has(f.name)),
  )

  private visible = true
  private disposed = false
  private timeouts = 0
  private dataTimer: ReturnType<typeof setTimeout> | undefined
  private unwatch: (() => void) | null = null
  private queued: RunRequest | null = null
  private codeOverride: string | null = null
  /** The server's datasets the last run had to go without (offline): the connection's return runs the app again. */
  private lacked: readonly DatasetName[] = []
  private readonly reconnected = () => {
    if (this.lacked.length) this.dataChanged()
  }

  /** A live app's session and its status (docs/30 §6); null for a run app. */
  readonly live = shallowRef<LiveController | null>(null)

  constructor(
    app: AppDefinition,
    readonly env: RunnerEnv,
  ) {
    this.app.value = { ...app, timeLimit: clampLimit(app.timeLimit) }
    if (typeof window !== 'undefined') window.addEventListener('online', this.reconnected)
  }

  private get isLive() {
    return this.app.value?.mode === 'live'
  }

  /** The live controller for a live app, made once; ended and gone when the app turns into a run app. */
  private liveController(): LiveController | null {
    if (!this.isLive) {
      this.live.value?.end()
      this.live.value = null
      return null
    }
    this.live.value ??= new LiveController(this, this.env.clock ?? realClock, this.env.keepTimeline === true)
    return this.live.value
  }

  /** Loads the values and the last screen, shows it, then runs the app (`open`) and follows its data. */
  async open(): Promise<void> {
    const app = this.app.value!
    const [values, last] = await Promise.all([
      this.env.values.load(app.id).catch(() => emptyValues()),
      this.env.screens.get(app.id).catch(() => null),
    ])
    if (this.disposed) return
    this.values.value = normaliseValues(values.values)
    this.kept.value = values.kept ?? {}
    if (last) {
      this.lastRun.value = last
      this.screen.value = last.screen
      this.output.value = last.output
    }
    this.phase.value = last ? 'ready' : 'preparing'
    this.follow()
    const live = this.liveController()
    if (live) await live.start()
    else await this.run({ trigger: 'open' })
  }

  /** The app changed (its code saved, its datasets or flags): run it again, following its datasets. */
  async update(app: AppDefinition): Promise<void> {
    const before = this.app.value
    this.app.value = { ...app, timeLimit: clampLimit(app.timeLimit) }
    // A live app starts a new session only with a new version of what it runs (docs/30 §6.1): a new name, a share, the
    // background setting keep the session – and its state – as it is.
    if (this.live.value && before && app.mode === 'live' && !runsDifferently(before, this.app.value)) return
    this.codeOverride = null
    this.follow()
    const live = this.liveController()
    if (live) await live.start()
    else await this.run({ trigger: 'open' })
  }

  /** *Run* in the code view: the editor's text, saved or not. A live app's session starts again with it. */
  async runCode(code: string): Promise<void> {
    this.codeOverride = code
    const live = this.liveController()
    if (live) await live.start(code)
    else await this.run({ trigger: 'open' })
  }

  /** A live app's *Restart*: a new session with the app's code. */
  async restart(): Promise<void> {
    this.failure.value = null
    const live = this.liveController()
    if (live) await live.start(this.codeOverride ?? undefined)
  }

  /** The page is shown or hidden: data changes run the app only while it is visible. */
  setVisible(visible: boolean): void {
    this.live.value?.setVisible(visible)
    this.visible = visible
    if (visible && this.pendingData) {
      this.pendingData = false
      this.scheduleData()
    }
  }

  private pendingData = false

  private follow(): void {
    this.unwatch?.()
    this.unwatch = null
    const stops: (() => void)[] = []
    if (this.env.watch) stops.push(this.env.watch(datasetsOf(this.app.value!), () => this.dataChanged()))
    // Another user's (or device's) change of the app's storage is a data change too; this device's own writes aren't.
    if (this.env.storage?.watch) stops.push(this.env.storage.watch(this.app.value!.id, () => this.dataChanged()))
    if (stops.length) this.unwatch = () => stops.forEach((stop) => stop())
  }

  /** The storage a run is handed: the snapshot's text, or none without a storage. */
  async storageText(): Promise<string | undefined> {
    const app = this.app.value!
    return this.env.storage?.snapshot(app).catch(() => undefined)
  }

  /**
   * Saves writes to the app's storage: a good run's, or a live step's. `press`: the run was a press (so shared entries
   * may be written). What wasn't saved goes to the strip and the Output; answers whether anything was refused.
   */
  async saveStored(writes: readonly StoredWrite[], press: boolean): Promise<boolean> {
    this.stored.value = [...writes]
    if (!writes.length || !this.env.storage) {
      if (writes.length === 0) this.storageRefused.value = []
      return false
    }
    const { refused } = await this.env.storage.apply(this.app.value!, writes, { press }).catch((err: unknown) => ({
      saved: 0,
      refused: writes.map((w) => ({
        scope: w.scope,
        collection: w.collection,
        key: w.key,
        reason: (err as Error)?.message ?? String(err),
        line: w.line,
      })),
    }))
    this.storageRefused.value = refused
    if (refused.length) {
      this.output.value = [
        ...this.output.value,
        ...refused.map((r) => ({
          level: 'warn' as const,
          text: `Not saved: ${r.scope} ${r.collection} “${r.key}” – ${r.reason}`,
          line: r.line ?? null,
          column: null,
        })),
      ]
      this.announcement.value = refusedLine(refused)
    }
    return refused.length > 0
  }

  /** The data changed: the app runs again 2 s after the last change, while visible, unless stopped. */
  dataChanged(): void {
    if (this.disposed) return
    if (this.live.value) {
      if (this.visible || this.app.value?.background) this.live.value.dataChanged()
      else this.pendingData = true
      return
    }
    if (this.dataStopped.value) return
    if (!this.visible) {
      this.pendingData = true
      return
    }
    this.scheduleData()
  }

  private scheduleData(): void {
    if (this.live.value) {
      this.live.value.dataChanged()
      return
    }
    clearTimeout(this.dataTimer)
    this.dataTimer = setTimeout(() => void this.run({ trigger: 'data' }), DATA_SETTLE_MS)
  }

  /** A press: Run, a button, a canvas click, a row action. The same press while running stops it. */
  async press(
    button: string,
    extra: { point?: Point | null; row?: unknown; selection?: unknown[] } = {},
  ): Promise<void> {
    if (this.live.value) {
      this.live.value.press(button, extra)
      return
    }
    const running = this.running.value
    if (running) {
      if (running.trigger === 'press' && running.button === button) this.stop()
      return
    }
    await this.run({ trigger: 'press', button, ...extra })
  }

  /**
   * A value typed or chosen. `final`: the box was left, or a choice was made: the value is kept, and the app runs as the
   * input says – `input` (default), a press of its `onChange`, or not at all (`runs: false`).
   */
  async change(name: string, raw: string | number | boolean, final = true): Promise<void> {
    this.values.value = { ...this.values.value, [name]: raw }
    if (!final) return
    await this.saveValues()
    if (this.live.value) {
      this.live.value.inputChanged(name)
      return
    }
    const d = screenInputs(this.screen.value).find((one) => one.name === name)
    if (!d) return
    if (typeof d.onChange === 'string') await this.run({ trigger: 'press', button: d.onChange, changed: name })
    else if (d.runs !== false) await this.run({ trigger: 'input', changed: name })
  }

  /** A file chosen for a file input: read on the device, held in memory only. */
  async chooseFiles(d: Declaration, chosen: File | FileList | readonly File[]): Promise<void> {
    const name = d.name as string
    const set = (state: FileInputState) => {
      const next = new Map(this.fileInputs.value)
      next.set(name, state)
      this.fileInputs.value = next
    }
    set({ value: this.fileInputs.value.get(name)?.value ?? null, problem: null, reading: true })
    const read = await readFile(chosen as File | FileList, d)
    if ('problem' in read) set({ value: null, problem: read.problem, reading: false })
    else set({ value: read, problem: null, reading: false })
    if (d.runs !== false && !('problem' in read) && this.live.value) {
      this.live.value.inputChanged(name)
      return
    }
    if (d.runs !== false && !('problem' in read)) {
      if (typeof d.onChange === 'string') await this.run({ trigger: 'press', button: d.onChange, changed: name })
      else await this.run({ trigger: 'input', changed: name })
    }
  }

  removeFile(name: string): void {
    const next = new Map(this.fileInputs.value)
    next.delete(name)
    this.fileInputs.value = next
  }

  /** Stop: the worker is terminated; nothing of the run is kept. A live app's session ends (its pgpm.on('stop') first). */
  stop(): void {
    this.live.value?.stop()
    this.running.value?.controller.abort()
  }

  clearOutput(): void {
    this.output.value = []
  }

  dismissProposals(): void {
    this.proposals.value = []
  }

  dismissFiles(): void {
    this.files.value = []
    this.taken.value = new Set()
  }

  /** A file of this run was downloaded or shared. */
  tookFile(name: string): void {
    this.taken.value = new Set([...this.taken.value, name])
  }

  dispose(): void {
    this.disposed = true
    if (typeof window !== 'undefined') window.removeEventListener('online', this.reconnected)
    clearTimeout(this.dataTimer)
    this.unwatch?.()
    this.stop()
    this.live.value?.end()
  }

  /** The input and kept values, saved for the user now (a live app's step kept new ones). */
  saveValuesNow(): Promise<void> {
    return this.saveValues()
  }

  private async saveValues(): Promise<void> {
    await this.env.values
      .save(this.app.value!.id, { values: this.values.value, kept: this.kept.value })
      .catch(() => undefined)
  }

  /**
   * One run. While another runs, a run of the app's own waits for it (the last one asked for); a press is ignored (the
   * screen's controls are disabled meanwhile).
   */
  async run(request: RunRequest): Promise<void> {
    if (this.disposed) return
    if (this.running.value) {
      if (request.trigger !== 'press') this.queued = request
      return
    }
    const app = this.app.value!
    const code = this.codeOverride ?? app.code
    const controller = new AbortController()
    const state: RunningState = {
      trigger: request.trigger,
      button: request.button ?? 'run',
      since: performance.now(),
      clock: null,
      waiting: null,
      dim: false,
      controller,
    }
    this.running.value = state
    const dimTimer =
      request.trigger === 'press'
        ? setTimeout(() => {
            if (this.running.value === state) this.running.value = { ...state, dim: true }
          }, DIM_AFTER_MS)
        : undefined
    const patch = (change: Partial<RunningState>) => {
      if (this.running.value?.controller === controller) this.running.value = { ...this.running.value, ...change }
    }
    try {
      // Stop works while the data is prepared too (a server's dataset on a slow connection, doc 28 S3).
      const data = await untilStopped(
        this.env.data(datasetsOf(app), (name) => {
          this.preparing.value = name
        }),
        controller.signal,
      )
      this.preparing.value = null
      const storage = await this.storageText()
      const files = new Map([...this.fileInputs.value].map(([name, f]) => [name, f.value]))
      const { input, missing } = runInput(
        { ...app, code },
        request,
        {
          screen: this.screen.value,
          values: this.values.value,
          kept: this.kept.value,
          files,
          context: this.env.context ?? null,
        },
        data,
        { locale: this.env.locale?.() ?? deviceLocale(), online: this.env.online?.() ?? navigatorOnline() },
      )
      this.lacked = input.unavailable ?? []
      if (storage !== undefined) input.storage = storage
      if (request.trigger === 'press' && missing.length) {
        this.output.value = [
          ...this.output.value,
          { level: 'note', text: `A required input is empty: ${missing.join(', ')}. Nothing ran.` },
        ]
        this.outputOpen.value = true
        return
      }
      // A new press drops what the last one proposed and offered.
      if (request.trigger === 'press') {
        this.proposals.value = []
        this.dismissFiles()
      }
      // Stopped between the data and the engine: the engine isn't started at all.
      if (controller.signal.aborted) throw new Error('Stopped.')
      const ai = request.trigger === 'press' && app.flags.ai ? (this.env.ai?.() ?? null) : null
      const sandbox = this.env.sandbox ?? runSandbox
      const ran = await sandbox(
        { input, ai },
        {
          seconds: app.timeLimit,
          signal: controller.signal,
          onStart: (clock) => patch({ clock }),
          onWait: (detail) => patch({ waiting: { since: performance.now(), model: detail.model ?? '' } }),
          onResume: () => patch({ waiting: null }),
        },
      )
      // The running state is shown for a quarter of a second at the least.
      const shown = performance.now() - state.since
      if (shown < MIN_RUNNING_MS) await new Promise((r) => setTimeout(r, MIN_RUNNING_MS - shown))
      const result = interpret(ran, { previous: this.screen.value, kept: this.kept.value, limit: app.timeLimit })
      this.take(request, result, ran)
      if (result.status === 'ok') {
        // A good run's writes, all together; the conflicts it was handed are done with (docs/29 §4.5).
        await this.saveStored(result.stored, request.trigger === 'press')
        if (storage !== undefined && storage.includes('"conflicts":[{')) {
          await this.env.storage?.conflictsTaken?.(app.id).catch(() => undefined)
        }
      }
    } catch (err) {
      if (controller.signal.aborted) {
        this.output.value = [...this.output.value, { level: 'note', text: 'Stopped. Nothing was kept.' }]
      } else {
        const message = (err as Error)?.message ?? String(err)
        this.failure.value = {
          message: `The app could not run: ${message}`,
          line: null,
          column: null,
          status: 'unavailable',
          connection: /^Needs a connection/.test(message),
        }
      }
    } finally {
      clearTimeout(dimTimer)
      this.preparing.value = null
      if (this.running.value?.controller === controller) this.running.value = null
      if (this.phase.value !== 'ready') this.phase.value = 'ready'
      const next = this.queued
      this.queued = null
      if (next && !this.disposed) void this.run(next)
    }
  }

  /** What a run came to, onto the screen. */
  private take(request: RunRequest, result: RunResult, ran: SandboxResult): void {
    this.announcement.value = runAnnouncement(result)
    if (result.status === null) {
      // Stopped, or the engine could not run: nothing is kept; Stop says so in the Output only.
      if (ran.status === 'unavailable') {
        this.failure.value = { message: result.message, line: null, column: null, status: 'unavailable' }
      }
      this.output.value = [...this.output.value, { level: 'note', text: result.message }]
      return
    }
    const automatic = request.trigger !== 'press'
    if (result.status === 'timeout' && automatic) {
      this.timeouts += 1
      if (this.timeouts >= MAX_TIMEOUTS) this.dataStopped.value = true
    } else if (result.status !== 'timeout') this.timeouts = 0
    const before = this.screen.value
    this.screen.value = result.screen
    this.output.value = result.output
    this.outputOpen.value = outputOpens(result)
    this.fileInputs.value = declaredFiles(this.fileInputs.value, before, result.screen)
    if (request.trigger === 'press') {
      this.proposals.value = result.proposals
      this.files.value = result.files
      this.taken.value = new Set()
    }
    const error = result.error ?? { message: 'The run failed.', line: null, column: null }
    this.failure.value =
      result.status === 'ok'
        ? null
        : {
            ...error,
            status: result.status,
            connection: this.lacked.length > 0 && / needs a connection: /.test(error.message),
          }
    if (request.trigger === 'data') this.updatedAt.value = new Date()
    if (result.status === 'ok') {
      this.kept.value = result.kept
      void this.saveValues()
    }
    const last: LastRun = {
      at: new Date().toISOString(),
      ms: result.ms,
      trigger: request.trigger,
      button: request.button ?? 'run',
      status: result.status,
      screen: result.screen,
      output: result.output,
      error: result.error,
    }
    this.lastRun.value = last
    // The code view's unsaved text is never the device's last screen of the app.
    if (this.codeOverride === null) void this.env.screens.set(this.app.value!.id, last).catch(() => undefined)
  }
}

/** Whether a new definition runs differently: its code, data, flags, mode or time limit. */
function runsDifferently(a: AppDefinition, b: AppDefinition): boolean {
  return (
    a.code !== b.code ||
    a.mode !== b.mode ||
    a.timeLimit !== b.timeLimit ||
    a.datasets.join() !== b.datasets.join() ||
    JSON.stringify(a.flags) !== JSON.stringify(b.flags)
  )
}

const navigatorOnline = () => (typeof navigator === 'undefined' ? false : navigator.onLine)

/** The promise, or a rejection as soon as the signal aborts (the promise itself goes on, its answer unused). */
function untilStopped<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error('Stopped.'))
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new Error('Stopped.'))
    signal.addEventListener('abort', stop, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', stop)
        resolve(value)
      },
      (err: unknown) => {
        signal.removeEventListener('abort', stop)
        reject(err instanceof Error ? err : new Error(String(err)))
      },
    )
  })
}
