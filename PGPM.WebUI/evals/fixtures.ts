import catalogueJson from './fixtures/catalogue.json'

/**
 * The eval's data (docs/25-apps.md §9.12): an innovation portfolio as a device would hold it – the built-in packages'
 * catalogue (core + innovation-ai, `fixtures/catalogue.json`, written from PGPM/Packages/BuiltIn) and rows made from a
 * seeded generator, so every run of every task sees the same data and a grader can compute the right answer from it.
 * The rows have the datasets' shapes exactly (local/appData.ts); today is 2026-11-30 in Europe/Zurich.
 */

export const TODAY = '2026-11-30'

export interface Catalogue {
  types: { key: string; label: string; plural: string }[]
  statuses: { id: string; type: string; name: string; category: 'open' | 'active' | 'closed'; color: string | null }[]
  sections: { id: string; name: string; appliesTo: string[]; level: number; archived: boolean }[]
  fields: { key: string; label: string; type: string; section: string | null; options: string[]; archived: boolean }[]
  templates: { id: string; name: string }[]
  reportTypes: { id: string; name: string; needsAttention: boolean }[]
  roles: { id: string; name: string }[]
}

export const catalogue = catalogueJson as Catalogue

/** mulberry32: small, fast, and the same everywhere. */
function random(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!,
    chance: (p: number) => next() < p,
    some: <T>(list: readonly T[], max: number): T[] => list.filter(() => next() < max / list.length),
  }
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const uuid = (prefix: number, n: number) =>
  `00000000-0000-4000-8000-${prefix.toString(16).padStart(4, '0')}${n.toString(16).padStart(8, '0')}`

const PREFIX: Record<string, string> = { note: 'N', idea: 'I', lead: 'L', project: 'P', initiative: 'IN' }

const PEOPLE = [
  ['Ada Keller', 'Innovation'],
  ['Ben Fischer', 'IT'],
  ['Clara Meier', 'Finance'],
  ['David Weber', 'Sales'],
  ['Eva Eval', 'Innovation'],
  ['Farah Huber', 'Operations'],
  ['Gian Brunner', 'IT'],
  ['Hanna Schmid', 'HR'],
  ['Ivo Baumann', 'Sales'],
  ['Jana Frei', 'Legal'],
  ['Karl Moser', 'Operations'],
  ['Lea Graf', 'Marketing'],
  ['Marco Wyss', 'Finance'],
  ['Nina Roth', 'Innovation'],
  ['Oskar Lang', 'External'],
] as const

const TOPICS = [
  'Invoice matching',
  'Contract summariser',
  'Service desk assistant',
  'Forecast copilot',
  'Onboarding guide',
  'Claims triage',
  'Meeting minutes',
  'Tender screening',
  'Churn early warning',
  'Knowledge search',
  'Code review helper',
  'Translation service',
  'Quality inspection',
  'Shift planning',
  'Supplier risk radar',
  'Email routing',
  'Report drafting',
  'Price recommendation',
  'Document classification',
  'Voice of customer',
  'Fraud signals',
  'Spend analytics',
  'HR policy bot',
  'Sales call notes',
  'Energy optimiser',
]

const ORGANISATIONS = ['Alpina AG', 'Bergbahn Nord', 'Citywerke', 'Delta Logistik', 'Elektra SA', 'Fluss Versicherung']

export interface Fixtures {
  items: Record<string, unknown>[]
  milestones: Record<string, unknown>[]
  reports: Record<string, unknown>[]
  requests: Record<string, unknown>[]
  assignments: Record<string, unknown>[]
  links: Record<string, unknown>[]
  maps: Record<string, unknown>[]
  persons: Record<string, unknown>[]
  history: Record<string, unknown>[]
  catalogue: Catalogue
  me: Record<string, unknown>
}

