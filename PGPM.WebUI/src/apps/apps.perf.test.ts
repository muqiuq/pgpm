// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { runForAgent } from './agent'
import { appDriver, type AppRunInput } from './sandbox/app'
import { runDriver } from './sandbox/engine'
import { engineModuleFromDisk, nodeSandbox } from './testing/nodeSandbox'

/**
 * The benchmark of docs/25-apps.md §5.6 and §13: 2,000 items with 30 fields each – the first screen (the dataset's JSON
 * handed in, parsed by QuickJS, a typical app run) in at most 1.5 s, an input's re-run in at most 300 ms. QuickJS is an
 * interpreter: this decides whether datasets need pre-aggregation (§16). Run with
 * `tools/npm.sh exec -c 'PGPM_PERF=1 vitest run src/apps/apps.perf.test.ts'` (skipped otherwise). Measured on 2026-11-30
 * (Apple silicon, Node 24): 2.7 MiB of items, the first screen 73 ms, an input's re-run 67 ms. In Node, in-thread:
 * the browser adds a worker's start and the postMessage of the input, a few milliseconds each.
 *
 * The dataset's build from IndexedDB is measured apart in the browser (the dev page), since fake-indexeddb says nothing of
 * a real one's speed; here the dataset is built as appData.ts writes it, from rows in memory.
 */

const N = 2000
const FIELDS = 30

function dataset(): string {
  const phases = ['Idea', 'Assessment', 'Prototype / PoC', 'MVP / pilot', 'Rollout', 'Operation', 'Closed']
  const owners = Array.from({ length: 40 }, (_, i) => `Person ${i}`)
  const items = Array.from({ length: N }, (_, i) => {
    const fields: Record<string, unknown> = {}
    for (let f = 0; f < FIELDS; f++) {
      fields[`field_${f}`] =
        f % 5 === 0
          ? `Option ${(i + f) % 7}`
          : f % 5 === 1
            ? (i * 7 + f) % 6
            : f % 5 === 2
              ? `Text ${i}-${f} with some words`
              : i * f
    }
    fields.business_value_chf = (i % 97) * 1000
    fields.feasibility_index = (i * 13) % 66
    return {
      id: `01970000-0000-7000-8000-${String(i).padStart(12, '0')}`,
      key: `P-${String(i).padStart(4, '0')}`,
      type: i % 3 ? 'project' : 'idea',
      title: `Project number ${i}`,
      url: `/projects/${i}`,
      status: { id: `s${i % 7}`, name: phases[i % 7], category: i % 7 === 6 ? 'closed' : 'active' },
      statusLine: i % 4 ? `Working on step ${i % 9}` : null,
      owner: { id: `u${i % 40}`, name: owners[i % 40] },
      template: { id: 't1', name: 'AI use case' },
      access: 'edit',
      tags: [],
      description: 'A description of a few sentences. '.repeat(8),
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
      closedAt: null,
      origin: null,
      fields,
    }
  })
  return JSON.stringify(items)
}

const CODE = `
const phase = pgpm.inputs.phase ?? 'all'
const projects = pgpm.data.items.filter((i) => i.type === 'project' && i.status.category !== 'closed')
const shown = phase === 'all' ? projects : projects.filter((p) => p.status.name === phase)
const byOwner = pgpm.countBy(shown, 'owner.name').slice(0, 10)
const value = pgpm.sum(shown, (p) => p.fields.business_value_chf)
const sorted = pgpm.sortBy(shown, (p) => p.fields.feasibility_index, 'desc')
pgpm.ui([
  pgpm.select('phase', 'Phase', ['all', ...pgpm.unique(projects, 'status.name')]),
  pgpm.value('Active projects', shown.length),
  pgpm.value('Value', pgpm.format.money(value)),
  pgpm.barChart('By owner', byOwner),
  pgpm.pieChart('By phase', pgpm.countBy(projects, 'status.name')),
  pgpm.table(sorted.slice(0, 200).map((p) => ({ key: p.key, title: p.title, phase: p.status.name, owner: p.owner.name, index: p.fields.feasibility_index }))),
])
`

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!

describe.skipIf(!process.env.PGPM_PERF)(`an app over ${N.toLocaleString('en')} items × ${FIELDS} fields`, () => {
  test('the first screen in at most 1.5 s, an input’s re-run in at most 300 ms', async () => {
    const t0 = performance.now()
    const items = dataset()
    const built = performance.now() - t0
    const module = await engineModuleFromDisk()
    const input = (inputs: Record<string, unknown>): AppRunInput => ({
      code: CODE,
      trigger: 'open',
      inputs,
      data: { items },
      today: '2026-11-30',
      timeZone: 'UTC',
      format: { decimal: '.', group: "'", currency: 'CHF' },
    })
    // Warm up: the engine's first instance.
    await runDriver(module, appDriver, input({}))
    const first: number[] = []
    const again: number[] = []
    for (let i = 0; i < 5; i++) {
      const a = performance.now()
      const out = await runDriver(module, appDriver, input({}))
      first.push(performance.now() - a)
      expect(out.status).toBe('ok')
      const b = performance.now()
      await runDriver(module, appDriver, input({ phase: 'MVP / pilot' }))
      again.push(performance.now() - b)
    }
    const agent = performance.now()
    const seen = await runForAgent(
      { code: CODE, datasets: ['items'], probe: [{ set: { phase: 'Rollout' } }] },
      { data: async () => ({ items }), sandbox: nodeSandbox(), locale: { timeZone: 'UTC', language: 'en' } },
    )
    const agentMs = performance.now() - agent
    console.log(
      `items JSON ${(items.length / 1048576).toFixed(1)} MiB built in ${built.toFixed(0)} ms; ` +
        `first screen (run incl. parsing) median ${median(first).toFixed(0)} ms, slowest ${Math.max(...first).toFixed(0)} ms; ` +
        `input re-run median ${median(again).toFixed(0)} ms; the AI's run with a probe ${agentMs.toFixed(0)} ms (${seen.status})`,
    )
    expect(median(first) + built).toBeLessThan(1500)
    expect(median(again)).toBeLessThan(300)
  }, 60_000)
})
