import type { PgpmDb } from '@/local/db'
import type { Row } from '@/local/outbox'

/**
 * A device of docs/34 §1's scenario, the tables an item list reads (docs/35 §2.1), deterministic: 1,000 projects, 2,000
 * ideas, 40,000 notes standing in for tasks (P50 isn't built: what matters is many rows of another type in `items`),
 * their assignments, shares, links, field values and status reports with ~2 KB bodies. `scale` multiplies the counts.
 */
export interface ScaleCounts {
  projects: number
  ideas: number
  tasks: number
  links: number
  fieldsPerItem: number
  reports: number
}

export function scaleCounts(scale = 1): ScaleCounts {
  const n = (v: number) => Math.max(1, Math.round(v * scale))
  return { projects: n(1000), ideas: n(2000), tasks: n(40_000), links: n(8000), fieldsPerItem: 25, reports: n(26_000) }
}

const hex = (prefix: number, i: number) =>
  `0193${prefix.toString(16).padStart(4, '0')}-0000-7000-8000-${i.toString(16).padStart(12, '0')}`
const day = (i: number) => String(1 + (i % 28)).padStart(2, '0')
const stamp = (i: number) => `2026-11-${day(i)}T${String(i % 24).padStart(2, '0')}:00:00.000000Z`
const words = ['website', 'relaunch', 'chatbot', 'invoice', 'Zürich', 'forecast', 'portal', 'onboarding', 'pricing']
const word = (i: number) => words[i % words.length]!
const synced = (i: number) => ({ rev: 1, seq: i + 1, deleted: false, createdAt: stamp(i), updatedAt: stamp(i) })
const body = (i: number) =>
  Array.from({ length: 20 }, (_, l) => `Line ${l} of report ${i}: ${word(i + l)} ${word(i * 3 + l)} progress.`)
    .join('\n')
    .padEnd(2000, ' ·')

export interface ScaleIds {
  projects: string[]
  ideas: string[]
  tasks: string[]
}

/** Writes the scenario into the database (bulk, outside the sync: seeding is not what is measured). */
export async function seedScale(db: PgpmDb, counts = scaleCounts()): Promise<ScaleIds> {
  const ids: ScaleIds = { projects: [], ideas: [], tasks: [] }
  const items: Row[] = []
  const item = (type: string, i: number, n: number) => {
    const id = hex(type === 'project' ? 1 : type === 'idea' ? 2 : 3, i)
    items.push({
      id,
      type,
      number: n,
      title: `${word(i)} ${word(i * 7)} ${type} ${n}`,
      description: i % 3 ? `Some text about ${word(i * 3)} and more, line ${i}.` : null,
      ownerUserId: `u${i % 25}`,
      statusId: `s-${type}-${i % 5}`,
      statusLine: type === 'project' ? `On track, ${word(i)}` : null,
      pinned: false,
      tags: [],
      access: 'edit',
      ...synced(i),
    })
    return id
  }
  for (let i = 0; i < counts.projects; i++) ids.projects.push(item('project', i, i + 1))
  for (let i = 0; i < counts.ideas; i++) ids.ideas.push(item('idea', i, i + 1))
  for (let i = 0; i < counts.tasks; i++) ids.tasks.push(item('note', i, i + 1))
  const tops = [...ids.projects, ...ids.ideas]
  const all = [...tops, ...ids.tasks]

  const assignments: Row[] = []
  tops.forEach((itemId, i) => {
    for (let k = 0; k < 2; k++) {
      assignments.push({
        id: hex(10, i * 2 + k),
        itemId,
        milestoneId: null,
        personId: `p${(i + k) % 200}`,
        roleId: null,
        role: null,
        sortOrder: `a${k}`,
        ...synced(i),
      })
    }
  })
  ids.tasks.forEach((itemId, i) =>
    assignments.push({
      id: hex(11, i),
      itemId,
      milestoneId: null,
      personId: `p${i % 200}`,
      roleId: null,
      role: null,
      sortOrder: 'a0',
      ...synced(i),
    }),
  )
  const shares: Row[] = []
  tops.forEach((itemId, i) => {
    for (let k = 0; k < 2; k++)
      shares.push({ id: hex(12, i * 2 + k), itemId, groupId: `g${(i + k) % 20}`, access: 'edit', ...synced(i) })
  })
  const links: Row[] = []
  for (let i = 0; i < counts.links; i++) {
    links.push({
      id: hex(13, i),
      fromItemId: all[(i * 7) % all.length]!,
      toItemId: all[(i * 13 + 1) % all.length]!,
      relation: 'relates_to',
      ...synced(i),
    })
  }
  const values: Row[] = []
  tops.forEach((itemId, i) => {
    for (let f = 0; f < counts.fieldsPerItem; f++) {
      values.push({
        id: hex(14, i * counts.fieldsPerItem + f),
        itemId,
        fieldId: `f${f}`,
        value: f % 2 ? i * f : `${word(i + f)} value`,
        comment: null,
        ...synced(i),
      })
    }
  })
  const reports: Row[] = []
  for (let i = 0; i < counts.reports; i++) {
    reports.push({
      id: hex(15, i),
      itemId: tops[i % tops.length]!,
      typeId: 't1',
      title: `${word(i)} update ${i}`,
      summary: `Short: ${word(i * 5)}`,
      body: body(i),
      occurredOn: `2026-11-${day(i)}`,
      level: 1,
      statusLine: null,
      reviewState: 'accepted',
      ...synced(i),
    })
  }
  const put = async (table: string, rows: Row[]) => {
    for (let at = 0; at < rows.length; at += 5000) await db.synced(table).bulkPut(rows.slice(at, at + 5000) as never)
  }
  await put('items', items)
  await put('assignments', assignments)
  await put('item_shares', shares)
  await put('item_links', links)
  await put('field_values', values)
  await put('status_reports', reports)
  return ids
}
