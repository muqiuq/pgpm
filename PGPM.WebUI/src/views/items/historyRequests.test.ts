import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HistoryEntry, HistoryOperation, HistoryRevision } from '@/api/sync'
import { useDatabase, type PgpmDb } from '@/local/db'
import { setRepoContext } from '@/local/repo'
import { seedConfig } from '@/test/configFixture'
import { memoryDb, until } from '@/test/memoryDb'
import { button, mountPage } from '@/test/mountPage'
import { collapse, entryLines, whatOptions } from './historyText'
import ItemHistory from './ItemHistory.vue'

const { list, overview, revision } = vi.hoisted(() => ({ list: vi.fn(), overview: vi.fn(), revision: vi.fn() }))
vi.mock('@/api/sync', async (original) => ({
  ...(await original<typeof import('@/api/sync')>()),
  historyApi: { list, overview, revision },
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {}, params: {}, fullPath: '/projects/i1/history' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

const ANNA = '01970000-0000-7000-8000-00000000a001'
const ITEM = 'i1'
const request = { id: 'fr-1', section: 'Value', person: 'Clara Roth', requester: 'Anna Muster', revision: 2 }
const entry = (values: Partial<HistoryEntry>): HistoryEntry => ({
  entity: 'form_requests',
  entityId: 'fr-1',
  action: 'update',
  subject: 'Value from Clara Roth',
  changes: [],
  ...values,
})
const number = { field: 'value', label: 'Estimated business value', type: 'number', config: {} }
const valueEntry = (old: unknown, next: unknown, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
  entity: 'field_values',
  entityId: 'v1',
  action: 'update',
  subject: 'Value › Estimated business value',
  fieldId: 'f-business_value_chf',
  changes: [{ ...number, old, new: next } as never],
  ...extra,
})
const op = (id: string, entries: HistoryEntry[], at = '2026-12-02T16:40:00Z'): HistoryOperation => ({
  id,
  at,
  clientChangedAt: at,
  user: { id: 'u-clara', name: 'Clara Roth' },
  source: 'ui',
  kind: 'change',
  headline: '',
  summary: null,
  entries,
  refs: {},
})

describe('requests and revisions in the History (doc 17 §2.4)', () => {
  it('says what a request did, in words, with Show revision on a submission', () => {
    const lines = (e: HistoryEntry) => entryLines(e, {})
    const created = lines(
      entry({
        action: 'create',
        request,
        changes: [
          { field: 'dueOn', label: 'Due', type: 'date', old: null, new: '2026-12-05' },
          { field: 'state', label: 'State', type: 'request_state', old: null, new: 'open' },
        ] as never,
      }),
    )[0]!
    expect([created.verb, created.subject, created.note]).toEqual([
      'Requested',
      'Value from Clara Roth',
      expect.stringMatching(/^due /),
    ])
    const submitted = lines(
      entry({
        request,
        changes: [{ field: 'state', label: 'State', type: 'request_state', old: 'open', new: 'submitted' }] as never,
      }),
    )[0]!
    expect([submitted.verb, submitted.subject, submitted.text]).toEqual([
      'Submitted',
      'Value',
      'revision 2 for Anna Muster’s request'.replace('’', "'"),
    ])
    expect(submitted.revision).toEqual({ requestId: 'fr-1', revision: 2 })
    const ended = (why: string) =>
      lines(
        entry({
          request,
          changes: [
            { field: 'state', label: 'State', type: 'request_state', old: 'open', new: 'cancelled' },
            { field: 'endedWhy', label: 'Ended', type: 'request_ending', old: null, new: why },
          ] as never,
        }),
      )[0]!
    expect([ended('cancelled').verb, ended('cancelled').subject]).toEqual([
      'Cancelled',
      'the request for Value from Clara Roth',
    ])
    expect(ended('access_lost').text).toBe('– Clara Roth lost access to the item')
    expect(ended('section_hidden').text).toBe('– Clara Roth can no longer see the section')
    expect(ended('section_removed').text).toBe('– the section was removed')
    expect(whatOptions.map((o) => o.value)).toContain('requests')
  })

  it('marks a value entered for a request and carries what Restore this value needs, the oldest old value when collapsed', () => {
    const marked = entryLines(valueEntry(90000, 120000, { request: { ...request, revision: null } }), {})[0]!
    expect(marked.request).toBe("for Anna Muster's request")
    expect(marked.restore).toEqual({ fieldId: 'f-business_value_chf', old: 90000, new: 120000 })
    expect(entryLines(valueEntry(1, 2), {})[0]!.request).toBeUndefined()
    const rows = collapse([
      op('o2', [valueEntry(100000, 120000)], '2026-12-02T16:45:00Z'),
      op('o1', [valueEntry(90000, 100000)], '2026-12-02T16:40:00Z'),
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0]!.lines[0]!.restore).toEqual({ fieldId: 'f-business_value_chf', old: 90000, new: 120000 })
  })

  describe('the tab', () => {
    let db: PgpmDb

    beforeEach(async () => {
      db = memoryDb()
      useDatabase(db)
      setRepoContext({ userId: ANNA })
      for (const fn of [list, overview, revision]) fn.mockReset()
      overview.mockResolvedValue({ start: '2026-11-14T10:00:00Z', users: [], timeline: [] })
      vi.stubGlobal('matchMedia', (q: string) => ({
        matches: false,
        media: q,
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
      await seedConfig(db)
      const synced = {
        seq: 1,
        rev: 1,
        deleted: false,
        deleteBatchId: null,
        createdBy: null,
        updatedBy: null,
        createdAt: '',
        updatedAt: '',
      }
      await db.synced('items').put({
        ...synced,
        id: ITEM,
        type: 'idea',
        number: 3,
        title: 'Bot',
        access: 'edit',
        _local: { serverRev: 1, pending: false },
      } as never)
      await db.synced('field_values').put({
        ...synced,
        id: 'v1',
        itemId: ITEM,
        fieldId: 'f-business_value_chf',
        value: 120000,
        _local: { serverRev: 1, pending: false },
      } as never)
    })
    afterEach(async () => {
      document.body.innerHTML = ''
      vi.unstubAllGlobals()
      setRepoContext({ userId: null })
      useDatabase(null)
      await db.delete()
    })

    const page = (ops: HistoryOperation[]) => {
      list.mockResolvedValue({ items: ops, page: 1, pageSize: 25, totalCount: ops.length })
      return mountPage(ItemHistory, { itemId: ITEM, type: 'idea' }, { id: ANNA, rights: { History: 'View' } })
    }
    const restoreButtons = () =>
      [...document.body.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Restore this value')

    it('restores an old value where the field is editable – at once while unchanged since, asking first when it changed', async () => {
      const board = {
        ...valueEntry('go', 'no_go'),
        entityId: 'v2',
        fieldId: 'f-rb_decision',
        subject: 'Review board decision › Decision',
        changes: [{ field: 'value', label: 'Decision', type: 'select', config: {}, old: 'go', new: 'no_go' }] as never,
      }
      const wrapper = page([op('o2', [board]), op('o1', [valueEntry(90000, 120000)])])
      await until(() => document.body.textContent!.includes('Estimated business value'), 'the lines')
      // The review board's section isn't editable for this user: no Restore there.
      await until(() => restoreButtons().length === 1, 'one Restore')
      restoreButtons()[0]!.click()
      await until(async () => (await db.outbox.count()) === 1, 'the value written back')
      const [patch] = await db.outbox.toArray()
      expect([patch!.table, patch!.changes]).toEqual(['field_values', { value: { old: 120000, new: 90000 } }])

      // Someone else set 100,000 since – not the entry's 120,000: asked first, then restored.
      await db.outbox.clear()
      await db.synced('field_values').update('v1', { value: 100000, _local: { serverRev: 2, pending: false } } as never)
      await until(() => restoreButtons().length === 1, 'the line again')
      restoreButtons()[0]!.click()
      await until(
        () => document.body.textContent!.includes('This field was changed after this entry. Restore anyway?'),
        'the question',
      )
      button('Restore')!.click()
      await until(async () => (await db.outbox.count()) === 1, 'restored anyway')
      wrapper.unmount()
    })

    it('shows a revision and compares it with the one before', async () => {
      const answer: HistoryRevision = {
        itemId: ITEM,
        sectionId: 'sec-value',
        section: 'Value',
        fields: [
          {
            id: 'f-business_value_chf',
            key: 'business_value_chf',
            label: 'Estimated business value',
            type: 'number',
            config: {},
            sortOrder: 20,
            archived: false,
            deleted: false,
          },
        ],
        revision: {
          requestId: 'fr-2',
          revision: 2,
          submittedAt: '2026-12-02T16:40:00Z',
          submittedBy: null,
          person: 'Clara Roth',
          requester: 'Anna Muster',
          values: { 'f-business_value_chf': 120000 },
        },
        previous: {
          requestId: 'fr-1',
          revision: 1,
          submittedAt: '2026-11-30T09:12:00Z',
          submittedBy: null,
          person: 'Clara Roth',
          requester: 'Anna Muster',
          values: { 'f-business_value_chf': 90000 },
        },
        refs: {},
      }
      revision.mockResolvedValue(answer)
      const submitted = entry({
        entityId: 'fr-2',
        request: { ...request, id: 'fr-2' },
        changes: [{ field: 'state', label: 'State', type: 'request_state', old: 'open', new: 'submitted' }] as never,
      })
      const wrapper = page([op('o3', [submitted])])
      await until(() => !!button('Compare with 1'), 'the buttons')
      button('Compare with 1')!.click()
      await until(() => !!document.body.querySelector('[data-testid="revision-view"]'), 'the comparison')
      await until(
        () => document.body.querySelector('[data-testid="revision-view"]')!.textContent!.includes('→'),
        'the values',
      )
      const text = document.body.querySelector('[data-testid="revision-view"]')!.textContent!
      expect(text).toContain('Estimated business value')
      expect(text).toMatch(/90.?000 → 120.?000/)
      expect(revision).toHaveBeenCalledWith('fr-2')
      wrapper.unmount()
    })
  })
})
