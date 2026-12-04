Nine apps as they should be written: short, the data read once and shaped with the helpers, every number from the data,
empty states, links to the items, and writes only in a press. Each runs as it stands. The first three are run apps; the
next three are live apps (Mode: live) – a session with its state in variables, pgpm.render, timers, and a press's ev. The
last three keep data of their own (pgpm.shared, pgpm.mine): one entry per user or per thing, add() for what many write.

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

### Gate countdown (live)

Datasets: milestones
Mode: live

```js
// A live app: the screen changes by itself. State in top-level variables, the screen from pgpm.render (called after
// every step), a timer that only reads and redraws. Data changes need nothing: render reads pgpm.data anew.
let checked = pgpm.now

pgpm.render(() => {
  const gates = pgpm.sortBy(
    pgpm.data.milestones.filter((m) => m.isGate && m.decision === 'pending' && m.due && m.due >= pgpm.today),
    'due',
  )
  const next = gates[0]
  return [
    pgpm.heading('Next gates'),
    next
      ? pgpm.columns([
          pgpm.stat({ label: next.title, value: pgpm.daysBetween(pgpm.today, next.due), unit: 'days' }),
          pgpm.stat({ label: 'Pending gates', value: gates.length }),
        ])
      : pgpm.empty('No pending gate.'),
    pgpm.table(gates.slice(0, 10), ['item.key', 'title', { key: 'due', format: 'date' }], { link: 'url' }),
    pgpm.text(`Checked ${pgpm.format.date(checked)} ${checked.slice(11, 16)}`, { tone: 'neutral' }),
  ]
})

// Every minute: the days left change at midnight, and the line says when it last looked.
pgpm.every(60000, () => {
  checked = pgpm.now
})
```

### Portfolio assistant (live, AI)

Datasets: items
Mode: live

```js
// A dialogue with the AI: the answer appears as it is written (ev.ai.stream in a press), the conversation stays on the
// screen and goes with every question (messages). Only a press's ev may ask the AI; the app needs the AI flag.
const chat = []
let busy = false

pgpm.render(() => [
  pgpm.heading('Ask about the portfolio'),
  ...chat.map((m) => pgpm.markdown(m.role === 'user' ? `**You:** ${m.text}` : m.text || '…')),
  pgpm.textarea('question', 'Your question'),
  pgpm.button('ask', busy ? 'Answering…' : 'Ask', { style: 'primary' }),
])

pgpm.on('ask', async (ev) => {
  const question = (ev.inputs.question ?? '').trim()
  if (!question) return
  const projects = pgpm.data.items
    .filter((i) => i.type === 'project')
    .map((p) => `${p.key} ${p.title} – ${p.status?.name ?? 'no status'}, owner ${p.owner?.name ?? 'none'}`)
  chat.push({ role: 'user', text: question })
  const answer = { role: 'assistant', text: '' }
  chat.push(answer)
  busy = true
  const stream = ev.ai.stream({
    messages: chat.slice(0, -1).map((m) => ({ role: m.role, text: m.text })),
    system: `Answer briefly from these projects:\n${projects.join('\n')}`,
  })
  for await (const part of stream) answer.text += part // each part is a step: the screen shows it
  if (!stream.ok) answer.text = `The AI could not answer (${stream.error}).`
  busy = false
})
```

### Send reminders (live, writes)

Datasets: items, milestones
Mode: live

```js
// A flow that waits: the press asks to confirm, then proposes, showing its progress as it goes. ev's abilities end
// when the handler's promise settles, so everything is awaited inside it. A timer keeps the list current, never writes.
let late = []
let progress = null
const find = () => pgpm.data.milestones.filter((m) => !m.done && m.due && m.due < pgpm.today)

pgpm.render(() => [
  pgpm.heading('Late milestones'),
  late.length
    ? pgpm.table(late, ['item.key', 'title', { key: 'due', format: 'date' }], { link: 'url' })
    : pgpm.empty('Nothing is late.'),
  progress ? pgpm.text(progress) : null,
  late.length ? pgpm.button('remind', `Set ${late.length} status lines`, { style: 'primary' }) : null,
])

late = find()
pgpm.every(60000, () => {
  late = find()
})

pgpm.on('remind', async (ev) => {
  const list = find()
  if (!(await ev.confirm(`Propose a reminder in the status line of ${list.length} projects?`, { ok: 'Propose' })))
    return
  const projects = [...new Set(list.map((m) => m.item.id))]
  for (const [i, id] of projects.entries()) {
    ev.update(id, { statusLine: 'Reminder: a milestone is late' })
    progress = `Proposed ${i + 1} of ${projects.length}…`
  }
  progress = `Proposed ${projects.length} changes: apply them below.`
})
```

### Team poll (storage)

Datasets: none

