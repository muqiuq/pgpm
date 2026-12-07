import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useDatabase } from '@/local/db'
import { daysBefore } from '@/local/reports'
import type {
  AppSettingsRow,
  AssignmentRoleRow,
  AssignmentRow,
  ItemRow,
  MilestoneRow,
  PersonRow,
  ReportTypeRow,
  StatusReportRow,
  StatusRow,
} from '@/local/rows'
import { memoryDb, until } from '@/test/memoryDb'
import { mountPage } from '@/test/mountPage'
import { formatDay } from '@/views/items/itemList'
import { dashboardBlocks, orderedBlocks } from './blocks'
import {
  daysBetween,
  dueSoon,
  greeting,
  lastReportExtra,
  myInitiatives,
  myItemGroups,
  myItemsExtras,
  noRole,
  recentReports,
  reportsToReview,
} from './dashboard'
import DashboardView from './DashboardView.vue'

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
const reportType = (id: string, name: string, needsAttention = false) =>
  ({
    ...synced,
    id,
    name,
    description: null,
    icon: needsAttention ? 'pi-clock' : 'pi-chart-line',
    color: needsAttention ? '#d97706' : '#2563eb',
    appliesTo: ['idea', 'lead', 'project'],
    needsAttention,
    bodyTemplate: null,
    sortOrder: needsAttention ? 2 : 1,
    isArchived: false,
  }) as ReportTypeRow
const delay = reportType('t-delay', 'Delay', true)
const progress = reportType('t-progress', 'Progress update')
const report = (id: string, itemId: string, typeId: string, occurredOn: string, extra: Partial<StatusReportRow> = {}) =>
  ({
    ...synced,
    id,
    itemId,
    typeId,
    title: `Report ${id}`,
    summary: 'What happened.',
    body: null,
    occurredOn,
    level: 1,
    statusLine: null,
    createdBy: 'u-ben',
    createdAt: `${occurredOn}T09:00:00Z`,
    ...extra,
  }) as StatusReportRow

