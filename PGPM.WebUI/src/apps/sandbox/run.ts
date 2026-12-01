import type { AppLimits, AppOutcome, AppRunInput } from './app'
import type { AiAccess } from './ai'

/**
 * Running an app's code in the sandbox: the page's side of the worker (docs/25-apps.md §5.1; PLM's `js/sandbox/run.js`).
 *
 * Every run has a worker of its own, terminated when the run ends, however it ends: at the time limit, or at Stop, that is
 * the one stop no code inside can argue with; otherwise it frees the engine's memory and leaves nothing behind. New
 * against PLM: the page compiles the engine once and posts the compiled module to each worker, a fresh instance per run.
 *
 * The clock counts only while the engine runs: from the moment the worker says the engine is ready, and not while a run
 * waits for the AI (`pgpm.ai()`).
 */

/** The engine every run runs in: the vendored qjs-wasi.wasm (tools/quickjs.sh). */
export const ENGINE = 'quickjs-ng 0.17.0'

/** How long loading the engine may take: a guard against waiting for ever on a download that never ends. */
const LOAD_MS = 30_000

/** How long the running state is shown at the least, so a press always visibly did something. */
export const MIN_RUNNING_MS = 250

/** Before the engine is ready and the clock has started. */
export const STARTING_LINE = 'Starting…'

/** An app's time limit, held to 3–60 s, 10 when missing or broken (PLM's). */
export function clampLimit(seconds: unknown): number {
  const n = typeof seconds === 'number' || typeof seconds === 'string' ? Number(seconds) : Number.NaN
  if (seconds === '' || !Number.isFinite(n)) return 10
  return Math.min(60, Math.max(3, Math.round(n)))
}

/** "Running… 1.4 s of 10 s": tenths, cut down rather than rounded, never more than the limit. */
export function runningLine(elapsedMs: number, limit: number): string {
  const ms = Math.min(Math.max(0, Number(elapsedMs) || 0), limit * 1000)
  return `Running… ${(Math.floor(ms / 100) / 10).toFixed(1)} s of ${limit} s`
}

/** "Waiting for the AI (Claude)… 3 s": while `pgpm.ai()` waits, its clock held. */
export function waitingLine(waitedMs: number, model = ''): string {
  const seconds = Math.floor(Math.max(0, Number(waitedMs) || 0) / 1000)
  return `Waiting for the AI${model ? ` (${model})` : ''}… ${seconds} s`
}

/** "9 ms", or "1.4 s" once milliseconds stop being readable. */
export const formatRunTime = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)

export interface Clock {
  elapsed: () => number
  run: () => void
  hold: () => void
}

/** A run's clock: it counts while it runs and not while held, and calls `onLimit` once it reaches `limitMs`. */
export function pausableClock(limitMs: number, onLimit: () => void): Clock {
  let counted = 0
  let since: number | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    elapsed: () => counted + (since === null ? 0 : performance.now() - since),
    run() {
      if (since !== null) return
      since = performance.now()
      timer = setTimeout(onLimit, Math.max(0, limitMs - counted))
    },
    hold() {
      if (since === null) return
      clearTimeout(timer)
      counted += performance.now() - since
      since = null
    },
  }
}

/** What a run of the sandbox comes to: never a rejection. */
export type SandboxResult =
  | { status: 'done'; ms: number; outcome: AppOutcome }
  | { status: 'timeout' | 'stopped'; ms: number }
  | { status: 'unavailable'; ms: number; message: string }

/** What a worker's message and error events carry, as far as runSandbox reads them. */
export interface SandboxEvent {
  data?: unknown
  preventDefault?: () => void
}

/** The part of a Worker runSandbox uses: a real one, or a stand-in in the tests. */
export interface SandboxWorker {
  postMessage(message: unknown): void
  addEventListener(type: 'message' | 'error', listener: (event: SandboxEvent) => void): void
  terminate(): void
}

export interface SandboxOptions {
  /** The time limit, in seconds. */
  seconds: number
  signal?: AbortSignal
  /** Once, when the engine is ready and the clock starts. */
  onStart?: (clock: { elapsed: () => number }) => void
  /** The run waits for the AI; the clock is held. */
  onWait?: (detail: { model?: string }) => void
  onResume?: () => void
  /** The worker; a stand-in for the tests. Without, the app's worker (spawn.ts). */
  spawn?: () => SandboxWorker
  /** The compiled engine to post to the worker; without, spawn.ts compiles it once. */
  module?: WebAssembly.Module | null
}

