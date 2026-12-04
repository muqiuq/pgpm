import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { feasibilityKeys, playbookRatings, seedConfig, statuses } from '@/test/configFixture'
import { memoryDb, until } from '@/test/memoryDb'
import {
  AppDatasets,
  choicesFor,
  datasetUserOf,
  fieldValue,
  readDataset,
  readServerDataset,
  TEXT_CHARS,
  type DatasetUser,
} from './appData'
import type { PgpmDb } from './db'
import type { FieldDefinitionRow } from './rows'

/**
 * The datasets an app reads (docs/25-apps.md §5.5): what the device holds, as plain rows – names, option labels, scores
 * computed, texts cut – each built once per change of its tables.
 */

const at = '2026-11-01T00:00:00Z'
const base = {
  seq: 1,
  rev: 1,
  deleted: false,
  deleteBatchId: null,
  createdAt: at,
  updatedAt: at,
  createdBy: null,
  updatedBy: null,
}
const local = { _local: { serverRev: 1, pending: false } }

const user: DatasetUser = datasetUserOf({
  id: 'u-anna',
  displayName: 'Anna Muster',
  personId: 'per-anna',
  groupIds: ['g1'],
  rights: { Projects: 'Create', Notes: undefined },
  isAdmin: false,
  clearance: 2,
})

let db: PgpmDb

async function put(table: string, rows: object[]) {
  await db.synced(table).bulkPut(rows.map((r) => ({ ...base, ...r, ...local })) as never[])
}

function item(id: string, type: string, title: string, extra: object = {}) {
  return {
    id,
    type,
    number: 1,
    title,
    description: null,
    color: null,
    imageFileId: null,
    ownerUserId: 'u-anna',
    statusId: null,
    statusChangedAt: '2026-11-10T00:00:00Z',
    tags: [],
    originItemId: null,
    convertedToItemId: null,
    pinned: false,
    leadOrganisation: null,
    leadValue: null,
    leadCurrency: null,
    leadProbability: null,
    leadDecisionDate: null,
    leadNextAction: null,
    leadNextActionDue: null,
    leadSource: null,
    projectTemplateId: null,
    projectStartDate: null,
    projectEndDate: null,
    statusLine: null,
    statusLineChangedAt: null,
    statusLineChangedBy: null,
    access: 'edit',
    ...extra,
  }
}

