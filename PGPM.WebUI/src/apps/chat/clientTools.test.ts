import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentRunResult } from '@/apps/agent'
import { datasetUserOf, type AppDatasets } from '@/local/appData'
import type { PgpmDb } from '@/local/db'
import { memoryDb } from '@/test/memoryDb'
import { answerCalls, checkApp, sampleData, type ToolDeps } from './clientTools'

/**
 * The browser's tools (docs/25-apps.md §9.3–§9.4, §9.10): a sample of rows as the code gets them – filtered, the columns
 * named, texts cut, confidential fields and reports left out –, and the check of the app as the device has it, run and
 * type-checked, waiting a little for the version the change made.
 */

const at = '2026-11-01T00:00:00Z'
const base = {
  seq: 1,
  rev: 1,
  deleted: false,
  deleteBatchId: null,
  createdAt: at,
  updatedAt: at,
  createdBy: null,
  updatedBy: null,
}
const local = { _local: { serverRev: 1, pending: false } }

let db: PgpmDb

async function put(table: string, rows: object[]) {
  await db.synced(table).bulkPut(rows.map((r) => ({ ...base, ...r, ...local })) as never[])
}

const agentResult: AgentRunResult = {
  status: 'ok',
  ms: 42,
  error: null,
  output: [{ level: 'log', text: 'hello', line: 3 }],
  screenText: 'screen · 1 element\nheading "Hi"',
  warnings: ['a chart with no points'],
  proposals: [{ kind: 'delete', id: 'i1', line: 4 }],
  steps: [],
  elements: { heading: 1 },
  screen: [],
}

function deps(extra: Partial<ToolDeps> = {}): ToolDeps {
  return {
    db: () => db,
    user: () => datasetUserOf(null),
    run: vi.fn(async () => agentResult),
    typeCheck: vi.fn(async () => [{ line: 2, column: 5, message: "Property 'nme' does not exist" }]),
    captureScreen: vi.fn(async () => null),
    sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))),
    online: () => true,
    ...extra,
  }
}

const items = [
  {
    id: 'i1',
    key: 'P-0001',
    type: 'project',
    title: 'Chatbot',
    status: { name: 'PoC', category: 'active' },
    owner: { name: 'Anna' },
    description: 'x'.repeat(500),
    fields: { budget: 1000, secret_score: 9 },
  },
  {
    id: 'i2',
    key: 'I-1',
    type: 'idea',
    title: 'OCR',
    status: { name: 'New', category: 'open' },
    owner: { name: 'Ben' },
    fields: {},
  },
]

const fakeDatasets = (rows: Record<string, unknown[]>) =>
  ({
    text: async (name: string) => JSON.stringify(rows[name] ?? []),
    textsOf: async () => ({}),
  }) as unknown as AppDatasets

beforeEach(async () => {
  db = memoryDb()
  await put('sections', [
    { id: 's1', name: 'Business', level: 1, appliesTo: ['project'], sortOrder: 1, isArchived: false },
    { id: 's3', name: 'Secret', level: 3, appliesTo: ['project'], sortOrder: 2, isArchived: false },
  ])
  await put('field_definitions', [
    {
      id: 'f1',
      sectionId: 's1',
      key: 'budget',
      label: 'Budget',
      type: 'number',
      config: {},
      sortOrder: 1,
      isArchived: false,
    },
    {
      id: 'f2',
      sectionId: 's3',
      key: 'secret_score',
      label: 'Secret',
      type: 'number',
      config: {},
      sortOrder: 1,
      isArchived: false,
    },
  ])
})

afterEach(() => db.close())

describe('sampleData', () => {
  it('filters by path, shows the columns asked for, cuts texts and leaves confidential fields out', async () => {
    const sample = await sampleData(
      {
        dataset: 'items',
        where: { type: 'project' },
        columns: ['key', 'status.name', 'description', 'fields'],
        maxClearance: 1,
        maxTextChars: 40,
      },
      deps(),
      fakeDatasets({ items }),
    )
    expect(sample.rows).toBe(1)
    const lines = sample.text.split('\n')
    expect(lines[0]).toBe('items: 1 of 1 row (confidential fields left out)')
    expect(lines[1]).toBe('key | status.name | description | fields')
    expect(lines[2]).toBe(`P-0001 | PoC | ${'x'.repeat(40)}… | {"budget":1000}`)
  })

  it('shows confidential fields only within the cap, leaves reports above it out, and limits the rows', async () => {
    const cleared = await sampleData(
      { dataset: 'items', columns: ['fields.secret_score'], maxClearance: 3 },
      deps(),
      fakeDatasets({ items }),
    )
    expect(cleared.text.split('\n')[2]).toBe('9')
    const reports = await sampleData(
      { dataset: 'reports', maxClearance: 1 },
      deps(),
      fakeDatasets({
        reports: [
          { title: 'Open', level: 1 },
          { title: 'Hidden', level: 2 },
        ],
      }),
    )
    expect(reports.rows).toBe(1)
    expect(reports.text).not.toContain('Hidden')
    const many = await sampleData(
      { dataset: 'items', limit: 99 },
      deps(),
      fakeDatasets({ items: Array(30).fill(items[1]) }),
    )
    expect(many.rows).toBe(20)
    await expect(sampleData({ dataset: 'audit' }, deps(), fakeDatasets({}))).rejects.toThrow('No dataset "audit"')
  })
})

