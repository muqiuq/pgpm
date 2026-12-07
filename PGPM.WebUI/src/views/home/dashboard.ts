import { computed, type ComputedRef } from 'vue'
import { allItemTypes } from '@/domain/itemTypeFacts'
import { localDb, type PgpmDb } from '@/local/db'
import { lastReports, mayReview, reportTypes, reviewStateOf, sortReports } from '@/local/reports'
import { assignmentGrants, grantsLabel } from '@/local/roles'
import {
  itemKey,
  type AssignmentRoleRow,
  type AssignmentRow,
  type ItemRow,
  type MilestoneRow,
  type ReportTypeRow,
  type StatusReportRow,
  type StatusRow,
  type Stored,
} from '@/local/rows'
import { itemTypes } from '@/domain/itemTypes'
import { today } from '@/local/items'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { formatDay } from '@/views/items/itemList'
import { openForMeCount } from './requests'

/**
 * The *Dashboard* (doc 21 §2, formerly the *Dashboard*, doc 15 §2.4), the plug-in points: the page shows the blocks of
 * `blocks.ts` in their `order` and width, the tiles of {@link dashboardTiles} above them, the sidebar entry the sum of
 * {@link dashboardBadgeSources}, and *My items* a column per {@link myItemsExtras} entry. Everything reads the local
 * data, so it works offline. The later packages add themselves here and nowhere else:
 *
 * - **P8 (doc 17)**: blocks `requests-for-me` (order 10) and `requests-i-sent` (order 40) in `blocks.ts`, and a badge
 *   source `{ key: 'requests-for-me', count: (db, me) => <open requests for me.personId> }` in
 *   {@link dashboardBadgeSources}.
 * - **P7 (doc 16 §2.6)**, built: the block `recent-reports` (order 30, RecentReportsBlock.vue) in `blocks.ts`, and the
 *   extra {@link lastReportExtra} in {@link myItemsExtras}.
 *
 * - **Doc 31**: the block `recent-changes` (order 25, RecentChangesBlock.vue) – the one block that reads the server
 *   (`recentChanges.ts`), online, with *Recent changes: View* –, and its tile *New changes* in DashboardTiles.vue.
 *
 * A block is a component without props: a `<section class="panel">` of its own with its title, which reads what it
 * shows itself (`useSession()` for the user and person, `localDb()`), and shows nothing at all when it has nothing.
 */

/** The user a badge source counts for. */
export interface DashboardUser {
  userId: string | null
  personId: string | null
}

/** Something that waits for the user, counted on the sidebar's *Dashboard* (P8: the open requests for me). */
export interface DashboardBadgeSource {
  key: string
  count: (db: PgpmDb, me: DashboardUser) => Promise<number>
}

/** The badge's sources: P8's open requests for me (doc 17 §5), the reports to review (doc 21 §4.6). */
export const dashboardBadgeSources: DashboardBadgeSource[] = [
  { key: 'requests-for-me', count: (db, me) => openForMeCount(db, me.personId) },
  { key: 'reports-to-review', count: async (db) => (await readReportsToReview(db)).length },
]

/** A column of *My items* (P7: the date of the last report): a text per item, from the local data; missing → empty. */
export interface MyItemsExtra {
  key: string
  label: string
  read: (db: PgpmDb, itemIds: readonly string[]) => Promise<ReadonlyMap<string, string>>
}

/** P7's *Last report* (doc 16 §2.6): the date and type of each item's newest status report – `12 Nov 2026 · Delay`. */
export const lastReportExtra: MyItemsExtra = {
  key: 'last-report',
  label: 'Last report',
  read: async (db, itemIds) => {
    const last = await lastReports(db, itemIds)
    const types = new Map((await reportTypes(db)).map((t) => [t.id, t]))
    return new Map(
      [...last].map(([itemId, r]) => [itemId, `${formatDay(r.occurredOn)} · ${types.get(r.typeId)?.name ?? 'Report'}`]),
    )
  },
}

/** *My items*' extra columns: P7's last report. */
export const myItemsExtras: MyItemsExtra[] = [lastReportExtra]

