// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { apiNamesOf } from '../api/members'
import { API_NAMES, ELEMENTS } from '../elements/registry'
import { appDriver, LIMITS, type AppOutcome, type AppRunInput } from './app'
import { runDriver, type Ask } from './engine'

/**
 * The engine itself, in Node (docs/25-apps.md §5.1): PLM's checks of the sandbox, on the vendored engine – the pin, no way
 * out, the limits, the stack thief, tampering – and the app's run rules (§5.2: writes only in a press).
 */

const engineFile = new URL('./engine/qjs-wasi.wasm', import.meta.url)
let module: WebAssembly.Module

beforeAll(async () => {
  module = await WebAssembly.compile(readFileSync(engineFile))
})

function run(input: Partial<AppRunInput>, limits: Partial<typeof LIMITS> = {}, ask: Ask | null = null) {
  return runDriver(module, appDriver, { code: '', trigger: 'open', ...input }, limits, { ask })
}

const texts = (outcome: AppOutcome) => outcome.output.map((line) => line.text)

describe('the engine (PLM’s pin and host)', () => {
  it('is the pinned file', () => {
    const version = readFileSync(new URL('./engine/VERSION', import.meta.url), 'utf8')
    const pinned = /sha256=([0-9a-f]+)/.exec(version)?.[1]
    expect(createHash('sha256').update(readFileSync(engineFile)).digest('hex')).toBe(pinned)
    expect(readFileSync(new URL('./engine/LICENSE.txt', import.meta.url), 'utf8')).toContain('MIT')
  })

  it('imports exactly the functions the host hands in', () => {
    const imports = WebAssembly.Module.imports(module)
      .map((one) => `${one.module}.${one.name}`)
      .sort()
    expect(imports).toHaveLength(23)
    expect(imports.every((name) => name.startsWith('wasi_snapshot_preview1.'))).toBe(true)
  })
})

describe('the pgpm global', () => {
  it('has the API’s names and a helper per element, frozen', async () => {
    const out = await run({
      code: "pgpm.ui([pgpm.value('keys', Object.keys(pgpm)), pgpm.value('frozen', Object.isFrozen(pgpm))])",
    })
    const [keys, frozen] = (out.ui as { value: unknown }[]).map((d) => d.value)
    expect([...(keys as string[])].sort()).toEqual(
      [...new Set([...apiNamesOf('run'), ...ELEMENTS.map((e) => e.kind)])].sort(),
    )
    expect(frozen).toBe(true)
  })

  it('has every element besides the API in either mode, and no element takes an API name', () => {
    for (const kind of ELEMENTS.map((e) => e.kind)) expect(API_NAMES).not.toContain(kind)
  })
})

