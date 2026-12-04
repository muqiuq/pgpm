import { describe, expect, test } from 'vitest'
import { VirtualClock } from './live'
import { AppRunner } from './runner'
import type { AppDefinition } from './runs'
import { buildSnapshot, MemoryAppStorage, refusedLine, sharedGuard, type StorageRow } from './storage'
import { MemoryScreenCache, MemoryValuesStore } from './stores'
import { nodeSandbox, nodeSession, nodeSessionMode } from './testing/nodeSandbox'

/** An app's storage behind its screen (docs/29-app-storage.md §4): the runner, a store, the engine. */

const POLL = `const votes = pgpm.shared('votes')
function show() {
  const n = (c) => votes.values().filter((v) => v.choice === c).length
  pgpm.ui([pgpm.text('A ' + n('A') + ' B ' + n('B')), pgpm.button('a', 'A'), pgpm.button('b', 'B')])
}
pgpm.on('a', () => { votes.add({ choice: 'A' }); show() })
pgpm.on('b', () => { votes.add({ choice: 'B' }); show() })
pgpm.mine('seen').set('last', pgpm.today)
show()`

const app = (over: Partial<AppDefinition> = {}): AppDefinition => ({
  id: 'poll',
  code: POLL,
  datasets: [],
  flags: { write: false, saveNew: false, delete: false, ai: false },
  timeLimit: 10,
  ...over,
})

function make(definition: AppDefinition, store = new MemoryAppStorage({ me: { id: 'u1', name: 'Ben' } })) {
  const clock = new VirtualClock(new Date('2026-12-04T10:00:00Z'))
  const runner = new AppRunner(definition, {
    data: async () => ({}),
    screens: new MemoryScreenCache(),
    values: new MemoryValuesStore(),
    sandbox: nodeSandbox(),
    session: nodeSession(),
    sessionMode: nodeSessionMode,
    clock,
    storage: store,
    locale: () => ({ timeZone: 'UTC', language: 'en' }),
  })
  const text = () => String(runner.screen.value[0]?.text ?? '')
  return { runner, store, text }
}

describe('the guard (docs/29 §6)', () => {
  const flags = { write: false, saveNew: false, delete: false, ai: false }
  test('an app on catalogue and me writes shared entries with Use', () => {
    expect(sharedGuard({ datasets: ['me', 'catalogue'], flags }, false).canShare).toBe(true)
  })
  test('an app that reads PGPM data needs Write and Apps that write: Use', () => {
    expect(sharedGuard({ datasets: ['items'], flags }, true)).toMatchObject({
      canShare: false,
      why: expect.stringContaining('Write flag'),
    })
    expect(sharedGuard({ datasets: ['items'], flags: { ...flags, write: true } }, false)).toMatchObject({
      canShare: false,
      why: expect.stringContaining('Apps that write: Use'),
    })
    expect(sharedGuard({ datasets: ['items'], flags: { ...flags, write: true } }, true).canShare).toBe(true)
  })
})

describe('the snapshot', () => {
  test('shared and own entries, sorted, another user’s never', () => {
    const rows: StorageRow[] = [
      { id: '1', appId: 'p', userId: null, collection: 'votes', key: 'b', value: 2, updatedBy: 'u2' },
      { id: '2', appId: 'p', userId: null, collection: 'votes', key: 'a', value: 1, updatedBy: 'u2' },
      { id: '3', appId: 'p', userId: 'u1', collection: 'prefs', key: 'sort', value: 'due' },
      { id: '4', appId: 'p', userId: 'u9', collection: 'prefs', key: 'sort', value: 'secret' },
      { id: '5', appId: 'p', userId: null, collection: 'votes', key: 'c', value: 3, deleted: true },
    ]
    const snap = buildSnapshot(rows, {
      me: { id: 'u1', name: 'Ben' },
      names: (id) => (id === 'u2' ? 'Anna' : null),
      conflicts: [],
      guard: { canShare: true, why: null },
    })
    expect(snap.shared.votes!.map((e) => [e.key, e.value, e.by?.name])).toEqual([
      ['a', 1, 'Anna'],
      ['b', 2, 'Anna'],
    ])
    expect(snap.mine).toEqual({ prefs: [{ key: 'sort', value: 'due', by: null, at: null, bytes: 5 }] })
    expect(snap.usage).toEqual({ shared: { entries: 2, bytes: 2 }, mine: { entries: 1, bytes: 5 } })
  })
})

describe('a run app', () => {
  test('a press adds a vote, opening writes only its own entry, a failed run nothing', async () => {
    const { runner, store, text } = make(app())
    await runner.open()
    expect(text()).toBe('A 0 B 0')
    expect(store.written.map((w) => `${w.scope} ${w.collection} ${w.key}`)).toEqual(['mine seen last'])
    await runner.press('b')
    expect(text()).toBe('A 0 B 1')
    await runner.press('b')
    expect(text()).toBe('A 0 B 2')
    expect(store.written.filter((w) => w.scope === 'shared')).toHaveLength(2)
    await runner.update(app({ code: `${POLL}\nthrow new Error('broken')` }))
    expect(store.written).toHaveLength(5)
    runner.dispose()
  })

  test('the device refuses a shared write made on a value someone changed since', async () => {
    const store = new MemoryAppStorage({ me: { id: 'u1', name: 'Ben' } })
    const definition = app({ code: `pgpm.on('set', () => pgpm.shared('q').set('text', 'mine'))` })
    const refused = await store.apply(
      definition,
      [{ scope: 'shared', collection: 'q', key: 'text', op: 'set', value: 'x', existed: false, old: null, line: 1 }],
      { press: false },
    )
    expect(refused.refused[0]?.reason).toMatch(/only in a press/)
    expect(refusedLine(refused.refused)).toMatch(/^1 change to shared storage wasn’t saved: “text” in q/)
  })
})

describe('a live app', () => {
  test('writes shared entries through ev, its own in any step, and reads them back', async () => {
    const code = `let n = 0
pgpm.render(() => [pgpm.text('votes ' + pgpm.shared('votes').size + ' mine ' + (pgpm.mine('m').get('n') ?? 0))])
pgpm.on('vote', (ev) => { ev.shared('votes').add({ at: pgpm.now }) })
pgpm.on('count', () => { n += 1; pgpm.mine('m').set('n', n) })
pgpm.on('sneak', () => pgpm.shared('votes').add(1))`
    const { runner, store, text } = make(app({ code, mode: 'live' }))
    await runner.open()
    const settle = () => runner.live.value!.settled()
    await settle()
    expect(text()).toBe('votes 0 mine 0')
    await runner.press('vote')
    await settle()
    await runner.press('count')
    await settle()
    expect(text()).toBe('votes 1 mine 1')
    expect(store.written.map((w) => w.scope)).toEqual(['shared', 'mine'])
    await runner.press('sneak')
    await settle()
    expect(runner.failure.value?.message).toMatch(/in a live app, shared storage is written in a press, through its ev/)
    runner.dispose()
  })
})
