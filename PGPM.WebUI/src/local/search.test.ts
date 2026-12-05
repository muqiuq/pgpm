import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { memoryDb } from '@/test/memoryDb'
import type { PgpmDb } from './db'
import { itemRank, loadCorpus, loadReportCorpus, personRank, reportRank, searchCorpus, searchLocal } from './search'

describe('the global search (docs/01 §3): items and persons, locally', () => {
  let db: PgpmDb

  beforeEach(async () => {
    db = memoryDb()
    const item = (
      id: string,
      type: string,
      number: number | null,
      title: string,
      description: string | null = null,
    ) => ({
      id,
      type,
      number,
      title,
      description,
      deleted: false,
      updatedAt: `2026-11-0${id.slice(-1)}T00:00:00Z`,
    })
    await db
      .synced('items')
      .bulkPut([
        item('i1', 'idea', 42, 'Website chatbot'),
        item('p2', 'project', 7, 'Relaunch of the website'),
        item('n3', 'note', 3, 'Workshop', 'Ideas for the Website in Zürich'),
        item('l4', 'lead', 5, 'Website for Müller AG'),
        { ...item('p6', 'project', 8, 'Invoice capture', 'Reading invoices'), statusLine: 'Waiting for the vendor' },
        { ...item('n5', 'note', 9, 'Website gone'), deleted: true },
      ])
    await db.synced('persons').bulkPut([
      { id: 'pa', displayName: 'Ana Muster', email: 'ana@example.org', isActive: true, deleted: false },
      { id: 'pb', displayName: 'Ben Website', email: 'ben@example.org', isActive: false, deleted: false },
      { id: 'pc', displayName: 'Cleo Zürcher', email: 'c.websitefan@example.org', isActive: true, deleted: false },
    ])
  })
  afterEach(async () => {
    await db.delete()
  })

  it('ranks the key, then a title starting with the query, a title containing it, the description', () => {
    const idea = { type: 'idea' as const, number: 42, title: 'Website chatbot', description: 'For customers' }
    expect(itemRank(idea, 'I-42')).toBe(0)
    expect(itemRank(idea, '42')).toBe(0)
    expect(itemRank(idea, 'website')).toBe(1)
    expect(itemRank(idea, 'chatbot')).toBe(2)
    expect(itemRank(idea, 'chatbot website')).toBe(3)
    expect(itemRank(idea, 'customers')).toBe(4)
    expect(itemRank(idea, 'website lead')).toBeNull()
    expect(itemRank(idea, '  ')).toBeNull()
    expect(personRank({ displayName: 'Cleo Zürcher', email: null }, 'zurch')).toBe(2)
    expect(personRank({ displayName: 'Cleo Zürcher', email: null }, 'cleo')).toBe(1)
  })

  it('finds every type without diacritics, best first, deleted items and inactive persons left out', async () => {
    const results = await searchLocal(db, 'website')
    expect(results.filter((r) => r.kind === 'item').map((r) => r.id)).toEqual(['l4', 'i1', 'p2', 'n3'])
    expect(results.filter((r) => r.kind === 'person').map((r) => r.id)).toEqual(['pc'])
    expect(results[0]).toMatchObject({
      kind: 'item',
      key: 'L-5',
      icon: 'pi pi-flag',
      to: { name: 'lead', params: { id: 'l4' } },
    })
    expect(results.find((r) => r.id === 'n3')!.subtitle).toContain('Zürich')
    expect((await searchLocal(db, 'zurich')).map((r) => r.id)).toEqual(['n3'])
    expect((await searchLocal(db, 'zurcher')).map((r) => r.id)).toEqual(['pc'])
    expect((await searchLocal(db, 'muller'))[0]!.id).toBe('l4')
    expect(await searchLocal(db, '')).toEqual([])
  })

  it('finds an initiative by its key IN-12, not as the idea I-12, and opens its page (doc 20 §6.2)', async () => {
    const initiative = { type: 'initiative' as const, number: 12, title: 'Translation bot', description: null }
    expect(itemRank(initiative, 'IN-12')).toBe(0)
    expect(itemRank(initiative, 'I-12')).toBeNull()
    await db.synced('items').put({ ...initiative, id: 'in7', deleted: false, updatedAt: '2026-11-07T00:00:00Z' })
    const [found] = await searchLocal(db, 'in-12')
    expect(found).toMatchObject({
      kind: 'item',
      key: 'IN-12',
      icon: 'pi pi-send',
      to: { name: 'initiative', params: { id: 'in7' } },
    })
  })

  it('finds a project by its status line, which is the subtitle then', async () => {
    expect(
      itemRank(
        { type: 'project', number: 8, title: 'Invoice capture', description: null, statusLine: 'On hold' },
        'hold',
      ),
    ).toBe(4)
    const [found] = await searchLocal(db, 'vendor waiting')
    expect(found).toMatchObject({ id: 'p6', subtitle: 'Waiting for the vendor' })
    expect((await searchLocal(db, 'invoice'))[0]).toMatchObject({ id: 'p6', subtitle: 'Reading invoices' })
  })

  it('finds status reports by title and short description, not the long one, on the items on this device', async () => {
    // doc 16 §2.6, decision #8.
    expect(reportRank({ title: 'Vendor contract signed late', summary: 'The PoC moves' }, 'vendor contract')).toBe(1)
    expect(reportRank({ title: 'Contract with the vendor', summary: '' }, 'vendor')).toBe(2)
    expect(reportRank({ title: 'Contract with the vendor', summary: '' }, 'vendor contract')).toBe(3)
    expect(reportRank({ title: 'Kick-off', summary: 'Vendor contract on the agenda' }, 'vendor')).toBe(4)
    expect(reportRank({ title: 'Kick-off', summary: 'On the agenda' }, 'vendor')).toBeNull()
    const report = (
      id: string,
      itemId: string,
      title: string,
      summary: string,
      extra: Record<string, unknown> = {},
    ) => ({
      id,
      itemId,
      typeId: 't-delay',
      title,
      summary,
      body: null,
      occurredOn: '2026-11-20',
      level: 1,
      statusLine: null,
      deleted: false,
      createdAt: '2026-11-20T10:00:00Z',
      ...extra,
    })
    await db.synced('report_types').put({ id: 't-delay', name: 'Delay', icon: 'pi-clock', color: '#d97706' })
    await db.synced('status_reports').bulkPut([
      report('r1', 'p6', 'Vendor contract signed late', 'The PoC start moves to December.', {
        body: 'Escalated to the steering board',
      }),
      report('r2', 'p2', 'Kick-off held', 'Vendor contract on the agenda', { typeId: 't-unknown' }),
      report('r3', 'i1', 'Vendor meeting in Zürich', 'Went well', { occurredOn: '2026-11-26' }),
      report('r4', 'p6', 'Vendor gone', 'Deleted', { deleted: true }),
      report('r5', 'x9', 'Vendor elsewhere', 'Its item isn’t on this device'),
      report('r6', 'n5', 'Vendor on a deleted item', 'Gone with it'),
    ])
    const reports = async (query: string) => (await searchLocal(db, query)).filter((r) => r.kind === 'report')
    const vendor = await searchLocal(db, 'vendor')
    // Items first, then reports (equal ranks newest first), then persons.
    expect(vendor.map((r) => `${r.kind}:${r.id}`)).toEqual(['item:p6', 'report:r3', 'report:r1', 'report:r2'])
    expect(vendor[2]).toMatchObject({
      kind: 'report',
      icon: 'pi pi-clock',
      key: 'P-0008',
      title: 'Vendor contract signed late',
      subtitle: 'Invoice capture',
      to: { name: 'project-report', params: { id: 'p6', rid: 'r1' } },
    })
    // Found by the short description: it is the subtitle, after the item.
    expect(vendor[3]).toMatchObject({
      icon: 'pi pi-megaphone',
      key: 'P-0007',
      subtitle: 'Relaunch of the website · Vendor contract on the agenda',
      to: { name: 'project-report', params: { id: 'p2', rid: 'r2' } },
    })
    expect((await reports('zurich')).map((r) => r.id)).toEqual(['r3'])
    expect((await reports('december')).map((r) => r.id)).toEqual(['r1'])
    expect(await reports('steering')).toEqual([])
    expect((await searchLocal(db, 'vendor', { limit: 1 })).filter((r) => r.kind === 'report')).toHaveLength(1)
  })

  it('limits each kind', async () => {
    expect((await searchLocal(db, 'e', { limit: 2 })).filter((r) => r.kind === 'item')).toHaveLength(2)
  })

  it('searches a corpus read once: items first, the reports added second without their bodies (docs/35 §5.2)', async () => {
    await db.synced('status_reports').put({
      id: 'r1',
      itemId: 'p6',
      typeId: 't1',
      title: 'Website vendor late',
      summary: 'Moves',
      body: 'A long body',
      occurredOn: '2026-11-20',
      createdAt: '2026-11-20T10:00:00Z',
      deleted: false,
    })
    const corpus = await loadCorpus(db)
    // Without the reports yet: items and persons only.
    const once = await searchLocal(db, 'website')
    expect(searchCorpus(corpus, 'website')).toEqual(once.filter((r) => r.kind !== 'report'))
    expect(searchCorpus(corpus, 'website').map((r) => r.kind)).toEqual(['item', 'item', 'item', 'item', 'person'])
    const full = await loadReportCorpus(db, corpus)
    expect(full.reports!.map((p) => p.report.body)).toEqual([undefined])
    expect(searchCorpus(full, 'website vendor').map((r) => r.id)).toEqual(['r1'])
    // Memory only: a change after loading isn't seen until it is loaded again.
    await db.synced('items').put({ id: 'i7', type: 'idea', number: 70, title: 'Website again', deleted: false })
    expect(searchCorpus(full, 'again')).toEqual([])
    expect(searchCorpus(await loadCorpus(db), 'again').map((r) => r.id)).toEqual(['i7'])
    // The same answers as searching once.
    expect(searchCorpus(full, 'website')).toEqual(
      await searchLocal(db, 'website').then((r) => r.filter((x) => x.id !== 'i7')),
    )
  })
})
