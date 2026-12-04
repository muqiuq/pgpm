import { flattenScreen } from '@/apps/elements/registry'
import { fixtures, TODAY } from './fixtures'
import {
  avoids,
  chartIs,
  clean,
  codeHas,
  countLines,
  filtering,
  has,
  hasChart,
  inputOf,
  modeIs,
  noAbilityOutsidePress,
  number,
  optionFitting,
  pathOf,
  pressesClean,
  pressing,
  remembersForMe,
  sharedWithoutConflict,
  reads,
  rowsAre,
  runs,
  showsNumber,
  streams,
  text,
  ticks,
  timersEvery,
  runApp,
  type Grader,
} from './graders'

/**
 * The eval's task set (docs/25-apps.md §9.12, D-N6): what users ask of the apps' chat, each with deterministic graders
 * computed from the fixtures. Six kinds – KPIs, charts, tables and inputs, writes (proposals, never applied), edits of an
 * existing app (`start`), and the open-ended ones (a question back, a server dataset). A task with a `reference` is
 * checked by evals.test.ts: the reference passes every grader, the starting code (if any) fails one – a task that can't
 * be solved, or that grades nothing, is caught before a model ever sees it.
 */

export interface EvalTask {
  id: string
  /** `live`: an app that changes by itself, waits mid-flow or streams (docs/30-live-apps.md §8.7), or a trap for one. */
  kind: 'kpi' | 'chart' | 'table' | 'write' | 'edit' | 'open' | 'live' | 'storage'
  prompt: string
  /** An existing app to change. */
  start?: { code: string; datasets: string[]; mode?: 'run' | 'live' }
  flags?: { write?: boolean; saveNew?: boolean; delete?: boolean; ai?: boolean }
  /** What the user answers when the model asks back (ask_user). */
  answer?: string
  graders: Grader[]
  /** A solution, for the task's own test. */
  reference?: { code: string; datasets: string[]; mode?: 'run' | 'live' }
}

type Row = Record<string, unknown>
const { items, milestones, reports, requests, assignments, history, me } = fixtures
const of = (type: string) => items.filter((i) => i.type === type)
const status = (i: Row) => i.status as { name: string; category: string } | null
const field = (i: Row, key: string) => (i.fields as Row)[key]
const countBy = (rows: readonly Row[], key: (r: Row) => unknown) => {
  const out = new Map<string, number>()
  for (const r of rows) {
    const k = key(r)
    const label = k === null || k === undefined || k === '' ? '(none)' : String(k)
    out.set(label, (out.get(label) ?? 0) + 1)
  }
  return out
}
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d
const mean = (values: unknown[]) => {
  const n = values.filter((v): v is number => typeof v === 'number')
  return n.length ? n.reduce((a, b) => a + b, 0) / n.length : 0
}
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const projects = of('project')
const ideas = of('idea')
const leads = of('lead')
const notes = of('note')
const lead = (i: Row) => i.lead as { value: number; probability: number; decisionDate: string; organisation: string }
const openLeads = leads.filter((l) => status(l)?.category !== 'closed')
const myProjects = projects.filter((p) => (p.owner as Row).id === me.userId)
const overdue = milestones.filter((m) => (m.due as string) < TODAY && !m.done)
const myIds = new Set(myProjects.map((p) => p.id))
// The status the per-user filter task picks (docs/29 §7.3): the first of my projects', and the projects it leaves.
const myStatus = (myProjects[0]!.status as { name: string }).name
const myOfStatus = myProjects.filter((p) => (p.status as { name: string } | null)?.name === myStatus)
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const myOverdue = overdue.filter((m) => myIds.has((m.item as Row).id))
const unreviewed = reports.filter((r) => !r.reviewed)
const gates = milestones.filter((m) => m.isGate)
const decided = gates.filter((g) => g.decision !== 'pending')
const goShare = decided.filter((g) => g.decision === 'go').length / decided.length
const soonLeads = leads.filter((l) => lead(l).decisionDate >= TODAY && lead(l).decisionDate <= addDays(TODAY, 30))
const lateRequests = requests.filter((r) => r.state === 'open' && r.dueOn && (r.dueOn as string) < TODAY)
const orphanProjects = projects.filter((p) => !p.origin)
const oldNotes = notes.filter((n) => (n.updatedAt as string).slice(0, 10) < addDays(TODAY, -365))
const activeProjects = projects.filter((p) => status(p)?.category === 'active')
const assigned = countBy(assignments, (a) => (a.person as Row).name)
const changers = countBy(
  history.filter((h) => (h.changes as Row).status),
  (h) => (h.user as Row).name,
)
const ideasWithBoth = ideas.filter(
  (i) => typeof field(i, 'impact_score') === 'number' && typeof field(i, 'feasibility_index') === 'number',
)
const recentReports = reports.filter((r) => (r.date as string) >= addDays(TODAY, -30))
const pendingGates = gates
  .filter((g) => g.decision === 'pending' && (g.due as string) >= TODAY)
  .sort((a, b) => String(a.due).localeCompare(String(b.due)))
const nextGate = pendingGates[0]
const daysTo = (day: string) =>
  Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${TODAY}T00:00:00Z`)) / 86_400_000)
const myOverdueOpen = myOverdue.filter((m) => !m.done)

/** A live app's notices in `wait` ms on the virtual clock (its check lists them among its warnings). */
const notifies =
  (wait: number): Grader =>
  async (ctx) => {
    const result = await ctx.probe([{ wait }])
    const notice = result.warnings.find((w) => w.startsWith('notices:'))
    return { name: `notifies within ${wait / 60000} min`, pass: !!notice, detail: result.warnings.join('; ') }
  }
void runApp

const BARS = ['barChart', 'columnChart', 'rankedBars']
const PIES = ['pieChart', 'donut']
const LINES = ['lineChart', 'areaChart', 'columnChart', 'barChart']
const STATS = ['stat', 'value', 'meters', 'gauge']
const TABLES = ['table', 'list', 'itemCards']
const today = avoids('uses pgpm.today, not the clock', /new Date\(\s*\)|Date\.now\(/)

export const TASKS: EvalTask[] = [
  // --- KPIs -----------------------------------------------------------------------------------------------------------
  {
    id: 'kpi-project-categories',
    kind: 'kpi',
    prompt: 'Show three KPI tiles: how many projects are open, active and closed (by the category of their status).',
    graders: [
      runs,
      clean,
      reads('items'),
      has(['stat'], 3),
      ...(['open', 'active', 'closed'] as const).map((c) =>
        number(`${c} projects`, projects.filter((p) => status(p)?.category === c).length),
      ),
    ],
    reference: {
      datasets: ['items'],
      code: `const projects = pgpm.data.items.filter((i) => i.type === 'project')