describe('checkApp', () => {
  const app = (version: number, code: string) => ({
    id: 'app-1',
    name: 'Portfolio',
    description: null,
    icon: null,
    code,
    datasets: ['items', 'retired'],
    contexts: [],
    settings: { timeLimit: 7 },
    write: true,
    saveNew: false,
    delete: false,
    ai: true,
    ownerUserId: 'u1',
    version,
    codeChangedAt: null,
    codeChangedBy: null,
    codeChangedVia: null,
  })

  it('waits for the version the change made, runs it and type-checks it', async () => {
    await put('apps', [app(1, 'old()')])
    const d = deps({
      sleep: async () => {
        await put('apps', [app(2, 'pgpm.ui([pgpm.heading("Hi")])')])
      },
    })
    const result = await checkApp('app-1', { version: 2, probe: [{ press: 'go' }] }, d, fakeDatasets({}))
    expect(d.run).toHaveBeenCalledWith(
      {
        code: 'pgpm.ui([pgpm.heading("Hi")])',
        mode: 'run',
        datasets: ['items'],
        flags: { write: true, saveNew: false, delete: false, ai: false },
        timeLimit: 7,
        probe: [{ press: 'go' }],
      },
      expect.objectContaining({ fieldKeys: ['budget', 'secret_score'], online: true }),
    )
    expect(result).toMatchObject({
      version: 2,
      status: 'ok',
      ms: 42,
      typeErrors: [{ line: 2, column: 5, message: "Property 'nme' does not exist" }],
      warnings: ['a chart with no points'],
      // Checked as Apply would: i1 isn't on this device.
      proposals: ['would delete i1 (to the Trash) — WOULD BE REFUSED: Already deleted, or not on this device.'],
      output: ['log: hello (line 3)'],
    })
    expect(result.image).toBeUndefined()
  })

  it('runs the AI’s check without the fields and reports above the server’s clearance (§9.10)', async () => {
    await put('apps', [app(1, 'pgpm.ui([])')])
    let given: Partial<Record<string, string>> = {}
    const d = deps({
      run: vi.fn(async (_request, env) => {
        given = await env.data(['items', 'reports'])
        return agentResult
      }) as unknown as ToolDeps['run'],
    })
    const datasets = {
      text: async () => '[]',
      textsOf: async () => ({
        items: JSON.stringify(items),
        reports: JSON.stringify([
          { title: 'Open', level: 1 },
          { title: 'Hidden', level: 2 },
        ]),
      }),
    } as unknown as AppDatasets
    const capped = await checkApp('app-1', { maxClearance: 1 }, d, datasets)
    expect(JSON.parse(given.items!)[0].fields).toEqual({ budget: 1000 })
    expect(JSON.parse(given.reports!).map((r: { title: string }) => r.title)).toEqual(['Open'])
    expect((capped.warnings as string[])[0]).toContain('confidential sections are left out')
    await checkApp('app-1', {}, d, datasets)
    expect(JSON.parse(given.items!)[0].fields).toEqual({ budget: 1000, secret_score: 9 })
  })

  it('says when the version hasn’t arrived, and answers a failing tool without throwing', async () => {
    await put('apps', [app(1, 'old()')])
    const d = deps({ sleep: async () => {} })
    const result = await checkApp('app-1', { version: 3 }, d, fakeDatasets({}))
    expect((result.warnings as string[])[0]).toContain('This device has v1 of the app, not v3 yet')
    const answers = await answerCalls(
      'app-missing',
      [
        { id: 'a', name: 'check', arguments: {} },
        { id: 'b', name: 'nope', arguments: {} },
      ],
      d,
    )
    expect(answers).toEqual([
      { id: 'a', ok: false, error: "The app isn't on this device (deleted, or no access)." },
      { id: 'b', ok: false, error: 'This device has no tool called nope.' },
    ])
  })
})