```js
// A poll the team answers: each user's vote is one shared entry under their own id, so two votes never collide and a
// vote can be changed. The result is counted from the entries; a run app redraws after the press with draw().
const question = 'Where should the offsite be?'
const options = ['Lake', 'Mountains', 'City']
const votes = pgpm.shared('votes')

function draw() {
  const all = votes.values()
  const mine = votes.get(pgpm.me.userId)
  pgpm.ui([
    pgpm.heading(question),
    pgpm.radio('choice', mine ? 'Your vote (change it any time)' : 'Your vote', options, {
      default: mine?.choice ?? null,
      onChange: 'vote',
    }),
    all.length
      ? pgpm.barChart(
          `${all.length} ${all.length === 1 ? 'vote' : 'votes'}`,
          options.map((o) => ({ label: o, value: all.filter((v) => v.choice === o).length })),
        )
      : pgpm.empty('No votes yet: be the first.'),
    all.length ? pgpm.avatars(all.map((v) => v.name)) : null,
  ])
}

pgpm.on('vote', ({ inputs }) => {
  if (options.includes(inputs.choice)) {
    votes.set(pgpm.me.userId, { version: 1, choice: inputs.choice, name: pgpm.me.name, at: pgpm.now })
  }
  draw()
})
draw()
```

### Team checklist (storage)

Datasets: none

```js
// A checklist the team shares: each task is an entry of its own (add never conflicts), ticked with set by a click on
// its row. When two people change the same task at once, the later change is refused and the next run lists it in
// pgpm.conflicts.
const tasks = pgpm.shared('tasks')

function draw() {
  const rows = tasks.entries().map((e) => ({
    key: e.key,
    title: e.value.title,
    state: e.value.done ? 'Done' : 'Open',
    who: e.value.done ? e.value.doneBy : e.value.addedBy,
  }))
  const open = rows.filter((r) => r.state === 'Open').length
  pgpm.ui([
    pgpm.heading('Launch checklist'),
    ...pgpm.conflicts.map((c) =>
      pgpm.callout(
        `${c.by ?? 'Someone'} changed “${c.theirs?.title ?? c.key}” before you, so your change wasn’t saved.`,
        {
          tone: 'warn',
        },
      ),
    ),
    rows.length ? pgpm.progress('Done', rows.length - open, { max: rows.length, format: 'integer' }) : null,
    rows.length
      ? pgpm.table(
          rows,
          [
            'title',
            { key: 'state', cell: 'badge', tone: { key: 'state', map: { Done: 'success', Open: 'neutral' } } },
            'who',
          ],
          {
            title: `${open} open`,
            onRow: 'toggle',
            actions: [{ name: 'remove', label: 'Remove' }],
          },
        )
      : pgpm.empty('No tasks yet.'),
    pgpm.columns([pgpm.textInput('title', 'New task', { runs: false }), pgpm.button('add', 'Add task')], {
      spans: [9, 3],
    }),
  ])
}

pgpm.on('add', ({ inputs }) => {
  const title = (inputs.title ?? '').trim()
  if (title) tasks.add({ version: 1, title, done: false, addedBy: pgpm.me.name })
  draw()
})
pgpm.on('toggle', () => {
  const task = tasks.get(pgpm.row.key)
  if (task) tasks.set(pgpm.row.key, { ...task, done: !task.done, doneBy: task.done ? null : pgpm.me.name })
  draw()
})
pgpm.on('remove', () => {
  tasks.delete(pgpm.row.key)
  draw()
})
draw()
```

### My follow-ups (storage)

Datasets: items

```js
// The user's own follow-up notes on projects, in pgpm.mine: nobody else sees them, so they need no flag – and the app
// reads items, whose values must never reach shared storage without the Write flag.
const notes = pgpm.mine('followups')

function draw() {
  const rows = notes
    .entries()
    .map((e) => {
      const project = pgpm.get(e.key)
      return {
        id: e.key,
        key: project?.key ?? '—',
        title: project?.title ?? '(no longer here)',
        note: e.value.text,
        at: e.value.at,
        url: project?.url ?? null,
      }
    })
    .sort((a, b) => (a.at < b.at ? 1 : -1))
  pgpm.ui([
    pgpm.heading('My follow-ups'),
    pgpm.columns(
      [
        pgpm.object('project', 'Project', 'project', { runs: false }),
        pgpm.textInput('note', 'Follow up on', { runs: false }),
        pgpm.button('save', 'Save'),
      ],
      { spans: [5, 5, 2] },
    ),
    rows.length
      ? pgpm.table(rows, ['key', 'title', 'note', { key: 'at', label: 'Noted', format: 'date' }], {
          link: 'url',
          actions: [{ name: 'done', label: 'Done' }],
        })
      : pgpm.empty('Nothing to follow up. Pick a project and note what to ask.'),
  ])
}

pgpm.on('save', ({ inputs }) => {
  const text = (inputs.note ?? '').trim()
  if (inputs.project && text) notes.set(inputs.project, { version: 1, text, at: pgpm.now })
  draw()
})
pgpm.on('done', () => {
  notes.delete(pgpm.row.id)
  draw()
})
draw()
```