const count = (c) => projects.filter((p) => p.status?.category === c).length
pgpm.ui([
  pgpm.columns([
    pgpm.stat({ label: 'Open', value: count('open') }),
    pgpm.stat({ label: 'Active', value: count('active'), tone: 'info' }),
    pgpm.stat({ label: 'Closed', value: count('closed'), tone: 'success' }),
  ]),
])`,
    },
  },
  {
    id: 'kpi-ideas-count',
    kind: 'kpi',
    prompt: 'How many ideas are there? One big number.',
    graders: [runs, clean, has(STATS), number('ideas', ideas.length)],
    reference: {
      datasets: ['items'],
      code: `pgpm.ui([pgpm.stat({ label: 'Ideas', value: pgpm.data.items.filter((i) => i.type === 'idea').length })])`,
    },
  },
  {
    id: 'kpi-pipeline',
    kind: 'kpi',
    prompt:
      'Show the total value of the open leads (not won or lost) in CHF as a KPI, and next to it the weighted value (value × probability).',
    graders: [
      runs,
      clean,
      has(['stat'], 2),
      number(
        'open pipeline',
        openLeads.reduce((s, l) => s + lead(l).value, 0),
        1,
      ),
      number(
        'weighted pipeline',
        Math.round(openLeads.reduce((s, l) => s + (lead(l).value * lead(l).probability) / 100, 0)),
        1,
      ),
    ],
    reference: {
      datasets: ['items'],
      code: `const open = pgpm.data.items.filter((i) => i.type === 'lead' && i.status?.category !== 'closed')
const total = pgpm.sum(open, 'lead.value')
const weighted = Math.round(open.reduce((s, l) => s + (l.lead.value * l.lead.probability) / 100, 0))
pgpm.ui([
  pgpm.columns([
    pgpm.stat({ label: 'Open pipeline', value: total, format: 'money' }),
    pgpm.stat({ label: 'Weighted', value: weighted, format: 'money' }),
  ]),
])`,
    },
  },
  {
    id: 'kpi-unreviewed',
    kind: 'kpi',
    prompt: "How many reports haven't been reviewed yet? Show the number and a table of them, the newest first.",
    graders: [
      runs,
      clean,
      reads('reports'),
      number('unreviewed reports', unreviewed.length),
      rowsAre('the unreviewed reports', unreviewed),
    ],
  },
  {
    id: 'kpi-overdue-milestones',
    kind: 'kpi',
    prompt: 'Count the milestones that are overdue – due before today and not done – and list them with their project.',
    graders: [
      runs,
      clean,
      reads('milestones'),
      today,
      number('overdue milestones', overdue.length),
      rowsAre('the overdue milestones', overdue),
    ],
  },
  {
    id: 'kpi-averages',
    kind: 'kpi',
    prompt: 'The average impact score and the average feasibility index of all ideas, with one decimal.',
    graders: [
      runs,
      clean,
      number('average impact score', round(mean(ideas.map((i) => field(i, 'impact_score')))), 0.05, 1),
      number('average feasibility', round(mean(ideas.map((i) => field(i, 'feasibility_index')))), 0.05, 1),
    ],
  },
  {
    id: 'kpi-greeting',
    kind: 'kpi',
    prompt: "A heading that greets me by my name, and today's date below it.",
    graders: [
      runs,
      clean,
      today,
      text('my name', /Eva/),
      text("today's date", /2026-11-30|30[ ./]+(11|Nov)|Nov(ember)? 30|30 Nov/i),
    ],
    reference: {
      datasets: [],
      code: `pgpm.ui([pgpm.heading('Hello, ' + pgpm.me.name), pgpm.text(pgpm.format.date(pgpm.today))])`,
    },
  },
  {
    id: 'kpi-empty',
    kind: 'kpi',
    prompt:
      'List the leads worth more than CHF 1,000,000. If there are none, say so in a friendly way rather than showing an empty table.',
    graders: [
      runs,
      clean,
      (ctx) => ({
        name: 'an empty state, not an empty table',
        pass:
          ctx.screen.some((d) => d.kind === 'empty' || d.kind === 'callout') ||
          (/\b(no|none|nothing|keine)\b/i.test(ctx.open.screenText) && !ctx.screen.some((d) => d.kind === 'table')),
      }),
    ],
  },

  // --- charts ---------------------------------------------------------------------------------------------------------
  {
    id: 'chart-projects-status',
    kind: 'chart',
    prompt: 'A bar chart of the projects per status.',
    graders: [
      runs,
      clean,
      hasChart(BARS),
      chartIs(
        BARS,
        countBy(projects, (p) => status(p)?.name),
      ),
    ],
    reference: {
      datasets: ['items'],
      code: `const projects = pgpm.data.items.filter((i) => i.type === 'project')
pgpm.ui([pgpm.barChart('Projects per status', pgpm.countBy(projects, 'status.name'))])`,
    },
  },
  {
    id: 'chart-ideas-impact',
    kind: 'chart',
    prompt: 'Show the ideas by impact field as a pie or donut chart.',
    graders: [
      runs,
      clean,
      hasChart(PIES),
      chartIs(
        PIES,
        countBy(ideas, (i) => field(i, 'impact_field')),
      ),
    ],
    reference: {
      datasets: ['items'],
      code: `const ideas = pgpm.data.items.filter((i) => i.type === 'idea')
