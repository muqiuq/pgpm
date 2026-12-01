Three apps as they should be written: short, the data read once and shaped with the helpers, every number from the data,
empty states, links to the items, and writes only in a press. Each runs as it stands.

### Portfolio overview

Datasets: items, milestones

```js
// The projects at a glance: KPIs, the projects per status (a click filters the table), and the late milestones.
const projects = pgpm.data.items.filter((i) => i.type === 'project')
const late = pgpm.data.milestones.filter((m) => !m.done && m.due && m.due < pgpm.today)
// A click on a bar is a press with pgpm.point; the top level reads it, and pgpm.keep carries the choice to the next runs.
const kept = pgpm.inputs.status ?? null
const status = pgpm.pressed === 'pickStatus' ? (pgpm.point.label === kept ? null : pgpm.point.label) : kept
const shown = status ? projects.filter((p) => p.status?.name === status) : projects
pgpm.on('pickStatus', () => {}) // the top level did it all

pgpm.ui([
  pgpm.heading('Portfolio'),
  pgpm.columns([
    pgpm.stat({ label: 'Projects', value: projects.length }),
    pgpm.stat({ label: 'Active', value: projects.filter((p) => p.status?.category === 'active').length, tone: 'info' }),
    pgpm.stat({ label: 'Late milestones', value: late.length, tone: late.length ? 'danger' : 'success' }),
  ]),
  pgpm.columns(
    [
      pgpm.barChart('Projects per status', pgpm.countBy(projects, 'status.name'), { onClick: 'pickStatus' }),
      late.length
        ? pgpm.table(late, [{ key: 'item.key', label: 'Project' }, 'title', { key: 'due', format: 'date' }], {
            title: 'Late milestones',
            sort: 'due',
            link: 'url',
          })
        : pgpm.empty('No late milestones.'),
    ],
    { spans: [5, 7] },
  ),
  pgpm.keep('status', status),
  pgpm.table(
    shown,
    ['key', 'title', 'status.name', 'owner.name', { key: 'updatedAt', label: 'Changed', format: 'date' }],
    {
      title: status ? `Projects: ${status}` : 'Projects',
      search: true,
      link: 'url',
    },
  ),
])
```

### Status line review (writes)

Datasets: items

```js
// Proposes changes: ticked projects get a status line, a typed note becomes a new note. Writes happen only in a press,
// and only when the app has the Write flag; the user applies the proposals.
const active = pgpm.data.items.filter((i) => i.type === 'project' && i.status?.category === 'active')

pgpm.on('review', ({ inputs }) => {
  for (const p of pgpm.selection) pgpm.update(p.id, { statusLine: inputs.line || 'Reviewed' })
})
pgpm.on('note', ({ inputs }) => {
  if (inputs.text) pgpm.create('note', { title: inputs.text })
})

pgpm.ui([
  pgpm.permissions.write
    ? null
    : pgpm.callout('This app may only propose changes once someone gives it the Write flag.', { tone: 'warn' }),
  pgpm.table(active, ['key', 'title', 'statusLine', 'owner.name'], {
    select: 'many',
    title: 'Active projects',
    link: 'url',
  }),
  pgpm.columns([
    pgpm.textInput('line', 'Status line', { default: 'Reviewed', runs: false }),
    pgpm.button('review', 'Set for the ticked projects', { style: 'primary' }),
  ]),
  pgpm.columns([pgpm.textInput('text', 'A quick note', { runs: false }), pgpm.button('note', 'Save as a note')]),
])
```

### Plan and value

Datasets: items, milestones

```js
// A plan of the active projects with their gates, the ideas as a value/feasibility matrix, and the data as a CSV.
const projects = pgpm.data.items.filter((i) => i.type === 'project' && i.status?.category === 'active')
const gates = pgpm.data.milestones.filter((m) => m.isGate && projects.some((p) => p.id === m.item.id))
const plan = [
  ...projects
    .filter((p) => p.start && p.end)
    .map((p) => ({ id: p.id, label: p.title, start: p.start, end: p.end, group: p.owner.name, url: p.url })),
  ...gates.map((g) => ({
    id: g.id,
    label: g.title,
    start: g.due,
    kind: 'gate',
    done: g.done,
    group: projects.find((p) => p.id === g.item.id).owner.name,
  })),
]
const ideas = pgpm.data.items.filter(
  (i) => i.type === 'idea' && i.fields.impact_score != null && i.fields.feasibility_index != null,
)

pgpm.on('csv', () => {
  const cell = (v) => '"' + String(v ?? '').replaceAll('"', '""') + '"'
  const rows = [
    ['Key', 'Title', 'Start', 'End', 'Owner'],
    ...projects.map((p) => [p.key, p.title, p.start, p.end, p.owner.name]),
  ]
  pgpm.download('projects.csv', rows.map((r) => r.map(cell).join(',')).join('\n'), { mime: 'text/csv' })
})

pgpm.ui([
  pgpm.tabs('view', [
    {
      label: 'Plan',
      children: [
        plan.length ? pgpm.gantt('Active projects', plan, { link: 'url' }) : pgpm.empty('No active projects.'),
      ],
    },
    {
      label: 'Ideas',
      children: [
        pgpm.scatter('Value and feasibility', ideas, {
          x: 'fields.feasibility_index',
          y: 'fields.impact_score',
          label: 'title',
          link: 'url',
          quadrants: { x: 3, y: 3, labels: { tr: 'Do now', tl: 'Make feasible', br: 'Quick wins?', bl: 'Park' } },
        }),
      ],
    },
  ]),
  pgpm.button('csv', 'Download the projects (CSV)'),
])
```
