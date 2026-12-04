import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { appDriver, type AppLimits, type AppRunInput } from '../sandbox/app'
import { runDriver, type Ask } from '../sandbox/engine'
import type { SandboxOptions, SandboxResult } from '../sandbox/run'
import { openSession, type SessionCallbacks, type SessionHandle, type SessionOptions } from '../sandbox/sessionRun'
import type { SessionAsk } from '../sandbox/sessionHost'
import { hasJspi, type WaitMode } from '../sandbox/wasi'

/**
 * The sandbox without a worker, for the tests and the eval runner (docs/25-apps.md §9.12): the vendored engine compiled
 * from disk, each run in a fresh instance in this thread. No time limit can stop it – that is the worker's (run.ts) – so
 * only code that ends belongs here. Node only.
 */

const compiled = new Map<string, Promise<WebAssembly.Module>>()

/**
 * The engine, compiled from disk: the pinned file, or the Asyncify file derived from it (docs/30-live-apps.md §5.1) that
 * sessions wait in where there is no JSPI.
 */
export function engineModuleFromDisk(kind: 'pinned' | 'asyncify' = 'pinned'): Promise<WebAssembly.Module> {
  const name = kind === 'asyncify' ? 'qjs-wasi.asyncify.wasm' : 'qjs-wasi.wasm'
  // Under jsdom, import.meta.url is the page's, not a file's: the engine from the project's folder then. Literal paths:
  // Vite rewrites only those.
  const here =
    kind === 'asyncify'
      ? new URL('../sandbox/engine/qjs-wasi.asyncify.wasm', import.meta.url)
      : new URL('../sandbox/engine/qjs-wasi.wasm', import.meta.url)
  const file = here.protocol === 'file:' ? here : resolve(process.cwd(), `src/apps/sandbox/engine/${name}`)
  if (!compiled.has(name)) compiled.set(name, WebAssembly.compile(readFileSync(file)))
  return compiled.get(name)!
}

/** A sandbox as run.ts's, in this thread: `stopped` when the signal is already aborted, otherwise the driver's outcome. */
export function nodeSandbox(
  options: { limits?: Partial<AppLimits>; ask?: Ask | null; onRun?: (input: AppRunInput) => void } = {},
): (request: { input: AppRunInput }, run: SandboxOptions) => Promise<SandboxResult> {
  return async ({ input }, run) => {
    if (run.signal?.aborted) return { status: 'stopped', ms: 0 }
    options.onRun?.(input)
    const module = await engineModuleFromDisk()
    const began = performance.now()
    const outcome = await runDriver(module, appDriver, input, options.limits ?? null, {
      ask: options.ask ?? null,
      onStarted: () => run.onStart?.({ elapsed: () => performance.now() - began }),
    })
    return { status: 'done', outcome, ms: Math.round(performance.now() - began) }
  }
}

/** How sessions wait in Node: JSPI where Node has it (Vitest passes the flag), else the Asyncify file. */
export const nodeSessionMode = (): WaitMode =>
  process.env.PGPM_ENGINE === 'asyncify' || !hasJspi() ? 'asyncify' : 'jspi'

/**
 * A live app's session in this thread (docs/30-live-apps.md §6), as the browser's worker would open it: for the tests,
 * the eval runner and the checks in Node. No step limit – that is the worker's.
 */
export function nodeSession(
  options: { mode?: WaitMode; ask?: SessionAsk | null } = {},
): (
  request: { input: AppRunInput; stubAi?: boolean },
  run: SessionOptions,
  callbacks: SessionCallbacks,
) => Promise<SessionHandle> {
  return async (request, run, callbacks) => {
    const mode = options.mode ?? run.mode ?? nodeSessionMode()
    const module = await engineModuleFromDisk(mode === 'asyncify' ? 'asyncify' : 'pinned')
    return openSession(request, { ...run, mode, inThread: { module, ask: options.ask ?? null } }, callbacks)
  }
}
