import type { Declaration } from './elements/registry'
import type { OutputLine, RunError, Trigger } from './sandbox/app'

/**
 * Where an app's state is kept between runs and openings (docs/25-apps.md §5.2):
 *
 * - **The last screen, per device** ({@link ScreenCache}): it shows the viewer's data, so it never leaves their device;
 *   shown at once on opening, then the `open` run replaces it. IndexedDB in the app (not synced); in memory here.
 * - **Input values and `keep` values, per user** ({@link AppValuesStore}): they follow the user to their other devices
 *   (`user_settings` `app:<id>`), never another user's. In memory here; the app wires `user_settings`.
 */

/** A run as the screen remembers it: PLM's `last_run`, without what only that moment had (proposals, files). */
export interface LastRun {
  at: string
  ms: number | null
  trigger: Trigger
  button: string
  status: 'ok' | 'error' | 'timeout'
  screen: Declaration[]
  output: OutputLine[]
  error: RunError | null
}

export interface ScreenCache {
  get(appId: string): Promise<LastRun | null>
  set(appId: string, run: LastRun): Promise<void>
}

/** What a user typed on an app's screen, and what its runs kept. */
export interface AppValues {
  /** The raw values typed, by input name: text, numbers and flags. */
  values: Record<string, string | number | boolean>
  /** The values pgpm.keep() carried, by name (a good run's). */
  kept: Record<string, unknown>
}

export interface AppValuesStore {
  load(appId: string): Promise<AppValues>
  save(appId: string, values: AppValues): Promise<void>
}

export const emptyValues = (): AppValues => ({ values: {}, kept: {} })

/** The last screens in memory: for the dev page and the tests. */
export class MemoryScreenCache implements ScreenCache {
  private readonly runs = new Map<string, LastRun>()

  async get(appId: string) {
    return this.runs.get(appId) ?? null
  }

  async set(appId: string, run: LastRun) {
    this.runs.set(appId, structuredClone(run))
  }
}

/** The values in memory: for the dev page and the tests. */
export class MemoryValuesStore implements AppValuesStore {
  private readonly saved = new Map<string, AppValues>()

  async load(appId: string) {
    return structuredClone(this.saved.get(appId) ?? emptyValues())
  }

  async save(appId: string, values: AppValues) {
    this.saved.set(appId, structuredClone(values))
  }
}
