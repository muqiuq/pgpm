// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { proposalLine, runForAgent, trimOutput } from './agent'
import { nodeSandbox } from './testing/nodeSandbox'
import type { OutputLine } from './sandbox/app'

/**
 * The AI's run of an app (docs/25-apps.md §9.3 `run_app`, §9.4): the screen as text with its warnings, errors with a code
 * frame, and probes that set inputs and press buttons with what they would propose captured, never applied.
 */

const items = JSON.stringify([
  { id: 'p1', key: 'P-0001', title: 'Pilot', status: { name: 'PoC' }, owner: { name: 'Anna' }, fields: { score: 4 } },
  { id: 'p2', key: 'P-0002', title: 'Rollout', status: { name: 'MVP' }, owner: { name: null }, fields: { score: 2 } },
])
const env = { data: async () => ({ items }), sandbox: nodeSandbox(), locale: { timeZone: 'UTC', language: 'en' } }

describe('runForAgent', () => {
  it('runs the app as opening it would, and describes the screen with its warnings', async () => {
    const result = await runForAgent(
      {
        code: [
          'const p = pgpm.data.items',
          "pgpm.ui([pgpm.value('Projects', p.length), pgpm.table(p, ['key', 'owner.name']), pgpm.barChart('By phase', pgpm.countBy(p, 'status.name'))])",
        ].join('\n'),
        datasets: ['items'],
      },
      { ...env, fieldKeys: ['score'] },
    )
    expect(result.status).toBe('ok')
    expect(result.screenText.split('\n')).toEqual([
      expect.stringMatching(/^screen · 3 elements · \d+ ms$/),
      'value "Projects" = "2"',
      'table 2 rows × 2 columns: key, owner.name',
      'barChart "By phase" 2 points: PoC 1, MVP 1',
    ])
    expect(result.elements).toMatchObject({ value: 1, table: 1, barChart: 1, 'table rows': 2, 'chart points': 2 })
  })

  it('gives an error its line, column and a code frame', async () => {
    const result = await runForAgent({ code: 'const a = 1\nconst b = a.x.y\n', datasets: [] }, env)
    expect(result.status).toBe('error')
    expect(result.error).toMatchObject({ line: 2 })
    expect(result.error!.frame).toContain('> 2 | const b = a.x.y')
  })

  it('probes: an input’s change runs the app, a press proposes, and nothing is applied', async () => {
    const result = await runForAgent(
      {
        code: [
          "const pick = pgpm.inputs.phase ?? 'all'",
          "const shown = pgpm.data.items.filter((p) => pick === 'all' || p.status.name === pick)",
          "pgpm.ui([pgpm.select('phase', 'Phase', ['all', 'PoC', 'MVP']), pgpm.value('Shown', shown.length), pgpm.button('review', 'Review'), pgpm.button('idle', 'Idle')])",
          "pgpm.on('review', () => shown.forEach((p) => pgpm.update(p.id, { statusLine: 'Reviewed' })))",
          "pgpm.on('idle', () => {})",
        ].join('\n'),
        datasets: ['items'],
        flags: { write: true },
        probe: [{ set: { phase: 'PoC' } }, { press: 'review' }, { press: 'idle' }],
      },
      env,
    )
    expect(result.steps).toEqual([
      expect.objectContaining({
        step: 'set phase = "PoC"',
        status: 'ok',
        changes: ['select "phase" = "PoC" (3 options)', 'value "Shown" = "1"'],
        nothing: false,
      }),
      expect.objectContaining({
        step: 'press review',
        proposals: ['would update p1: { statusLine: "Reviewed" }'],
        nothing: false,
      }),
      expect.objectContaining({ step: 'press idle', nothing: true }),
    ])
  })

  it('never lets the AI’s runs ask the AI', async () => {
    let asked = false
    const result = await runForAgent(
      {
        code: "pgpm.on('go', () => pgpm.ui([pgpm.text(pgpm.ai('hi').error)]))",
        datasets: [],
        flags: { ai: true },
        probe: [{ press: 'go' }],
      },
      {
        ...env,
        sandbox: nodeSandbox({
          ask: () => {
            asked = true
            return { ok: true, text: 'x', error: null }
          },
        }),
      },
    )
    expect(asked).toBe(false)
    expect(result.steps[0]!.changes).toEqual(['text "denied"'])
  })
})

describe('what the AI is told', () => {
  it('writes proposals as lines', () => {
    expect(proposalLine({ kind: 'create', type: 'note', temp_id: 'new:1', fields: { title: 'N' }, line: 1 })).toBe(
      'would create a note (new:1) { title: "N" }',
    )
    expect(proposalLine({ kind: 'link', a: 'a', b: 'b', relation: 'depends_on', line: 1 })).toBe(
      'would link a → depends_on → b',
    )
  })

  it('folds repeated output and keeps its head and tail', () => {
    const lines: OutputLine[] = [
      ...Array.from({ length: 3 }, () => ({ level: 'log' as const, text: 'same' })),
      ...Array.from({ length: 80 }, (_, i) => ({ level: 'log' as const, text: `line ${i}` })),
    ]
    const kept = trimOutput(lines)
    expect(kept[0]).toEqual({ level: 'log', text: 'same (×3)' })
    expect(kept).toHaveLength(50)
    expect(kept.find((l) => l.level === 'note')!.text).toMatch(/lines left out/)
    expect(kept.at(-1)!.text).toBe('line 79')
  })
})
