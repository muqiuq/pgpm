import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FakeSyncServer } from '@/test/fakeSyncServer'
import { memoryDb, until } from '@/test/memoryDb'
import { testClient, type TestClient } from '@/test/syncClient'
import {
  addLink,
  assignPerson,
  bulkAssign,
  bulkPatch,
  bulkRemove,
  convertedItem,
  convertToProject,
  createItem,
  daysInStatus,
  defaultStatus,
  fileIdsIn,
  isOverdue,
  overdueReason,
  rewriteFileLinks,
  selectableStatuses,
  setAssignmentRole,
  statusesOf,
  titleError,
  unassignPerson,
} from './items'
import { Repo } from './repo'
import type { FileRow, ItemRow, StatusRow } from './rows'

const ANA = '01970000-0000-7000-8000-00000000a001'
const BEN = '01970000-0000-7000-8000-00000000b001'
const G1 = '01970000-0000-7000-8000-000000000001'

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, createdBy: null, updatedBy: null }
const at = '2026-11-01T00:00:00Z'

function status(id: string, itemType: StatusRow['itemType'], name: string, extra: Partial<StatusRow> = {}): StatusRow {
  return {
    ...synced,
    id,
    createdAt: at,
    updatedAt: at,
    itemType,
    name,
    color: '#64748b',
    icon: null,
    category: 'open',
    sortOrder: 10,
    isDefault: false,
    maxDays: null,
    isArchived: false,
    ...extra,
  }
}

const statuses: StatusRow[] = [
  status('s-idea-new', 'idea', 'New', { isDefault: true, sortOrder: 10 }),
  status('s-idea-poc', 'idea', 'Elaborating', { sortOrder: 20, maxDays: 14 }),
  status('s-idea-selected', 'idea', 'Selected', { sortOrder: 50, category: 'closed', onConvert: true }),
  status('s-idea-old', 'idea', 'Old', { sortOrder: 5, isArchived: true }),
  status('s-lead-new', 'lead', 'New', { isDefault: true }),
  status('s-lead-won', 'lead', 'Won', { sortOrder: 40, category: 'closed', onConvert: true }),
  status('s-project-draft', 'project', 'Draft', { isDefault: true }),
  status('s-project-active', 'project', 'Active', { sortOrder: 20, category: 'active', maxDays: 84 }),
]

describe('statuses and their aging (docs/01 §5)', () => {
  it('orders a type’s statuses, defaults to the default one and offers the archived one only where it is set', () => {
    expect(statusesOf(statuses, 'idea').map((s) => s.name)).toEqual(['Old', 'New', 'Elaborating', 'Selected'])
    expect(defaultStatus(statuses, 'idea')?.id).toBe('s-idea-new')
    expect(
      defaultStatus(
        statuses.map((s) => ({ ...s, isDefault: false })),
        'idea',
      )?.id,
    ).toBe('s-idea-new')
    expect(selectableStatuses(statuses, 'idea').map((s) => s.name)).toEqual(['New', 'Elaborating', 'Selected'])
    expect(selectableStatuses(statuses, 'idea', 's-idea-old').map((s) => s.name)).toContain('Old')
    expect(defaultStatus(statuses, 'note')).toBeUndefined()
  })

  it('counts the days in a status and marks an item overdue beyond max days, never in a closed status', () => {
    const now = Date.parse('2026-11-27T12:00:00Z')
    const item = {
      type: 'idea' as const,
      createdAt: at,
      statusChangedAt: '2026-11-10T12:00:00Z',
      leadNextActionDue: null,
    }
    expect(daysInStatus(item, now)).toBe(17)
    expect(overdueReason(item, statuses[1], now)).toBe('17 days in Elaborating (at most 14)')
    expect(isOverdue(item, statuses[0], now)).toBe(false)
    expect(isOverdue({ ...item, statusChangedAt: null, createdAt: '2026-11-20T12:00:00Z' }, statuses[1], now)).toBe(
      false,
    )
    const lead = { type: 'lead' as const, createdAt: at, statusChangedAt: at, leadNextActionDue: '2026-11-26' }
    expect(overdueReason(lead, statuses[4], now)).toBe('Next action was due 2026-11-26')
    expect(isOverdue(lead, statuses[5], now)).toBe(false)
    expect(daysInStatus({ type: 'note', createdAt: at, statusChangedAt: null }, now)).toBeNull()
  })

  it('checks titles as the server does', () => {
    expect(titleError('  ')).toBe('A title is needed.')
    expect(titleError('x'.repeat(301))).toBe('At most 300 characters.')
    expect(titleError(' Fine ')).toBeNull()
  })
})

