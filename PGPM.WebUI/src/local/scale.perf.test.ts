import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { effectScope } from 'vue'
import { memoryDb } from '@/test/memoryDb'
import { scaleCounts, seedScale, type ScaleIds } from '@/test/scaleSeed'
import type { PgpmDb } from './db'
import { linksOfType, rowsOfType } from './listLookups'
import { loadCorpus, loadReportCorpus, searchCorpus, searchLocal } from './search'
import { setSlowRun, SLOW_RUN, useLive } from './useLive'

/**
 * A device of docs/34 §1's scenario (docs/35 §2.1, P54): 3,000 projects and ideas, 40,000 notes standing in for tasks,
 * ~45,000 assignments, 75,000 field values, 26,000 status reports with their bodies – in fake-indexeddb, so the
 * absolute numbers are smaller than a browser's; the comparison is what counts.
 * `tools/npm.sh run bench` (`PGPM_PERF=1`; skipped by `npm test`); `PGPM_SCALE=0.25` for a quicker run.
 *
 * - The *Projects* list's lookups as 1.1.9 read them (whole tables) and by index (P56): the first answer, and how often
 *   they re-run while others tick tasks (50 writes to notes and their assignments).
 * - The global search: reading everything per query (1.1.9) and a corpus read once (P57).
 */
const scale = Number(process.env.PGPM_SCALE ?? 1)

type Lookup = [name: string, read: (db: PgpmDb) => Promise<unknown>]

const whole = (table: string) => async (db: PgpmDb) => (await db.synced(table).toArray()).filter((r) => !r.deleted)

/** ItemList.vue's lookups in 1.1.9: whole tables, every item's type. */
const before: Lookup[] = [
  ['assignments', whole('assignments')],
  ['item_shares', whole('item_shares')],
  ['item_links', whole('item_links')],
  [
    'types',
    async (db) => {
      const map = new Map<string, unknown>()
      await db.synced('items').each((row) => {
        if (row.deleted !== true) map.set(row.id, row.type)
      })
      return map
    },
  ],
  ['field_values', whole('field_values')],
  ['status_reports', whole('status_reports')],
]

/** ItemList.vue's lookups since P56: by index for the projects; the reports only with their columns (not default). */
const after: Lookup[] = [
  ['assignments', (db) => rowsOfType(db, 'project', 'assignments')],
  ['item_shares', (db) => rowsOfType(db, 'project', 'item_shares')],
  ['links and types', (db) => linksOfType(db, 'project')],
  ['field_values', (db) => rowsOfType(db, 'project', 'field_values')],
]
const reportsColumn: Lookup = ['status_reports', (db) => rowsOfType(db, 'project', 'status_reports')]

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe.skipIf(!process.env.PGPM_PERF)(`a device at scale ${scale} (docs/34 §1)`, () => {
  let db: PgpmDb
  let ids: ScaleIds

  beforeAll(async () => {
    db = memoryDb()
    const started = performance.now()
    ids = await seedScale(db, scaleCounts(scale))
    console.log(
      `seeded ${ids.projects.length + ids.ideas.length + ids.tasks.length} items in ${(performance.now() - started).toFixed(0)} ms`,
    )
  }, 600_000)
  afterAll(async () => {
    await db.delete()
  })

  async function firstAnswer(lookups: readonly Lookup[]) {
    const times: number[] = []
    let rows = 0
    for (let run = 0; run < 5; run++) {
      const start = performance.now()
      const answers = await Promise.all(lookups.map(([, read]) => read(db)))
      times.push(performance.now() - start)
      rows = answers.reduce<number>((sum, a) => {
        if (Array.isArray(a)) return sum + a.length
        if (a instanceof Map) return sum + a.size
        const links = (a as { links?: unknown[] }).links
        return sum + (links?.length ?? 0)
      }, 0)
    }
    return { ms: median(times), rows }
  }

  for (const [name, lookups] of [
    ['1.1.9, whole tables', before],
    ['P56, by index', after],
    ['P56 with the Last report column', [...after, reportsColumn]],
  ] as const) {
    test(`the Projects list's lookups, first answer: ${name}`, async () => {
      const { ms, rows } = await firstAnswer(lookups)
      console.log(`Projects list lookups, ${name}: ${ms.toFixed(0)} ms (median of 5), ${rows} rows`)
      expect(rows).toBeGreaterThan(0)
    }, 300_000)
  }

  /** Each case writes values of its own: writing what is stored already is no change (Dexie wakes no query). */
  let round = 0

  /** The list open while others tick 50 tasks (a note's title and its assignment): the lookups' runs and time. */
  async function whileTicking(lookups: readonly Lookup[], slow: number) {
    const old = setSlowRun(slow)
    const scope = effectScope()
    let runs = 0
    let spent = 0
    const lives = scope.run(() =>
      lookups.map(([, read]) =>
        useLive(async () => {
          const start = performance.now()
          runs++
          const answer = await read(db)
          spent += performance.now() - start
          return answer
        }, null as unknown),
      ),
    )!
    while (!lives.every((l) => l.loaded.value)) await pause(5)
    runs = 0
    spent = 0
    const started = performance.now()
    round++
    for (let i = 0; i < 50; i++) {
      const task = ids.tasks[(i * 97) % ids.tasks.length]!
      await db.synced('items').update(task, { title: `ticked ${round}.${i}` })
      const assignment = (await db.synced('assignments').where('itemId').equals(task).first())!
      await db.synced('assignments').update(assignment.id, { sortOrder: `b${round}.${i}` })
      await pause(20)
    }
    // Until no run came for 3 s (a held query waits up to twice the last burst).
    let last = -1
    while (last !== runs) {
      last = runs
      await pause(3000)
    }
    const total = performance.now() - started
    scope.stop()
    setSlowRun(old)
    return { runs, spent, total }
  }

  for (const [name, lookups, slow] of [
    ['1.1.9 (whole tables, every change at once)', before, Infinity],
    ['whole tables with P57’s slow rule', before, SLOW_RUN],
    ['P56, by index', after, SLOW_RUN],
  ] as const) {
    test(`the Projects list open while 50 tasks are ticked: ${name}`, async () => {
      const { runs, spent, total } = await whileTicking(lookups, slow)
      console.log(
        `ticking, ${name}: the lookups ran ${runs}×, ${spent.toFixed(0)} ms of queries in ${total.toFixed(0)} ms`,
      )
      if (lookups === after) expect(runs).toBe(0)
    }, 600_000)
  }

  test('the global search: everything per query (1.1.9) and a corpus read once (P57)', async () => {
    const queries = ['w', 'we', 'web', 'webs', 'website', 'website re', 'website relaunch']
    let start = performance.now()
    for (const q of queries) await searchLocal(db, q)
    const perQuery = (performance.now() - start) / queries.length
    start = performance.now()
    const items = await loadCorpus(db)
    const itemsLoaded = performance.now() - start
    const corpus = await loadReportCorpus(db, items)
    const loaded = performance.now() - start
    start = performance.now()
    for (const q of queries) searchCorpus(corpus, q)
    const perKeystroke = (performance.now() - start) / queries.length
    console.log(
      `search: 1.1.9-like ${perQuery.toFixed(0)} ms per query; corpus: items after ${itemsLoaded.toFixed(0)} ms, ` +
        `reports after ${loaded.toFixed(0)} ms, then ${perKeystroke.toFixed(1)} ms per keystroke`,
    )
    expect(perKeystroke).toBeLessThan(perQuery)
  }, 600_000)
})
