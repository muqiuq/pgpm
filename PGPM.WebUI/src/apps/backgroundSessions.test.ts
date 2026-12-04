import { shallowRef } from 'vue'
import { describe, expect, test, vi } from 'vitest'
import { endAll, leave, MAX_BACKGROUND, resume, runningInBackground } from './backgroundSessions'
import type { AppRunner } from './runner'

/** A runner as the registry sees it: its app, its session's state, and what it is told. */
const runner = (id: string, { live = true, background = true, ended = false } = {}) =>
  ({
    app: shallowRef({ id, mode: live ? 'live' : 'run', background }),
    live: shallowRef(live ? { status: shallowRef({ state: ended ? 'ended' : 'running' }) } : null),
    setVisible: vi.fn(),
    dispose: vi.fn(),
  }) as unknown as AppRunner & { setVisible: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }

describe('live apps in the background (docs/30 §6.10)', () => {
  test('a background app’s session is kept hidden when its page is left, and taken back on return', () => {
    const r = runner('a')
    leave('a', r)
    expect(r.dispose).not.toHaveBeenCalled()
    expect(r.setVisible).toHaveBeenLastCalledWith(false)
    expect(runningInBackground()).toEqual(['a'])
    expect(resume('a')).toBe(r)
    expect(r.setVisible).toHaveBeenLastCalledWith(true)
    expect(runningInBackground()).toEqual([])
  })

  test('run apps, live apps without background and ended sessions end with their page', () => {
    for (const r of [runner('b', { live: false }), runner('c', { background: false }), runner('d', { ended: true })]) {
      leave(r.app.value!.id, r)
      expect(r.dispose).toHaveBeenCalled()
    }
    expect(runningInBackground()).toEqual([])
  })

  test(`at most ${MAX_BACKGROUND}: the one kept longest ends; signing out ends all`, () => {
    const all = ['1', '2', '3', '4'].map((id) => runner(id))
    all.forEach((r, i) => leave(String(i + 1), r))
    expect(all[0]!.dispose).toHaveBeenCalled()
    expect(runningInBackground()).toEqual(['2', '3', '4'])
    endAll()
    expect(all.slice(1).every((r) => r.dispose.mock.calls.length === 1)).toBe(true)
    expect(runningInBackground()).toEqual([])
  })
})
