import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppRunner, DATA_SETTLE_MS, type RunnerEnv } from './runner'
import type { AppDefinition } from './runs'
import type { AppRunInput } from './sandbox/app'
import type { SandboxResult } from './sandbox/run'
import { MemoryScreenCache, MemoryValuesStore } from './stores'
import { nodeSandbox } from './testing/nodeSandbox'

/**
 * What runs an app behind its screen (docs/25-apps.md §5.2): runs on opening, on an input's change and on the data's,
 * besides PLM's presses; writes only in a press; the last screen at once; values and kept values per user; a failed run
 * keeps the last good screen; three timeouts in a row stop the data's runs.
 */

const app = (code: string, extra: Partial<AppDefinition> = {}): AppDefinition => ({
  id: 'a1',
  code,
  datasets: ['items'],
  flags: { write: true, saveNew: false, delete: false, ai: false },
  timeLimit: 10,
  ...extra,
})

function env(extra: Partial<RunnerEnv> = {}, runs: AppRunInput[] = []): RunnerEnv {
  return {
    data: async () => ({ items: JSON.stringify([{ id: 'p1', title: 'Pilot' }]) }),
    screens: new MemoryScreenCache(),
    values: new MemoryValuesStore(),
    sandbox: nodeSandbox({ onRun: (input) => runs.push(input) }),
    locale: () => ({ timeZone: 'UTC', language: 'en' }),
    online: () => true,
    ...extra,
  }
}

const kinds = (runner: AppRunner) => runner.screen.value.map((d) => d.kind)

afterEach(() => vi.useRealTimers())