/** The badge on the sidebar's *Dashboard*: the sources' sum, live; 0 (no badge) without sources. */
export function useDashboardBadge(): ComputedRef<number> {
  const session = useSession()
  const live = useLive(
    async () => {
      if (!dashboardBadgeSources.length) return 0
      const me = { userId: session.user?.id ?? null, personId: session.personId }
      const counts = await Promise.all(dashboardBadgeSources.map((s) => s.count(localDb(), me)))
      return counts.reduce((a, b) => a + b, 0)
    },
    0,
    () => `${session.user?.id ?? ''}:${session.personId ?? ''}`,
  )
  return computed(() => live.value.value)
}

/** One item of *My items*. */
export interface MyItem {
  item: ItemRow
  key: string
  status: StatusRow | null
  /**
   * The access the role gives (*report access*) – *your initiative* on the user's own item, whose owner has more than
   * any role gives (a submitter's initiative, doc 20 §6.5) –, or null.
   */
  level: string | null
  /** The extras' texts by their key. */
  extras: Record<string, string>
}

/** The items of one role: a configured role's name, free text, or none. */
export interface MyItemGroup {
  role: string
  items: MyItem[]
}

/** The group of assignments without a role. */
export const noRole = 'No role'

/**
 * My items on this device: my person's live item assignments and the live items they name – what *My items* lists and
 * *Recent reports* reads the reports of.
 */
export async function readMyItems(
  db: PgpmDb,
  personId: string,
): Promise<{ assignments: Stored<AssignmentRow>[]; items: Stored<ItemRow>[] }> {
  const assignments = (
    (await db.synced('assignments').where('personId').equals(personId).toArray()) as unknown as Stored<AssignmentRow>[]
  ).filter((a) => !a.deleted && !!a.itemId)
  const ids = [...new Set(assignments.map((a) => a.itemId!))]
  const items = ((await db.synced('items').bulkGet(ids)) as (Stored<ItemRow> | undefined)[]).filter(
    (i): i is Stored<ItemRow> => !!i && !i.deleted,
  )
  return { assignments, items }
}

/**
 * *My items* from the local rows (pure): the items my person is assigned to (item assignments, live items on the
 * device), grouped by role – configured roles in their order, then free-text ones by name, then those without a role –
 * each group's items by type (as the menu lists them: initiatives, then projects) and title. `userId`: the user's, whose
 * own items say so instead of a role's access.
 */
export function myItemGroups(
  assignments: readonly AssignmentRow[],
  items: ReadonlyMap<string, ItemRow>,
  roles: ReadonlyMap<string, AssignmentRoleRow>,
  statuses: ReadonlyMap<string, StatusRow>,
  extras: Readonly<Record<string, ReadonlyMap<string, string>>> = {},
  userId: string | null = null,
): MyItemGroup[] {
  const typeOrder: string[] = [...allItemTypes].reverse()
  const groups = new Map<string, { order: number; items: MyItem[] }>()
  for (const a of assignments) {
    const item = a.itemId ? items.get(a.itemId) : undefined
    if (a.deleted || !item || item.deleted) continue
    const configured = a.roleId ? roles.get(a.roleId) : undefined
    const role = a.role?.trim() || configured?.name || noRole
    const order = role === noRole ? Infinity : (configured?.sortOrder ?? Number.MAX_SAFE_INTEGER)
    const group = groups.get(role) ?? { order, items: [] }
    group.order = Math.min(group.order, order)
    group.items.push({
      item,
      key: itemKey(item),
      status: item.statusId ? (statuses.get(item.statusId) ?? null) : null,
      level:
        !!userId && item.ownerUserId === userId && assignmentGrants(a, roles) !== 'none'
          ? `your ${itemTypes[item.type].label}`
          : grantsLabel(assignmentGrants(a, roles)),
      extras: Object.fromEntries(
        Object.entries(extras).flatMap(([key, values]) => (values.has(item.id) ? [[key, values.get(item.id)!]] : [])),
      ),
    })
    groups.set(role, group)
  }
  return [...groups.entries()]
    .sort(([a, x], [b, y]) => x.order - y.order || a.localeCompare(b))
    .map(([role, g]) => ({
      role,
      items: g.items.sort(
        (a, b) =>
          typeOrder.indexOf(a.item.type) - typeOrder.indexOf(b.item.type) || a.item.title.localeCompare(b.item.title),
      ),
    }))
}

