import { normalise } from '@/composables/useLocalTable'
import type { GroupRow } from '@/local/rows'

/**
 * What the group picker offers (docs/12 §3.1): the groups whose name or description holds every word of the search
 * (lower case, accents ignored), ranked – the user's own groups first, then the ones they shared with recently (most
 * recent first), then the rest by name. Without a search text the first two blocks lead and the rest fills up to
 * {@link EMPTY_LIMIT}, so a small installation sees all its groups at once.
 */

/** Why a group is offered early: one of the user's own, or one they shared with recently. */
export type GroupReason = 'mine' | 'recent' | null

export interface GroupMatch {
  group: GroupRow
  reason: GroupReason
}

export interface GroupSearchOptions {
  /** The user's groups (the session's). */
  mine: readonly string[]
  /** The groups the user shared with recently, the most recent first (`share:recent`). */
  recent?: readonly string[]
  /** Not offered: in the list already. */
  exclude?: readonly string[]
  /** At most this many (a search text); without one {@link EMPTY_LIMIT}. */
  limit?: number
}

export interface GroupSearchResult {
  matches: GroupMatch[]
  /** How many groups match, offered or not. */
  total: number
}

/** The most a search offers. */
export const SEARCH_LIMIT = 50

/** The most offered without a search text, after the own and recent groups. */
export const EMPTY_LIMIT = 20

const byName = (a: GroupRow, b: GroupRow) => a.name.localeCompare(b.name)

export function searchGroups(
  groups: readonly GroupRow[],
  query: string,
  options: GroupSearchOptions,
): GroupSearchResult {
  const words = normalise(query.trim()).split(/\s+/).filter(Boolean)
  const excluded = new Set(options.exclude ?? [])
  const mine = new Set(options.mine)
  const recentRank = new Map((options.recent ?? []).map((id, i) => [id, i]))
  const found = groups.filter(
    (g) =>
      !g.deleted &&
      !excluded.has(g.id) &&
      (!words.length || words.every((w) => normalise(`${g.name} ${g.description ?? ''}`).includes(w))),
  )
  const own = found.filter((g) => mine.has(g.id)).sort(byName)
  const recent = found
    .filter((g) => !mine.has(g.id) && recentRank.has(g.id))
    .sort((a, b) => recentRank.get(a.id)! - recentRank.get(b.id)!)
  const rest = found.filter((g) => !mine.has(g.id) && !recentRank.has(g.id)).sort(byName)
  const ranked: GroupMatch[] = [
    ...own.map((group) => ({ group, reason: 'mine' as const })),
    ...recent.map((group) => ({ group, reason: 'recent' as const })),
    ...rest.map((group) => ({ group, reason: null })),
  ]
  const limit = words.length ? (options.limit ?? SEARCH_LIMIT) : Math.max(own.length + recent.length, EMPTY_LIMIT)
  return { matches: ranked.slice(0, limit), total: ranked.length }
}
