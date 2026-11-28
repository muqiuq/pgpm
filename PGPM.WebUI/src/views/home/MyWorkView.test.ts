import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useDatabase } from '@/local/db'
import type { AssignmentRoleRow, AssignmentRow, ItemRow, StatusRow } from '@/local/rows'
import { memoryDb, until } from '@/test/memoryDb'
import { mountPage } from '@/test/mountPage'
import { myWorkBlocks, orderedBlocks } from './blocks'
import { myItemGroups, myItemsExtras, noRole } from './myWork'
import MyWorkView from './MyWorkView.vue'

const synced = {
  seq: 1,
  rev: 1,
  deleted: false,
  deleteBatchId: null,
  createdAt: '',
  createdBy: null,
  updatedAt: '',
  updatedBy: null,
}
const item = (id: string, type: ItemRow['type'], title: string, extra: Partial<ItemRow> = {}) =>
  ({
    ...synced,
    id,
    type,
    number: Number(id.replace(/\D/g, '')) || 1,
    title,
    description: null,
    statusId: null,
    tags: [],
    ownerUserId: 'u-owner',
    statusLine: null,
    access: 'report',
    ...extra,
  }) as ItemRow
const assignment = (id: string, itemId: string | null, role: string | null, roleId: string | null = null) =>
  ({
    ...synced,
    id,
    itemId,
    milestoneId: itemId ? null : 'm-1',
    personId: 'me',
    role,
    roleId,
    sortOrder: 'a0',
  }) as AssignmentRow
const role = (id: string, name: string, sortOrder: number, grants?: AssignmentRoleRow['grants']) =>
  ({ ...synced, id, name, sortOrder, isArchived: false, grants }) as AssignmentRoleRow
const status = {
  ...synced,
  id: 's-1',
  itemType: 'project',
  name: 'Prototype',
  color: '#16a34a',
  icon: null,
  category: 'active',
  sortOrder: 10,
  isDefault: true,
  maxDays: null,
  isArchived: false,
} as StatusRow

describe('My work (doc 15 §2.4)', () => {
  it('groups my items by role – configured ones in their order, free text, then none – projects first', () => {
    const items = new Map(
      [
        item('p2', 'project', 'Website', { statusId: 's-1', statusLine: 'Vendor chosen' }),
        item('p1', 'project', 'Analytics'),
        item('i3', 'idea', 'Chat bot'),
        item('n4', 'note', 'Minutes'),
        item('p5', 'project', 'Gone', { deleted: true }),
      ].map((i) => [i.id, i]),
    )
    const roles = new Map(
      [role('r-po', 'Project owner', 40, 'report'), role('r-sp', 'Sponsor', 10)].map((r) => [r.id, r]),
    )
    const groups = myItemGroups(
      [
        assignment('a1', 'p2', 'Project owner', 'r-po'),
        assignment('a2', 'i3', 'Project owner', 'r-po'),
        assignment('a3', 'p1', 'Sponsor', 'r-sp'),
        assignment('a4', 'n4', null),
        assignment('a5', 'p5', 'Sponsor', 'r-sp'),
        assignment('a6', null, 'Review board'),
        assignment('a7', 'i3', 'Advisor'),
        assignment('a8', 'not-on-device', 'Sponsor', 'r-sp'),
      ],
      items,
      roles,
      new Map([[status.id, status]]),
      { 'last-report': new Map([['p2', '3 Nov 2026']]) },
    )
    expect(groups.map((g) => [g.role, g.items.map((i) => i.key)])).toEqual([
      ['Sponsor', ['P-0001']],
      ['Project owner', ['P-0002', 'I-3']],
      ['Advisor', ['I-3']],
      [noRole, ['N-4']],
    ])
    const website = groups[1]!.items[0]!
    expect(website.status?.name).toBe('Prototype')
    expect(website.level).toBe('report access')
    expect(website.extras).toEqual({ 'last-report': '3 Nov 2026' })
    expect(groups[0]!.items[0]!.level).toBeNull()
  })

  it('shows its blocks in their order: My items now, the later packages’ blocks around it', () => {
    expect(orderedBlocks().map((b) => b.key)).toEqual(['my-items'])
    const Stub = defineComponent({ render: () => h('div') })
    expect(
      orderedBlocks([
        ...myWorkBlocks,
        { key: 'requests-i-sent', order: 40, component: Stub },
        { key: 'requests-for-me', order: 10, component: Stub },
        { key: 'recent-reports', order: 30, component: Stub },
      ]).map((b) => b.key),
    ).toEqual(['requests-for-me', 'my-items', 'recent-reports', 'requests-i-sent'])
  })

  describe('the page', () => {
    let db: ReturnType<typeof memoryDb>

    beforeEach(async () => {
      db = memoryDb()
      useDatabase(db)
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }))
      await db.synced('statuses').put(status)
      await db.synced('assignment_roles').put(role('r-po', 'Project owner', 40, 'report'))
      await db
        .synced('items')
        .bulkPut([
          item('p7', 'project', 'Invoice capture', { statusId: 's-1', statusLine: 'Pilot in two branches' }),
          item('p8', 'project', 'Someone else’s'),
        ])
      await db
        .synced('assignments')
        .bulkPut([
          assignment('a1', 'p7', 'Project owner', 'r-po'),
          { ...assignment('a2', 'p8', 'Sponsor'), personId: 'other' },
        ])
    })
    afterEach(async () => {
      document.body.innerHTML = ''
      myItemsExtras.splice(0)
      vi.unstubAllGlobals()
      useDatabase(null)
      await db.delete()
    })

    it('lists the items of my person by role, from the local data, with status, status line and the extras', async () => {
      myItemsExtras.push({
        key: 'last-report',
        label: 'Last report',
        read: async () => new Map([['p7', '3 Nov 2026']]),
      })
      const wrapper = mountPage(MyWorkView, {}, { personId: 'me' })
      const block = () => wrapper.find('[data-testid="my-items"]')
      await until(() => block().text().includes('Invoice capture'), 'my item')
      expect(wrapper.find('h1').text()).toBe('My work')
      expect(block().find('[data-role="Project owner"] h2').text()).toBe('Project owner')
      const text = block().text()
      expect(text).toContain('P-0007')
      expect(text).toContain('Prototype')
      expect(text).toContain('Pilot in two branches')
      expect(text).toContain('report access')
      expect(text).toContain('Last report: 3 Nov 2026')
      expect(text).not.toContain('Someone else’s')
      expect(block().find('a').attributes('data-to')).toContain('"id":"p7"')
      wrapper.unmount()
    })

    it('says so when nothing is assigned, and drops an item that left the device', async () => {
      const wrapper = mountPage(MyWorkView, {}, { personId: 'nobody' })
      await until(() => wrapper.text().includes('Nothing is assigned to you yet.'), 'the empty state')
      wrapper.unmount()
      const mine = mountPage(MyWorkView, {}, { personId: 'me' })
      await until(() => mine.text().includes('Invoice capture'), 'my item')
      // Evicted (the assignment removed): the item goes from the device, and from the list.
      await db.synced('items').delete('p7')
      await until(() => mine.text().includes('Nothing is assigned to you yet.'), 'the item gone')
      mine.unmount()
    })
  })
})
