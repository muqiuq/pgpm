import { describe, expect, test } from 'vitest'
import { engineModuleFromDisk } from '../testing/nodeSandbox'
import type { AppOutcome, SessionEvent, SessionStep } from './app'
import { startSessionHost, type SessionAsk } from './sessionHost'
import { hasJspi, type WaitMode } from './wasi'

/** A session in this thread: its steps as they come, events sent, its end awaited. */
function session(
  code: string,
  mode: WaitMode,
  { ask = null as SessionAsk | null, data = {} as Record<string, string> } = {},
) {
  const steps: SessionStep[] = []
  let waiter: (() => void) | null = null
  let ended: AppOutcome | null = null
  let endedResolve: (o: AppOutcome) => void = () => {}
  const end = new Promise<AppOutcome>((r) => (endedResolve = r))
  const ready = engineModuleFromDisk(mode === 'asyncify' ? 'asyncify' : 'pinned').then((module) =>
    startSessionHost(
      {
        module,
        mode,
        ask,
        input: {
          code,
          mode: 'live',
          engine: mode,
          trigger: 'open',
          data,
          permissions: { write: true, ai: true },
          now: '2026-12-04T10:00:00Z',
          today: '2026-12-04',
        },
      },
      {
        started: () => {},
        busy: () => {},
        step: (s) => {
          steps.push(s)
          waiter?.()
        },
        waiting: () => {},
        file: () => {},
        ended: (o) => {
          ended = o
          endedResolve(o)
          waiter?.()
        },
      },
    ),
  )
  const stepsFor = async (n: number) => {
    while (steps.length < n && !ended) await new Promise<void>((r) => (waiter = r))
    return steps
  }
  return {
    steps,
    stepsFor,
    send: async (event: SessionEvent) => (await ready).send(event),
    end,
  }
}

/** The screen as it stands after `steps`: the last one that drew. */
const shown = (steps: SessionStep[]) => texts(steps.findLast((st) => st.ui !== null))

const texts = (step: SessionStep | undefined) =>
  (step?.ui ?? []).map((d) =>
    String((d as { text?: unknown; value?: unknown }).text ?? (d as { value?: unknown }).value ?? ''),
  )

const modes: WaitMode[] = hasJspi() ? ['jspi', 'asyncify'] : ['asyncify']

