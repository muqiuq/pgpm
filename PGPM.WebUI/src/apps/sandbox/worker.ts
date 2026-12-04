import { asker, type AiAccess } from './ai'
import { appDriver, type AppLimits, type AppRunInput, type SessionEvent } from './app'
import { runDriver } from './engine'
import { startSessionHost, type SessionHost } from './sessionHost'
import type { WaitMode } from './wasi'

/**
 * The sandbox's worker: where an app's code runs, off the page's thread and out of its reach (docs/25-apps.md §5.1; PLM's
 * `js/sandbox/worker.js`).
 *
 * One worker, one run: the runner on the page starts a new one for every run and terminates it when the run ends, however
 * it ends, so nothing is kept here from one run to the next. Kept thin on purpose: everything that can be tested without
 * a browser is in engine.ts and app.ts, which the tests run in Node.
 *
 *   in:  {type: 'run', input, limits, ai, module, engineUrl}
 *          module: the engine the page compiled, or null (then compiled here from engineUrl); ai: what pgpm.ai() needs
 *          out here, with the app's AI flag, or null
 *   out: {type: 'started'}              the engine has read its input: the run's clock starts here
 *        {type: 'waiting', detail}      the run waits for the AI, its clock held, and
 *        {type: 'resumed'}              goes on
 *        {type: 'done', outcome, ms}    the driver's outcome, and how long the engine ran
 *        {type: 'unavailable', message} the engine could not be loaded
 *
 * A question to the AI is the one thing that leaves a run, and only from here: `ai.csrf` stays out here; nothing of `ai`
 * is ever handed to the engine.
 *
 * A live app's session (docs/30-live-apps.md §6) has a worker of its own for as long as it lives (sessionHost.ts):
 *
 *   in:  {type: 'session', input, limits, ai, module, engineUrl, mode}   mode: how the engine waits, jspi or asyncify
 *        {type: 'event', event}                                          the session's next event
 *        {type: 'close'}                                                 standard input ends
 *   out: {type: 'started'} {type: 'busy'}                                the engine runs (again): the step clock runs
 *        {type: 'step', step, ms, memory} {type: 'waiting', call, waiting, model} {type: 'file', file}
 *        {type: 'ended', outcome} {type: 'unavailable', message}
 */

/** The worker's scope, as far as it is used: the DOM's types are the page's, not a worker's. */
const scope = self as unknown as {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

async function engine(module: unknown, url: unknown): Promise<WebAssembly.Module> {
  if (module instanceof WebAssembly.Module) return module
  if (typeof url !== 'string') throw new Error('No engine was handed in.')
  try {
    return await WebAssembly.compileStreaming(fetch(url))
  } catch {
    return WebAssembly.compile(await (await fetch(url)).arrayBuffer())
  }
}

let session: SessionHost | null = null

scope.addEventListener('message', async (event: MessageEvent) => {
  const { type, input, limits, ai, module, engineUrl, mode, stubAi } = (event.data ?? {}) as {
    type?: string
    input: AppRunInput
    limits: Partial<AppLimits> | null
    ai: AiAccess | null
    module: unknown
    engineUrl: unknown
    mode?: WaitMode
    stubAi?: boolean
  }
  if (type === 'event') {
    session?.send((event.data as { event: SessionEvent }).event)
    return
  }
  if (type === 'close') {
    session?.close()
    return
  }
  if (type === 'access') {
    session?.setAccess(ai ?? null)
    return
  }
  if (type === 'session') {
    if (session) return
    try {
      const compiled = await engine(module, engineUrl)
      session = startSessionHost(
        {
          module: compiled,
          mode: mode === 'asyncify' ? 'asyncify' : 'jspi',
          input,
          limits,
          ai,
          stubAi: stubAi === true,
        },
        {
          started: () => scope.postMessage({ type: 'started' }),
          busy: () => scope.postMessage({ type: 'busy' }),
          step: (step, ms, memory) => scope.postMessage({ type: 'step', step, ms, memory }),
          waiting: (call, waiting, model) => scope.postMessage({ type: 'waiting', call, waiting, model }),
          file: (file) => scope.postMessage({ type: 'file', file }),
          ended: (outcome) => scope.postMessage({ type: 'ended', outcome }),
        },
      )
    } catch (err) {
      scope.postMessage({ type: 'unavailable', message: String((err as Error)?.message ?? err) })
    }
    return
  }
  if (type !== 'run') return
  try {
    const compiled = await engine(module, engineUrl)
    // Waiting for the AI is not the engine's time, as it is not the page's clock's.
    let waited = 0
    let since = 0
    const onWait = (detail: { model?: string }) => {
      since = performance.now()
      scope.postMessage({ type: 'waiting', detail })
    }
    const onResume = () => {
      waited += performance.now() - since
      scope.postMessage({ type: 'resumed' })
    }
    const ask = ai ? asker(ai, { onWait, onResume }) : null
    let began: number | null = null
    const onStarted = () => {
      began = performance.now()
      scope.postMessage({ type: 'started' })
    }
    const outcome = await runDriver(compiled, appDriver, input, limits, { ask, onStarted })
    const ms = began === null ? 0 : Math.round(performance.now() - began - waited)
    scope.postMessage({ type: 'done', outcome, ms })
  } catch (err) {
    scope.postMessage({ type: 'unavailable', message: String((err as Error)?.message ?? err) })
  }
})
