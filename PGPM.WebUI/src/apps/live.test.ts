import { describe, expect, test } from 'vitest'
import { VirtualClock } from './live'
import { AppRunner } from './runner'
import type { AppDefinition } from './runs'
import { MemoryScreenCache, MemoryValuesStore } from './stores'
import { nodeSession, nodeSessionMode } from './testing/nodeSandbox'

/** A live app behind its screen (docs/30-live-apps.md §6), through the runner the page uses, on a virtual clock. */
const CODE = `let n = 0
pgpm.render(() => [pgpm.text('n ' + n), pgpm.button('add', 'Add')])
pgpm.on('add', () => { n += 1 })
pgpm.after(5000, () => { n += 100 })`

function make(code = CODE) {
  const clock = new VirtualClock(new Date('2026-12-04T10:00:00Z'))
  const app: AppDefinition = {
    id: 'a',
    code,
    datasets: [],
    flags: { write: false, saveNew: false, delete: false, ai: false },
    timeLimit: 10,
    mode: 'live',
  }
  const runner = new AppRunner(app, {
    data: async () => ({}),
    screens: new MemoryScreenCache(),
    values: new MemoryValuesStore(),
    session: nodeSession(),
    sessionMode: nodeSessionMode,
    clock,
    locale: () => ({ timeZone: 'UTC', language: 'en' }),
  })
  const text = () => String(runner.screen.value[0]?.text ?? '')
  return { runner, clock, app, text, settle: () => runner.live.value!.settled() }
}

describe('a live app behind its screen', () => {
  test('keeps its session and state through a new name, starts anew with new code', async () => {
    const { runner, app, text, settle } = make()
    await runner.open()
    await settle()
    expect(text()).toBe('n 0')
    await runner.press('add')
    await settle()
    expect(text()).toBe('n 1')
    await runner.update({ ...app })
    await settle()
    expect(text()).toBe('n 1')
    await runner.update({ ...app, code: CODE.replace("'n '", "'count '") })
    await settle()
    expect(text()).toBe('count 0')
    runner.dispose()
  })

  test('a one-off timer due while hidden fires once when shown again', async () => {
    const { runner, clock, text, settle } = make()
    await runner.open()
    await settle()
    runner.setVisible(false)
    await clock.advance(6000, settle)
    expect(text()).toBe('n 0')
    runner.setVisible(true)
    await settle()
    expect(text()).toBe('n 100')
    expect(runner.live.value!.timerList()).toEqual([])
    runner.dispose()
  })
})