describe.each(modes)('a live app’s session (%s)', (mode) => {
  test('runs its top level once, then a step per event, drawing again from pgpm.render', async () => {
    const s = session(
      `let n = 0
       pgpm.render(() => [pgpm.text('count ' + n)])
       pgpm.on('add', (ev) => { n += 1 })`,
      mode,
    )
    expect(texts((await s.stepsFor(1))[0])).toEqual(['count 0'])
    await s.send({ type: 'press', press: 1, button: 'add' })
    await s.send({ type: 'press', press: 2, button: 'add' })
    const steps = await s.stepsFor(3)
    expect(texts(steps[2])).toEqual(['count 2'])
    expect(steps[1]!.presses).toEqual([{ id: 1, button: 'add', status: 'ok', proposals: [] }])
    await s.send({ type: 'stop' })
    expect((await s.end).status).toBe('ok')
  })

  test('timers are set with the page, fire as events, and are raised to a second', async () => {
    const s = session(
      `let ticks = 0
       pgpm.render(() => [pgpm.text('ticks ' + ticks)])
       const id = pgpm.every(10, () => { ticks += 1 })`,
      mode,
    )
    const [first] = await s.stepsFor(1)
    expect(first!.timers.set).toEqual([{ id: 1, ms: 1000, repeat: true }])
    expect(first!.output.some((o) => /waits 1000/.test(o.text))).toBe(true)
    await s.send({ type: 'timer', id: 1 })
    await s.send({ type: 'timer', id: 1 })
    expect(texts((await s.stepsFor(3))[2])).toEqual(['ticks 2'])
    await s.send({ type: 'stop' })
    await s.end
  })

  test('an error in a handler is the step’s, and the session goes on', async () => {
    const s = session(
      `let n = 0
       pgpm.render(() => [pgpm.text('n ' + n)])
       pgpm.on('boom', () => { throw new Error('nope') })
       pgpm.on('add', () => { n += 1 })`,
      mode,
    )
    await s.stepsFor(1)
    await s.send({ type: 'press', press: 1, button: 'boom' })
    await s.send({ type: 'press', press: 2, button: 'add' })
    const steps = await s.stepsFor(3)
    expect(steps[1]!.error?.message).toBe('Error: nope')
    expect(steps[1]!.presses[0]!.status).toBe('error')
    expect(steps[2]!.error).toBeNull()
    expect(texts(steps[2])).toEqual(['n 1'])
    await s.send({ type: 'stop' })
    await s.end
  })

  test('abilities are a press’s: ev proposes, and they end with its handler', async () => {
    const s = session(
      `let saved = null
       pgpm.render(() => [pgpm.text('ok')])
       pgpm.on('save', (ev) => { ev.update('i1', { title: 'New' }); saved = ev })
       pgpm.on('late', () => { saved.update('i1', { title: 'Later' }) })`,
      mode,
      { data: { items: JSON.stringify([{ id: 'i1', title: 'Old' }]) } },
    )
    await s.stepsFor(1)
    await s.send({ type: 'press', press: 1, button: 'save' })
    await s.send({ type: 'press', press: 2, button: 'late' })
    const steps = await s.stepsFor(3)
    expect(steps[1]!.presses[0]!.proposals).toEqual([{ kind: 'update', id: 'i1', patch: { title: 'New' }, line: 3 }])
    expect(steps[2]!.error?.message).toMatch(/this press has ended/)
    await s.send({ type: 'stop' })
    await s.end
  })

  test('pgpm has no press abilities in a live app, and timers wait for the page', async () => {
    const s = session(
      `pgpm.render(() => [pgpm.text(typeof pgpm.update + ' ' + typeof pgpm.ai + ' ' + typeof pgpm.every + ' ' + pgpm.mode)])`,
      mode,
    )
    expect(texts((await s.stepsFor(1))[0])).toEqual(['undefined undefined function live'])
    await s.send({ type: 'stop' })
    await s.end
  })

  test('a streamed answer arrives in parts, each a step that draws', async () => {
    const ask: SessionAsk = async (call, reply) => {
      for (const part of ['Hel', 'lo']) reply({ type: 'reply', id: call.id, part })
      reply({ type: 'reply', id: call.id, done: true, ok: true, text: 'Hello' })
    }
    const s = session(
      `let text = ''
       pgpm.render(() => [pgpm.text('[' + text + ']')])
       pgpm.on('ask', async (ev) => {
         const answer = ev.ai.stream({ messages: [{ role: 'user', text: 'Hi' }] })
         for await (const part of answer) text += part
         text += answer.ok ? '!' : '?'
       })`,
      mode,
      { ask },
    )
    await s.stepsFor(1)
    await s.send({ type: 'press', press: 1, button: 'ask' })
    const steps = await s.stepsFor(5)
    const all = steps.flatMap((st) => texts(st))
    expect(all).toContain('[Hel]')
    expect(all.at(-1)).toBe('[Hello!]')
    await s.send({ type: 'stop' })
    await s.end
  })

  test('waits many times without growing into the program’s memory', async () => {
    const s = session(
      `let kept = []
       pgpm.render(() => [pgpm.text('kept ' + kept.length + ' ' + kept[kept.length - 1]?.length)])
       pgpm.every(1000, () => { kept.push('x'.repeat(10000)); if (kept.length > 50) kept.shift() })`,
      mode,
    )
    await s.stepsFor(1)
    for (let i = 0; i < 300; i++) await s.send({ type: 'timer', id: 1 })
    const steps = await s.stepsFor(301)
    expect(shown(steps)).toEqual(['kept 50 10000'])
    await s.send({ type: 'stop' })
    await s.end
  })
})