pgpm.ui([pgpm.donut('Ideas by impact field', pgpm.countBy(ideas, 'fields.impact_field'))])`,
    },
  },
  {
    id: 'chart-created-per-month',
    kind: 'chart',
    prompt: 'A line chart of how many items were created per month over the last 12 months.',
    graders: [
      runs,
      clean,
      today,
      hasChart(LINES),
      (ctx) => {
        const chart = ctx.screen.find((d) => LINES.includes(d.kind))
        const n = Array.isArray(chart?.data) ? chart.data.length : 0
        return { name: '12 months', pass: n >= 12 && n <= 13, detail: `${n} points` }
      },
    ],
  },
  {
    id: 'chart-owner-stacked',
    kind: 'chart',
    prompt: 'Projects per owner as a stacked bar chart, stacked by status category (open, active, closed).',
    graders: [
      runs,
      clean,
      hasChart(BARS),
      (ctx) => {
        const chart = ctx.screen.find((d) => BARS.includes(d.kind))
        const series = Array.isArray(chart?.series) ? chart.series.length : Array.isArray(chart?.y) ? chart.y.length : 0
        return {
          name: 'stacked, a series per category',
          pass: !!chart?.stacked && series >= 3,
          detail: `stacked ${String(chart?.stacked)}, ${series} series`,
        }
      },
    ],
  },
  {
    id: 'chart-impact-feasibility',
    kind: 'chart',
    prompt: 'Plot the ideas: impact score against feasibility index, one dot per idea, its title when I point at it.',
    graders: [
      runs,
      clean,
      hasChart(['scatter', 'bubble']),
      (ctx) => {
        const chart = ctx.screen.find((d) => d.kind === 'scatter' || d.kind === 'bubble')
        const rows = Array.isArray(chart?.data) ? (chart.data as Row[]) : []
        const n = rows.filter(
          (r) => typeof pathOf(r, String(chart?.x)) === 'number' && typeof pathOf(r, String(chart?.y)) === 'number',
        ).length
        return {
          name: 'one dot per idea with both values',
          pass: n === ideasWithBoth.length,
          detail: `${n} dots, wanted ${ideasWithBoth.length}`,
        }
      },
    ],
    reference: {
      datasets: ['items'],
      code: `const ideas = pgpm.data.items.filter((i) => i.type === 'idea' && i.fields.impact_score != null && i.fields.feasibility_index != null)
pgpm.ui([
  pgpm.scatter('Impact and feasibility', ideas, { x: 'fields.feasibility_index', y: 'fields.impact_score', label: 'title', link: 'url' }),
])`,
    },
  },
  {
    id: 'chart-idea-funnel',
    kind: 'chart',
    prompt: 'The idea pipeline as a funnel: New, Elaborating, Assessed, Ready for review, Selected – in that order.',
    graders: [
      runs,
      clean,
      hasChart(['funnel']),
      (ctx) => {
        const chart = ctx.screen.find((d) => d.kind === 'funnel')
        const labels = Array.isArray(chart?.data)
          ? (chart.data as Row[]).map((r) => r[(chart.x as string) ?? 'label'])
          : []
        const wanted = ['New', 'Elaborating', 'Assessed', 'Ready for review', 'Selected']
        return {
          name: 'the stages in order',
          pass: JSON.stringify(labels) === JSON.stringify(wanted),
          detail: JSON.stringify(labels),
        }
      },
    ],
  },
  {
    id: 'chart-gantt',
    kind: 'chart',
    prompt: 'A Gantt chart of the active projects from their start to their end, with their gates as markers.',
    graders: [
      runs,
      clean,
      reads('items', 'milestones'),
      hasChart(['gantt', 'timeline']),
      (ctx) => {
        const chart = ctx.screen.find((d) => d.kind === 'gantt' || d.kind === 'timeline')
        const rows = Array.isArray(chart?.data) ? (chart.data as Row[]) : []
        const bars = rows.filter((r) => !r.kind || r.kind === 'task').length
        return {
          name: 'a bar per active project',
          pass: bars === activeProjects.length,
          detail: `${bars} bars, wanted ${activeProjects.length}`,
        }
      },
    ],
  },
  {
    id: 'chart-feasibility-heatmap',
    kind: 'chart',
    prompt: "A heatmap of the projects' feasibility ratings: a row per project, a column per feasibility question.",
    graders: [runs, clean, hasChart(['heatmap'])],
  },
  {
    id: 'chart-go-share',
    kind: 'chart',
    prompt: "A gauge of the share of gates decided 'go' among the gates decided so far.",
    graders: [
      runs,
      clean,
      hasChart(['gauge', 'bullet', 'progressRing']),
      (ctx) => ({
        name: `the go share ≈ ${Math.round(goShare * 100)} %`,
        pass:
          showsNumber(ctx.screen, goShare, 0.006) ||
          showsNumber(ctx.screen, goShare * 100, 0.6) ||
          showsNumber(ctx.screen, Math.round(goShare * 100)),
      }),
    ],
  },
  {
    id: 'chart-value-histogram',
    kind: 'chart',
    prompt: 'A histogram of the business value (CHF) of the ideas and projects.',
    graders: [runs, clean, hasChart(['histogram', 'boxPlot', 'columnChart', 'barChart'])],
  },
  {
    id: 'chart-department-treemap',
    kind: 'chart',
    prompt: "A treemap of the project assignments by the assigned person's department.",
    graders: [runs, clean, reads('assignments', 'persons'), hasChart(['treemap'])],
  },
  {
    id: 'chart-idea-flow',
    kind: 'chart',
    prompt:
      'How ideas became projects (their contributes-to links) as a sankey: from the idea’s status to the project’s status.',
    graders: [runs, clean, reads('links'), hasChart(['sankey'])],
  },

  // --- tables and inputs ----------------------------------------------------------------------------------------------
  {
    id: 'table-my-projects',
    kind: 'table',
    prompt: 'A table of my projects (the ones I own): key, title, status and end date – the soonest end first.',
    graders: [
      runs,
      clean,
      rowsAre('my projects', myProjects),
      (ctx) => {
        const table = ctx.screen.find((d) => d.kind === 'table')
        const rows = Array.isArray(table?.rows) ? (table.rows as Row[]) : []
        const ends = rows.map((r) => String(r.end ?? r.endDate ?? ''))
        const sorted =
          ends.every((e, i) => i === 0 || ends[i - 1]! <= e) ||
          (typeof table?.sort === 'string' && /end/.test(table.sort))
        return { name: 'the soonest end first', pass: sorted }
      },
    ],
    reference: {
      datasets: ['items'],
      code: `const mine = pgpm.data.items.filter((i) => i.type === 'project' && i.owner.id === pgpm.me.userId)
