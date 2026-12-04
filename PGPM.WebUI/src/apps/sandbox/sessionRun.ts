import type { AiAccess } from './ai'
import type { AppLimits, AppOutcome, AppRunInput, OfferedFile, SessionEvent, SessionStep } from './app'
import { pausableClock, type SandboxWorker } from './run'
import { startSessionHost, type SessionAsk } from './sessionHost'
import type { WaitMode } from './wasi'

/**
 * A live app's session, the page's side (docs/30-live-apps.md §6; run.ts is a run's): a worker of its own for as long as
 * the session lives, its engine waiting between events. The time limit holds per step – the engine's time from an event
 * to its next wait – and a step past it ends the session, the worker terminated: the one stop no code inside can argue
 * with. Waiting costs nothing.
 *
 * In this thread (`inThread`) for the tests, the evals and Node: the same host (sessionHost.ts), without a worker, so with
 * no step limit – only code that ends its steps belongs there.
 */

/** How long loading the engine may take. */
const LOAD_MS = 30_000
/** How long a stopping app's `pgpm.on('stop')` may take before its worker is ended (docs/30 §6.4). */
export const STOP_GRACE_MS = 1000

/** How a session ended. */
export type SessionEnd =
  | { status: 'done'; outcome: AppOutcome }
  | { status: 'timeout'; event: string; seconds: number }
  | { status: 'stopped' }
  | { status: 'unavailable'; message: string }

export interface SessionCallbacks {
  started?: () => void
  step: (step: SessionStep, ms: number, memoryBytes: number) => void
  waiting?: (call: number, waiting: boolean, model?: string) => void
  file?: (file: OfferedFile) => void
  ended: (end: SessionEnd) => void
}

export interface SessionHandle {
  /** The engine it waits in: `jspi`, `asyncify`. */
  readonly engine: WaitMode
  send(event: SessionEvent): void
  /** The page's AI access now, for the questions to come (sessionHost.ts `setAccess`); never into the engine. */
  setAccess(ai: AiAccess | null): void
  /** Asks the app to stop (its `pgpm.on('stop')`), then ends it after {@link STOP_GRACE_MS} at the latest. */
  stop(): void
  /** Ends it at once. */
  kill(): void
}

export interface SessionOptions {
  /** The step limit, in seconds. */
  seconds: number
  mode: WaitMode
  /** Run in this thread with this engine: no worker, no step limit. */
  inThread?: { module: WebAssembly.Module; ask?: SessionAsk | null } | null
  /** The worker; a stand-in for the tests. Without, the app's worker (spawn.ts). */
  spawn?: () => SandboxWorker
}

