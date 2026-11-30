/**
 * When the lock hint shows (doc 24 §5.1): someone keeps pressing an element of a locked layer and nothing moves. Pure, so
 * that it is tested without a canvas, as culling.ts is.
 */

/** Presses on the same locked element … */
export const LOCK_HINT_PRESSES = 10
/** … within this many milliseconds (a sliding window: the last presses span at most this). */
export const LOCK_HINT_WINDOW_MS = 8000

export interface LockStreak {
  /** The locked element pressed; null: none. */
  elementId: string | null
  /** When it was pressed, oldest first, within the window. */
  times: readonly number[]
}

export const NO_STREAK: LockStreak = { elementId: null, times: [] }

/**
 * The streak after a press: on `elementId` (a locked element the press counted for), or null for a press that counts for
 * nothing – which starts over, as a press on another element does. `show` once the last {@link LOCK_HINT_PRESSES} presses
 * fall within {@link LOCK_HINT_WINDOW_MS}.
 */
export function nextStreak(
  streak: LockStreak,
  elementId: string | null,
  now: number,
): { streak: LockStreak; show: boolean } {
  if (!elementId) return { streak: NO_STREAK, show: false }
  const before = streak.elementId === elementId ? streak.times : []
  const times = [...before, now].filter((t) => now - t <= LOCK_HINT_WINDOW_MS).slice(-LOCK_HINT_PRESSES)
  return { streak: { elementId, times }, show: times.length >= LOCK_HINT_PRESSES }
}