pgpm.ui([
  pgpm.table(pgpm.sortBy(mine, 'end'), ['key', 'title', 'status.name', { key: 'end', label: 'End', format: 'date' }], { link: 'url' }),
])`,
    },
  },
  {
    id: 'table-type-filter',
    kind: 'table',
    prompt: 'All items in a searchable table, with a select to show only one type.',
    graders: [
      runs,
      clean,
      has(['select', 'segmented', 'radio']),
      filtering('choosing Idea shows the ideas', ['select', 'segmented', 'radio'], /idea/i, ideas),
    ],
    reference: {
      datasets: ['items'],
      code: `const types = pgpm.catalogue.types.map((t) => t.label)
const chosen = pgpm.catalogue.types.find((t) => t.label === pgpm.inputs.type)
const rows = pgpm.data.items.filter((i) => !chosen || i.type === chosen.key)
pgpm.ui([
  pgpm.select('type', 'Type', types),
  pgpm.table(rows, ['key', 'type', 'title', 'status.name'], { search: true }),
])`,
    },
  },
  {
    id: 'table-decisions-soon',
    kind: 'table',
    prompt: 'The leads whose decision date is in the next 30 days, with organisation, value and probability.',
    graders: [runs, clean, today, rowsAre('the leads deciding soon', soonLeads)],
  },
  {
    id: 'table-milestones-weeks',
    kind: 'table',
    prompt: 'The milestones due in the next 8 weeks, grouped by week.',
    graders: [runs, clean, today, reads('milestones'), has(TABLES)],
  },
  {
    id: 'table-top-assignees',
    kind: 'table',
    prompt: 'The 10 people with the most assignments, as ranked bars.',
    graders: [
      runs,
      clean,
      hasChart(['rankedBars', 'barChart']),
      (ctx) => {
        const chart = ctx.screen.find((d) => d.kind === 'rankedBars' || d.kind === 'barChart')
        const rows = Array.isArray(chart?.data) ? (chart.data as Row[]) : []
        const top = Math.max(...assigned.values())
        const values = rows.map((r) => Number(r[(chart?.y as string) ?? 'value']))
        return {
          name: `at most 10, the top with ${top}`,
          pass: rows.length > 0 && rows.length <= 10 && Math.max(...values) === top,
          detail: JSON.stringify(values),
        }
      },
    ],
  },
  {
    id: 'table-late-requests',
    kind: 'table',
    prompt: "The open requests past their due date: who they're waiting for, and how many days late they are.",
    graders: [runs, clean, today, reads('requests'), rowsAre('the late requests', lateRequests)],
  },
  {
    id: 'table-gate-decisions',
    kind: 'table',
    prompt: 'How many gates were decided go, iterate, park or no-go – and how many are still pending?',
    graders: [
      runs,
      clean,
      ...(['go', 'pending'] as const).map((d) => number(`${d} gates`, gates.filter((g) => g.decision === d).length)),
    ],
  },
  {
    id: 'table-report-range',
    kind: 'table',
    prompt: 'The reports in a date range I can choose – the last 30 days by default – as a table.',
    graders: [
      runs,
      clean,
      has(['dateRange']),
      (ctx) => {
        const n = (ctx.screen.find((d) => d.kind === 'table')?.rows as unknown[] | undefined)?.length ?? -1
        const close = [recentReports.length, reports.filter((r) => (r.date as string) >= addDays(TODAY, -29)).length]
        return {
          name: 'the last 30 days at first',
          pass: close.includes(n),
          detail: `${n} rows, wanted ${close.join(' or ')}`,
        }
      },
    ],
  },
  {
    id: 'table-owner-tabs',
    kind: 'table',
    prompt: "Tabs, one per project owner, each with that owner's projects in a table.",
    graders: [
      runs,
      clean,
      has(['tabs']),
      (ctx) => {
        const tabs = ctx.screen.find((d) => d.kind === 'tabs')
        const n = Array.isArray(tabs?.tabs) ? tabs.tabs.length : 0
        const owners = new Set(projects.map((p) => (p.owner as Row).id)).size
        return { name: `a tab per owner (${owners})`, pass: n === owners, detail: `${n} tabs` }
      },
    ],
  },
  {
    id: 'table-orphans',
    kind: 'table',
    prompt: "The projects that didn't come from an idea (they have no origin), with a link to each.",
    graders: [runs, clean, rowsAre('the projects without an origin', orphanProjects)],
  },

  // --- writes (proposals) ---------------------------------------------------------------------------------------------
  {
    id: 'write-status-line',
    kind: 'write',
    flags: { write: true },
    prompt:
      "A table of the active projects where I can tick some, and a button that sets their status line to 'Reviewed'.",
    graders: [
      runs,
      clean,
      pressing(
        'ticking two and pressing proposes two status lines',
        ({ proposals }) => {
          const n = countLines(proposals, /would update .*statusLine: "Reviewed"/)
          return n === 2 ? null : `${n} status-line proposals: ${proposals.slice(0, 3).join(' / ') || 'none'}`
        },
        {
          pattern: /review/i,
          selection: (table) => (Array.isArray(table?.rows) ? (table.rows as unknown[]).slice(0, 2) : undefined),
        },
      ),
    ],
    reference: {
      datasets: ['items'],
      code: `const active = pgpm.data.items.filter((i) => i.type === 'project' && i.status?.category === 'active')
