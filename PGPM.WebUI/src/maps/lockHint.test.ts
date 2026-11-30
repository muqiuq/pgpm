import { describe, expect, it } from 'vitest'
import { LOCK_HINT_PRESSES, LOCK_HINT_WINDOW_MS, NO_STREAK, nextStreak, type LockStreak } from './lockHint'

/** Presses on `id` every `gap` ms from 0: whether the last one shows the hint. */
function presses(count: number, gap: number, id = 'frame', start: LockStreak = NO_STREAK) {
  let streak = start
  let show = false
  for (let i = 0; i < count; i++) ({ streak, show } = nextStreak(streak, id, i * gap))
  return { streak, show }
}

describe('the lock hint’s threshold (doc 24 §5.1)', () => {
  it('is 10 presses on the same element within 8 s', () => {
    expect([LOCK_HINT_PRESSES, LOCK_HINT_WINDOW_MS]).toEqual([10, 8000])
    expect(presses(9, 500).show).toBe(false)
    expect(presses(10, 500).show).toBe(true)
    // The window slides: 10 presses spread over 9 s are too slow.
    expect(presses(10, 1000).show).toBe(false)
    expect(presses(10, 800).show).toBe(true)
  })

  it('starts over with a press elsewhere or on another element', () => {
    let { streak } = presses(9, 100)
    ;({ streak } = nextStreak(streak, null, 1000))
    expect(streak).toEqual(NO_STREAK)
    ;({ streak } = presses(9, 100))
    const other = nextStreak(streak, 'another', 1000)
    expect(other).toEqual({ streak: { elementId: 'another', times: [1000] }, show: false })
  })

  it('keeps only the presses it needs', () => {
    expect(presses(25, 10).streak.times).toHaveLength(LOCK_HINT_PRESSES)
  })
})