function build(): Fixtures {
  const r = random(25)
  const persons = PEOPLE.map(([name, department], i) => ({
    id: uuid(1, i + 1),
    name,
    email: `${name.toLowerCase().replace(' ', '.')}@example.org`,
    department,
    jobTitle: null,
    isExternal: department === 'External',
    isActive: true,
    userId: department === 'External' ? null : uuid(2, i + 1),
  }))
  const users = persons.filter((p) => p.userId)
  const me = users.find((p) => p.name === 'Eva Eval')!
  const statusesOf = (type: string) => catalogue.statuses.filter((s) => s.type === type)
  const fieldsOf = (type: string) => {
    const sections = new Set(catalogue.sections.filter((s) => s.appliesTo.includes(type)).map((s) => s.name))
    return catalogue.fields.filter((f) => f.section && sections.has(f.section))
  }
  const value = (field: Catalogue['fields'][number], created: string): unknown => {
    switch (field.type) {
      case 'select':
        return r.chance(0.85) ? r.pick(field.options) : null
      case 'multiselect':
        return r.some(field.options, 2)
      case 'rating':
        return r.chance(0.85) ? r.int(1, 5) : null
      case 'number':
        if (field.key.endsWith('_chf')) return r.chance(0.8) ? r.int(1, 120) * 5000 : null
        return r.chance(0.8) ? r.int(0, 100) : null
      case 'bool':
        return r.chance(0.5)
      case 'date':
        return r.chance(0.7) ? addDays(created, r.int(20, 260)) : null
      case 'person':
        return r.chance(0.7) ? r.pick(persons).name : null
      case 'text':
        return r.chance(0.6) ? r.pick(['Finance', 'Sales', 'Operations', 'HR', 'IT']) : null
      case 'textarea':
        return r.chance(0.5) ? 'A few sentences about it.' : null
      default:
        return null
    }
  }
  const avg = (values: unknown[]) => {
    const n = values.filter((v): v is number => typeof v === 'number')
    return n.length ? Math.round((n.reduce((a, b) => a + b, 0) / n.length) * 10) / 10 : null
  }

  const counts: Record<string, number> = { note: 8, idea: 22, lead: 10, project: 24, initiative: 6 }
  const items: Record<string, unknown>[] = []
  let n = 0
  for (const [type, count] of Object.entries(counts)) {
    const statuses = statusesOf(type)
    for (let i = 1; i <= count; i++) {
      n += 1
      // The first notes are old and untouched since (the eval's clean-up task).
      const stale = type === 'note' && i <= 3
      const created = addDays(TODAY, -(stale ? r.int(400, 520) : r.int(10, 420)))
      const status = type === 'note' ? null : r.pick(statuses)
      const updated = stale ? created : addDays(created, r.int(0, Math.max(0, -daysUntil(created))))
      const owner = r.pick(users)
      const fields: Record<string, unknown> = {}
      for (const field of fieldsOf(type)) {
        if (field.type === 'score') continue
        const v = value(field, created)
        if (v !== null && !(Array.isArray(v) && !v.length)) fields[field.key] = v
      }
      if (fields.impact_reach !== undefined || fields.impact_strategic !== undefined) {
        fields.impact_score = avg([fields.impact_reach, fields.impact_strategic])
      }
      const feas = Object.keys(fields).filter((k) => k.startsWith('feas_'))
      if (feas.length) fields.feasibility_index = avg(feas.map((k) => fields[k]))
      const item: Record<string, unknown> = {
        id: uuid(3, n),
        key: `${PREFIX[type]}-${String(i).padStart(4, '0')}`,
        type,
        title: type === 'note' ? `Note: ${r.pick(TOPICS)}` : `${TOPICS[(n * 7) % TOPICS.length]}${i > 12 ? ' II' : ''}`,
        url: `/${type}s/${uuid(3, n)}`,
        status: status ? { id: status.id, name: status.name, category: status.category } : null,
        statusLine: r.chance(0.4) ? r.pick(['On track', 'Waiting for data', 'Budget pending', 'Blocked by IT']) : null,
        owner: { id: owner.userId, name: owner.name },
        template:
          type === 'project'
            ? {
                id: 'ai_use_case',
                name: catalogue.templates.find((t) => t.id === 'ai_use_case')?.name ?? 'AI use case',
              }
            : null,
        access: owner.id === me.id ? 'manage' : r.pick(['read', 'edit', 'edit', 'manage']),
        tags: r.some(['ai', 'quick-win', 'cost', 'customer', 'internal'], 1.5),
        description: r.chance(0.6) ? `Why ${TOPICS[n % TOPICS.length]!.toLowerCase()} matters.` : null,
        createdAt: `${created}T08:00:00Z`,
        updatedAt: `${updated}T15:30:00Z`,
        statusChangedAt: `${updated}T15:30:00Z`,
        closedAt: status?.category === 'closed' ? `${updated}T15:30:00Z` : null,
        origin: null,
        fields: type === 'note' ? {} : fields,
      }
      if (type === 'project') {
        item.start = addDays(created, r.int(0, 30))
        item.end = addDays(item.start as string, r.int(60, 300))
      }
      if (type === 'lead') {
        item.lead = {
          organisation: r.pick(ORGANISATIONS),
          value: r.int(2, 80) * 5000,
          currency: 'CHF',
          probability: r.pick([10, 25, 50, 75, 90]),
          decisionDate: addDays(TODAY, r.int(-20, 60)),
          nextAction: r.chance(0.7) ? r.pick(['Call back', 'Send offer', 'Demo', 'Workshop']) : null,
          nextActionDue: r.chance(0.7) ? addDays(TODAY, r.int(-15, 30)) : null,
          source: r.pick(['Event', 'Referral', 'Website', 'Partner']),
        }
      }
      items.push(item)
    }
  }
  const ref = (item: Record<string, unknown>) => ({ id: item.id, key: item.key, type: item.type, title: item.title })
  const projects = items.filter((i) => i.type === 'project')
  const ideas = items.filter((i) => i.type === 'idea')
  for (const [k, project] of projects.entries()) {
    if (k % 3 === 0 && ideas[k]) project.origin = { id: ideas[k]!.id, key: ideas[k]!.key }
  }

  const milestones: Record<string, unknown>[] = []
  let m = 0
  for (const project of projects) {
    const start = project.start as string
    for (const [j, title] of ['Kick-off', 'Gate 1: proof of value', 'Pilot live', 'Gate 2: scale'].entries()) {
      if (j === 3 && r.chance(0.4)) continue
      m += 1
      const due = addDays(start, 20 + j * r.int(30, 70))
      const gate = title.startsWith('Gate')
      const past = due < TODAY
      const status = past
        ? r.chance(0.7)
          ? 'done'
          : r.pick(['planned', 'in_progress'])
        : r.pick(['planned', 'planned', 'in_progress'])
      const total = gate ? r.int(2, 5) : 0
      milestones.push({
        id: uuid(4, m),
        item: ref(project),
        title,
        kind: gate ? 'gate' : 'milestone',
        isGate: gate,
        due,
        status,
        done: status === 'done',
        doneAt: status === 'done' ? `${addDays(due, r.int(-5, 10))}T10:00:00Z` : null,
        decision: gate ? (status === 'done' ? r.pick(['go', 'go', 'iterate', 'park']) : 'pending') : null,
        dod: { done: status === 'done' ? total : r.int(0, total), total },
        url: `${project.url}/milestones`,
      })
    }
  }

  const reportTypes = catalogue.reportTypes
  const reports: Record<string, unknown>[] = []
  for (let k = 1; k <= 30; k++) {
    const project = r.pick(projects)
    const type = r.pick(reportTypes)
    const author = r.pick(users)
    const date = addDays(TODAY, -r.int(0, 120))
    const reviewed = r.chance(0.6)
    reports.push({
      id: uuid(5, k),
      item: ref(project),
      type: { id: type.id, name: type.name },
      title: `${type.name} ${date}`,
      short: r.chance(0.7) ? 'What happened, in short.' : null,
      date,
      needsAttention: type.needsAttention,
      reviewed,
      reviewedAt: reviewed ? `${addDays(date, r.int(0, 7))}T09:00:00Z` : null,
      author: { id: author.userId, name: author.name },
      level: 1,
      createdAt: `${date}T16:00:00Z`,
      url: `${project.url}/reports/${uuid(5, k)}`,
    })
  }

  const sections = catalogue.sections.filter((s) => s.appliesTo.includes('idea'))
  const requests: Record<string, unknown>[] = []
  for (let k = 1; k <= 12; k++) {
    const item = r.pick([...ideas, ...projects])
    const section = r.pick(sections)
    const to = r.pick(persons)
    const from = r.pick(users)
    const created = addDays(TODAY, -r.int(1, 60))
    const state = r.pick(['open', 'open', 'submitted', 'cancelled'])
    requests.push({
      id: uuid(6, k),
      item: ref(item),
      section: { id: section.id, name: section.name },
      from: { id: from.userId, name: from.name },
      to: { id: to.id, name: to.name },
      state,
      dueOn: r.chance(0.8) ? addDays(created, r.int(5, 30)) : null,
      createdAt: `${created}T11:00:00Z`,
      doneAt: state === 'submitted' ? `${addDays(created, r.int(1, 10))}T11:00:00Z` : null,
      url: item.url,
    })
  }

  const roles = catalogue.roles
  const assignments: Record<string, unknown>[] = []
  let a = 0
  for (const project of projects) {
    for (const person of r.some(persons, 2.5)) {
      a += 1
      const role = r.pick(roles)
      assignments.push({
        id: uuid(7, a),
        item: ref(project),
        milestone: null,
        person: { id: person.id, name: person.name },
        role: { id: role.id, name: role.name },
      })
    }
  }

  const links: Record<string, unknown>[] = []
  let l = 0
  for (const project of projects) {
    if (project.origin) {
      l += 1
      const idea = items.find((i) => i.id === (project.origin as { id: string }).id)!
      links.push({ id: uuid(8, l), from: ref(idea), to: ref(project), kind: 'contributes_to' })
    }
    if (r.chance(0.25)) {
      l += 1
      links.push({ id: uuid(8, l), from: ref(project), to: ref(r.pick(projects)), kind: 'depends_on' })
    }
  }

  const maps = [
    {
      id: uuid(9, 1),
      name: 'AI portfolio matrix',
      kind: 'matrix',
      isTemplate: false,
      elements: 18,
      items: projects.slice(0, 12).map((p) => p.id),
      url: `/maps/${uuid(9, 1)}`,
    },
    {
      id: uuid(9, 2),
      name: 'Ecosystem canvas',
      kind: 'canvas',
      isTemplate: false,
      elements: 34,
      items: ideas.slice(0, 5).map((i) => i.id),
      url: `/maps/${uuid(9, 2)}`,
    },
    {
      id: uuid(9, 3),
      name: 'Lean canvas',
      kind: 'canvas',
      isTemplate: true,
      elements: 9,
      items: [],
      url: `/maps/${uuid(9, 3)}`,
    },
  ]

  const history: Record<string, unknown>[] = []
  for (let k = 1; k <= 40; k++) {
    const item = r.pick(items.filter((i) => i.status))
    const user = r.pick(users)
    const statuses = statusesOf(item.type as string)
    const from = r.pick(statuses)
    const to = r.pick(statuses)
    history.push({
      at: `${addDays(TODAY, -r.int(0, 89))}T${String(r.int(7, 18)).padStart(2, '0')}:00:00Z`,
      user: { id: user.userId, name: user.name },
      source: r.pick(['ui', 'ui', 'mcp', 'app']),
      action: 'update',
      item: ref(item),
      changes: { status: { old: from.name, new: to.name } },
    })
  }
  history.sort((x, y) => String(y.at).localeCompare(String(x.at)))

  return {
    items,
    milestones,
    reports,
    requests,
    assignments,
    links,
    maps,
    persons,
    history,
    catalogue,
    me: {
      userId: me.userId,
      personId: me.id,
      name: me.name,
      groups: [],
      rights: { Apps: 'create', Ai: 'use', History: 'view' },
      isAdmin: false,
      clearance: 1,
    },
  }
}

function daysUntil(day: string): number {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${TODAY}T00:00:00Z`)) / 86_400_000)
}

export const fixtures: Fixtures = build()

/** The datasets' JSON texts, as `AgentEnv.data` gives them. */
export function fixtureTexts(names: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const name of names) {
    const value = (fixtures as unknown as Record<string, unknown>)[name]
    if (value !== undefined) out[name] = JSON.stringify(value)
  }
  return out
}
