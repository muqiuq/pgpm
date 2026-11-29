import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDatabase, type PgpmDb } from '@/local/db'
import type { FormRequestRow, ItemRow, PersonRow, SectionRow } from '@/local/rows'
import { memoryDb, until } from '@/test/memoryDb'
import { mountPage } from '@/test/mountPage'
import { dashboardBadgeSources } from './dashboard'
import DashboardView from './DashboardView.vue'
import { forMe, openForMeCount, requestEntries, sentBy } from './requests'

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, createdBy: null, updatedBy: null }
const at = '2026-11-28T09:00:00.000Z'
const local = { _local: { serverRev: 1, pending: false } }
const row = <T>(values: Record<string, unknown>) =>
  ({ ...synced, createdAt: at, updatedAt: at, ...values, ...local }) as T

const request = (id: string, values: Partial<FormRequestRow> = {}) =>
  row<FormRequestRow>({
    id,
    itemId: 'p7',
    sectionId: 'sec-value',
    personId: 'me',
    message: 'The savings, please',
    dueOn: null,
    state: 'open',
    submittedAt: null,
    submittedBy: null,
    endedWhy: null,
    revision: null,
    createdBy: 'u-anna',
    ...values,
  })
const project = row<ItemRow>({
  id: 'p7',
  type: 'project',
  number: 7,
  title: 'Invoice capture',
  access: 'report',
  ownerUserId: 'u-anna',
})
const value = row<SectionRow>({
  id: 'sec-value',
  name: 'Value',
  appliesTo: ['project'],
  canEdit: true,
  isArchived: false,
})
const me = row<PersonRow>({ id: 'me', displayName: 'Clara Roth', userId: 'u-clara' })
const anna = row<PersonRow>({ id: 'p-anna', displayName: 'Anna Muster', userId: 'u-anna' })

describe('My work’s requests (doc 17 §2.2, §2.3)', () => {
  it('lists the open requests for me, overdue first, then by due date; those I sent, open and recently submitted', () => {
    const now = Date.parse('2026-12-08T12:00:00Z')
    const rows = [
      request('r1', { dueOn: '2026-12-20' }),
      request('r2', { dueOn: '2026-12-01' }),
      request('r3'),
      request('r4', { state: 'submitted', submittedAt: '2026-12-07T10:00:00Z', revision: 1 }),
      request('r5', { state: 'submitted', submittedAt: '2026-11-01T10:00:00Z', revision: 1 }),
      request('r6', { state: 'cancelled' }),
      request('r7', { personId: 'other' }),
      request('r8', { itemId: 'gone' }),
    ]
    expect(forMe(rows, 'me').map((r) => r.id)).toEqual(['r1', 'r2', 'r3', 'r8'])
    const lookups = {
      items: new Map([[project.id, project]]),
      sections: new Map([[value.id, value]]),
      persons: new Map([[me.id, me]]),
      userName: (id: string | null) => (id === 'u-anna' ? 'Anna Muster' : 'Someone'),
    }
    const entries = requestEntries(forMe(rows, 'me'), lookups, '2026-12-08')
    expect(entries.map((e) => [e.request.id, e.overdue])).toEqual([
      ['r2', true],
      ['r1', false],
      ['r3', false],
    ])
    expect(entries[0]!).toMatchObject({ key: 'P-0007', person: 'Clara Roth', requester: 'Anna Muster' })
    expect(sentBy(rows, 'u-anna', now).map((r) => r.id)).toEqual(['r1', 'r2', 'r3', 'r4', 'r7', 'r8'])
    expect(requestEntries(sentBy(rows, 'u-anna', now), lookups, '2026-12-08').map((e) => e.request.id)).toEqual([
      'r2',
      'r1',
      'r3',
      'r7',
      'r4',
    ])
  })

  describe('the page and the badge', () => {
    let db: PgpmDb

    beforeEach(async () => {
      db = memoryDb()
      useDatabase(db)
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
      await db.synced('items').put(project as never)
      await db.synced('sections').put(value as never)
      await db.synced('persons').bulkPut([me, anna] as never[])
      await db
        .synced('form_requests')
        .bulkPut([
          request('r1', { dueOn: '2020-01-31' }),
          request('r2', { personId: 'p-anna', createdBy: 'u-clara', message: 'Mine to Anna' }),
        ] as never[])
    })
    afterEach(async () => {
      document.body.innerHTML = ''
      vi.unstubAllGlobals()
      useDatabase(null)
      await db.delete()
    })

    it('shows Requests for me and Requests I sent, each linking to the item at the section', async () => {
      const wrapper = mountPage(DashboardView, {}, { id: 'u-clara', personId: 'me' })
      const mine = () => wrapper.find('[data-testid="requests-mine"]')
      const sent = () => wrapper.find('[data-testid="requests-sent"]')
      await until(() => mine().exists() && sent().exists(), 'the blocks')
      expect(mine().text()).toContain('Requests for me (1)')
      expect(mine().text()).toContain('Value · P-0007 Invoice capture')
      expect(mine().text()).toContain('From Anna Muster')
      expect(mine().text()).toContain('Overdue')
      expect(mine().text()).toContain('“The savings, please”')
      expect(mine().find('a').attributes('data-to')).toContain('"section":"sec-value"')
      expect(sent().text()).toContain('Asked Anna Muster')
      expect(sent().text()).not.toContain('Mine to Anna')
      // The blocks around My items, in their order.
      const order = wrapper.findAll('[data-testid]').map((n) => n.attributes('data-testid'))
      expect(order.filter((t) => ['requests-mine', 'my-items', 'requests-sent'].includes(t!))).toEqual([
        'requests-mine',
        'my-items',
        'requests-sent',
      ])
      wrapper.unmount()

      // Nothing for nobody: no block at all.
      const nobody = mountPage(DashboardView, {}, { id: 'u-nobody', personId: 'nobody' })
      await until(() => nobody.find('[data-testid="my-items"]').exists(), 'the page')
      expect(nobody.find('[data-testid="requests-mine"]').exists()).toBe(false)
      expect(nobody.find('[data-testid="requests-sent"]').exists()).toBe(false)
      nobody.unmount()
    })

    it('counts the open requests for me on the badge, only those whose item and section are here', async () => {
      expect(dashboardBadgeSources.map((s) => s.key)).toEqual(['requests-for-me', 'reports-to-review'])
      expect(await openForMeCount(db, 'me')).toBe(1)
      expect(await openForMeCount(db, null)).toBe(0)
      await db.synced('form_requests').put(request('r3', { sectionId: 'hidden' }) as never)
      await db.synced('form_requests').put(request('r4', { state: 'submitted' }) as never)
      expect(await dashboardBadgeSources[0]!.count(db, { userId: 'u-clara', personId: 'me' })).toBe(1)
    })
  })
})