describe('items on the device: create, assign, link, bulk (docs/01 §4)', () => {
  let db: ReturnType<typeof memoryDb>
  let repo: Repo

  beforeEach(() => {
    db = memoryDb()
    repo = new Repo({ db: () => db, userId: () => ANA })
  })
  afterEach(() => db.delete())

  it('creates an item with its status and shares in one batch; a lead gets CHF', async () => {
    const lead = await repo.transaction((tx) =>
      createItem(tx, {
        type: 'lead',
        title: ' ACME ',
        statusId: 's-lead-new',
        shares: [{ groupId: G1, access: 'edit' }],
      }),
    )
    const outbox = await db.outbox.toArray()
    expect(outbox.map((e) => e.table)).toEqual(['items', 'item_shares'])
    expect(new Set(outbox.map((e) => e.batch)).size).toBe(1)
    expect(outbox[0]!.row).toMatchObject({ type: 'lead', title: 'ACME', statusId: 's-lead-new', leadCurrency: 'CHF' })
    expect(lead.ownerUserId).toBe(ANA)
    await expect(
      repo.transaction((tx) => createItem(tx, { type: 'idea', title: 'No status', shares: [] })),
    ).rejects.toThrow('There is no status')
  })

  it('creates a task and a meeting note without a status; a meeting note gets its default times', async () => {
    const task = await repo.transaction((tx) => createItem(tx, { type: 'task', title: 'Call ACME', shares: [] }))
    const note = await repo.transaction((tx) =>
      createItem(tx, { type: 'meeting', title: 'Kick-off', statusId: 's-ignored', shares: [] }),
    )
    expect(task.statusId).toBeNull()
    expect(note.statusId).toBeNull()
    expect(note.meetingStart).toBeTruthy()
    expect(Date.parse(note.meetingEnd!) - Date.parse(note.meetingStart!)).toBe(3_600_000)
  })

  it('assigns a person once per item (a second time changes the role), in order', async () => {
    const idea = await repo.transaction((tx) =>
      createItem(tx, { type: 'idea', title: 'Bot', statusId: 's-idea-new', shares: [] }),
    )
    expect(await repo.transaction((tx) => assignPerson(tx, idea.id, 'p1', 'Responsible'))).toBe('added')
    expect(await repo.transaction((tx) => assignPerson(tx, idea.id, 'p2', null))).toBe('added')
    expect(await repo.transaction((tx) => assignPerson(tx, idea.id, 'p1', 'Responsible'))).toBe('unchanged')
    expect(await repo.transaction((tx) => assignPerson(tx, idea.id, 'p1', ' Sponsor '))).toBe('updated')
    const rows = (await db.synced('assignments').where('itemId').equals(idea.id).toArray()).sort((a, b) =>
      String(a.sortOrder) < String(b.sortOrder) ? -1 : 1,
    )
    expect(rows.map((r) => [r.personId, r.role])).toEqual([
      ['p1', 'Sponsor'],
      ['p2', null],
    ])
    expect(String(rows[0]!.sortOrder) < String(rows[1]!.sortOrder)).toBe(true)
  })

  it('assigns configured roles by id or by name, and only those the access allows (doc 15 §2.2)', async () => {
    await db.synced('assignment_roles').bulkPut([
      { ...synced, id: 'r-po', name: 'Project owner', sortOrder: 40, isArchived: false, grants: 'report' },
      { ...synced, id: 'r-co', name: 'Co-manager', sortOrder: 50, isArchived: false, grants: 'manage' },
      { ...synced, id: 'r-sp', name: 'Sponsor', sortOrder: 60, isArchived: false },
    ] as never[])
    const mine = await repo.transaction((tx) =>
      createItem(tx, { type: 'project', title: 'Pilot', statusId: 's-project-draft', shares: [] }),
    )
    await db.synced('items').put({ ...mine, id: 'edit', title: 'Edit', access: 'edit' })
    // By id; typed text names the configured role; Other: … stays free text.
    expect(await repo.transaction((tx) => assignPerson(tx, 'edit', 'p1', 'Project owner', 'r-po'))).toBe('added')
    expect(await repo.transaction((tx) => assignPerson(tx, 'edit', 'p2', ' sponsor '))).toBe('added')
    expect(await repo.transaction((tx) => assignPerson(tx, 'edit', 'p3', 'Sponsor', null))).toBe('added')
    const byPerson = async () =>
      Object.fromEntries(
        (await db.synced('assignments').where('itemId').equals('edit').toArray())
          .filter((a) => !a.deleted)
          .map((a) => [a.personId, [a.role, a.roleId]]),
      )
    expect(await byPerson()).toEqual({
      p1: ['Project owner', 'r-po'],
      p2: ['Sponsor', 'r-sp'],
      p3: ['Sponsor', null],
    })
    // Edit access assigns read and report roles, not edit or manage ones (decision #2) – nor replaces one.
    await expect(repo.transaction((tx) => assignPerson(tx, 'edit', 'p4', 'Co-manager', 'r-co'))).rejects.toThrow(
      'Co-manager gives manage access: that takes manage access to the item.',
    )
    expect(await repo.transaction((tx) => assignPerson(tx, mine.id, 'p4', 'Co-manager', 'r-co'))).toBe('added')
    await db.synced('items').update(mine.id, { access: 'edit' })
    await expect(repo.transaction((tx) => assignPerson(tx, mine.id, 'p4', 'Sponsor', 'r-sp'))).rejects.toThrow(
      'takes manage access',
    )
    const co = (await db.synced('assignments').where('itemId').equals(mine.id).toArray())[0]!
    await expect(repo.transaction((tx) => unassignPerson(tx, co.id))).rejects.toThrow('removing it takes manage access')
    await expect(repo.transaction((tx) => setAssignmentRole(tx, co.id, null, null))).rejects.toThrow('takes manage')
    // A role granting report is changed and removed with edit.
    const owner = (await db.synced('assignments').where('itemId').equals('edit').toArray()).find(
      (a) => a.personId === 'p1',
    )!
    await repo.transaction((tx) => setAssignmentRole(tx, owner.id, 'Contact', null))
    expect((await byPerson()).p1).toEqual(['Contact', null])
    await repo.transaction((tx) => unassignPerson(tx, owner.id))
    expect((await byPerson()).p1).toBeUndefined()
  })

  it('links two items once per relation, never an item to itself', async () => {
    const [a, b] = await repo.transaction(async (tx) => [
      await createItem(tx, { type: 'note', title: 'Lesson', shares: [] }),
      await createItem(tx, { type: 'project', title: 'Pilot', statusId: 's-project-draft', shares: [] }),
    ])
    expect(await repo.transaction((tx) => addLink(tx, a!.id, b!.id, 'learning_of'))).toBe(true)
    expect(await repo.transaction((tx) => addLink(tx, a!.id, b!.id, 'learning_of'))).toBe(false)
    expect(await repo.transaction((tx) => addLink(tx, a!.id, b!.id, 'related'))).toBe(true)
    await expect(repo.transaction((tx) => addLink(tx, a!.id, a!.id, 'related'))).rejects.toThrow('itself')
  })

  it('bulk actions: one batch, items without edit (or manage for delete) skipped', async () => {
    const mine = await repo.transaction((tx) =>
      createItem(tx, { type: 'idea', title: 'Mine', statusId: 's-idea-new', shares: [] }),
    )
    await db.synced('items').bulkPut([
      { ...mine, id: 'read', title: 'Read', access: 'read' },
      { ...mine, id: 'edit', title: 'Edit', access: 'edit' },
    ])
    await db.outbox.clear()
    const ids = [mine.id, 'read', 'edit', 'gone']
    expect(await bulkPatch(repo, ids, { statusId: 's-idea-poc' })).toEqual({ changed: 2, skipped: 2 })
    expect(new Set((await db.outbox.toArray()).map((e) => e.batch)).size).toBe(1)
    expect(await bulkAssign(repo, ids, 'p1', 'Contributor')).toEqual({ changed: 2, skipped: 2 })
    expect(await bulkRemove(repo, ids)).toEqual({ changed: 1, skipped: 3 })
    expect((await db.synced('items').get('edit'))?.statusId).toBe('s-idea-poc')
    expect((await db.synced('items').get('read'))?.statusId).toBe('s-idea-new')
  })
})

