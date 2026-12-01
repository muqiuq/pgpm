import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clean, grade, runApp, runs } from '../../evals/graders'

/**
 * The example apps of the chat's prompt (examples.md, embedded by the server as PGPM.Apps.app-examples.md, docs/25-apps.md
 * §9.5): each runs on the eval's fixtures without a mistake, and its presses do what its words say – an example the
 * model copies must never be wrong.
 */
const markdown = readFileSync(resolve(process.cwd(), 'src/apps/examples.md'), 'utf8')
const examples = [...markdown.matchAll(/### (.+)\n\nDatasets: (.+)\n\n```js\n([\s\S]*?)```/g)].map((m) => ({
  title: m[1]!,
  datasets: m[2]!.split(',').map((d) => d.trim()),
  code: m[3]!,
}))
const example = (title: string) => examples.find((e) => e.title.startsWith(title))!

describe('the example apps', () => {
  it('are three, each with its datasets', () => {
    expect(examples.map((e) => e.title)).toEqual([
      'Portfolio overview',
      'Status line review (writes)',
      'Plan and value',
    ])
  })

  for (const e of examples) {
    it(`${e.title}: runs without a mistake`, async () => {
      const { results, open } = await grade({ ...e, flags: { write: true, saveNew: true } }, [runs, clean])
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
})
