import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clean, grade, runApp, runs } from '../../evals/graders'
import { STUB_ANSWER } from './sandbox/sessionHost'

/**
 * The example apps of the chat's prompt (examples.md, embedded by the server as PGPM.Apps.app-examples.md, docs/25-apps.md
 * §9.5): each runs on the eval's fixtures without a mistake, and its presses do what its words say – an example the
 * model copies must never be wrong.
 */
const markdown = readFileSync(resolve(process.cwd(), 'src/apps/examples.md'), 'utf8')
const examples = [...markdown.matchAll(/### (.+)\n\nDatasets: (.+)\n(?:Mode: (\w+)\n)?\n```js\n([\s\S]*?)```/g)].map(
  (m) => ({
    title: m[1]!,
    // `none`: the app reads only what every app has (pgpm.me, pgpm.catalogue).
    datasets: m[2] === 'none' ? [] : m[2]!.split(',').map((d) => d.trim()),
    mode: m[3] === 'live' ? ('live' as const) : ('run' as const),
    code: m[4]!,
  }),
)
const example = (title: string) => examples.find((e) => e.title.startsWith(title))!

describe('the example apps', () => {
  it('are nine, each with its datasets; three live (docs/30-live-apps.md §8.6), three with storage (docs/29 §7.3)', () => {
    expect(examples.map((e) => e.title)).toEqual([
      'Portfolio overview',
      'Status line review (writes)',
      'Plan and value',
      'Gate countdown (live)',
      'Portfolio assistant (live, AI)',
      'Send reminders (live, writes)',
      'Team poll (storage)',
      'Team checklist (storage)',
      'My follow-ups (storage)',
    ])
    expect(examples.map((e) => e.mode)).toEqual(['run', 'run', 'run', 'live', 'live', 'live', 'run', 'run', 'run'])
  })

  for (const e of examples) {
    it(`${e.title}: runs without a mistake`, async () => {
      const { results, open } = await grade({ ...e, flags: { write: true, saveNew: true, ai: true } }, [runs, clean])
      expect(
        results.filter((r) => !r.pass),
        open.screenText,
      ).toEqual([])
    })
  }

  it('Portfolio overview: a click on a bar filters the table, a second click clears it', async () => {
    const app = example('Portfolio')
    const open = await runApp(app)
    const chart = open.screen
      .flatMap((d) => (d.kind === 'columns' ? (d.children as typeof open.screen) : [d]))
      .find((d) => d.kind === 'barChart')!
    const label = String((chart.data as { label: string }[])[0]!.label)
    const point = { chart: 'Projects per status', series: null, label, value: 1, id: null }
    const run = await runApp(app, [{ press: 'pickStatus', point }])
    expect(run.steps[0]!.status, JSON.stringify(run.steps[0])).toBe('ok')
    expect(run.steps[0]!.changes.join('\n')).toContain(`Projects: ${label}`)
    const again = await runApp(app, [
      { press: 'pickStatus', point },
      { press: 'pickStatus', point },
    ])
    expect(again.steps[1]!.changes.join('\n')).toContain('"Projects"')
  })

  it('Status line review: ticked projects get the status line; a note is created', async () => {
    const app = { ...example('Status line'), flags: { write: true } }
    const open = await runApp(app)
    const table = open.screen.find((d) => d.kind === 'table')!
    const run = await runApp(app, [{ press: 'review', selection: (table.rows as unknown[]).slice(0, 2) }])
    expect(run.steps[0]!.proposals).toHaveLength(2)
    expect(run.steps[0]!.proposals[0]).toContain('statusLine: "Reviewed"')
    const note = await runApp(app, [{ set: { text: 'Call Ada' } }, { press: 'note' }])
    expect(note.steps[1]!.proposals).toEqual([expect.stringMatching(/would create a note .*Call Ada/)])
  })

  it('Plan and value: the CSV is offered', async () => {
    const run = await runApp(example('Plan'), [{ press: 'csv' }])
    expect(run.steps[0]!.files).toEqual(['projects.csv'])
  })

  it('Gate countdown: a minute later it has looked again', async () => {
    const run = await runApp(example('Gate countdown'), [{ wait: 61000 }])
    expect(run.steps[0]!.status).toBe('ok')
    expect(run.steps[0]!.changes.join('\n')).toMatch(/Checked/)
  })

  it('Portfolio assistant: the answer streams in and the conversation stays', async () => {
    const app = { ...example('Portfolio assistant'), flags: { ai: true } }
    const run = await runApp(app, [{ set: { question: 'What is late?' } }, { press: 'ask' }])
    expect(run.steps[1]!.status).toBe('ok')
    expect(run.screen.filter((d) => d.kind === 'markdown').map((d) => d.text)).toEqual([
      '**You:** What is late?',
      STUB_ANSWER,
    ])
  })

  it('Send reminders: proposes after a yes, nothing after a no', async () => {
    const app = { ...example('Send reminders'), flags: { write: true } }
    const yes = await runApp(app, [{ press: 'remind' }])
    expect(yes.steps[0]!.proposals.length).toBeGreaterThan(0)
    const no = await runApp(app, [{ confirm: false }, { press: 'remind' }])
    expect(no.steps[1]!.proposals).toEqual([])
  })

  it('Team poll: a vote is one entry under the user’s id, and voting again changes it', async () => {
    const app = example('Team poll')
    const run = await runApp(app, [{ set: { choice: 'Lake' } }, { set: { choice: 'City' } }])
    expect(run.steps.map((s) => s.status)).toEqual(['ok', 'ok'])
    const votes = run.writes!.filter((w) => w.collection === 'votes')
    expect(votes.map((w) => (w.value as { choice: string }).choice)).toEqual(['Lake', 'City'])
    expect(new Set(votes.map((w) => w.key)).size).toBe(1)
    expect(run.steps[1]!.changes.join('\n')).toContain('1 vote')
  })

  it('Team checklist: tasks are added, ticked and removed', async () => {
    const app = example('Team checklist')
    const run = await runApp(app, [
      { set: { title: 'Book the room' } },
      { press: 'add' },
      { row: { table: '1 open', index: 0 } },
    ])
    expect(run.steps.map((s) => s.status)).toEqual(['ok', 'ok', 'ok'])
    expect(run.writes!.map((w) => [w.scope, w.op, (w.value as { done?: boolean } | null)?.done])).toEqual([
      ['shared', 'set', false],
      ['shared', 'set', true],
    ])
    expect(run.steps[2]!.changes.join('\n')).toContain('0 open')
  })

  it('My follow-ups: only the user’s own entries, without any flag', async () => {
    const app = example('My follow-ups')
    const open = await runApp(app)
    const project = (
      JSON.parse((await import('../../evals/fixtures')).fixtureTexts(['items']).items!) as {
        id: string
        type: string
      }[]
    ).find((i) => i.type === 'project')!
    const run = await runApp(app, [{ set: { project: project.id, note: 'Ask about the budget' } }, { press: 'save' }])
    expect(open.status).toBe('ok')
    expect(run.steps.at(-1)!.status).toBe('ok')
    expect(run.writes!.map((w) => [w.scope, w.collection, w.key])).toEqual([['mine', 'followups', project.id]])
  })
})