describe('the Dashboard (doc 15 §2.4, doc 21 §2)', () => {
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

  it('lists a Submitter’s initiatives first, as the menu does, then what they became (doc 20 §6.3)', () => {
    const items = new Map(
      [item('p6', 'project', 'Invoice robot'), item('in7', 'initiative', 'Invoice recognition')].map((i) => [i.id, i]),
    )
    const roles = new Map([['r-sub', role('r-sub', 'Submitter', 10, 'report')]])
    const groups = myItemGroups(
      [assignment('a1', 'p6', 'Submitter', 'r-sub'), assignment('a2', 'in7', 'Submitter', 'r-sub')],
      items,
      roles,
      new Map(),
    )
    expect(groups.map((g) => [g.role, g.items.map((i) => i.key)])).toEqual([['Submitter', ['IN-7', 'P-0006']]])
    expect(groups[0]!.items.map((i) => i.level)).toEqual(['report access', 'report access'])
  })

  it('says “your initiative” where the submitter owns it – owning gives more than the role (doc 20 §6.5)', () => {
    const items = new Map(
      [
        item('p6', 'project', 'Invoice robot'),
        item('in7', 'initiative', 'Invoice recognition', { ownerUserId: 'u-sam', access: 'manage' }),
        item('i8', 'idea', 'Labelled only', { ownerUserId: 'u-sam', access: 'manage' }),
      ].map((i) => [i.id, i]),
    )
    const roles = new Map([
      ['r-sub', role('r-sub', 'Submitter', 10, 'report')],
      ['r-ct', role('r-ct', 'Contact', 20)],
    ])
    const groups = myItemGroups(
      [
        assignment('a1', 'p6', 'Submitter', 'r-sub'),
        assignment('a2', 'in7', 'Submitter', 'r-sub'),
        assignment('a3', 'i8', 'Contact', 'r-ct'),
      ],
      items,
      roles,
      new Map(),
      {},
      'u-sam',
    )
    expect(groups.map((g) => [g.role, g.items.map((i) => [i.key, i.level])])).toEqual([
      [
        'Submitter',
        [
          ['IN-7', 'your initiative'],
          ['P-0006', 'report access'],
        ],
      ],
      // A role that grants nothing stays a label.
      ['Contact', [['I-8', null]]],
    ])
  })

  it('shows its blocks in their order and widths: requests for me, reports to review, due soon, recent reports, …', () => {
    expect(orderedBlocks().map((b) => [b.key, b.width])).toEqual([
      ['requests-for-me', 'half'],
      ['reports-to-review', 'half'],
      ['my-tasks', 'half'],
      ['due-soon', 'half'],
      ['recent-reports', 'half'],
      ['recent-changes', 'full'],
      ['my-items', 'full'],
      ['requests-i-sent', 'full'],
    ])
    const Stub = defineComponent({ render: () => h('div') })
    expect(
      orderedBlocks([...dashboardBlocks, { key: 'later', order: 35, width: 'half', component: Stub }]).map(
        (b) => b.key,
      ),
    ).toEqual([
      'requests-for-me',
      'reports-to-review',
      'my-tasks',
      'due-soon',
      'recent-reports',
      'recent-changes',
      'my-items',
      'later',
      'requests-i-sent',
    ])
    expect(myItemsExtras).toEqual([lastReportExtra])
  })

  it('lists the reports to review on items I may review, the one waiting longest first (doc 21 §4.6)', () => {
    const items = new Map(
      [
        item('p1', 'project', 'Edited by me', { access: 'edit' }),
        item('p2', 'project', 'Only reported on', { access: 'report' }),
        item('i3', 'idea', 'Managed', { access: 'manage' }),
      ].map((i) => [i.id, i]),
    )
    const types = new Map([delay, progress].map((t) => [t.id, t]))
    const reports = [
      report('r1', 'p1', 't-delay', '2026-11-20', { createdAt: '2026-11-21T08:00:00Z', reviewState: 'pending' }),
      report('r2', 'i3', 't-progress', '2026-11-22', { createdAt: '2026-11-20T08:00:00Z', reviewState: 'pending' }),
      report('r3', 'p2', 't-progress', '2026-11-22', { reviewState: 'pending' }),
      report('r4', 'p1', 't-progress', '2026-11-22', { reviewState: 'reviewed' }),
      report('r5', 'p1', 't-progress', '2026-11-22', { reviewState: 'pending', deleted: true }),
      report('r6', 'p9', 't-progress', '2026-11-22', { reviewState: 'pending' }),
      report('r7', 'p1', 't-progress', '2026-11-22'),
    ]
    const due = reportsToReview(reports, items, types)
    expect(due.map((d) => d.report.id)).toEqual(['r2', 'r1'])
    expect(due[1]).toMatchObject({ item: { id: 'p1' }, type: { name: 'Delay' } })
  })

  it('greets by the hour, with the first name', () => {
    expect(greeting(new Date(2026, 10, 29, 8), 'Anna Muster')).toBe('Good morning, Anna.')
    expect(greeting(new Date(2026, 10, 29, 14), 'Anna')).toBe('Good afternoon, Anna.')
    expect(greeting(new Date(2026, 10, 29, 20), '  ')).toBe('Good evening.')
  })

  it('lists what is due soon on my items: open ones within 14 days or overdue, by due date (doc 21 §2.6)', () => {
    const milestone = (id: string, itemId: string, dueDate: string | null, extra: Partial<MilestoneRow> = {}) =>
      ({ ...synced, id, itemId, kind: 'milestone', title: id, dueDate, status: 'planned', ...extra }) as MilestoneRow
    const items = new Map([item('p1', 'project', 'Website')].map((i) => [i.id, i]))
    const rows = [
      milestone('soon', 'p1', '2026-12-05'),
      milestone('late', 'p1', '2026-11-26', { kind: 'gate' }),
      milestone('far', 'p1', '2026-12-20'),
      milestone('done', 'p1', '2026-11-30', { status: 'done' }),
      milestone('cancelled', 'p1', '2026-11-30', { status: 'cancelled' }),
      milestone('undated', 'p1', null),
      milestone('other', 'p9', '2026-11-30'),
      milestone('today', 'p1', '2026-11-29'),
    ]
    const due = dueSoon(rows, items, '2026-11-29')
    expect(due.map((d) => [d.milestone.id, d.days])).toEqual([
      ['late', -3],
      ['today', 0],
      ['soon', 6],
    ])
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2)
  })

  it('lists my own initiatives, newest first, at most three', () => {
    const own = (id: string, createdAt: string, extra: Partial<ItemRow> = {}) =>
      item(id, 'initiative', id, { ownerUserId: 'u-ana', createdAt, ...extra })
    const rows = [
      own('in1', '2026-11-01'),
      own('in2', '2026-11-03'),
      own('in3', '2026-11-02'),
      own('in4', '2026-11-04'),
      own('in5', '2026-11-05', { deleted: true }),
      own('in6', '2026-11-06', { ownerUserId: 'u-other' }),
      item('p1', 'project', 'Not an initiative', { ownerUserId: 'u-ana' }),
    ]
    expect(myInitiatives(rows, 'u-ana').map((i) => i.id)).toEqual(['in4', 'in2', 'in3'])
    expect(myInitiatives(rows, null)).toEqual([])
  })

  it('takes the recent reports of my items: since the day given, newest first, at most so many', () => {
    const items = new Map([item('p1', 'project', 'Website'), item('i2', 'idea', 'Chat bot')].map((i) => [i.id, i]))
    const types = new Map([delay, progress].map((t) => [t.id, t]))
    const reports = [
      report('r1', 'p1', 't-progress', '2026-11-20'),
      report('r2', 'i2', 't-delay', '2026-11-26'),
      report('r3', 'p1', 't-delay', '2026-11-26', { createdAt: '2026-11-27T08:00:00Z' }),
      report('r4', 'p1', 't-progress', '2026-10-27'),
      report('r5', 'p9', 't-progress', '2026-11-27'),
      report('r6', 'p1', 't-progress', '2026-11-27', { deleted: true }),
      report('r7', 'p1', 't-gone', '2026-11-21'),
    ]
    const recent = recentReports(reports, items, types, '2026-10-28')
    // Newest first, by *occurred on*, then by creation; not too old, not another item's, not deleted.
    expect(recent.map((r) => r.report.id)).toEqual(['r3', 'r2', 'r7', 'r1'])
    expect(recent[0]).toMatchObject({ item: { id: 'p1' }, type: { name: 'Delay', needsAttention: true } })
    expect(recent[2]!.type).toBeNull()
    expect(recentReports(reports, items, types, '2026-10-28', 2).map((r) => r.report.id)).toEqual(['r3', 'r2'])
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
      vi.unstubAllGlobals()
      useDatabase(null)
      await db.delete()
    })

    it('lists the items of my person by role, from the local data, with status, status line and the extras', async () => {
      await db.synced('report_types').bulkPut([delay, progress])
      await db
        .synced('status_reports')
        .bulkPut([report('r1', 'p7', 't-progress', '2026-10-30'), report('r2', 'p7', 't-delay', '2026-11-03')])
      const wrapper = mountPage(DashboardView, {}, { personId: 'me' })
      const block = () => wrapper.find('[data-testid="my-items"]')
      await until(() => block().text().includes('Invoice capture'), 'my item')
      expect(wrapper.find('h1').text()).toBe('Dashboard')
      expect(wrapper.find('[data-testid="greeting"]').text()).toMatch(/^Good (morning|afternoon|evening), Ana\.$/)
      expect(block().find('[data-role="Project owner"] h2').text()).toBe('Project owner')
      const text = block().text()
      expect(text).toContain('P-0007')
      expect(text).toContain('Prototype')
      expect(text).toContain('Pilot in two branches')
      expect(text).toContain('report access')
      expect(text).toContain(`Last report: ${formatDay('2026-11-03')} · Delay`)
      expect(text).not.toContain('Someone else’s')
      expect(block().find('a').attributes('data-to')).toContain('"id":"p7"')
      wrapper.unmount()
    })

    it('says so when nothing is assigned, and drops an item that left the device', async () => {
      const wrapper = mountPage(DashboardView, {}, { personId: 'nobody' })
      await until(() => wrapper.text().includes('Nothing is assigned to you yet.'), 'the empty state')
      wrapper.unmount()
      const mine = mountPage(DashboardView, {}, { personId: 'me' })
      await until(() => mine.text().includes('Invoice capture'), 'my item')
      // Evicted (the assignment removed): the item goes from the device, and from the list.
      await db.synced('items').delete('p7')
      await until(() => mine.text().includes('Nothing is assigned to you yet.'), 'the item gone')
      mine.unmount()
    })

    it('shows the recent reports on my items: type, title to the report, item, date and author, live', async () => {
      await db.synced('report_types').bulkPut([delay, progress])
      await db
        .synced('persons')
        .put({ ...synced, id: 'pe-ben', userId: 'u-ben', displayName: 'Ben Keller' } as PersonRow)
      const [two, five] = [daysBefore(2), daysBefore(5)]
      await db
        .synced('status_reports')
        .bulkPut([
          report('r1', 'p7', 't-delay', two, { title: 'Vendor contract signed late' }),
          report('r2', 'p7', 't-progress', five, { title: 'Pilot started' }),
          report('r3', 'p7', 't-progress', daysBefore(40), { title: 'Too old' }),
          report('r4', 'p8', 't-progress', two, { title: 'Not mine' }),
          report('r5', 'p7', 't-progress', two, { title: 'Deleted', deleted: true }),
        ])
      const wrapper = mountPage(DashboardView, {}, { personId: 'me' })
      const block = () => wrapper.find('[data-testid="recent-reports"]')
      await until(() => block().exists() && block().findAll('li').length === 2, 'the recent reports')
      // Before My items (a half beside the requests, doc 21 §2.3).
      expect(wrapper.findAll('section.panel').map((s) => s.attributes('data-testid'))).toEqual([
        'recent-reports',
        'my-items',
      ])
      const [first, second] = block().findAll('li')
      expect(first!.attributes('data-report')).toBe('r1')
      expect(first!.find('a').text()).toBe('Vendor contract signed late')
      expect(JSON.parse(first!.find('a').attributes('data-to')!)).toEqual({
        name: 'project-report',
        params: { id: 'p7', rid: 'r1' },
      })
      expect(first!.find('.type').text()).toBe('Delay')
      expect(first!.find('.type').classes()).toContain('attention')
      expect(first!.find('[aria-label="Needs attention"]').exists()).toBe(true)
      expect(first!.find('.type-icon').classes()).toContain('pi-clock')
      const text = first!.text()
      expect(text).toContain('P-0007')
      expect(text).toContain('Invoice capture')
      expect(text).toContain(formatDay(two))
      expect(text).toContain('Ben Keller')
      expect(second!.text()).toContain('Pilot started')
      expect(second!.find('.type').classes()).not.toContain('attention')
      expect(second!.find('[aria-label="Needs attention"]').exists()).toBe(false)
      expect(block().text()).not.toContain('Too old')
      expect(block().text()).not.toContain('Not mine')
      expect(block().text()).not.toContain('Deleted')
      // A new report on my item comes at once, newest first.
      await db.synced('status_reports').put(report('r6', 'p7', 't-progress', daysBefore(0), { title: 'Go-live' }))
      await until(() => block().findAll('li').length === 3, 'the new report')
      expect(block().find('li').text()).toContain('Go-live')
      wrapper.unmount()
    })

    it('says so when my items have no recent reports, and shows nothing without items', async () => {
      await db.synced('status_reports').put(report('r1', 'p8', 't-progress', daysBefore(1)))
      const mine = mountPage(DashboardView, {}, { personId: 'me' })
      await until(() => mine.text().includes('No reports on your items in the last 30 days.'), 'the empty line')
      mine.unmount()
      const nobody = mountPage(DashboardView, {}, { personId: 'nobody' })
      await until(() => nobody.text().includes('Nothing is assigned to you yet.'), 'the empty state')
      expect(nobody.find('[data-testid="recent-reports"]').exists()).toBe(false)
      nobody.unmount()
    })

    it('shows the welcome box an admin set, folds it until its text changes (doc 21 §2.4)', async () => {
      localStorage.removeItem('pgpm.dashboard.welcome-folded')
      const settings = {
        ...synced,
        id: 'settings',
        welcomeShown: true,
        welcomeTitle: 'Welcome to the hub',
        welcomeBody: 'Read **the playbook**.',
        initiativeTitle: null,
        initiativeText: null,
        logo: null,
        logoSha256: null,
        logoContentType: null,
        logoWidth: null,
        logoHeight: null,
        logoText: null,
      } as AppSettingsRow
      await db.synced('app_settings').put(settings)
      const wrapper = mountPage(DashboardView, {}, { personId: 'me' })
      const box = () => wrapper.find('[data-testid="welcome-box"]')
      await until(() => box().exists() && box().text().includes('the playbook'), 'the welcome box')
      expect(box().text()).toContain('Welcome to the hub')
      await box().find('[data-testid="welcome-fold"]').trigger('click')
      expect(box().text()).not.toContain('the playbook')
      // A changed text unfolds again; switched off, the box goes.
      await db.synced('app_settings').put({ ...settings, welcomeBody: 'Read the new playbook.' })
      await until(() => box().text().includes('the new playbook'), 'the new text')
      await db.synced('app_settings').put({ ...settings, welcomeShown: false })
      await until(() => !box().exists(), 'the box gone')
      wrapper.unmount()
    })

    it('shows no welcome box and no initiative box without settings, forms or own initiatives', async () => {
      const wrapper = mountPage(DashboardView, {}, { personId: 'me' })
      await until(() => wrapper.text().includes('Invoice capture'), 'my item')
      expect(wrapper.find('[data-testid="welcome-box"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="initiative-box"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="tile-my-items"]').text()).toContain('1')
      wrapper.unmount()
    })

    it('offers a submitter their own initiatives in the initiative box, with the default heading', async () => {
      await db
        .synced('items')
        .put(item('in3', 'initiative', 'Invoice triage', { ownerUserId: 'u-ana', createdAt: '2026-11-20' }))
      const wrapper = mountPage(DashboardView, {}, { personId: 'me' })
      const box = () => wrapper.find('[data-testid="initiative-box"]')
      await until(() => box().exists() && box().text().includes('Invoice triage'), 'the initiative box')
      expect(box().text()).toContain('Have an idea?')
      expect(box().find('[data-testid="my-initiatives"]').text()).toContain('IN-3')
      wrapper.unmount()
    })
  })
})