beforeEach(async () => {
  db = memoryDb()
  await seedConfig(db)
  await put('persons', [
    {
      id: 'per-anna',
      source: 'manual',
      displayName: 'Anna Muster',
      email: 'anna@example.org',
      department: 'IT',
      userId: 'u-anna',
      isActive: true,
      jobTitle: null,
    },
    {
      id: 'per-ben',
      source: 'microsoft',
      displayName: 'Ben Bauer',
      email: 'ben@example.org',
      department: null,
      userId: null,
      isActive: true,
      jobTitle: null,
    },
  ])
  await put('items', [
    item('p1', 'project', 'Pilot', {
      number: 12,
      statusId: 's-project-poc',
      projectTemplateId: 'tpl-ai',
      projectStartDate: '2026-10-01',
      description: 'x'.repeat(TEXT_CHARS + 50),
    }),
    item('i1', 'idea', 'Chatbot', { number: 3, statusId: 's-idea-selected', originItemId: null }),
  ])
  await put('item_sections', [
    { id: 'is1', itemId: 'p1', sectionId: 'sec-feas', sortOrder: 1 },
    { id: 'is2', itemId: 'p1', sectionId: 'sec-value', sortOrder: 2 },
    { id: 'is3', itemId: 'p1', sectionId: 'sec-data', sortOrder: 3 },
  ])
  await put('field_values', [
    ...feasibilityKeys.map((key) => ({
      id: `fv-${key}`,
      itemId: 'p1',
      fieldId: `f-${key}`,
      value: playbookRatings[key],
    })),
    { id: 'fv-time', itemId: 'p1', fieldId: 'f-time_to_proof_of_value', value: 'm4_6' },
    { id: 'fv-adv', itemId: 'p1', fieldId: 'f-strategic_advantages', value: ['efficiency', 'quality'] },
    { id: 'fv-value', itemId: 'p1', fieldId: 'f-business_value_chf', value: 120000 },
    { id: 'fv-owner', itemId: 'p1', fieldId: 'f-data_owner', value: 'per-ben' },
    { id: 'fv-ai', itemId: 'p1', fieldId: 'f-is_ai_system', value: true },
  ])
  await put('milestones', [
    {
      id: 'm1',
      itemId: 'p1',
      kind: 'gate',
      title: 'G1',
      description: null,
      dueDate: '2026-12-01',
      status: 'planned',
      completedAt: null,
      decision: 'pending',
      decisionNote: null,
      decidedAt: null,
      decidedBy: null,
      onGoStatusId: null,
      onNoGoStatusId: null,
      color: null,
      sortOrder: 'a0',
    },
  ])
  await put('dod_items', [
    {
      id: 'd1',
      milestoneId: 'm1',
      text: 'A',
      state: 'done',
      note: null,
      stateChangedBy: null,
      stateChangedAt: null,
      sortOrder: 'a0',
    },
    {
      id: 'd2',
      milestoneId: 'm1',
      text: 'B',
      state: 'open',
      note: null,
      stateChangedBy: null,
      stateChangedAt: null,
      sortOrder: 'a1',
    },
  ])
  await put('report_types', [
    {
      id: 'rt1',
      name: 'Delay',
      description: null,
      icon: null,
      color: '#f00',
      appliesTo: ['project'],
      needsAttention: true,
      bodyTemplate: null,
      sortOrder: 1,
      isArchived: false,
    },
  ])
  await put('status_reports', [
    {
      id: 'r1',
      itemId: 'p1',
      typeId: 'rt1',
      title: 'Late data',
      summary: 'Data comes in March',
      body: null,
      occurredOn: '2026-11-20',
      level: 1,
      statusLine: null,
      reviewState: 'pending',
      createdBy: 'u-anna',
    },
  ])
  await put('item_links', [
    { id: 'l1', fromItemId: 'i1', toItemId: 'p1', relation: 'contributes_to' },
    { id: 'l2', fromItemId: 'p1', toItemId: 'secret', relation: 'depends_on' },
  ])
  await put('assignments', [
    { id: 'a1', itemId: 'p1', milestoneId: null, personId: 'per-ben', role: 'Project owner', sortOrder: 'a0' },
  ])
  await put('maps', [{ id: 'map1', kind: 'canvas', name: 'Portfolio', isTemplate: false }])
  await put('map_elements', [
    { id: 'e1', mapId: 'map1', kind: 'item', itemId: 'p1' },
    { id: 'e2', mapId: 'map1', kind: 'rect', itemId: null },
  ])
})

afterEach(() => db.close())

