import { runForAgent, type AgentRunResult, type ProbeStep } from '@/apps/agent'
import { elementEntry, flattenScreen, type Declaration } from '@/apps/elements/registry'
import { nodeSandbox } from '@/apps/testing/nodeSandbox'
import type { DatasetName } from '@/apps/sandbox/app'
import { fixtures, fixtureTexts, TODAY } from './fixtures'

/**
 * The eval's deterministic graders (docs/25-apps.md §9.12): an app's final code run on the fixtures in the Node sandbox
 * exactly as the chat's `run_app` runs it, then checked – it runs, nothing is left out, the elements asked for are there,
 * the numbers are the ones the fixtures give, a press proposes what it should. A grader never trusts the model's own
 * report: it runs the code itself.
 */

export const LOCALE = { timeZone: 'Europe/Zurich', language: 'en-GB', currency: 'CHF' }
/** Noon in Zurich on the fixtures' today. */
export const AT = new Date(`${TODAY}T11:00:00Z`)

export interface AppUnderTest {
  code: string
  datasets: readonly string[]
  flags?: { write?: boolean; saveNew?: boolean; delete?: boolean }
}

export interface Graded {
  name: string
  pass: boolean
  detail?: string
}

/** What a grader sees: the app, its open run, and a way to probe it further. */
export class GradeContext {
  constructor(
    readonly app: AppUnderTest,
    readonly open: AgentRunResult,
  ) {}

  get screen(): Declaration[] {
    return flattenScreen(this.open.screen)
  }

  /** The app run again, from its open run, with these steps (as the chat's probe). */
  probe(steps: readonly ProbeStep[]): Promise<AgentRunResult> {
    return runApp(this.app, steps)
  }
}

export type Grader = (ctx: GradeContext) => Graded | Promise<Graded>

const sandbox = nodeSandbox()

export function runApp(app: AppUnderTest, probe?: readonly ProbeStep[]): Promise<AgentRunResult> {
  return runForAgent(
    {
      code: app.code,
      datasets: app.datasets.filter((d): d is DatasetName => d.length > 0),
      flags: { write: false, saveNew: false, delete: false, ...app.flags },
      probe,
    },
    {
      data: async (names) => fixtureTexts(names),
      sandbox,
      locale: LOCALE,
      fieldKeys: fixtures.catalogue.fields.map((f) => f.key),
      online: true,
      at: AT,
    },
  )
}

export async function grade(
  app: AppUnderTest,
  graders: readonly Grader[],
): Promise<{ open: AgentRunResult; results: Graded[] }> {
  const open = await runApp(app)
  const ctx = new GradeContext(app, open)
  const results: Graded[] = []
  for (const grader of graders) {
    try {
      results.push(await grader(ctx))
    } catch (e) {
      results.push({
        name: grader.name || 'grader',
        pass: false,
        detail: `the grader failed: ${e instanceof Error ? e.message : String(e)}`,
      })
    }
  }
  return { open, results }
}

// --- what a screen holds ---------------------------------------------------------------------------------------------

const ok = (name: string, pass: boolean, detail?: string): Graded => ({
  name,
  pass,
  ...(pass || !detail ? {} : { detail }),
})

export const isChart = (d: Declaration) => elementEntry(d.kind)?.group === 'chart'

/** Every number and text in a declaration, deep (its rows, data, children). */
function leaves(value: unknown, out: (string | number)[] = [], depth = 0): (string | number)[] {
  if (depth > 8) return out
  if (typeof value === 'number' || typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const v of value) leaves(v, out, depth + 1)
  else if (value && typeof value === 'object') for (const v of Object.values(value)) leaves(v, out, depth + 1)
  return out
}

/** The texts a number may be written as: 12345.6 → 12345.6, 12,345.6, 12’345.6, 12'345.6, 12 345.6 … */
function spellings(n: number, decimals: number): string[] {
  const fixed = n.toFixed(decimals)
  const [whole, fraction] = fixed.split('.')
  const groups = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, '\u0000')
  const out = new Set<string>([fixed, String(n)])
  for (const sep of [',', '’', "'", ' ', ' ', '.']) {
    const g = groups.replaceAll('\u0000', sep)
    out.add(fraction ? `${g}.${fraction}` : g)
    if (sep === '.' && fraction) out.add(`${g},${fraction}`)
  }
  return [...out]
}

