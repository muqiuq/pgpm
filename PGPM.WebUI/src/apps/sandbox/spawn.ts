import engineUrl from './engine/qjs-wasi.wasm?url'
import asyncifyUrl from './engine/qjs-wasi.asyncify.wasm?url'
import { hasJspi, type WaitMode } from './wasi'
import AppWorker from './worker?worker'

/**
 * The app's worker and its engine (docs/25-apps.md §5.1): the worker bundled by Vite from PGPM's own origin (the CSP's
 * `worker-src 'self'`), and the engine compiled once on the page – which needs `'wasm-unsafe-eval'` in `script-src` – and
 * posted to each worker, a fresh instance per run. Loaded lazily by run.ts, so that the tests never load a worker.
 */

export { asyncifyUrl, engineUrl }

let compiled: Promise<WebAssembly.Module | null> | null = null
let compiledAsyncify: Promise<WebAssembly.Module | null> | null = null

/** Compiles the engine, streaming where the server says application/wasm; the bytes otherwise. */
export async function compileEngine(url: string): Promise<WebAssembly.Module> {
  try {
    return await WebAssembly.compileStreaming(fetch(url))
  } catch {
    const response = await fetch(url)
    return WebAssembly.compile(await response.arrayBuffer())
  }
}

/** The engine, compiled once per page; null where it can't be (the worker then compiles it itself, or says why). */
export function engineModule(): Promise<WebAssembly.Module | null> {
  compiled ??= compileEngine(engineUrl).catch(() => {
    compiled = null
    return null
  })
  return compiled
}

/**
 * How a live app's session waits on this browser (docs/30-live-apps.md §5.3): with JSPI and the pinned engine, or with
 * the Asyncify file. `?engine=asyncify` (or `localStorage['pgpm.engine']`) forces the fallback, for the tests and to
 * compare.
 */
export function sessionMode(): WaitMode {
  try {
    const asked =
      new URLSearchParams(globalThis.location?.search ?? '').get('engine') ??
      globalThis.localStorage?.getItem('pgpm.engine')
    if (asked === 'asyncify') return 'asyncify'
  } catch {
    // No location or storage here: as the browser can.
  }
  return hasJspi() ? 'jspi' : 'asyncify'
}

/** The engine a session waits in: compiled once per page, the Asyncify file only where it is needed. */
export function sessionModule(mode: WaitMode): Promise<WebAssembly.Module | null> {
  if (mode === 'jspi') return engineModule()
  compiledAsyncify ??= compileEngine(asyncifyUrl).catch(() => {
    compiledAsyncify = null
    return null
  })
  return compiledAsyncify
}

/** The URL of a mode's engine file, for a worker that has to compile it itself. */
export const sessionEngineUrl = (mode: WaitMode) => (mode === 'jspi' ? engineUrl : asyncifyUrl)

/** A new worker for one run, or one session. */
export function spawnWorker(): Worker {
  return new AppWorker()
}
