import { describe, expect, it } from 'vitest'
import { checkScreen, collectInputs, declaredFiles, readFile, windows1252 } from './screen'
import type { Declaration } from './elements/registry'

/** The screen a run declared and the values on it (docs/25-apps.md §5.2, §5.4; PLM's js/script.js). */

describe('checkScreen', () => {
  it('leaves out an element with a problem, naming it and its line', () => {
    const { screen, problems } = checkScreen([
      { kind: 'heading', text: 'Hi', line: 1 },
      { kind: 'value', line: 2 },
      { kind: 'nothing', line: 3 },
    ])
    expect(screen).toEqual([{ kind: 'heading', text: 'Hi', line: 1 }])
    expect(problems).toEqual([
      { text: 'pgpm.value(): label must be text. It is left out of the screen.', line: 2 },
      { text: 'pgpm.nothing(): there is no element called "nothing". It is left out of the screen.', line: 3 },
    ])
  })

  it('refuses a name used twice among inputs, buttons and kept values', () => {
    const { screen, problems } = checkScreen([
      { kind: 'textInput', name: 'a', line: 1 },
      { kind: 'button', name: 'a', label: 'A', line: 2 },
    ])
    expect(screen).toHaveLength(1)
    expect(problems[0]!.text).toContain('the name a is used twice')
  })

  it('ends the screen where it passes its room', () => {
    const { screen, problems } = checkScreen(
      [
        { kind: 'text', text: 'x'.repeat(40) },
        { kind: 'text', text: 'y'.repeat(40) },
      ],
      { screenBytes: 80, drawingBytes: 1000 },
    )
    expect(screen).toHaveLength(1)
    expect(problems[0]!.text).toContain('so it ends there')
  })
})

describe('collectInputs', () => {
  const screen: Declaration[] = [
    { kind: 'textInput', name: 'who', required: true },
    { kind: 'number', name: 'n', default: 3 },
    { kind: 'file', name: 'f' },
    { kind: 'keep', name: 'board', value: [1] },
  ]

  it('hands the code each input’s value, its kept values, and says which required ones are empty', () => {
    const { inputs, missing } = collectInputs(
      screen,
      { n: '5' },
      { board: [1, 2] },
      new Map([['f', { name: 'a.txt' }]]),
    )
    expect(inputs).toEqual({ who: '', n: 5, f: { name: 'a.txt' }, board: [1, 2] })
    expect(missing).toEqual(['who'])
  })

  it('never takes a file from the typed values', () => {
    expect(collectInputs(screen, { f: 'x', who: 'A' }, {}).inputs.f).toBeNull()
  })
})

describe('files chosen on the screen (PLM docs/34 "F")', () => {
  const file = (bytes: Uint8Array | string, name = 'a.txt', type = 'text/plain') =>
    new File([typeof bytes === 'string' ? bytes : (bytes as BlobPart)], name, { type })

  it('reads text as UTF-8, and as Windows-1252 when it is not', async () => {
    expect(await readFile(file('Grüezi'), { kind: 'file', name: 'f' })).toMatchObject({
      text: 'Grüezi',
      encoding: 'utf-8',
    })
    const latin = new Uint8Array([0x47, 0x72, 0xfc, 0x80])
    expect(await readFile(file(latin), { kind: 'file', name: 'f' })).toMatchObject({
      text: 'Grü€',
      encoding: 'windows-1252',
    })
    expect(windows1252(new Uint8Array([0x93, 0x94]))).toBe('“”')
  })

  it('refuses bytes as text, a type it does not take, and too much', async () => {
    expect(await readFile(file(new Uint8Array([1, 0, 2])), { kind: 'file', name: 'f' })).toEqual({
      problem: "a.txt is not text: read it with as: 'base64'.",
    })
    expect(await readFile(file('x', 'a.csv', 'text/csv'), { kind: 'file', name: 'f', accept: '.json' })).toEqual({
      problem: 'a.csv is not a file this input takes: .json.',
    })
    expect(await readFile(file('xxxx'), { kind: 'file', name: 'f' }, 2)).toMatchObject({
      problem: expect.stringContaining('a file may be at most'),
    })
  })

  it('reads bytes as base64, and several files into a list', async () => {
    expect(await readFile(file(new Uint8Array([0, 1, 2])), { kind: 'file', name: 'f', as: 'base64' })).toMatchObject({
      base64: 'AAEC',
    })
    const both = await readFile([file('a'), file('b', 'b.txt')], { kind: 'file', name: 'f', multiple: true })
    expect((both as { text: string }[]).map((f) => f.text)).toEqual(['a', 'b'])
  })

  it('keeps a chosen file only while its input is still declared alike', () => {
    const files = new Map([
      ['a', 1],
      ['b', 2],
    ])
    const before: Declaration[] = [
      { kind: 'file', name: 'a' },
      { kind: 'file', name: 'b' },
    ]
    const after: Declaration[] = [
      { kind: 'file', name: 'a' },
      { kind: 'file', name: 'b', as: 'base64' },
    ]
    expect([...declaredFiles(files, before, after).keys()]).toEqual(['a'])
  })
})