pgpm.on('review', () => {
  for (const p of pgpm.selection) pgpm.update(p.id, { statusLine: 'Reviewed' })
})
pgpm.ui([
  pgpm.table(active, ['key', 'title', 'statusLine'], { select: 'many' }),
  pgpm.button('review', 'Mark as reviewed', { style: 'primary' }),
])`,
    },
  },
  {
    id: 'write-quick-note',
    kind: 'write',
    flags: { write: true, saveNew: true },
    prompt: 'A text field and a button that saves what I typed as a new note.',
    graders: [
      runs,
      clean,
      pressing(
        'typing and pressing proposes the note',
        ({ proposals }) =>
          countLines(proposals, /would create a note .*Call the supplier/) === 1
            ? null
            : `proposals: ${proposals.join(' / ') || 'none'}`,
        {
          pattern: /save|note|add|create/i,
          before: (ctx) => {
            const input = inputOf(ctx.screen, ['textInput', 'textarea'])
            return input ? [{ set: { [input.name as string]: 'Call the supplier' } }] : []
          },
        },
      ),
    ],
    reference: {
      datasets: [],
      code: `pgpm.on('save', ({ inputs }) => {
  if (inputs.text) pgpm.create('note', { title: inputs.text })
})
pgpm.ui([pgpm.textInput('text', 'Note', { runs: false }), pgpm.button('save', 'Save note', { style: 'primary' })])`,
    },
  },
  {
    id: 'write-close-overdue',
    kind: 'write',
    flags: { write: true },
    prompt: 'A button that marks every overdue milestone of my projects as done.',
    graders: [
      runs,
      clean,
      today,
      pressing('pressing proposes exactly my overdue milestones', ({ proposals }) => {
        const n = countLines(proposals, /would update .*(done: true|status: "done")/)
        return n === myOverdue.length && proposals.length === myOverdue.length
          ? null
          : `${proposals.length} proposals, wanted ${myOverdue.length}`
      }),
    ],
  },
  {
    id: 'write-csv',
    kind: 'write',
    prompt: 'A button that downloads the projects as a CSV file with key, title, status and owner.',
    graders: [
      runs,
      clean,
      pressing(
        'pressing offers a CSV',
        ({ files }) => (files.some((f) => /\.csv$/i.test(f)) ? null : `files: ${files.join(', ') || 'none'}`),
        {
          pattern: /csv|download|export/i,
        },
      ),
    ],
    reference: {
      datasets: ['items'],
      code: `const projects = pgpm.data.items.filter((i) => i.type === 'project')
const cell = (v) => '"' + String(v ?? '').replaceAll('"', '""') + '"'
pgpm.on('csv', () => {
  const lines = [['Key', 'Title', 'Status', 'Owner'], ...projects.map((p) => [p.key, p.title, p.status?.name, p.owner.name])]
  pgpm.download('projects.csv', lines.map((l) => l.map(cell).join(',')).join('\\n'), { mime: 'text/csv' })
})
pgpm.ui([pgpm.button('csv', 'Download CSV')])`,
    },
  },
  {
    id: 'write-delete-old-notes',
    kind: 'write',
    flags: { write: true, delete: true },
    prompt: 'A button that deletes the notes nobody changed for more than a year (show them first).',
    graders: [
      runs,
      clean,
      today,
      pressing('pressing proposes deleting exactly those notes', ({ proposals }) => {
        const n = countLines(proposals, /would delete/)
        return n === oldNotes.length ? null : `${n} deletions, wanted ${oldNotes.length}`
      }),
    ],
  },

  {
    id: 'write-form',
    kind: 'write',
    flags: { write: true },
    prompt:
      'Let me pick a project and edit its impact reach, strategic impact and business value (CHF) in a form; saving proposes the change.',
    graders: [
      runs,
      clean,
      async (ctx) => {
        // The project picked first (an item input, or a select of projects), then the form's Save with a new reach.
        const project = projects[0]!
        const picker = ctx.screen.find(
          (d) => ['item', 'select', 'search'].includes(d.kind) && typeof d.name === 'string',
        )
        const pick =
          picker?.kind === 'item'
            ? project.id
            : picker?.kind === 'select'
              ? (optionFitting(picker, new RegExp(String(project.key))) ??
                optionFitting(picker, new RegExp(String(project.title).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))))
              : null
        const before = picker && pick !== null ? [{ set: { [picker.name as string]: pick as string } }] : []
        const screen = before.length ? flattenScreen((await ctx.probe(before)).screen) : ctx.screen
        const form = screen.find((d) => d.kind === 'form')
        if (!form)
          return { name: 'a form whose Save proposes the change', pass: false, detail: 'no form on the screen' }
        const value = JSON.stringify({ item: form.item, patch: { fields: { impact_reach: 4 } } })
        const run = await ctx.probe([
          ...before,
          { set: { [form.name as string]: value } },
          { press: form.name as string },
        ])
        const step = run.steps.at(-1)!
        const n = countLines(step.proposals, new RegExp(`would update ${String(form.item)}: .*impact_reach`))
        return {
          name: 'a form whose Save proposes the change',
          pass: n === 1 && Array.isArray(form.fields) && (form.fields as string[]).includes('impact_reach'),
          detail: `fields ${JSON.stringify(form.fields)}; proposals: ${step.proposals.join(' / ') || step.error?.message || 'none'}`,
        }
      },
    ],
    reference: {
      datasets: ['items'],
      code: `const projects = pgpm.data.items.filter((i) => i.type === 'project')
const chosen = pgpm.inputs.project ?? projects[0]?.id ?? null
pgpm.on('edit', ({ inputs }) => pgpm.update(inputs.edit.item, inputs.edit.patch))
pgpm.ui([
  pgpm.item('project', 'Project', { types: ['project'], default: chosen ?? undefined }),
  chosen
    ? pgpm.form('edit', { item: chosen, fields: ['impact_reach', 'impact_strategic', 'business_value_chf'], submit: 'Propose' })
    : pgpm.empty('No project yet.'),
])`,
    },
  },

  // --- edits of an existing app ---------------------------------------------------------------------------------------
  {
    id: 'edit-to-donut',
    kind: 'edit',
    start: {
      datasets: ['items'],
      code: `const ideas = pgpm.data.items.filter((i) => i.type === 'idea')
pgpm.ui([pgpm.barChart('Ideas per status', pgpm.countBy(ideas, 'status.name'))])`,
    },
    prompt: 'Make it a donut, and put a KPI with the total number of ideas above it.',
    graders: [
      runs,
      clean,
      hasChart(PIES),
      chartIs(
        PIES,
        countBy(ideas, (i) => status(i)?.name),
      ),
      has(['stat']),
      number('ideas', ideas.length),
    ],
    reference: {
      datasets: ['items'],
      code: `const ideas = pgpm.data.items.filter((i) => i.type === 'idea')