/** Whether a number is on the screen: a value of an element (within `tolerance`), or written in a text. */
export function showsNumber(screen: readonly Declaration[], n: number, tolerance = 0, decimals = 0): boolean {
  const all = leaves(screen)
  if (all.some((v) => typeof v === 'number' && Math.abs(v - n) <= tolerance + 1e-9)) return true
  const words = spellings(n, decimals)
  return all.some(
    (v) => typeof v === 'string' && words.some((w) => new RegExp(`(^|[^\\d.,’'])${escape(w)}($|[^\\d])`).test(v)),
  )
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A chart's rows as label → value (its x and y, by default label and value). */
export function chartPoints(d: Declaration): Map<string, number> {
  const rows = Array.isArray(d.data) ? (d.data as Record<string, unknown>[]) : []
  const x = typeof d.x === 'string' ? d.x : 'label'
  const y = typeof d.y === 'string' ? d.y : 'value'
  const points = new Map<string, number>()
  for (const row of rows) {
    const label = String(pathOf(row, x) ?? '')
    const value = pathOf(row, y)
    if (typeof value === 'number') points.set(label, (points.get(label) ?? 0) + value)
  }
  return points
}

export function pathOf(row: unknown, path: string): unknown {
  let value = row
  for (const part of path.split('.')) {
    if (value === null || typeof value !== 'object') return undefined
    value = (value as Record<string, unknown>)[part]
  }
  return value
}

/** The rows of the tables on the screen (and list-like elements with rows). */
export function tableRows(screen: readonly Declaration[]): unknown[][] {
  return screen
    .filter((d) => Array.isArray(d.rows) && ['table', 'list', 'itemCards'].includes(d.kind))
    .map((d) => d.rows as unknown[])
}

/** The id of a row, wherever it keeps it: id, item.id, or a key like P-0012. */
export function rowIds(rows: readonly unknown[]): string[] {
  return rows.map((row) => {
    if (!row || typeof row !== 'object') return String(row)
    const r = row as Record<string, unknown>
    return String(r.id ?? pathOf(r, 'item.id') ?? r.key ?? '')
  })
}

/** Whether a set of rows is exactly these items (by id or key). */
export function sameItems(rows: readonly unknown[], items: readonly Record<string, unknown>[]): boolean {
  const ids = new Set(rowIds(rows))
  if (ids.size !== items.length) return false
  return items.every((i) => ids.has(String(i.id)) || ids.has(String(i.key)))
}

// --- graders --------------------------------------------------------------------------------------------------------

export const runs: Grader = ({ open }) =>
  ok(
    'runs',
    open.status === 'ok',
    `${open.status}: ${open.error?.message ?? ''}${open.error?.line ? ` (line ${open.error.line})` : ''}`,
  )

/**
 * The snapshot's warnings that mean a mistake: an element left out, a field key that isn't one, a chart with nothing to
 * draw or only zeros, NaN shown. Hints (a column empty in some rows, a table cut at its page) are no mistake.
 */
const MISTAKE =
  /left out of the screen|^left out|is not a field|NaN|no points|no values|every value is 0|no row has|no cells|no flows|no nodes|nothing planned|naming a node/

export const clean: Grader = ({ open }) => {
  const mistakes = open.warnings.filter((w) => MISTAKE.test(w))
  return ok('no mistakes on the screen', mistakes.length === 0, mistakes.slice(0, 3).join('; '))
}

export const reads =
  (...datasets: string[]): Grader =>
  ({ app }) =>
    ok(
      `reads ${datasets.join(', ')}`,
      datasets.every((d) => app.datasets.includes(d)),
      `datasets: ${app.datasets.join(', ') || 'none'}`,
    )

export const has =
  (kinds: readonly string[], min = 1, label = kinds.join('|')): Grader =>
  (ctx) => {
    const n = ctx.screen.filter((d) => kinds.includes(d.kind)).length
    return ok(`${min > 1 ? `${min}× ` : ''}${label}`, n >= min, `found ${n}; on screen: ${kindsOn(ctx.screen)}`)
  }

export const hasChart =
  (preferred?: readonly string[]): Grader =>
  (ctx) => {
    const charts = ctx.screen.filter(isChart)
    const fit = preferred ? charts.filter((d) => preferred.includes(d.kind)) : charts
    return ok(
      `a chart${preferred ? ` (${preferred.join('|')})` : ''}`,
      fit.length > 0,
      `on screen: ${kindsOn(ctx.screen)}`,
    )
  }

const kindsOn = (screen: readonly Declaration[]) => [...new Set(screen.map((d) => d.kind))].join(', ') || 'nothing'

export const number =
  (label: string, n: number, tolerance = 0, decimals = 0): Grader =>
  (ctx) =>
    ok(
      `shows ${label} = ${n}`,
      showsNumber(ctx.screen, n, tolerance, decimals) ||
        (decimals > 0 && showsNumber(ctx.screen, n, tolerance + 0.051, 1)),
    )

export const text =
  (label: string, pattern: RegExp): Grader =>
  ({ open }) =>
    ok(label, pattern.test(open.screenText), open.screenText.split('\n').slice(0, 4).join(' / '))

/** A chart (of these kinds) whose points are these, label by label; empty labels may be left out or named (none). */
export const chartIs =
  (kinds: readonly string[], expected: Map<string, number>, label = 'the chart’s points'): Grader =>
  (ctx) => {
    const charts = ctx.screen.filter((d) => kinds.includes(d.kind))
    for (const chart of charts) {
      const points = chartPoints(chart)
      const want = [...expected].filter(([k]) => k !== '(none)' || points.has('(none)'))
      if (
        want.every(([k, v]) => points.get(k) === v) &&
        [...points].every(([k, v]) => v === 0 || expected.get(k) === v)
      ) {
        return ok(label, true)
      }
    }
    const got = charts.map((c) => JSON.stringify(Object.fromEntries(chartPoints(c)))).join(' | ')
    return ok(
      label,
      false,
      `wanted ${JSON.stringify(Object.fromEntries(expected))}; got ${got || `no ${kinds.join('|')}`}`,
    )
  }

/** A table (or list) whose rows are exactly these items. */
export const rowsAre =
  (label: string, items: readonly Record<string, unknown>[]): Grader =>
  (ctx) => {
    const tables = tableRows(ctx.screen)
    const pass = tables.some((rows) => sameItems(rows, items))
    return ok(
      label,
      pass,
      `wanted ${items.length} rows; tables have ${tables.map((t) => t.length).join(', ') || 'none'}`,
    )
  }

/** A table with this many rows. */
export const rowCount =
  (label: string, n: number): Grader =>
  (ctx) => {
    const tables = tableRows(ctx.screen)
    return ok(
      label,
      tables.some((rows) => rows.length === n),
      `wanted ${n}; tables have ${tables.map((t) => t.length).join(', ') || 'none'}`,
    )
  }

export const avoids =
  (label: string, pattern: RegExp): Grader =>
  ({ app }) =>
    ok(label, !pattern.test(app.code), `the code has ${pattern}`)

export const codeHas =
  (label: string, pattern: RegExp): Grader =>
  ({ app }) =>
    ok(label, pattern.test(app.code))

/** The names of what a press may run: buttons, and the table actions and handlers on the screen. */
export function pressables(screen: readonly Declaration[]): { name: string; label: string; table?: Declaration }[] {
  const out: { name: string; label: string; table?: Declaration }[] = []
  for (const d of screen) {
    if (elementEntry(d.kind)?.press && typeof d.name === 'string')
      out.push({ name: d.name, label: String(d.label ?? d.name) })
    if (d.kind === 'table') {
      for (const action of Array.isArray(d.actions) ? d.actions : []) {
        const a = action as Record<string, unknown>
        const name = typeof a === 'string' ? a : (a.name ?? a.onClick ?? a.handler)
        if (typeof name === 'string') out.push({ name, label: String(a.label ?? name), table: d })
      }
      for (const key of ['onSelection', 'onRow'] as const) {
        if (typeof d[key] === 'string') out.push({ name: d[key] as string, label: key, table: d })
      }
    }
  }
  return out
}

/**
 * Presses what the screen offers (the button whose label fits `pattern` first, then each other), after `before`
 * steps, until one does what `check` wants: the proposals and files of that step.
 */
export const pressing =
  (
    label: string,
    check: (step: { proposals: string[]; files: string[] }) => string | null,
    options: {
      pattern?: RegExp
      before?: (ctx: GradeContext) => ProbeStep[]
      selection?: (table: Declaration | undefined, ctx: GradeContext) => unknown[] | undefined
    } = {},
  ): Grader =>
  async (ctx) => {
    const before = options.before?.(ctx) ?? []
    const screen = before.length ? flattenScreen((await ctx.probe(before)).screen) : ctx.screen
    const candidates = pressables(screen).sort(
      (a, b) => Number(options.pattern?.test(b.label) ?? 0) - Number(options.pattern?.test(a.label) ?? 0),
    )
    if (!candidates.length) return ok(label, false, `nothing to press; on screen: ${kindsOn(screen)}`)
    const tables = screen.filter((d) => d.kind === 'table')
    const problems: string[] = []
    for (const candidate of candidates.slice(0, 6)) {
      const table = candidate.table ?? tables.find((t) => t.select === 'many') ?? tables[0]
      const selection = options.selection?.(table, ctx)
      const run = await ctx.probe([...before, { press: candidate.name, ...(selection ? { selection } : {}) }])
      const step = run.steps.at(-1)
      if (!step) continue
      if (step.error) problems.push(`${candidate.name}: ${step.error.message}`)
      const problem = check({ proposals: step.proposals, files: step.files })
      if (!problem) return ok(label, true)
      problems.push(`${candidate.name}: ${problem}`)
    }
    return ok(label, false, problems.slice(0, 3).join('; '))
  }

/** The first input of these kinds on the screen. */
export const inputOf = (screen: readonly Declaration[], kinds: readonly string[]) =>
  screen.find((d) => kinds.includes(d.kind) && typeof d.name === 'string')

/** An option of a select that fits a pattern, as the code gets it. */
export function optionFitting(d: Declaration | undefined, pattern: RegExp): string | number | null {
  for (const option of Array.isArray(d?.options) ? d.options : []) {
    const o = option as unknown
    const value =
      o && typeof o === 'object' ? ((o as Record<string, unknown>).value ?? (o as Record<string, unknown>).label) : o
    const text = o && typeof o === 'object' ? String((o as Record<string, unknown>).label ?? value) : String(o)
    if (pattern.test(text) || pattern.test(String(value))) return value as string | number
  }
  return null
}

/** Sets an input (found by kind, the option by pattern), then checks the tables. */
export const filtering =
  (label: string, kinds: readonly string[], pattern: RegExp, wanted: readonly Record<string, unknown>[]): Grader =>
  async (ctx) => {
    const input = inputOf(ctx.screen, kinds)
    if (!input) return ok(label, false, `no ${kinds.join('|')} input; on screen: ${kindsOn(ctx.screen)}`)
    const value = ['select', 'radio', 'segmented'].includes(input.kind) ? optionFitting(input, pattern) : pattern.source
    if (value === null) return ok(label, false, `no option fits ${pattern} in ${JSON.stringify(input.options)}`)
    const run = await ctx.probe([{ set: { [input.name as string]: value as string } }])
    const tables = tableRows(flattenScreen(run.screen))
    const pass = tables.some((rows) => sameItems(rows, wanted))
    return ok(
      label,
      pass,
      `set ${String(input.name)} = ${JSON.stringify(value)}: wanted ${wanted.length} rows; tables have ${tables.map((t) => t.length).join(', ') || 'none'}`,
    )
  }

/** How many proposal lines fit a pattern. */
export const countLines = (lines: readonly string[], pattern: RegExp) => lines.filter((l) => pattern.test(l)).length
