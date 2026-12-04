import { describe, expect, it } from 'vitest'
import { fixtures } from './fixtures'
import { grade } from './graders'
import { answerFixture, sampleFixture, type Pgpm } from './server'
import { EXPECTED, TASKS } from './tasks'

/**
 * The eval's tasks checked before a model sees them (docs/25-apps.md §9.12): the fixtures give every grader something to
 * find, a task's reference solution passes all its graders, and an edit task's starting app fails one – so a task can be
 * solved, and grades what it asks.
 */
describe('the eval tasks', () => {
  it('are unique, about 50, and each grades something', () => {
    const ids = TASKS.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(TASKS.length).toBeGreaterThanOrEqual(53)
    for (const task of TASKS) expect(task.graders.length, task.id).toBeGreaterThan(1)
  })

  it('have fixtures with something to find', () => {
    for (const [name, n] of Object.entries(EXPECTED)) expect(n, name).toBeGreaterThan(0)
  })

  for (const task of TASKS.filter((t) => t.reference)) {
    it(`${task.id}: the reference passes`, async () => {
      const { results, open } = await grade({ ...task.reference!, flags: task.flags }, task.graders)
      const failed = results.filter((r) => !r.pass)
      expect(failed, `${open.screenText}\n${JSON.stringify(open.error)}`).toEqual([])
    })
  }

  for (const task of TASKS.filter((t) => t.start)) {
    it(`${task.id}: the starting app fails`, async () => {
      const { results } = await grade({ ...task.start!, flags: task.flags }, task.graders)
      expect(results.some((r) => !r.pass)).toBe(true)
    })
  }

  it("answers the browser's tools from the fixtures, as the device would", async () => {
    const ideas = fixtures.items.filter((i) => i.type === 'idea').length
    const sample = sampleFixture({
      dataset: 'items',
      where: { type: 'idea' },
      limit: 3,
      columns: ['key', 'status.name'],
    })
    expect(sample.text.split('\n').slice(0, 2)).toEqual([`items: 3 of ${ideas} rows`, 'key | status.name'])
    const server = {
      latest: async () => ({ n: 2, code: "pgpm.ui([pgpm.heading('Hi ' + pgpm.me.name)])", datasets: [], flags: {} }),
      version: async () => ({ n: 2, code: '', datasets: [], flags: {} }),
    } as unknown as Pgpm
    const [sampled, checked, unknown] = await answerFixture(server, 'app', [
      { id: 'a', name: 'sample_data', arguments: { dataset: 'nope' } },
      { id: 'b', name: 'run_app', arguments: {} },
      { id: 'c', name: 'screenshot', arguments: {} },
    ])
    expect(sampled).toMatchObject({ id: 'a', ok: false })
    expect(checked).toMatchObject({ id: 'b', ok: true, result: { version: 2, status: 'ok' } })
    expect((checked!.result as { screenText: string }).screenText).toContain('Hi Eva Eval')
    expect(unknown).toMatchObject({ id: 'c', ok: false })
  })
})