export async function openSession(
  {
    input,
    ai = null,
    limits = null,
    stubAi = false,
  }: { input: AppRunInput; ai?: AiAccess | null; limits?: Partial<AppLimits> | null; stubAi?: boolean },
  { seconds, mode, inThread = null, spawn }: SessionOptions,
  callbacks: SessionCallbacks,
): Promise<SessionHandle> {
  const given: AppRunInput = { ...input, mode: 'live', engine: mode }
  let over = false
  const finish = (end: SessionEnd) => {
    if (over) return
    over = true
    try {
      callbacks.ended(end)
    } catch (err) {
      console.error(err)
    }
  }
  const tell = <A extends unknown[]>(callback: ((...args: A) => void) | undefined, ...args: A) => {
    if (over) return
    try {
      callback?.(...args)
    } catch (err) {
      console.error(err)
    }
  }

  if (inThread) {
    const host = startSessionHost(
      { module: inThread.module, mode, input: given, limits, ask: inThread.ask ?? null, ai, stubAi },
      {
        started: () => tell(callbacks.started),
        busy: () => {},
        step: (step, ms, memory) => tell(callbacks.step, step, ms, memory),
        waiting: (call, waiting, model) => tell(callbacks.waiting, call, waiting, model),
        file: (file) => tell(callbacks.file, file),
        ended: (outcome) => finish({ status: 'done', outcome }),
      },
    )
    return {
      engine: mode,
      send: (event) => {
        if (!over) host.send(event)
      },
      setAccess: (access) => {
        if (!over) host.setAccess(access)
      },
      stop: () => {
        if (over) return
        host.send({ type: 'stop' })
        setTimeout(() => {
          host.close()
          finish({ status: 'stopped' })
        }, STOP_GRACE_MS)
      },
      kill: () => {
        host.close()
        finish({ status: 'stopped' })
      },
    }
  }

  let worker: SandboxWorker
  let module: WebAssembly.Module | null = null
  let engineUrl: string | null = null
  try {
    if (spawn) worker = spawn()
    else {
      const made = await import('./spawn')
      module = await made.sessionModule(mode)
      engineUrl = made.sessionEngineUrl(mode)
      worker = made.spawnWorker()
    }
  } catch (err) {
    finish({ status: 'unavailable', message: `The app engine could not be started: ${(err as Error)?.message ?? err}` })
    return { engine: mode, send: () => {}, setAccess: () => {}, stop: () => {}, kill: () => {} }
  }

  let lastEvent = 'open'
  let clock = pausableClock(seconds * 1000, () => timedOut())
  const loading = setTimeout(
    () => end({ status: 'unavailable', message: 'The app engine took too long to load.' }),
    LOAD_MS,
  )
  let grace: ReturnType<typeof setTimeout> | undefined

  function end(result: SessionEnd) {
    if (over) return
    clearTimeout(loading)
    clearTimeout(grace)
    clock.hold()
    worker.terminate()
    finish(result)
  }
  function timedOut() {
    end({ status: 'timeout', event: lastEvent, seconds })
  }

  worker.addEventListener('message', (event) => {
    const message = (event.data ?? {}) as Record<string, unknown>
    if (over) return
    if (message.type === 'started') {
      clearTimeout(loading)
      clock.run()
      tell(callbacks.started)
    } else if (message.type === 'busy') {
      // A new step: its own clock.
      clock.hold()
      clock = pausableClock(seconds * 1000, () => timedOut())
      clock.run()
    } else if (message.type === 'step') {
      clock.hold()
      const step = message.step as SessionStep
      tell(callbacks.step, step, Number(message.ms) || 0, Number(message.memory) || 0)
    } else if (message.type === 'waiting') {
      tell(callbacks.waiting, Number(message.call), message.waiting === true, message.model as string | undefined)
    } else if (message.type === 'file') {
      tell(callbacks.file, message.file as OfferedFile)
    } else if (message.type === 'ended') {
      end({ status: 'done', outcome: message.outcome as AppOutcome })
    } else if (message.type === 'unavailable') {
      end({ status: 'unavailable', message: `The app engine could not run here: ${String(message.message)}` })
    }
  })
  worker.addEventListener('error', (event) => {
    event.preventDefault?.()
    end({ status: 'unavailable', message: 'The app engine could not be loaded.' })
  })
  try {
    worker.postMessage({ type: 'session', input: given, limits, ai, module, engineUrl, mode, stubAi })
  } catch {
    try {
      worker.postMessage({ type: 'session', input: given, limits, ai, module: null, engineUrl, mode, stubAi })
    } catch (err) {
      end({ status: 'unavailable', message: `The app’s input could not be handed to the engine: ${String(err)}` })
    }
  }

  return {
    engine: mode,
    send: (event) => {
      if (over) return
      lastEvent = event.type === 'press' ? `press ${event.button}` : event.type
      worker.postMessage({ type: 'event', event })
    },
    setAccess: (access) => {
      if (!over) worker.postMessage({ type: 'access', ai: access })
    },
    stop: () => {
      if (over) return
      worker.postMessage({ type: 'event', event: { type: 'stop' } })
      grace = setTimeout(() => end({ status: 'stopped' }), STOP_GRACE_MS)
    },
    kill: () => end({ status: 'stopped' }),
  }
}