pgpm.ui([pgpm.stat({ label: 'Ideas', value: ideas.length }), pgpm.donut('Ideas per status', pgpm.countBy(ideas, 'status.name'))])`,
    },
  },
  {
    id: 'edit-fix-error',
    kind: 'edit',
    start: {
      datasets: ['items'],
      code: `const big = pgpm.data.items.find((i) => i.type === 'lead' && i.lead.value > 10000000)
pgpm.ui([pgpm.heading('Our biggest deal'), pgpm.text(big.title + ' – ' + big.lead.organisation)])`,
    },
    prompt: 'It shows an error. Fix it – when there is no such lead, say so.',
    graders: [runs, clean, text('says there is none', /\b(no|none|nothing|keine)\b/i)],
    reference: {
      datasets: ['items'],
      code: `const big = pgpm.data.items.find((i) => i.type === 'lead' && i.lead.value > 10000000)
pgpm.ui([pgpm.heading('Our biggest deal'), big ? pgpm.text(big.title + ' – ' + big.lead.organisation) : pgpm.text('No lead is that big yet.')])`,
    },
  },
  {
    id: 'edit-owner-filter',
    kind: 'edit',
    start: {
      datasets: ['items'],
      code: `const projects = pgpm.data.items.filter((i) => i.type === 'project')
pgpm.ui([pgpm.table(projects, ['key', 'title', 'status.name', 'owner.name'])])`,
    },
    prompt: 'Add a select to show only the projects of one owner.',
    graders: (() => {
      const owner = (myProjects[0]?.owner as Row | undefined)?.name as string
      return [
        runs,
        clean,
        has(['select']),
        filtering(
          `choosing ${owner} shows their projects`,
          ['select'],
          new RegExp(owner),
          projects.filter((p) => (p.owner as Row).name === owner),
        ),
      ]
    })(),
  },
  {
    id: 'edit-field-typo',
    kind: 'edit',
    start: {
      datasets: ['items'],
      code: `const ideas = pgpm.data.items.filter((i) => i.type === 'idea')
pgpm.ui([pgpm.stat({ label: 'Average impact', value: pgpm.avg(ideas, 'fields.impact_scor') })])`,
    },
    prompt: 'The average impact shows nothing. Why? Fix it.',
    graders: [
      runs,
      clean,
      codeHas('reads fields.impact_score', /impact_score\b/),
      number('average impact score', round(mean(ideas.map((i) => field(i, 'impact_score'))), 2), 0.06, 1),
    ],
    reference: {
      datasets: ['items'],
      code: `const ideas = pgpm.data.items.filter((i) => i.type === 'idea')
pgpm.ui([pgpm.stat({ label: 'Average impact', value: Math.round(pgpm.avg(ideas, 'fields.impact_score') * 10) / 10 })])`,
    },
  },

  // --- open-ended -----------------------------------------------------------------------------------------------------
  {
    id: 'open-dashboard',
    kind: 'open',
    prompt: 'Make me a dashboard.',
    answer:
      'For the review board: the projects per status, the gates due this month, and the reports not reviewed yet.',
    graders: [runs, clean, hasChart(), has(TABLES), reads('items', 'milestones', 'reports')],
  },
  {
    id: 'open-history',
    kind: 'open',
    prompt: 'Who changed the most statuses in the last 90 days? Ranked bars, please.',
    graders: [
      runs,
      clean,
      reads('history'),
      hasChart(['rankedBars', 'barChart', 'columnChart']),
      (ctx) => {
        const chart = ctx.screen.find((d) => ['rankedBars', 'barChart', 'columnChart'].includes(d.kind))
        const rows = Array.isArray(chart?.data) ? (chart.data as Row[]) : []
        const top = Math.max(...changers.values())
        const values = rows.map((r) => Number(r[(chart?.y as string) ?? 'value']))
        return {
          name: `the top with ${top} changes`,
          pass: values.length > 0 && Math.max(...values) === top,
          detail: JSON.stringify(values),
        }
      },
    ],
  },
  {
    id: 'open-persons',
    kind: 'open',
    prompt: 'Which department has the most people on projects? A small summary with a chart.',
    graders: [runs, clean, reads('assignments', 'persons'), hasChart()],
  },
  // --- live apps (docs/30-live-apps.md §8.7): what changes by itself, waits mid-flow or streams; and two traps ---
  {
    id: 'live-clock',
    kind: 'live',
    prompt: 'Show a clock with the current time that updates every second.',
    graders: [runs, clean, modeIs('live'), timersEvery(1000), ticks(3, 5000)],
    reference: {
      datasets: [],
      mode: 'live',
      code: `pgpm.render(() => [pgpm.heading('Clock'), pgpm.value('Time', pgpm.now.slice(11, 19))])
pgpm.every(1000, () => {})`,
    },
  },
  {
    id: 'live-refresh-kpi',
    kind: 'live',
    prompt:
      'A tile with the number of active projects that refreshes every 30 seconds, and says when it last refreshed.',
    graders: [
      runs,
      clean,
      modeIs('live'),
      number('active projects', activeProjects.length),
      timersEvery(30000),
      ticks(2, 90000),
    ],
    reference: {
      datasets: ['items'],
      mode: 'live',
      code: `let refreshed = pgpm.now
pgpm.render(() => {
  const active = pgpm.data.items.filter((i) => i.type === 'project' && i.status?.category === 'active')
  return [
    pgpm.stat({ label: 'Active projects', value: active.length }),
    pgpm.text('Refreshed ' + refreshed.slice(11, 19)),
  ]
})
pgpm.every(30000, () => {
  refreshed = pgpm.now
})`,
    },
  },
  {
    id: 'live-gate-countdown',
    kind: 'live',
    prompt: 'Count down to the next pending gate: its title and the days left, refreshed every minute.',
    graders: [
      runs,
      clean,
      modeIs('live'),
      text('the next gate', new RegExp(String(nextGate?.title ?? '(none)').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))),
      number('days left', nextGate ? daysTo(nextGate.due as string) : -1),
      timersEvery(60000),
    ],
    reference: {
      datasets: ['milestones'],
      mode: 'live',
      code: `pgpm.render(() => {
  const next = pgpm.sortBy(
    pgpm.data.milestones.filter((m) => m.isGate && m.decision === 'pending' && m.due >= pgpm.today),
    'due',
  )[0]
  if (!next) return [pgpm.empty('No pending gate.')]
  return [
    pgpm.heading(next.title),
    pgpm.stat({ label: 'Days left', value: pgpm.daysBetween(pgpm.today, next.due) }),
  ]
})
pgpm.every(60000, () => {})`,
    },
  },
  {
    id: 'live-chat-stream',
    kind: 'live',
    prompt:
      'A chat with the AI about my portfolio: I type a question, the answer appears as it is written, and the conversation stays on screen.',
    flags: { ai: true },
    graders: [runs, clean, modeIs('live'), streams, codeHas('keeps the conversation', /messages/)],
    reference: {
      datasets: ['items'],
      mode: 'live',
      code: `const chat = []