// --- recent reports (P7, doc 16 §2.6) ------------------------------------------------------------------------------

/** *Recent reports* shows the reports of the last this many days (by *occurred on*)… */
export const recentReportDays = 30
/** …at most this many: the newest. The list of every report is *Work → Reports*. */
export const recentReportMax = 10

/** A line of *Recent reports*: the report, its item and its type (null: not on the device). */
export interface RecentReport {
  report: StatusReportRow
  item: ItemRow
  type: ReportTypeRow | null
}

/**
 * *Recent reports* from the local rows (pure): the live reports on the items given that occurred on `since`
 * (`yyyy-mm-dd`) or later, newest first (by *occurred on*, then by creation), at most `max`.
 */
export function recentReports(
  reports: readonly StatusReportRow[],
  items: ReadonlyMap<string, ItemRow>,
  types: ReadonlyMap<string, ReportTypeRow>,
  since: string,
  max = recentReportMax,
): RecentReport[] {
  return sortReports(reports)
    .filter((r) => r.occurredOn >= since && items.has(r.itemId))
    .slice(0, max)
    .map((report) => ({ report, item: items.get(report.itemId)!, type: types.get(report.typeId) ?? null }))
}

/** The recent reports on my items since `since`; null when nothing is mine (the block shows nothing then). */
export async function readRecentReports(db: PgpmDb, personId: string, since: string): Promise<RecentReport[] | null> {
  const { items } = await readMyItems(db, personId)
  if (!items.length) return null
  const reports = (await db
    .synced('status_reports')
    .where('itemId')
    .anyOf(items.map((i) => i.id))
    .toArray()) as unknown as StatusReportRow[]
  const types = new Map((await reportTypes(db)).map((t) => [t.id, t]))
  return recentReports(reports, new Map(items.map((i) => [i.id, i])), types, since)
}

// --- the Dashboard's top (doc 21 §2.3–§2.6) -------------------------------------------------------------------------

/** *Good morning*, *Good afternoon*, *Good evening* by the hour, with the first name when there is one. */
export function greeting(now: Date, displayName: string | null | undefined): string {
  const hour = now.getHours()
  const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const first = displayName?.trim().split(/\s+/)[0]
  return first ? `${part}, ${first}.` : `${part}.`
}

/** A tile above the blocks (doc 21 §2.6): a count that leads to its block (`block`: the block's `data-testid`). */
export interface DashboardTile {
  key: string
  label: string
  icon: string
  block: string
  count: (db: PgpmDb, me: DashboardUser) => Promise<number>
  /** How many of them are overdue: the tile says so, in red. */
  alert?: (db: PgpmDb, me: DashboardUser) => Promise<number>
}

/** The days *Due soon* looks ahead. */
export const dueSoonDays = 14

/** A line of *Due soon*: an open milestone or gate of one of my items, due within {@link dueSoonDays} days or overdue. */
export interface DueMilestone {
  milestone: MilestoneRow
  item: ItemRow
  /** Days until due: negative when overdue, 0 today. */
  days: number
}

/** Whole days from `today` to `day` (both `yyyy-mm-dd`). */
export function daysBetween(today: string, day: string): number {
  const [a, b] = [today, day].map((d) => {
    const [y, m, dd] = d.split('-').map(Number)
    return Date.UTC(y!, (m ?? 1) - 1, dd ?? 1)
  })
  return Math.round((b! - a!) / 86_400_000)
}

/**
 * *Due soon* from the local rows (pure): the milestones and gates of the items given that are not done or cancelled and
 * have a due date at most {@link dueSoonDays} days ahead (overdue ones included), by due date, then title.
 */
