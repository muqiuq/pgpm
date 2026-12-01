import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { appDriver, type AppLimits, type AppRunInput } from '../sandbox/app'
import { runDriver, type Ask } from '../sandbox/engine'
import type { SandboxOptions, SandboxResult } from '../sandbox/run'

/**
 * The sandbox without a worker, for the tests and the eval runner (docs/25-apps.md §9.12): the vendored engine compiled
 * from disk, each run in a fresh instance in this thread. No time limit can stop it – that is the worker's (run.ts) – so
 * only code that ends belongs here. Node only.
 */

let compiled: Promise<WebAssembly.Module> | null = null

export function engineModuleFromDisk(): Promise<WebAssembly.Module> {
  // Under jsdom, import.meta.url is the page's, not a file's: the engine from the project's folder then.
  const here = new URL('../sandbox/engine/qjs-wasi.wasm', import.meta.url)
  const file = here.protocol === 'file:' ? here : resolve(process.cwd(), 'src/apps/sandbox/engine/qjs-wasi.wasm')
  compiled ??= WebAssembly.compile(readFileSync(file))
  return compiled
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