describe('the datasets (§5.5)', () => {
  it('gives items with names, labels, scores and cut texts', async () => {
    const items = (await readDataset(db, 'items', user)) as Record<string, unknown>[]
    const pilot = items.find((i) => i.id === 'p1')!
    expect(pilot).toMatchObject({
      key: 'P-0012',
      type: 'project',
      url: '/projects/p1',
      status: { id: 's-project-poc', name: 'Prototype / PoC', category: 'active' },
      owner: { id: 'u-anna', name: 'Anna Muster' },
      template: { id: 'tpl-ai', name: expect.any(String) },
      start: '2026-10-01',
      access: 'edit',
    })
    expect((pilot.description as string).length).toBe(TEXT_CHARS)
    expect(pilot.fields).toMatchObject({
      strategic_advantages: ['Efficiency', 'Quality'],
      business_value_chf: 120000,
      time_to_proof_of_value: '4–6 months',
      data_owner: 'Ben Bauer',
      is_ai_system: true,
      feasibility_index: expect.any(Number),
    })
    const idea = items.find((i) => i.id === 'i1')!
    expect(idea.closedAt).toBe('2026-11-10T00:00:00Z')
    expect(statuses.some((s) => s.id === 's-idea-selected')).toBe(true)
  })

  it('gives milestones, reports, links, assignments, maps, persons, the catalogue and me', async () => {
    expect(await readDataset(db, 'milestones', user)).toEqual([
      expect.objectContaining({
        isGate: true,
        due: '2026-12-01',
        dod: { done: 1, total: 2 },
        url: '/projects/p1/milestones',
      }),
    ])
    expect(await readDataset(db, 'reports', user)).toEqual([
      expect.objectContaining({
        type: { id: 'rt1', name: 'Delay' },
        needsAttention: true,
        reviewed: false,
        author: { id: 'u-anna', name: 'Anna Muster' },
      }),
    ])
    const links = (await readDataset(db, 'links', user)) as { to: { title: string | null } }[]
    expect(links.map((l) => l.to.title)).toEqual(['Pilot', null])
    expect(await readDataset(db, 'assignments', user)).toEqual([
      expect.objectContaining({
        person: { id: 'per-ben', name: 'Ben Bauer' },
        role: { id: null, name: 'Project owner' },
      }),
    ])
    expect(await readDataset(db, 'maps', user)).toEqual([
      expect.objectContaining({ name: 'Portfolio', elements: 2, items: ['p1'], url: '/maps/map1' }),
    ])
    expect(await readDataset(db, 'persons', user)).toContainEqual(
      expect.objectContaining({ name: 'Ben Bauer', isExternal: false }),
    )
    const catalogue = (await readDataset(db, 'catalogue', user)) as { fields: { key: string; options: string[] }[] }
    expect(catalogue.fields.find((f) => f.key === 'time_to_proof_of_value')?.options).toEqual([
      '< 3 months',
      '4–6 months',
      '> 12 months',
    ])
    expect(await readDataset(db, 'me', user)).toEqual({
      userId: 'u-anna',
      personId: 'per-anna',
      name: 'Anna Muster',
      groups: ['g1'],
      rights: { Projects: 'Create' },
      isAdmin: false,
      clearance: 2,
    })
  })

  it('writes field values as an app reads them', () => {
    const names = { person: (id: string | null | undefined) => (id === 'p' ? 'Pat' : null), user: () => null }
    const field = (type: FieldDefinitionRow['type'], config = {}) => ({ type, config }) as FieldDefinitionRow
    expect(fieldValue(field('rating'), 'na', names)).toBe('na')
    expect(fieldValue(field('person'), ['p'], names)).toEqual(['Pat'])
    expect(fieldValue(field('date'), '2026-11-30T00:00:00Z', names)).toBe('2026-11-30')
    expect(fieldValue(field('select', { options: [{ id: 'a', label: 'A' }] }), 'gone', names)).toBe('gone')
  })
})

describe('built once per change', () => {
  it('keeps a dataset’s text until one of its tables changes, and says so', async () => {
    const datasets = new AppDatasets(db, () => user)
    const built: string[] = []
    const first = await datasets.text('items', (n) => built.push(n))
    await datasets.text('items', (n) => built.push(n))
    expect(built).toEqual(['items'])
    let changed = 0
    const stop = datasets.watch(['items'], () => changed++)
    await new Promise((r) => setTimeout(r, 50))
    await put('items', [item('n1', 'note', 'New note')])
    await until(() => changed > 0, 'the change')
    const second = await datasets.text('items', (n) => built.push(n))
    expect(built).toEqual(['items', 'items'])
    expect(second).not.toBe(first)
    expect(JSON.parse(second)).toHaveLength(3)
    stop()
  })
})

describe('the object picker', () => {
  it('finds the rows of a type that match', async () => {
    expect(await choicesFor(db, 'project', 'pil')).toEqual([{ id: 'p1', title: 'Pilot', subtitle: 'P-0012' }])
    expect(await choicesFor(db, 'person', 'ben')).toEqual([
      { id: 'per-ben', title: 'Ben Bauer', subtitle: 'ben@example.org' },
    ])
    expect((await choicesFor(db, 'milestone')).map((c) => c.title)).toEqual(['G1'])
  })
})

describe('the server’s datasets offline (doc 28)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('gives up on a server that doesn’t answer, saying it needs a connection', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) =>
            init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
          ),
      ),
    )
    await expect(readServerDataset('history', 20)).rejects.toThrow(
      'Needs a connection: history (no answer within 0.02 s).',
    )
  })

  it('leaves a server dataset out for a run (lenient), and fails without it otherwise', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    )
    const datasets = new AppDatasets(db, () => user)
    const texts = await datasets.textsOf(['items', 'audit'], undefined, { lenient: true })
    expect(Object.keys(texts)).toEqual(['items'])
    await expect(datasets.textsOf(['items', 'audit'])).rejects.toThrow('Needs a connection: audit.')
  })
})