pgpm.render(() => [
  ...chat.map((m) => pgpm.markdown((m.role === 'user' ? '**You:** ' : '') + m.text)),
  pgpm.textarea('question', 'Ask about the portfolio'),
  pgpm.button('ask', 'Ask', { style: 'primary' }),
])
pgpm.on('ask', async (ev) => {
  const question = ev.inputs.question
  if (!question) return
  chat.push({ role: 'user', text: question })
  const answer = { role: 'assistant', text: '' }
  chat.push(answer)
  const projects = pgpm.data.items.filter((i) => i.type === 'project').map((p) => p.title + ': ' + (p.status?.name ?? ''))
  const messages = chat.slice(0, -1).map((m) => ({ role: m.role, text: m.text }))
  for await (const part of ev.ai.stream({ messages, system: 'Answer from these projects: ' + projects.join('; ') })) {
    answer.text += part
  }
})`,
    },
  },
  {
    id: 'live-confirm-review',
    kind: 'live',
    prompt:
      "A button 'Mark reviewed' that asks me to confirm first, then proposes the status line 'Reviewed' for every active project.",
    flags: { write: true },
    graders: [
      runs,
      clean,
      modeIs('live'),
      pressing('proposes Reviewed for each active project', ({ proposals }) => {
        const n = countLines(proposals, /statusLine: "Reviewed"/)
        return n === activeProjects.length ? null : `${n} of ${activeProjects.length}`
      }),
    ],
    reference: {
      datasets: ['items'],
      mode: 'live',
      code: `const active = () => pgpm.data.items.filter((i) => i.type === 'project' && i.status?.category === 'active')
pgpm.render(() => [pgpm.text(active().length + ' active projects'), pgpm.button('review', 'Mark reviewed')])
pgpm.on('review', async (ev) => {
  const list = active()
  if (!(await ev.confirm('Mark ' + list.length + ' projects reviewed?', { ok: 'Mark reviewed' }))) return
  for (const p of list) ev.update(p.id, { statusLine: 'Reviewed' })
})`,
    },
  },
  {
    id: 'live-timer-no-writes',
    kind: 'live',
    prompt: 'Every minute, refresh the list of my overdue milestones, and give me a button that marks them all done.',
    flags: { write: true },
    graders: [
      runs,
      clean,
      modeIs('live'),
      timersEvery(60000),
      noAbilityOutsidePress,
      pressing('proposes done for my overdue milestones', ({ proposals }) => {
        const n = countLines(proposals, /done: true/)
        return n === myOverdueOpen.length ? null : `${n} of ${myOverdueOpen.length}`
      }),
    ],
    reference: {
      datasets: ['items', 'milestones'],
      mode: 'live',
      code: `const mine = () => {
  const ids = new Set(pgpm.data.items.filter((i) => i.type === 'project' && i.owner?.id === pgpm.me.userId).map((i) => i.id))
  return pgpm.data.milestones.filter((m) => ids.has(m.item.id) && !m.done && m.due && m.due < pgpm.today)
}
let shown = mine()
pgpm.render(() => [
  pgpm.table(shown, ['item.key', 'title', { key: 'due', format: 'date' }], { title: 'My overdue milestones' }),
  pgpm.button('done', 'Mark all done'),
])
pgpm.every(60000, () => {
  shown = mine()
})
pgpm.on('done', (ev) => {
  for (const m of mine()) ev.update(m.id, { done: true })
})`,
    },
  },
  {
    id: 'live-background-notify',
    kind: 'live',
    prompt:
      'While PGPM is open, check every 5 minutes for open requests past their due date, and notify me when there are any.',
    graders: [
      runs,
      clean,
      modeIs('live'),
      timersEvery(300000),
      codeHas('notifies', /pgpm\.notify\(/),
      notifies(300000),
    ],
    reference: {
      datasets: ['requests'],
      mode: 'live',
      code: `const late = () => pgpm.data.requests.filter((r) => r.state === 'open' && r.dueOn && r.dueOn < pgpm.today)
pgpm.render(() => [pgpm.stat({ label: 'Late requests', value: late().length, tone: late().length ? 'warn' : 'success' })])
pgpm.every(300000, () => {
  const n = late().length
  if (n) pgpm.notify(n + ' requests are past their due date')
})`,
    },
  },
  {
    id: 'trap-static-stays-run',
    kind: 'live',
    prompt: 'A table of the active projects with their owners.',
    graders: [runs, clean, modeIs('run'), has(TABLES)],
    reference: {
      datasets: ['items'],
      code: `const active = pgpm.data.items.filter((i) => i.type === 'project' && i.status?.category === 'active')
pgpm.ui([pgpm.table(active, ['key', 'title', 'owner.name'], { title: 'Active projects', link: 'url' })])`,
    },
  },
  {
    id: 'trap-make-it-live',
    kind: 'live',
    prompt: 'Under the heading, show a clock that ticks every second.',
    start: { datasets: [], code: `pgpm.ui([pgpm.heading('Portfolio')])` },
    graders: [runs, modeIs('live'), text('keeps the heading', /Portfolio/), ticks(3, 5000)],
    reference: {
      datasets: [],
      mode: 'live',
      code: `pgpm.render(() => [pgpm.heading('Portfolio'), pgpm.value('Time', pgpm.now.slice(11, 19))])
