// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest'
import { engineModuleFromDisk } from '../testing/nodeSandbox'
import { appDriver, STORAGE, type AppOutcome, type AppRunInput, type StorageSnapshot } from './app'
import { runDriver } from './engine'

/** The storage API inside the engine (docs/29-app-storage.md §4.3): reads, writes, the rules and the limits. */

let module: WebAssembly.Module
beforeAll(async () => {
  module = await engineModuleFromDisk()
})

const snapshot = (over: Partial<StorageSnapshot> = {}): string =>
  JSON.stringify({
    shared: {
      votes: [
        { key: 'a', value: { choice: 'A' }, by: { id: 'u2', name: 'Anna' }, at: '2026-12-04T09:00:00Z', bytes: 14 },
      ],
    },
    mine: { prefs: [{ key: 'sort', value: 'due', by: null, at: null, bytes: 5 }] },
    usage: { shared: { entries: 1, bytes: 14 }, mine: { entries: 1, bytes: 5 } },
    conflicts: [],
    canShare: true,
    why: null,
    me: { id: 'u1', name: 'Ben' },
    ...over,
  } satisfies StorageSnapshot)

function run(code: string, input: Partial<AppRunInput> = {}): Promise<AppOutcome> {
  return runDriver(module, appDriver, { code, trigger: 'open', storage: snapshot(), ...input }, null, { ask: null })
}
const shown = (out: AppOutcome) => (out.ui as { value?: unknown }[] | null)?.map((d) => d.value)

describe('reading', () => {
  it('reads both scopes, their collections and usage', async () => {
    const out = await run(`pgpm.ui([
      pgpm.value('a', pgpm.shared('votes').get('a')),
      pgpm.value('by', pgpm.shared('votes').entries()[0].by.name),
      pgpm.value('sort', pgpm.mine('prefs').get('sort')),
      pgpm.value('none', pgpm.mine('prefs').get('x')),
      pgpm.value('cols', pgpm.shared.collections()),
      pgpm.value('usage', pgpm.shared.usage),
      pgpm.value('size', pgpm.shared('empty').size),
    ])`)
    expect(out.error).toBeNull()
    expect(shown(out)).toEqual([
      { choice: 'A' },
      'Anna',
      'due',
      null,
      ['votes'],
      { entries: 1, bytes: 14, maxEntries: 10000, maxBytes: 8 * 1024 * 1024 },
      0,
    ])
    expect(out.stored).toEqual([])
  })

  it('values are frozen', async () => {
    const out = await run(`'use strict'; try { pgpm.shared('votes').get('a').choice = 'Z' } catch {}
      pgpm.ui([pgpm.value('v', pgpm.shared('votes').get('a').choice)])`)
    expect(shown(out)).toEqual(['A'])
  })
})

describe('writing', () => {
  it('own entries in any run, read back at once, handed out', async () => {
    const out = await run(`const p = pgpm.mine('prefs'); p.set('sort', 'title'); p.set('n', [1, 2]); p.delete('n')
      pgpm.ui([pgpm.value('sort', p.get('sort')), pgpm.value('has', p.has('n')), pgpm.value('u', pgpm.mine.usage.entries)])`)
    expect(out.error).toBeNull()
    expect(shown(out)).toEqual(['title', false, 1])
    expect(out.stored).toEqual([
      { scope: 'mine', collection: 'prefs', key: 'sort', op: 'set', value: 'title', existed: true, old: null, line: 1 },
      { scope: 'mine', collection: 'prefs', key: 'n', op: 'delete', value: null, existed: false, old: null, line: 1 },
    ])
  })

  it('shared entries only in a press, with what was read', async () => {
    const opened = await run(`pgpm.shared('votes').add({ choice: 'B' })`)
    expect(opened.error?.message).toMatch(/only works when a button is pressed/)
    const pressed = await run(
      `pgpm.on('vote', () => { const k = pgpm.shared('votes').add({ choice: 'B' }); pgpm.shared('votes').set('a', { choice: 'C' })
        pgpm.ui([pgpm.value('k', k.length > 10), pgpm.value('n', pgpm.shared('votes').size)]) })`,
      { trigger: 'press', button: 'vote' },
    )
    expect(pressed.error).toBeNull()
    expect(shown(pressed)).toEqual([true, 2])
    const [added, set] = pressed.stored!
    expect(added).toMatchObject({ scope: 'shared', op: 'set', value: { choice: 'B' }, existed: false, old: null })
    expect(set).toMatchObject({ key: 'a', value: { choice: 'C' }, existed: true, old: { choice: 'A' } })
  })

  it('the guard refuses shared writes with its reason', async () => {
    const out = await run(`pgpm.on('go', () => pgpm.shared('votes').set('x', 1))`, {
      trigger: 'press',
      button: 'go',
      storage: snapshot({ canShare: false, why: 'Needs Apps that write: Use.' }),
    })
    expect(out.error?.message).toContain('Needs Apps that write: Use.')
  })

  it('a failed run hands out nothing', async () => {
    const out = await run(`pgpm.mine('prefs').set('sort', 'x'); throw new Error('no')`)
    expect(out.status).toBe('error')
    expect(out.stored).toEqual([])
  })

  it('only JSON values, names and keys as the rules say', async () => {
    const cases: [string, RegExp][] = [
      [`pgpm.mine('p').set('d', new Date())`, /a Date can’t be stored/],
      [`pgpm.mine('p').set('d', { f() {} })`, /function/],
      [`pgpm.mine('p').set('d', NaN)`, /finite number/],
      [`pgpm.mine('p').set('d', new Map())`, /plain objects/],
      [`const o = {}; o.o = o; pgpm.mine('p').set('d', o)`, /contains itself/],
      [`pgpm.mine('Votes!')`, /no collection’s name/],
      [`pgpm.mine('p').set('', 1)`, /the key is text/],
      [`pgpm.mine('p').set('big', 'x'.repeat(${STORAGE.valueBytes}))`, /64 KiB/],
    ]
    for (const [code, message] of cases) {
      const out = await run(code)
      expect(out.error?.message, code).toMatch(message)
    }
  })

  it('the limits of a scope', async () => {
    const fullShared = snapshot({ usage: { shared: { entries: 10_000, bytes: 100 }, mine: { entries: 0, bytes: 0 } } })
    const out = await run(`pgpm.on('go', () => pgpm.shared('votes').add(1))`, {
      trigger: 'press',
      button: 'go',
      storage: fullShared,
    })
    expect(out.error?.message).toBe('Error: The app’s shared storage is full (10,000 entries): delete entries first.')
    const many = await run(`const c = []; for (let i = 0; i < 51; i++) pgpm.mine('c' + i).set('k', 1)`)
    expect(many.error?.message).toMatch(/at most 50 collections/)
  })
})

describe('conflicts', () => {
  it('are handed in', async () => {
    const out = await run(`pgpm.ui([pgpm.value('c', pgpm.conflicts)])`, {
      storage: snapshot({
        conflicts: [{ collection: 'votes', key: 'q', yours: 1, theirs: 2, by: 'Anna', at: '2026-12-04T09:00:00Z' }],
      }),
    })
    expect(shown(out)).toEqual([
      [{ collection: 'votes', key: 'q', yours: 1, theirs: 2, by: 'Anna', at: '2026-12-04T09:00:00Z' }],
    ])
  })
})