describe('AppRunner', () => {
  it('shows the device’s last screen at once, then the opening run’s', async () => {
    const screens = new MemoryScreenCache()
    await screens.set('a1', {
      at: '2026-11-30T10:00:00Z',
      ms: 5,
      trigger: 'open',
      button: 'run',
      status: 'ok',
      screen: [{ kind: 'heading', text: 'Cached' }],
      output: [],
      error: null,
    })
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    const runner = new AppRunner(
      app("pgpm.ui([pgpm.heading('Fresh: ' + pgpm.data.items.length)])"),
      env({ screens, data: async () => (await gate, { items: '[{"id":"x"}]' }) }),
    )
    const opened = runner.open()
    await vi.waitFor(() => expect(runner.screen.value).toEqual([{ kind: 'heading', text: 'Cached' }]))
    expect(runner.phase.value).toBe('ready')
    release()
    await opened
    expect(runner.screen.value).toEqual([{ kind: 'heading', text: 'Fresh: 1', line: 1 }])
    expect((await screens.get('a1'))?.screen[0]).toMatchObject({ text: 'Fresh: 1' })
  })

  it('runs again when an input changes, unless it says runs: false, and presses its onChange', async () => {
    const runs: AppRunInput[] = []
    const runner = new AppRunner(
      app(
        [
          "pgpm.ui([pgpm.textInput('q', 'Search'), pgpm.textInput('note', 'Note', { runs: false }),",
          " pgpm.checkbox('flag', 'Flag', { onChange: 'flagged' }), pgpm.text('q=' + (pgpm.inputs.q ?? ''))])",
          "pgpm.on('flagged', () => {})",
        ].join('\n'),
      ),
      env({}, runs),
    )
    await runner.open()
    await runner.change('q', 'pil', false)
    expect(runs).toHaveLength(1)
    await runner.change('q', 'pil', true)
    expect(runs.at(-1)).toMatchObject({ trigger: 'input', changed: 'q', inputs: { q: 'pil' } })
    expect(runner.screen.value.at(-1)).toMatchObject({ kind: 'text', text: 'q=pil' })
    await runner.change('note', 'x', true)
    expect(runs).toHaveLength(2)
    await runner.change('flag', true, true)
    expect(runs.at(-1)).toMatchObject({ trigger: 'press', button: 'flagged', changed: 'flag' })
  })

  it('refuses a press with a required input empty, before anything runs', async () => {
    const runs: AppRunInput[] = []
    const runner = new AppRunner(
      app(
        "pgpm.ui([pgpm.textInput('who', 'Who', { required: true }), pgpm.button('go', 'Go')]); pgpm.on('go', () => {})",
      ),
      env({}, runs),
    )
    await runner.open()
    await runner.press('go')
    expect(runs).toHaveLength(1)
    expect(runner.output.value.at(-1)).toEqual({ level: 'note', text: 'A required input is empty: Who. Nothing ran.' })
    expect(runner.outputOpen.value).toBe(true)
  })

  it('writes only in a press: opening never changes anything, a press proposes', async () => {
    const code =
      "pgpm.ui([pgpm.button('go', 'Go')]); pgpm.on('go', () => pgpm.update('p1', { title: 'B' })); if (pgpm.inputs.bad) pgpm.update('p1', {})"
    const runner = new AppRunner(app(code), env())
    await runner.open()
    expect(runner.failure.value).toBeNull()
    await runner.press('go')
    expect(runner.proposals.value).toEqual([{ kind: 'update', id: 'p1', patch: { title: 'B' }, line: 1 }])
    expect(runner.unfinished.value).toBe(true)
  })

  it('keeps the last good screen under the failure strip', async () => {
    const runner = new AppRunner(app("pgpm.ui([pgpm.heading('Good')])"), env())
    await runner.open()
    await runner.update(app("pgpm.ui([pgpm.heading('x')]); pgpm.update('p1', { title: 'B' })"))
    expect(kinds(runner)).toEqual(['heading'])
    expect(runner.screen.value[0]).toMatchObject({ text: 'Good' })
    expect(runner.failure.value).toMatchObject({
      status: 'error',
      message: expect.stringContaining('only works when a button is pressed'),
      line: 1,
    })
  })

  it('carries kept values to the next run, per user, only from a good run', async () => {
    const values = new MemoryValuesStore()
    const code = [
      'const n = (pgpm.inputs.n ?? 0) + 1',
      "pgpm.ui([pgpm.keep('n', n), pgpm.button('next', 'Next'), pgpm.button('fail', 'Fail')])",
      "pgpm.on('next', () => {})",
      "pgpm.on('fail', () => { throw new Error('no') })",
    ].join('\n')
    const runner = new AppRunner(app(code), env({ values }))
    await runner.open()
    await runner.press('next')
    expect(runner.kept.value).toEqual({ n: 2 })
    await runner.press('fail')
    expect(runner.kept.value).toEqual({ n: 2 })
    expect((await values.load('a1')).kept).toEqual({ n: 2 })
  })

  it('runs again 2 s after the data changed, only while visible, and stops after three timeouts', async () => {
    vi.useFakeTimers()
    let onChange: () => void = () => {}
    const triggers: string[] = []
    let result: SandboxResult = {
      status: 'done',
      ms: 1,
      outcome: { status: 'ok', ui: [], output: [], proposals: [], files: [], error: null, questions: 0 },
    }
    const runner = new AppRunner(
      app(''),
      env({
        watch: (_names, change) => {
          onChange = change
          return () => {}
        },
        sandbox: async ({ input }) => {
          triggers.push(input.trigger)
          return result
        },
      }),
    )
    const opened = runner.open()
    await vi.advanceTimersByTimeAsync(300)
    await opened
    onChange()
    onChange()
    await vi.advanceTimersByTimeAsync(DATA_SETTLE_MS - 100)
    expect(triggers).toEqual(['open'])
    await vi.advanceTimersByTimeAsync(400)
    expect(triggers).toEqual(['open', 'data'])
    expect(runner.updatedAt.value).not.toBeNull()

    runner.setVisible(false)
    onChange()
    await vi.advanceTimersByTimeAsync(DATA_SETTLE_MS * 2)
    expect(triggers).toHaveLength(2)
    runner.setVisible(true)
    await vi.advanceTimersByTimeAsync(DATA_SETTLE_MS + 300)
    expect(triggers).toHaveLength(3)

    result = { status: 'timeout', ms: 10000 }
    for (let i = 0; i < 3; i++) {
      onChange()
      await vi.advanceTimersByTimeAsync(DATA_SETTLE_MS + 300)
    }
    expect(runner.dataStopped.value).toBe(true)
    onChange()
    await vi.advanceTimersByTimeAsync(DATA_SETTLE_MS + 300)
    expect(triggers).toHaveLength(6)
  })

  it('stops a press when the same button is pressed again, keeping nothing of it', async () => {
    let finish: (r: SandboxResult) => void = () => {}
    let signal: AbortSignal | undefined
    let started = 0
    const runner = new AppRunner(
      app(''),
      env({
        sandbox: (_request, options) => {
          signal = options.signal
          started += 1
          return new Promise<SandboxResult>((resolve) => {
            finish = resolve
            options.signal?.addEventListener('abort', () => resolve({ status: 'stopped', ms: 1 }))
          })
        },
      }),
    )
    const opened = runner.open()
    await vi.waitFor(() => expect(signal).toBeDefined())
    finish({
      status: 'done',
      ms: 1,
      outcome: {
        status: 'ok',
        ui: [{ kind: 'button', name: 'go', label: 'Go' }],
        output: [],
        proposals: [],
        files: [],
        error: null,
        questions: 0,
      },
    })
    await opened
    const pressed = runner.press('go')
    // The press's engine has started (Stop before it is the test below).
    await vi.waitFor(() => expect(started).toBe(2))
    await runner.press('go')
    await pressed
    expect(signal?.aborted).toBe(true)
    expect(runner.output.value.at(-1)).toEqual({ level: 'note', text: 'Stopped. Nothing was kept.' })
    expect(kinds(runner)).toEqual(['button'])
  })
  describe('offline (doc 28)', () => {
    it('runs without a server dataset it could not have, stops only where the app reads it, and again once online', async () => {
      const runs: AppRunInput[] = []
      const runner = new AppRunner(
        app(
          `pgpm.ui([pgpm.heading('Items: ' + pgpm.data.items.length)]); if (pgpm.data.history.length) pgpm.print('x')`,
          {
            datasets: ['items', 'history'],
          },
        ),
        // As AppView's lenient textsOf: the history couldn't be read, so it is left out.
        env({}, runs),
      )
      await runner.open()
      expect(runs[0]!.unavailable).toEqual(['history'])
      expect(runner.failure.value?.message).toMatch(/pgpm\.data\.history needs a connection/)
      expect(runner.failure.value?.connection).toBe(true)

      // The connection's return: the app runs again once the data settles (real time, the engine doesn't take fakes).
      window.dispatchEvent(new Event('online'))
      await vi.waitFor(() => expect(runs).toHaveLength(2), { timeout: DATA_SETTLE_MS + 3000 })
      runner.dispose()
    })

    it('an app that reads only the device data runs as usual without the server datasets', async () => {
      const runs: AppRunInput[] = []
      const runner = new AppRunner(
        app(`pgpm.ui([pgpm.heading('Items: ' + pgpm.data.items.length)])`, { datasets: ['items', 'audit'] }),
        env({}, runs),
      )
      await runner.open()
      expect(runs[0]!.unavailable).toEqual(['audit'])
      expect(runner.failure.value).toBeNull()
      expect(kinds(runner)).toEqual(['heading'])
      runner.dispose()
    })

    it('Stop works while the data is still being prepared: the engine never starts', async () => {
      const sandbox = vi.fn()
      const runner = new AppRunner(app(''), env({ data: () => new Promise(() => {}), sandbox }))
      const opened = runner.open()
      await vi.waitFor(() => expect(runner.running.value).not.toBeNull())
      runner.stop()
      await opened
      expect(sandbox).not.toHaveBeenCalled()
      expect(runner.running.value).toBeNull()
      expect(runner.failure.value).toBeNull()
      expect(runner.output.value.at(-1)).toEqual({ level: 'note', text: 'Stopped. Nothing was kept.' })
    })

    it('a dataset that could not be read at all marks the failure as a connection failure', async () => {
      const runner = new AppRunner(
        app(''),
        env({
          data: () => Promise.reject(new Error('Needs a connection: history.')),
        }),
      )
      await runner.open()
      expect(runner.failure.value).toMatchObject({ status: 'unavailable', connection: true })
    })
  })
})
