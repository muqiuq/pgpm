import { computed, ref } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { recentChangesApi, recentChangesMax, type RecentChange } from '@/api/recentChanges'
import { itemTypes } from '@/domain/itemTypes'
import { itemKey, type ItemType } from '@/local/rows'
import { useOnline } from '@/local/lookups'
import { useSession } from '@/stores/session'

/**
 * Recent changes on the Dashboard (doc 31 §3.1), what the block and its tile share: the server's lines (one query, the
 * most there are, so expanding needs no second request and the tile counts from the same answer), the sentence of a line,
 * and the device's "seen" position and expanded state. Pure where it can be; the block is RecentChangesBlock.vue.
 */

/** The lines before *Show more*. */
export const recentChangesFolded = 5

/**
 * The block reads again after a pull at most this often: once a minute – an overview, not a live feed; every open
 * Dashboard asked every 10 s while others wrote, the server's heaviest read (docs/35 §7.1).
 */
export const recentChangesThrottle = 60_000

/** The newest change the user saw on this device (its time), and whether the block is expanded. */
export const seenKey = 'pgpm.dashboard.recent-seen'
export const expandedKey = 'pgpm.dashboard.recent-expanded'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Private mode or full: the dots and the fold reset next time, nothing else.
  }
}

/** The seen position, shared by the block and the tile; null before the first visit. */
export const seenAt = ref<string | null>(read(seenKey))

/** Moves the seen position on to `at` (never back). */
export function markSeen(at: string | null | undefined) {
  if (!at || (seenAt.value && Date.parse(seenAt.value) >= Date.parse(at))) return
  seenAt.value = at
  write(seenKey, at)
}

export const expanded = ref(read(expandedKey) === 'true')

export function setExpanded(value: boolean) {
  expanded.value = value
  write(expandedKey, value ? 'true' : null)
}

/** Lines newer than the seen position; none before the first visit (everything would be new). */
export function isNew(change: Pick<RecentChange, 'at'>, seen: string | null): boolean {
  return !!seen && Date.parse(change.at) > Date.parse(seen)
}

export function newCount(changes: readonly Pick<RecentChange, 'at'>[], seen: string | null): number {
  return changes.filter((c) => isNew(c, seen)).length
}

/** *created*, *reported on*, *commented on* (doc 32 §4.1), *updated*. */
export function verbOf(kind: string): string {
  return kind === 'created'
    ? 'created'
    : kind === 'reported'
      ? 'reported on'
      : kind === 'commented'
        ? 'commented on'
        : 'updated'
}

/** The first person, and the rest as the line says them: *and Ben Keller*, *and 2 others* (with their names, as far as known). */
export function whoOf(change: Pick<RecentChange, 'users' | 'userCount'>): {
  first: string
  rest: string | null
  others: string[]
} {
  const names = change.users.map((u) => u.name)
  const first = names[0] ?? 'A former user'
  const others = names.slice(1)
  if (change.userCount <= 1) return { first, rest: null, others: [] }
  if (change.userCount === 2) return { first, rest: others[0] ?? 'a former user', others: [] }
  const unnamed = change.userCount - 1 - others.length
  return {
    first,
    rest: `${change.userCount - 1} others`,
    others: unnamed > 0 ? [...others, `${unnamed} more`] : others,
  }
}

/** *project P-0042*, *map* – the type word and the key before the title. */
export function objectOf(change: Pick<RecentChange, 'object'>): { type: string; key: string | null } {
  const o = change.object
  if (o.kind !== 'item' || !o.type || !(o.type in itemTypes)) return { type: 'map', key: null }
  const type = o.type as ItemType
  return { type: itemTypes[type].label, key: o.number == null ? null : itemKey({ type, number: o.number }) }
}

/** The whole sentence, for screen readers' and tests' sake: *Ben Keller and 2 others updated project P-0042 Invoice capture*. */
export function sentence(change: RecentChange): string {
  const who = whoOf(change)
  const what = objectOf(change)
  return [who.first, who.rest ? `and ${who.rest}` : null, verbOf(change.kind), what.type, what.key, change.object.title]
    .filter((p) => p)
    .join(' ')
}

/** How long to wait before reading again after a pull: 0 when the last answer is older than the throttle. */
export function refetchDelay(lastAt: number, now: number, throttle = recentChangesThrottle): number {
  return Math.max(0, lastAt + throttle - now)
}

/** Whether the user may see the block. */
export function useRecentChangesAllowed() {
  const session = useSession()
  return () => session.allows(['RecentChanges', 'View'])
}

/** The lines (at most {@link recentChangesMax}), online, with the right; the block and the tile share the query. */
export function useRecentChanges() {
  const online = useOnline()
  const allowed = useRecentChangesAllowed()
  return useQuery({
    queryKey: ['recent-changes'],
    queryFn: () => recentChangesApi.list(recentChangesMax),
    enabled: computed(() => online.value && allowed()),
  })
}
