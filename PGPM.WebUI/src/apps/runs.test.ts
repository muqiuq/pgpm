import { describe, expect, it } from 'vitest'
import { codeFrame, interpret, NOTHING_NOTE, outputOpens, runInput, timeoutNote } from './runs'
import type { Declaration } from './elements/registry'
import type { AppOutcome } from './sandbox/app'
import type { SandboxResult } from './sandbox/run'

/** What a run comes to on the screen (docs/25-apps.md §5.2; PLM's runFromOutcome). */

const previous: Declaration[] = [
  { kind: 'heading', text: 'Before' },
  { kind: 'keep', name: 'k', value: 1 },
]
const done = (outcome: Partial<AppOutcome>): SandboxResult => ({
  status: 'done',
  ms: 12,
  outcome: {
    status: 'ok',
    ui: null,
    output: [],
    proposals: [],
    files: [],
    error: null,
    questions: 0,
    ...outcome,
  },
})

describe('interpret', () => {
  it('takes a good run’s screen, proposals, files and kept values', () => {
    const r = interpret(
      done({
        ui: [
          { kind: 'heading', text: 'After', line: 1 },
          { kind: 'keep', name: 'k', value: 2, line: 2 },
        ],
        proposals: [{ kind: 'delete', id: 'a', line: 3 }],
        files: [{ name: 'a.csv', mime: 'text/csv', text: 'x' }],
      }),
      { previous, kept: { k: 1 }, limit: 10 },
    )
    expect(r.status).toBe('ok')
    expect(r.screen.map((d) => d.kind)).toEqual(['heading', 'keep'])
    expect(r.kept).toEqual({ k: 2 })
    expect(r.proposals).toHaveLength(1)
    expect(r.files).toHaveLength(1)
    expect(outputOpens(r)).toBe(false)
  })

  it('makes an element left out the run’s error, and a failed run keep the last kept values and offer nothing', () => {
    const r = interpret(
      done({
        ui: [{ kind: 'value', line: 4 }],
        proposals: [{ kind: 'delete', id: 'a', line: 3 }],
        files: [{ name: 'a.csv', mime: 'text/csv', text: 'x' }],
      }),
      { previous, kept: { k: 1 }, limit: 10 },
    )
    expect(r.status).toBe('error')
    expect(r.error).toEqual({ message: expect.stringContaining('label must be text'), line: 4, column: null })
    expect(r.proposals).toEqual([])
    expect(r.kept).toEqual({ k: 1 })
    expect(r.output.map((l) => l.text)).toEqual([
      expect.stringContaining('It is left out'),
      '1 proposal discarded because the run failed.',
      '1 file discarded because the run failed.',
    ])
    expect(outputOpens(r)).toBe(true)
  })

  it('keeps the screen before a run that failed before declaring one, or timed out', () => {
    const failed = interpret(done({ status: 'error', error: { message: 'x', line: 2, column: 3 } }), {
      previous,
      kept: {},
      limit: 10,
    })
    expect(failed.screen).toEqual(previous)
    const late = interpret({ status: 'timeout', ms: 10000 }, { previous, kept: {}, limit: 10 })
    expect(late.status).toBe('timeout')
    expect(late.screen).toEqual(previous)
    expect(late.message).toBe(timeoutNote(10))
  })

  it('keeps nothing of a stop or an engine that could not run', () => {
    expect(interpret({ status: 'stopped', ms: 3 }, { previous, kept: {}, limit: 10 })).toMatchObject({
      status: null,
      message: 'Stopped. Nothing was kept.',
      screen: previous,
    })
    expect(
      interpret({ status: 'unavailable', ms: 0, message: 'No wasm' }, { previous, kept: {}, limit: 10 }).message,
    ).toBe('No wasm')
  })

  it('says so when a run came to nothing', () => {
    const r = interpret(done({}), { previous: [], kept: {}, limit: 10 })
    expect(r.output).toEqual([{ level: 'note', text: NOTHING_NOTE }])
    expect(outputOpens(r)).toBe(true)
  })
})

describe('runInput', () => {
  it('hands a run its inputs, flags, data and the user’s time', () => {
    const { input, missing } = runInput(
      {
        id: 'a',
        code: 'x',
        datasets: ['items'],
        flags: { write: true, saveNew: false, delete: false, ai: false },
        timeLimit: 10,
      },
      { trigger: 'press', button: 'go' },
      { screen: [{ kind: 'textInput', name: 't', required: true }], values: {}, kept: { k: 1 } },
      { items: '[]' },
      { locale: { timeZone: 'Europe/Zurich', language: 'de-CH' }, online: true, at: new Date('2026-11-30T23:30:00Z') },
    )
    expect(missing).toEqual(['t'])
    expect(input).toMatchObject({
      code: 'x',
      trigger: 'press',
      button: 'go',
      inputs: { t: '', k: 1 },
      today: '2026-12-01',
      timeZone: 'Europe/Zurich',
      data: { items: '[]' },
      format: { decimal: '.', dateOrder: 'dmy', dateSeparator: '.' },
    })
    expect(input.now).toBe('2026-12-01T00:30:00+01:00')
  })
})

describe('codeFrame', () => {
  it('numbers the lines around an error and marks its column', () => {
    expect(codeFrame('a\nb\nconst x = y\nd\ne\nf', 3, 11)).toBe(
      ['  1 | a', '  2 | b', '> 3 | const x = y', '    |           ^', '  4 | d', '  5 | e'].join('\n'),
    )
    expect(codeFrame('a', null)).toBe('')
  })
})