describe('idea / lead → project conversion (docs/01 §8, docs/03 §12.8)', () => {
  let server: FakeSyncServer
  let clients: TestClient[]

  beforeEach(() => {
    server = new FakeSyncServer()
    server.addUser({ id: ANA, name: 'Ana Muster', groupIds: [G1] })
    server.addUser({ id: BEN, name: 'Ben Beispiel', groupIds: [G1] })
    server.addGroup(G1, 'Innovation team')
    for (const s of statuses) server.seed('statuses', s)
    server.seed('persons', { id: 'p1', displayName: 'Petra', isActive: true, source: 'manual' })
    clients = []
  })
  afterEach(async () => {
    for (const c of clients) await c.engine.stop()
    for (const c of clients) await c.db.delete()
  })

  function client(userId: string) {
    const c = testClient(server, userId)
    clients.push(c)
    return c
  }

  /** A file of the idea on the server: stored (`available`, its bytes kept) or still on another device (`pending`). */
  function serverFile(itemId: string, id: string, purpose: string, status: 'available' | 'pending', seed: number) {
    const bytes = Uint8Array.from({ length: 6 }, (_, i) => i * seed)
    const sha256 = `${seed}`.repeat(64).slice(0, 64)
    server.seed(
      'files',
      { id, itemId, mapId: null, purpose, fileName: `${id}.png`, contentType: 'image/png', sizeBytes: 6, sha256 },
      ANA,
    )
    server.table('files').get(id)!.status = status
    if (status === 'available') server.fileBytes.set(id, { bytes, type: 'image/png' })
  }

  it('converts offline in one batch – shares, persons, links, origin, cover, attachments – and the server marks the source', async () => {
    const ana = client(ANA)
    ana.engine.start()
    await until(() => ana.engine.status.connection === 'live', 'live')
    const { idea, target } = await ana.repo.transaction(async (tx) => {
      const idea = await createItem(tx, {
        type: 'idea',
        title: 'Chat bot',
        statusId: 's-idea-new',
        shares: [{ groupId: G1, access: 'edit' }],
        values: { description: 'Answers questions', color: '#16a34a' },
      })
      const target = await createItem(tx, {
        type: 'project',
        title: 'Ambition',
        statusId: 's-project-draft',
        shares: [],
      })
      await assignPerson(tx, idea.id, 'p1', 'Responsible')
      await addLink(tx, idea.id, target.id, 'contributes_to')
      return { idea, target }
    })
    await until(async () => (await ana.db.outbox.count()) === 0, 'the idea on the server')
    // Its cover and an attachment are stored on the server; another attachment is still on the device it came from.
    const cover = '01970000-0000-7000-8000-0000000c0001'
    const attachment = '01970000-0000-7000-8000-0000000c0002'
    const elsewhere = '01970000-0000-7000-8000-0000000c0003'
    serverFile(idea.id, cover, 'cover', 'available', 1)
    serverFile(idea.id, attachment, 'attachment', 'available', 2)
    serverFile(idea.id, elsewhere, 'attachment', 'pending', 3)
    server.change(ANA, 'items', idea.id, { imageFileId: cover })
    await until(async () => (await ana.db.synced('items').get(idea.id))?.imageFileId === cover, 'the cover at Ana')
    await until(async () => (await ana.db.synced('files').count()) === 3, 'the files at Ana')

    ana.goOffline()
    const result = await convertToProject(ana.repo, idea.id, statuses)
    const project = result.project
    expect(result.sourceStatus?.name).toBe('Selected')
    expect(result.copied).toEqual({
      shares: 1,
      assignments: 1,
      links: 1,
      files: 2,
      sections: 0,
      values: 0,
      milestones: 0,
    })
    // The cover and the stored attachment as files of the project (new rows, the same bytes).
    const copies = (await ana.db.synced('files').where('itemId').equals(project.id).toArray()) as unknown as FileRow[]
    expect(copies.map((f) => [f.purpose, f.sha256.slice(0, 2), f.status]).sort()).toEqual([
      ['attachment', '22', 'pending'],
      ['cover', '11', 'pending'],
    ])
    const coverCopy = copies.find((f) => f.purpose === 'cover')!
    expect(project).toMatchObject({
      type: 'project',
      title: 'Chat bot',
      description: 'Answers questions',
      color: '#16a34a',
      imageFileId: coverCopy.id,
      originItemId: idea.id,
      statusId: 's-project-draft',
    })
    const outbox = await ana.db.outbox.toArray()
    expect(new Set(outbox.map((e) => e.batch)).size).toBe(1)
    // The project's cover is a patch after its file's insert: the server takes only a file of the project itself.
    expect(outbox.map((e) => `${e.op} ${e.table}`)).toEqual([
      'insert items',
      'insert item_shares',
      'insert files',
      'insert files',
      'patch items',
      'insert assignments',
      'insert item_links',
      'insert item_links',
      'patch items',
    ])
    expect(outbox[0]!.row).not.toHaveProperty('imageFileId', coverCopy.id)
    expect(outbox[4]!.changes).toEqual({ imageFileId: { old: null, new: coverCopy.id } })
    expect(outbox[8]!.changes).toEqual({ statusId: { old: 's-idea-new', new: 's-idea-selected' } })
    // Converted already on the device, before the server says so.
    expect((await convertedItem(ana.db, (await ana.db.synced('items').get(idea.id)) as ItemRow))?.id).toBe(project.id)
    await expect(convertToProject(ana.repo, idea.id, statuses)).rejects.toThrow('converted already')

    ana.goOnline()
    await until(async () => (await ana.db.outbox.count()) === 0, 'the conversion on the server')
    expect(server.table('items').get(idea.id)).toMatchObject({
      convertedToItemId: project.id,
      statusId: 's-idea-selected',
    })
    expect(server.table('items').get(project.id)).toMatchObject({
      number: 2,
      originItemId: idea.id,
      imageFileId: coverCopy.id,
    })
    // Shared bytes: the copies are stored at once, nothing to upload.
    expect(server.table('files').get(coverCopy.id)).toMatchObject({ status: 'available', itemId: project.id })
    expect(server.fileBytes.get(coverCopy.id)).toBe(server.fileBytes.get(cover))
    await until(
      async () => (await ana.db.synced('files').get(coverCopy.id))?.status === 'available',
      'the cover’s copy available at Ana',
    )
    await until(
      async () => (await ana.db.synced('items').get(idea.id))?.convertedToItemId === project.id,
      'the source marked at Ana',
    )
    const links = [...server.table('item_links').values()].filter((l) => l.fromItemId === project.id)
    expect(links.map((l) => [l.toItemId, l.relation]).sort()).toEqual(
      [
        [idea.id, 'related'],
        [target.id, 'contributes_to'],
      ].sort(),
    )

    // Ben (same group) sees the project with its origin.
    const ben = client(BEN)
    ben.engine.start()
    await until(async () => !!(await ben.db.synced('items').get(project.id)), 'the project at Ben')
    expect(await ben.db.synced('items').get(project.id)).toMatchObject({ access: 'edit', originItemId: idea.id })
  })

  it('copies the images embedded in the description and points the text at the copies', async () => {
    const ana = client(ANA)
    ana.engine.start()
    await until(() => ana.engine.status.connection === 'live', 'live')
    const idea = await ana.repo.transaction((tx) =>
      createItem(tx, {
        type: 'idea',
        title: 'Shelf scanner',
        statusId: 's-idea-new',
        shares: [{ groupId: G1, access: 'edit' }],
      }),
    )
    await until(async () => (await ana.db.outbox.count()) === 0, 'the idea on the server')
    const shown = '01970000-0000-7000-8000-0000000e0001'
    const unused = '01970000-0000-7000-8000-0000000e0002'
    const manual = '01970000-0000-7000-8000-0000000e0003'
    const elsewhere = '01970000-0000-7000-8000-0000000e0004'
    serverFile(idea.id, shown, 'embedded', 'available', 4)
    serverFile(idea.id, unused, 'embedded', 'available', 5)
    serverFile(idea.id, manual, 'attachment', 'available', 6)
    const description = [
      `![Shelf](/api/v1/files/${shown}/shelf.png "front")`,
      `The [manual](/api/v1/files/${manual}/manual.pdf) and [a file of another item](/api/v1/files/${elsewhere}/x.png).`,
      `Again: ![Shelf](https://pgpm.example/api/v1/files/${shown}/shelf.png)`,
    ].join('\n\n')
    server.change(ANA, 'items', idea.id, { description })
    await until(async () => (await ana.db.synced('files').count()) === 3, 'the files at Ana')
    await until(async () => (await ana.db.synced('items').get(idea.id))?.description === description, 'the text')

    const { project, copied } = await convertToProject(ana.repo, idea.id, statuses)
    const copies = (await ana.db.synced('files').where('itemId').equals(project.id).toArray()) as unknown as FileRow[]
    // The shown image and the attachment, not the image no text shows any more.
    expect(copied.files).toBe(2)
    const image = copies.find((f) => f.purpose === 'embedded')!
    const attachment = copies.find((f) => f.purpose === 'attachment')!
    expect(copies).toHaveLength(2)
    expect(image.sha256).toBe(server.table('files').get(shown)!.sha256)
    expect(project.description).toBe(
      [
        `![Shelf](/api/v1/files/${image.id}/shelf.png "front")`,
        `The [manual](/api/v1/files/${attachment.id}/manual.pdf) and [a file of another item](/api/v1/files/${elsewhere}/x.png).`,
        `Again: ![Shelf](https://pgpm.example/api/v1/files/${image.id}/shelf.png)`,
      ].join('\n\n'),
    )
    // The source keeps its own text.
    expect((await ana.db.synced('items').get(idea.id))?.description).toBe(description)
    await until(async () => (await ana.db.outbox.count()) === 0, 'the conversion on the server')
    expect(server.table('files').get(image.id)).toMatchObject({ status: 'available', itemId: project.id })
  })

  it('finds and rewrites the file links of a text', () => {
    expect([...fileIdsIn('![a](/api/v1/files/f-1/a.png) [b](/api/v1/files/f-2/b.pdf) /api/v1/files/x')]).toEqual([
      'f-1',
      'f-2',
    ])
    expect(fileIdsIn(null).size).toBe(0)
    expect(
      rewriteFileLinks('![a](/api/v1/files/f-1/a.png) ![b](/api/v1/files/f-2/b.png)', new Map([['f-1', 'n-1']])),
    ).toBe('![a](/api/v1/files/n-1/a.png) ![b](/api/v1/files/f-2/b.png)')
  })

  it('refuses what can’t be converted: a project, read access, no project status', async () => {
    const db = memoryDb()
    const repo = new Repo({ db: () => db, userId: () => ANA })
    const idea = await repo.transaction((tx) =>
      createItem(tx, { type: 'idea', title: 'Read only', statusId: 's-idea-new', shares: [] }),
    )
    await expect(
      convertToProject(
        repo,
        idea.id,
        statuses.filter((s) => s.itemType !== 'project'),
      ),
    ).rejects.toThrow('no project status')
    await db.synced('items').put({ ...idea, access: 'read' })
    await expect(convertToProject(repo, idea.id, statuses)).rejects.toThrow('not convert')
    const project = await repo.transaction((tx) =>
      createItem(tx, { type: 'project', title: 'P', statusId: 's-project-draft', shares: [] }),
    )
    await expect(convertToProject(repo, project.id, statuses)).rejects.toThrow('Only ideas, leads and initiatives')
    await db.delete()
  })
})
