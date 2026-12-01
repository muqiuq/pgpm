import engineUrl from './engine/qjs-wasi.wasm?url'
import AppWorker from './worker?worker'

/**
 * The app's worker and its engine (docs/25-apps.md §5.1): the worker bundled by Vite from PGPM's own origin (the CSP's
 * `worker-src 'self'`), and the engine compiled once on the page – which needs `'wasm-unsafe-eval'` in `script-src` – and
 * posted to each worker, a fresh instance per run. Loaded lazily by run.ts, so that the tests never load a worker.
 */

export { engineUrl }

let compiled: Promise<WebAssembly.Module | null> | null = null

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

/** A new worker for one run. */
export function spawnWorker(): Worker {
  return new AppWorker()
}