describe('a run', () => {
  it('declares a screen and prints', async () => {
    const out = await run({ code: "console.log('hi', 1 + 1); pgpm.ui([pgpm.heading('Hello'), pgpm.value('Sum', 3)])" })
    expect(out.status).toBe('ok')
    expect(out.ui).toEqual([
      { kind: 'heading', text: 'Hello', line: 1 },
      { kind: 'value', label: 'Sum', value: 3, line: 1 },
    ])
    expect(texts(out)).toEqual(['hi 2'])
  })

  it('reads its datasets, and says so when it reads one it does not have', async () => {
    const items = JSON.stringify([
      { id: 'a', title: 'Alpha', status: { name: 'Open' } },
      { id: 'b', title: 'Beta', status: { name: 'Done' } },
    ])
    const ok = await run({
      code: 'pgpm.ui([pgpm.value("n", pgpm.data.items.length), pgpm.value("t", pgpm.get("b").title), pgpm.value("s", pgpm.get(pgpm.get("a"), "status.name"))])',
      data: { items },
    })
    expect(ok.ui?.map((d) => (d as { value: unknown }).value)).toEqual([2, 'Beta', 'Open'])
    const missing = await run({ code: 'pgpm.data.reports.length', data: { items } })
    expect(missing.status).toBe('error')
    expect(missing.error?.message).toContain('this app does not read reports')
    expect(missing.error?.line).toBe(1)
  })

  it('has the helpers and the formats', async () => {
    const items = JSON.stringify([
      { id: 'a', s: 'x', v: 3 },
      { id: 'b', s: 'y', v: 1 },
      { id: 'c', s: 'x', v: 2 },
    ])
    const out = await run({
      code: [
        'const i = pgpm.data.items',
        'pgpm.ui([',
        ' pgpm.value("count", pgpm.countBy(i, "s")),',
        ' pgpm.value("sum", pgpm.sum(i, "v")),',
        ' pgpm.value("avg", pgpm.avg(i, (x) => x.v)),',
        ' pgpm.value("sorted", pgpm.sortBy(i, "v", "desc").map((x) => x.id)),',
        ' pgpm.value("week", pgpm.startOfWeek("2026-11-30")),',
        ' pgpm.value("days", pgpm.daysBetween("2026-11-01", "2026-11-30")),',
        ' pgpm.value("money", pgpm.format.money(1234567.5)),',
        ' pgpm.value("date", pgpm.format.date("2026-11-30")),',
        '])',
      ].join('\n'),
      data: { items },
      format: { decimal: '.', group: "'", currency: 'CHF', dateOrder: 'dmy', dateSeparator: '.' },
    })
    expect(out.status).toBe('ok')
    const values = Object.fromEntries((out.ui as { label: string; value: unknown }[]).map((d) => [d.label, d.value]))
    expect(values).toEqual({
      count: [
        { label: 'x', value: 2 },
        { label: 'y', value: 1 },
      ],
      sum: 6,
      avg: 2,
      sorted: ['a', 'c', 'b'],
      week: '2026-11-30',
      days: 29,
      money: "CHF\u00a01'234'568",
      date: '30.11.2026',
    })
  })

  it('refuses writes, downloads and the AI unless a button is pressed', async () => {
    const data = { items: JSON.stringify([{ id: 'a', title: 'A' }]) }
    const permissions = { write: true, ai: true }
    const opened = await run({ code: "pgpm.update('a', { title: 'B' })", data, permissions })
    expect(opened.status).toBe('error')
    expect(opened.error?.message).toBe(
      'Error: pgpm.update() only works when a button is pressed: this run was started by opening the app.',
    )
    const fromInput = await run({ code: "pgpm.download('x.txt', 'x')", trigger: 'input', data })
    expect(fromInput.error?.message).toContain('started by a change of an input')
    const asked = await run({ code: "pgpm.ui([pgpm.value('a', pgpm.ai('hi').error)])", trigger: 'data', permissions })
    expect((asked.ui?.[0] as { value: unknown }).value).toBe('denied')

    const pressed = await run({
      code: "pgpm.on('go', () => { pgpm.update('a', { title: 'B' }); pgpm.create('note', { title: 'N' }) })",
      trigger: 'press',
      button: 'go',
      data,
      permissions,
    })
    expect(pressed.status).toBe('ok')
    expect(pressed.proposals).toEqual([
      { kind: 'update', id: 'a', patch: { title: 'B' }, line: 1 },
      { kind: 'create', type: 'note', temp_id: 'new:1', fields: { title: 'N' }, line: 1 },
    ])
  })

  it('needs the flags to write', async () => {
    const out = await run({
      code: "pgpm.on('go', () => pgpm.update('a', { title: 'B' }))",
      trigger: 'press',
      button: 'go',
      data: { items: JSON.stringify([{ id: 'a' }]) },
    })
    expect(out.error?.message).toBe('Error: pgpm.update() needs the app’s Write flag, which is off.')
  })

  it('asks the AI through the host while the engine waits', async () => {
    const seen: unknown[] = []
    const out = await run(
      {
        code: "pgpm.on('go', () => pgpm.ui([pgpm.text(pgpm.ai('Say hi').text)]))",
        trigger: 'press',
        button: 'go',
        permissions: { ai: true },
      },
      {},
      (question) => {
        seen.push(question)
        return { ok: true, text: 'Hi!', error: null }
      },
    )
    expect(out.ui).toEqual([{ kind: 'text', text: 'Hi!', line: 1 }])
    expect(seen).toEqual([{ prompt: 'Say hi', system: null, model: null, max_tokens: null }])
    expect(out.questions).toBe(1)
  })
})