export function dueSoon(
  milestones: readonly MilestoneRow[],
  items: ReadonlyMap<string, ItemRow>,
  today: string,
  days = dueSoonDays,
): DueMilestone[] {
  return milestones
    .filter((m) => !m.deleted && m.dueDate && m.status !== 'done' && m.status !== 'cancelled' && items.has(m.itemId))
    .map((m) => ({ milestone: m, item: items.get(m.itemId)!, days: daysBetween(today, m.dueDate!) }))
    .filter((d) => d.days <= days)
    .sort((a, b) => a.days - b.days || a.milestone.title.localeCompare(b.milestone.title))
}

/** The milestones due soon on my items; [] when nothing is mine. */
export async function readDueSoon(db: PgpmDb, personId: string, today: string): Promise<DueMilestone[]> {
  const { items } = await readMyItems(db, personId)
  if (!items.length) return []
  const milestones = (await db
    .synced('milestones')
    .where('itemId')
    .anyOf(items.map((i) => i.id))
    .toArray()) as unknown as MilestoneRow[]
  return dueSoon(milestones, new Map(items.map((i) => [i.id, i])), today)
}

/** *Your initiatives* (doc 21 §2.5): the user's own live initiatives, newest first, at most `max`. */
export function myInitiatives(items: readonly ItemRow[], userId: string | null, max = 3): ItemRow[] {
  if (!userId) return []
  return items
    .filter((i) => i.type === 'initiative' && !i.deleted && i.ownerUserId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, max)
}

/** The tiles: *Requests for me*, *Reports to review* (doc 21 §4.6), *Milestones due in 14 days*, *My items*. */
export const dashboardTiles: DashboardTile[] = [
  {
    key: 'requests-for-me',
    label: 'Requests for me',
    icon: 'pi pi-inbox',
    block: 'requests-mine',
    count: (db, me) => openForMeCount(db, me.personId),
  },
  {
    key: 'reports-to-review',
    label: 'Reports to review',
    icon: 'pi pi-eye',
    block: 'reports-to-review',
    count: async (db) => (await readReportsToReview(db)).length,
  },
  {
    key: 'due-soon',
    label: `Milestones due in ${dueSoonDays} days`,
    icon: 'pi pi-calendar-clock',
    block: 'due-soon',
    count: async (db, me) => (me.personId ? (await readDueSoon(db, me.personId, today())).length : 0),
    alert: async (db, me) =>
      me.personId ? (await readDueSoon(db, me.personId, today())).filter((d) => d.days < 0).length : 0,
  },
  {
    key: 'my-items',
    label: 'My items',
    icon: 'pi pi-briefcase',
    block: 'my-items',
    count: async (db, me) => (me.personId ? (await readMyItems(db, me.personId)).items.length : 0),
  },
]

// --- reports to review (doc 21 §4.6) --------------------------------------------------------------------------------

/** A line of *Reports to review*: the report, its item and its type (null: not on the device). */
export interface ReportToReview {
  report: StatusReportRow
  item: ItemRow
  type: ReportTypeRow | null
}

/**
 * *Reports to review* from the local rows (pure): the live reports to review on items the user may review (edit access, not
 * deleted), oldest first – the one waiting longest on top.
 */
export function reportsToReview(
  reports: readonly StatusReportRow[],
  items: ReadonlyMap<string, ItemRow>,
  types: ReadonlyMap<string, ReportTypeRow>,
): ReportToReview[] {
  return reports
    .filter((r) => !r.deleted && reviewStateOf(r) === 'pending' && mayReview(items.get(r.itemId)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map((report) => ({ report, item: items.get(report.itemId)!, type: types.get(report.typeId) ?? null }))
}

/** The reports to review on this device (by the index `reviewState`). */
export async function readReportsToReview(db: PgpmDb): Promise<ReportToReview[]> {
  const pending = (await db
    .synced('status_reports')
    .where('reviewState')
    .equals('pending')
    .toArray()) as unknown as StatusReportRow[]
  if (!pending.length) return []
  const itemIds = [...new Set(pending.map((r) => r.itemId))]
  const items = ((await db.synced('items').bulkGet(itemIds)) as (ItemRow | undefined)[]).filter(
    (i): i is ItemRow => !!i && !i.deleted,
  )
  const types = new Map((await reportTypes(db)).map((t) => [t.id, t]))
  return reportsToReview(pending, new Map(items.map((i) => [i.id, i])), types)
}
