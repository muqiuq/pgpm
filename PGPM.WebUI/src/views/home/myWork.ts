import { computed, type ComputedRef } from 'vue'
import { localDb, type PgpmDb } from '@/local/db'
import { assignmentGrants, grantsLabel } from '@/local/roles'
import { itemKey, type AssignmentRoleRow, type AssignmentRow, type ItemRow, type StatusRow } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { openForMeCount } from './requests'

/**
 * *My work* (doc 15 §2.4), the plug-in points: the page shows the blocks of `blocks.ts` in their `order`, the sidebar
 * entry the sum of {@link myWorkBadgeSources}, and *My items* a column per {@link myItemsExtras} entry. Everything reads
 * the local data, so it works offline. The later packages add themselves here and nowhere else:
 *
 * - **P8 (doc 17)**: blocks `requests-for-me` (order 10) and `requests-i-sent` (order 40) in `blocks.ts`, and a badge
 *   source `{ key: 'requests-for-me', count: (db, me) => <open requests for me.personId> }` in
 *   {@link myWorkBadgeSources}.
 * - **P7 (doc 16)**: the block `recent-reports` (order 30) in `blocks.ts`, and an extra
 *   `{ key: 'last-report', label: 'Last report', read: (db, itemIds) => <itemId → formatted date> }` in
 *   {@link myItemsExtras}.
 *
 * A block is a component without props: a `<section class="panel">` of its own with its title, which reads what it
 * shows itself (`useSession()` for the user and person, `localDb()`), and shows nothing at all when it has nothing.
 */

/** The user a badge source counts for. */
export interface MyWorkUser {
  userId: string | null
  personId: string | null
}

/** Something that waits for the user, counted on the sidebar's *My work* (P8: the open requests for me). */
export interface MyWorkBadgeSource {
  key: string
  count: (db: PgpmDb, me: MyWorkUser) => Promise<number>
}

/** The badge's sources: P8's open requests for me (doc 17 §5). */
export const myWorkBadgeSources: MyWorkBadgeSource[] = [
  { key: 'requests-for-me', count: (db, me) => openForMeCount(db, me.personId) },
]

/** A column of *My items* (P7: the date of the last report): a text per item, from the local data; missing → empty. */
export interface MyItemsExtra {
  key: string
  label: string
  read: (db: PgpmDb, itemIds: readonly string[]) => Promise<ReadonlyMap<string, string>>
}

/** *My items*' extra columns; none yet. */
export const myItemsExtras: MyItemsExtra[] = []

/** The badge on the sidebar's *My work*: the sources' sum, live; 0 (no badge) without sources. */
export function useMyWorkBadge(): ComputedRef<number> {
  const session = useSession()
  const live = useLive(
    async () => {
      if (!myWorkBadgeSources.length) return 0
      const me = { userId: session.user?.id ?? null, personId: session.personId }
      const counts = await Promise.all(myWorkBadgeSources.map((s) => s.count(localDb(), me)))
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
  /** The access the role gives (*report access*), or null. */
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
 * *My items* from the local rows (pure): the items my person is assigned to (item assignments, live items on the
 * device), grouped by role – configured roles in their order, then free-text ones by name, then those without a role –
 * each group's items by type (as the menu lists them: projects first) and title.
 */
export function myItemGroups(
  assignments: readonly AssignmentRow[],
  items: ReadonlyMap<string, ItemRow>,
  roles: ReadonlyMap<string, AssignmentRoleRow>,
  statuses: ReadonlyMap<string, StatusRow>,
  extras: Readonly<Record<string, ReadonlyMap<string, string>>> = {},
): MyItemGroup[] {
  const typeOrder = ['project', 'lead', 'idea', 'note']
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
      level: grantsLabel(assignmentGrants(a, roles)),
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
