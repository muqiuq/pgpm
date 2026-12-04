import type { AppRunner } from './runner'

/**
 * Live apps that run in the background (docs/30-live-apps.md §6.10): a live app with `settings.background` keeps its
 * session when its page is left – its runner is kept here, hidden, its timers going on – and its page takes it back on
 * return. Per tab, at most {@link MAX_BACKGROUND}: a fourth ends the one kept longest. Closing the tab ends them all;
 * nothing runs while no PGPM tab is open.
 */

export const MAX_BACKGROUND = 3

const kept = new Map<string, AppRunner>()

/** A page leaves its live app: kept running when it runs in the background, ended otherwise. */
export function leave(appId: string, runner: AppRunner): void {
  const app = runner.app.value
  if (app?.mode !== 'live' || !app.background || runner.live.value?.status.value.state === 'ended') {
    runner.dispose()
    return
  }
  runner.setVisible(false)
  kept.delete(appId)
  kept.set(appId, runner)
  while (kept.size > MAX_BACKGROUND) {
    const [oldest, old] = kept.entries().next().value as [string, AppRunner]
    kept.delete(oldest)
    old.dispose()
  }
}

/** A page opens a live app: its session from the background, if one runs there (then shown again). */
export function resume(appId: string): AppRunner | null {
  const runner = kept.get(appId) ?? null
  if (!runner) return null
  kept.delete(appId)
  runner.setVisible(true)
  return runner
}

/** The apps running in the background in this tab. */
export const runningInBackground = (): string[] => [...kept.keys()]

/** Signing out ends them. */
export function endAll(): void {
  for (const runner of kept.values()) runner.dispose()
  kept.clear()
}