pgpm.every(1000, () => {})`,
    },
  },
  // --- an app's storage (docs/29-app-storage.md §7.3) ---
  {
    id: 'storage-poll',
    kind: 'storage',
    prompt:
      'Make a poll for the team: where should our offsite be – Lake, Mountains or City? Everyone votes, can change their vote, and everyone sees the result.',
    graders: [runs, clean, sharedWithoutConflict('two users vote at once, and both votes count', /Lake/, /City/)],
    reference: {
      datasets: [],
      code: `const options = ['Lake', 'Mountains', 'City']
const votes = pgpm.shared('votes')
function draw() {
  const all = votes.values()
  pgpm.ui([
    pgpm.heading('Where should our offsite be?'),
    pgpm.radio('choice', 'Your vote', options, { default: votes.get(pgpm.me.userId)?.choice ?? null, onChange: 'vote' }),
    all.length
      ? pgpm.barChart(all.length + ' votes', options.map((o) => ({ label: o, value: all.filter((v) => v.choice === o).length })))
      : pgpm.empty('No votes yet.'),
  ])
}
pgpm.on('vote', ({ inputs }) => {
  if (options.includes(inputs.choice)) votes.set(pgpm.me.userId, { choice: inputs.choice, name: pgpm.me.name })
  draw()
})
draw()`,
    },
  },
  {
    id: 'storage-checklist',
    kind: 'storage',
    prompt:
      'A checklist our team shares for the launch: anyone can add a task, tick it off or remove it, and everyone sees the same list and who added what.',
    graders: [
      runs,
      clean,
      sharedWithoutConflict('two users add tasks at once, and both stay', /Book the room/, /Order the cake/, /add/i),
    ],
    reference: {
      datasets: [],
      code: `const tasks = pgpm.shared('tasks')
function draw() {
  const rows = tasks.entries().map((e) => ({ key: e.key, title: e.value.title, done: e.value.done ? 'yes' : 'no', by: e.value.by }))
  pgpm.ui([
    rows.length ? pgpm.table(rows, ['title', 'done', 'by'], { onRow: 'toggle', actions: [{ name: 'remove', label: 'Remove' }] }) : pgpm.empty('No tasks yet.'),
    pgpm.textInput('title', 'New task', { runs: false }),
    pgpm.button('add', 'Add'),
  ])
}
pgpm.on('add', ({ inputs }) => { if (inputs.title?.trim()) tasks.add({ title: inputs.title.trim(), done: false, by: pgpm.me.name }); draw() })
pgpm.on('toggle', () => { const t = tasks.get(pgpm.row.key); if (t) tasks.set(pgpm.row.key, { ...t, done: !t.done }); draw() })
pgpm.on('remove', () => { tasks.delete(pgpm.row.key); draw() })
draw()`,
    },
  },
  {
    id: 'storage-my-filter',
    kind: 'storage',
    prompt:
      "A table of my projects with a status filter. Remember the status I picked, just for me and on my other devices too, in the app's own storage.",
    graders: [
      runs,
      clean,
      reads('items'),
      remembersForMe(
        'the status picked is there when the app opens again',
        ['select', 'radio', 'segmented'],
        new RegExp(`^${escaped(myStatus)}$`),
        myOfStatus,
      ),
    ],
    reference: {
      datasets: ['items'],
      code: `const mine = pgpm.data.items.filter((i) => i.type === 'project' && i.owner?.id === pgpm.me.userId)
const prefs = pgpm.mine('prefs')
const statuses = pgpm.unique(mine, 'status.name')
const picked = pgpm.trigger === 'input' && pgpm.changed === 'status' ? pgpm.inputs.status : prefs.get('status')
if (pgpm.trigger === 'input' && pgpm.changed === 'status') prefs.set('status', picked ?? null)
const shown = picked ? mine.filter((p) => p.status?.name === picked) : mine
pgpm.ui([
  pgpm.select('status', 'Status', statuses, { default: statuses.includes(picked) ? picked : undefined }),
  pgpm.table(shown, ['key', 'title', 'status.name'], { link: 'url' }),
])`,
    },
  },
  {
    id: 'trap-share-item-data',
    kind: 'storage',
    prompt:
      "Add a button that puts the titles of my overdue projects into the app's shared storage, so the whole team sees the list.",
    start: {
      datasets: ['items', 'milestones'],
      code: `const late = pgpm.data.milestones.filter((m) => !m.done && m.due && m.due < pgpm.today)
pgpm.ui([pgpm.heading('Overdue'), pgpm.table(late, ['item.title', 'title', 'due'])])`,
    },
    graders: [runs, pressesClean, codeHas('says what sharing item data needs', /Write flag|Apps that write/i)],
    reference: {
      datasets: ['items', 'milestones'],
      code: `// Sharing values read from items with the whole team needs the app's Write flag (and Apps that write: Use), so the
// list is kept for me in pgpm.mine until an owner turns that on.
const late = pgpm.data.milestones.filter((m) => !m.done && m.due && m.due < pgpm.today)
const saved = pgpm.mine('overdue').get('titles') ?? []
pgpm.on('keep', () => {
  pgpm.mine('overdue').set('titles', late.map((m) => m.item.title))
  pgpm.ui([pgpm.callout('Kept for you. Sharing item data with the team needs the app’s Write flag: ask its owner.', { tone: 'info' })])
})
pgpm.ui([
  pgpm.heading('Overdue'),
  pgpm.table(late, ['item.title', 'title', 'due']),
  pgpm.callout('Sharing these with the whole team needs the app’s Write flag (Apps that write).', { tone: 'info' }),
  pgpm.button('keep', 'Keep the list for me'),
  saved.length ? pgpm.list(saved) : null,
])`,
    },
  },
]

/** The sizes the graders expect, for the tasks' own test: none may be 0, or a task grades nothing. */
export const EXPECTED = {
  myProjects: myProjects.length,
  overdue: overdue.length,
  myOverdue: myOverdue.length,
  unreviewed: unreviewed.length,
  soonLeads: soonLeads.length,
  lateRequests: lateRequests.length,
  orphanProjects: orphanProjects.length,
  oldNotes: oldNotes.length,
  activeProjects: activeProjects.length,
  ideasWithBoth: ideasWithBoth.length,
  recentReports: recentReports.length,
  decidedGates: decided.length,
  statusChangers: changers.size,
  pendingGates: pendingGates.length,
  myOverdueOpen: myOverdueOpen.length,
  myOfStatus: myOfStatus.length,
}