/**
 * Run the app's driver on its input in a worker of its own. Resolves, never rejects, with {@link SandboxResult}: `done`
 * with the driver's outcome and how long the engine ran; `timeout` and `stopped`; `unavailable` with why.
 */
export async function runSandbox(
  { input, limits = null, ai = null }: { input: AppRunInput; limits?: Partial<AppLimits> | null; ai?: AiAccess | null },
  { seconds, signal, onStart, onWait, onResume, spawn, module }: SandboxOptions,
): Promise<SandboxResult> {
  if (signal?.aborted) return { status: 'stopped', ms: 0 }
  if (typeof WebAssembly !== 'object' || (!spawn && typeof Worker !== 'function')) {
    return { status: 'unavailable', ms: 0, message: 'This browser cannot run WebAssembly.' }
  }
  let worker: SandboxWorker
  let compiled: WebAssembly.Module | null = module ?? null
  let engineUrl: string | null = null
  try {
    if (spawn) worker = spawn()
    else {
      const made = await import('./spawn')
      compiled = compiled ?? (await made.engineModule())
      engineUrl = made.engineUrl
      worker = made.spawnWorker()
    }
  } catch (err) {
    return {
      status: 'unavailable',
      ms: 0,
      message: `The app engine could not be started: ${(err as Error)?.message ?? err}`,
    }
  }
  if (signal?.aborted) {
    worker.terminate()
    return { status: 'stopped', ms: 0 }
  }
  return new Promise<SandboxResult>((resolve) => {
    let over = false
    let started = false
    const clock = pausableClock(seconds * 1000, () => end({ status: 'timeout' }))
    const loading = setTimeout(
      () => end({ status: 'unavailable', message: 'The app engine took too long to load.' }),
      LOAD_MS,
    )

    function end(
      result:
        | { status: 'timeout' | 'stopped' }
        | { status: 'unavailable'; message: string }
        | { status: 'done'; outcome: AppOutcome; ms?: number },
    ) {
      if (over) return
      over = true
      clearTimeout(loading)
      clock.hold()
      worker.terminate()
      signal?.removeEventListener('abort', stop)
      const counted = Math.round(clock.elapsed())
      if (result.status === 'done') resolve({ status: 'done', outcome: result.outcome, ms: result.ms ?? counted })
      else resolve({ ...result, ms: counted })
    }

    function stop() {
      end({ status: 'stopped' })
    }

    /** The screen's mistake must not stop the run being timed. */
    const tell = <A extends unknown[]>(callback: ((...args: A) => void) | undefined, ...args: A) => {
      try {
        callback?.(...args)
      } catch (err) {
        console.error(err)
      }
    }

    worker.addEventListener('message', (event) => {
      const message = (event.data ?? {}) as Record<string, unknown>
      if (over) return
      if (message.type === 'started' && !started) {
        started = true
        clearTimeout(loading)
        clock.run()
        tell(onStart, { elapsed: clock.elapsed })
      } else if (message.type === 'waiting' && started) {
        clock.hold()
        tell(onWait, (message.detail ?? {}) as { model?: string })
      } else if (message.type === 'resumed' && started) {
        clock.run()
        tell(onResume)
      } else if (message.type === 'done') {
        end({ status: 'done', outcome: message.outcome as AppOutcome, ms: message.ms as number })
      } else if (message.type === 'unavailable') {
        end({ status: 'unavailable', message: `The app engine could not run here: ${String(message.message)}` })
      }
    })
    // The worker's script itself failed: not found, or refused.
    worker.addEventListener('error', (event) => {
      event.preventDefault?.()
      end({ status: 'unavailable', message: 'The app engine could not be loaded.' })
    })
    signal?.addEventListener('abort', stop, { once: true })
    try {
      worker.postMessage({ type: 'run', input, limits, ai, module: compiled, engineUrl })
    } catch (err) {
      // A module a browser won't hand to a worker: the worker compiles the engine itself.
      try {
        worker.postMessage({ type: 'run', input, limits, ai, module: null, engineUrl })
      } catch {
        end({
          status: 'unavailable',
          message: `The app’s input could not be handed to the engine: ${(err as Error)?.message ?? err}`,
        })
      }
    }
  })
}