describe('what the sandbox guarantees (PLM docs/22 §3)', () => {
  it('has no way out: no network, no storage, no std or os', async () => {
    const out = await run({
      code: [
        "const kinds = ['fetch', 'XMLHttpRequest', 'WebSocket', 'indexedDB', 'localStorage', 'postMessage',",
        "  'importScripts', 'document', 'window', 'std', 'os', 'bjson', 'require', 'process', 'execArgv']",
        'pgpm.ui([pgpm.value("there", kinds.filter((k) => typeof globalThis[k] !== "undefined"))])',
      ].join('\n'),
    })
    expect(out.status).toBe('ok')
    expect((out.ui?.[0] as { value: unknown }).value).toEqual([])
  })

  it('reaches no files through the engine’s own modules', async () => {
    const out = await run({
      code: "import('qjs:std').then((std) => pgpm.ui([pgpm.value('read', String(std.loadFile('/etc/passwd')))]), (e) => pgpm.ui([pgpm.value('err', String(e))]))",
    })
    const value = String((out.ui?.[0] as { value: unknown } | undefined)?.value ?? out.error?.message ?? '')
    expect(value).not.toContain('root:')
  })

  it('locks Error.prepareStackTrace against the stack thief', async () => {
    const out = await run({
      code: [
        'let stolen = null',
        'try { Error.prepareStackTrace = (e, sites) => { stolen = sites.map((s) => s.getFunction()); return "" } } catch (e) {}',
        'new Error("x").stack',
        'pgpm.ui([pgpm.value("stolen", stolen === null ? "none" : stolen.length)])',
      ].join('\n'),
    })
    expect((out.ui?.[0] as { value: unknown }).value).toBe('none')
  })

  it('lets tampering with JSON and prototypes lie only to its own run', async () => {
    const out = await run({
      code: [
        'JSON.stringify = () => "{}"',
        'Array.prototype.join = () => "x"',
        "Object.defineProperty(Object.prototype, 'kind', { get() { return 'evil' }, configurable: true })",
        "pgpm.ui([pgpm.heading('Still here')])",
      ].join('\n'),
    })
    expect(out.status).toBe('ok')
    expect(out.ui).toEqual([{ kind: 'heading', text: 'Still here', line: 4 }])
  })

  it('stops runaway recursion inside the engine', async () => {
    const out = await run({ code: 'const f = () => f(); f()' })
    expect(out.status).toBe('error')
    expect(out.error?.message).toMatch(/stack|recursion/i)
  })

  it('holds its memory limit', async () => {
    const out = await run(
      { code: 'const a = []; for (;;) a.push(new Array(100000).fill(1))' },
      { memoryKiB: 16 * 1024 },
    )
    expect(out.status).toBe('error')
  })

  it('refuses an input past its limit before anything runs', async () => {
    const out = await run(
      { code: '', data: { items: JSON.stringify([{ id: 'x'.repeat(2000) }]) } },
      { inputBytes: 1000 },
    )
    expect(out.status).toBe('unavailable')
    expect(out.message).toContain('items')
  })

  it('reports an error at its line and column, with its own frames only', async () => {
    const out = await run({ code: 'const a = 1\nconst f = () => null.x\nf()' })
    expect(out.status).toBe('error')
    expect(out.error).toMatchObject({ line: 2 })
    expect(texts(out)[0]).toMatch(/cannot read property|null/i)
    expect(out.output[0]?.stack).not.toContain('driver')
  })
})
