import { describe, expect, test } from 'vitest'
import { runForAgent } from './agent'
import type { LiveCheck } from './agentLive'
import { nodeSession, nodeSessionMode } from './testing/nodeSandbox'
import { STUB_ANSWER } from './sandbox/sessionHost'

const env = {
  data: async () => ({ items: JSON.stringify([{ id: 'i1', title: 'Alpha' }]) }),
  session: nodeSession(),
  sessionMode: nodeSessionMode,
  locale: { timeZone: 'UTC', language: 'en' },
  at: new Date('2026-12-04T10:00:00Z'),
}

const live = (code: string, probe: unknown[] = [], flags = {}) =>
  runForAgent({ code, mode: 'live', datasets: ['items'], probe: probe as never, flags }, env) as Promise<
    Awaited<ReturnType<typeof runForAgent>> & LiveCheck
  >

describe('the AI’s check of a live app (docs/30 §8.5)', () => {
  test('a minute on the virtual clock fires a minute of timers, in milliseconds', async () => {
    const started = performance.now()
    const result = await live(
      `let ticks = 0
       pgpm.render(() => [pgpm.text('Ticks: ' + ticks)])
       pgpm.every(10000, () => { ticks += 1 })`,
      [{ wait: 60000 }],
    )
    expect(performance.now() - started).toBeLessThan(5000)
    expect(result.mode).toBe('live')
    expect(result.status).toBe('ok')
    expect(result.screenText).toContain('Ticks: 6')
    expect(result.timers).toEqual([{ every: 10000 }])
    // The timeline keeps 10 steps: the opening, then the timers at their virtual times.
    expect(result.timeline.filter((t) => t.event === 'timer').map((t) => t.at)).toEqual([
      10000, 20000, 30000, 40000, 50000, 60000,
    ])
    expect(result.steps[0]!.changes).toContain('text "Ticks: 6"')
  })

  test('a dashboard that doesn’t tick is noticed', async () => {
    const result = await live(`pgpm.render(() => [pgpm.text('Fixed')]); pgpm.every(1000, () => {})`, [{ wait: 5000 }])
    expect(result.warnings.join('\n')).toMatch(/didn’t change in 3 timer steps/)
  })

  test('a press proposes through ev, asks the stub AI, and confirms as the probe says', async () => {
    const code = `let said = ''
      pgpm.render(() => [pgpm.text('Said: ' + said), pgpm.button('go', 'Go')])
      pgpm.on('go', async (ev) => {
        if (!(await ev.confirm('Sure?'))) { said = 'no'; return }
        for await (const part of ev.ai.stream('Hi')) said += part
        ev.update('i1', { title: 'Beta' })
      })`
    const yes = await live(code, [{ press: 'go' }], { write: true, ai: true })
    expect(yes.screenText).toContain(`Said: ${STUB_ANSWER}`)
    expect(yes.steps[0]!.proposals).toEqual(['would update i1: { title: "Beta" }'])
    const no = await live(code, [{ confirm: false }, { press: 'go' }], { write: true, ai: true })
    expect(no.screenText).toContain('Said: no')
    expect(no.steps[1]!.proposals).toEqual([])
  })

  test('an error in a timer is on the timeline, and the session goes on', async () => {
    const result = await live(
      `let n = 0
       pgpm.render(() => [pgpm.text('n ' + n)])
       pgpm.every(1000, () => { n += 1; if (n === 2) throw new Error('second') })`,
      [{ wait: 3000 }],
    )
    expect(result.timeline.some((t) => t.note === 'Error: second')).toBe(true)
    expect(result.screenText).toContain('n 3')
  })
})
