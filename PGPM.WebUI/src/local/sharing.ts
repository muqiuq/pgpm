import { computed } from 'vue'
import type { Area } from '@/api/rights'
import type { ShareSpec } from '@/api/sync'
import { useSession } from '@/stores/session'
import { localDb } from './db'
import { useGroups } from './lookups'
import { repo } from './repo'
import { accessRank, type Access, type GroupRow, type UserSettingRow } from './rows'
import { useLive } from './useLive'

/**
 * Who a new item is shared with (docs/12 §3.3) and the groups shared with recently (§3.1), kept per user in
 * `user_settings` (data model §13) – on the device, offline too:
 * - `share:default` `{shares: [{groupId, access}]}`: *Account → Default sharing*; no groups: none of one's own.
 * - `share:recent` `{groupIds}`: the last {@link RECENT_GROUPS_MAX} groups picked to share with (added to a create
 *   dialog's preselection or in the Share dialog), the most recent first; the group picker offers them after one's own.
 */
export const DEFAULT_SHARING_KEY = 'share:default'
export const RECENT_GROUPS_KEY = 'share:recent'
export const RECENT_GROUPS_MAX = 10

/** The groups whose Default Share reaches every object of the type, with the level an explicit share may raise. */
export function inheritedShares(
  groups: readonly GroupRow[],
  area: Area | undefined,
  shares: readonly ShareSpec[] = [],
): { groupId: string; name: string; level: Access; effective: Access }[] {
  if (!area) return []
  const rank: Access[] = ['read', 'report', 'edit', 'manage']
  return groups.flatMap((g) => {
    const level = g.defaultShares?.[area]
    if (!level || g.deleted) return []
    const explicit = shares.find((s) => s.groupId === g.id)?.access
    const effective = explicit && rank.indexOf(explicit) > rank.indexOf(level) ? explicit : level
    return [{ groupId: g.id, name: g.name, level, effective }]
  })
}

/** Group names for the Share button, including per-type defaults. */
export function sharedGroupLabel(groups: readonly GroupRow[], shares: readonly ShareSpec[], area: Area) {
  const ids = new Set([
    ...shares.map((s) => s.groupId),
    ...groups.filter((g) => !g.deleted && g.defaultShares?.[area]).map((g) => g.id),
  ])
  if (!ids.size) return 'No group shares'
  if (ids.size > 2) return `${ids.size} groups`
  return [...ids].map((id) => groups.find((g) => g.id === id)?.name ?? 'Unknown group').join(', ')
}

/**
 * Where the user's access to an item comes from when the device can't show it (doc 26 §1, docs/28 M11): the server computes
 * `access` per row from every source (`AccessService.EffectiveAsync`), the device knows only ownership, the admin flag,
 * the user's groups' shares and Default Shares, their roles and their type rights. Null when those explain the access;
 * `manageAll` for Manage on every object of the type; `direct` for the rest – a direct share to the user, which isn't
 * synced.
 */
export function unexplainedAccess(input: {
  access: Access | null | undefined
  area: Area | undefined
  owner: boolean
  admin: boolean
  manageAll: boolean
  groupIds: readonly string[]
  groups: readonly GroupRow[]
  shares: readonly ShareSpec[]
  /** The highest level the user's own roles on the item give. */
  roleLevel?: Access | null
}): 'manageAll' | 'direct' | null {
  const { access, area } = input
  if (!access || input.owner || input.admin) return null
  const mine = new Set(input.groupIds)
  const levels: Access[] = [
    ...input.shares.filter((s) => mine.has(s.groupId)).map((s) => s.access),
    ...(area
      ? input.groups.filter((g) => mine.has(g.id) && !g.deleted).flatMap((g) => g.defaultShares?.[area] ?? [])
      : []),
    ...(input.roleLevel ? [input.roleLevel] : []),
  ]
  if (levels.some((l) => accessRank[l] >= accessRank[access])) return null
  return input.manageAll && access === 'manage' ? 'manageAll' : 'direct'
}

/** Where a create dialog's preselection comes from. */
export type ShareSource = 'template' | 'personal' | 'preselected' | 'private'

const accesses: readonly Access[] = ['read', 'report', 'edit', 'manage']

/** A setting's shares, the malformed entries left out. */
export function sharesOf(value: unknown): ShareSpec[] {
  const list = (value as { shares?: unknown } | null)?.shares
  if (!Array.isArray(list)) return []
  return list
    .filter(
      (s): s is ShareSpec =>
        !!s && typeof s.groupId === 'string' && accesses.includes((s as { access: Access }).access),
    )
    .map((s) => ({ groupId: s.groupId, access: s.access }))
}

/** A setting's group ids. */
export function groupIdsOf(value: unknown): string[] {
  const list = (value as { groupIds?: unknown } | null)?.groupIds
  return Array.isArray(list) ? list.filter((g): g is string => typeof g === 'string') : []
}

/**
 * The preselection of a create dialog (docs/12 §3.3): a template's default shares; else the personal default; else the
 * creator's groups an admin marked *Preselect for new items*, at *edit*; else nothing (private). Only groups the device
 * knows count, so a deleted group is never preselected.
 */
export function preselectedShares(input: {
  template?: readonly ShareSpec[]
  personal: readonly ShareSpec[]
  groups: readonly GroupRow[]
  myGroupIds: readonly string[]
}): { shares: ShareSpec[]; source: ShareSource } {
  if (input.template?.length) return { shares: input.template.map((s) => ({ ...s })), source: 'template' }
  const known = new Set(input.groups.filter((g) => !g.deleted).map((g) => g.id))
  const personal = input.personal.filter((s) => known.has(s.groupId)).map((s) => ({ ...s }))
  if (personal.length) return { shares: personal, source: 'personal' }
  const mine = new Set(input.myGroupIds)
  const flagged = input.groups
    .filter((g) => !g.deleted && g.preselectForNewItems && mine.has(g.id))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((g): ShareSpec => ({ groupId: g.id, access: 'edit' }))
  return flagged.length ? { shares: flagged, source: 'preselected' } : { shares: [], source: 'private' }
}

async function settingRow(key: string): Promise<UserSettingRow | undefined> {
  const rows = (await localDb()
    .synced('user_settings')
    .where('key')
    .equals(key)
    .toArray()) as unknown as UserSettingRow[]
  return rows.find((r) => !r.deleted)
}

/** The personal default sharing and the recent groups, live. */
export function useSharingSettings() {
  const live = useLive(
    async () => {
      const rows = (
        (await localDb()
          .synced('user_settings')
          .where('key')
          .anyOf([DEFAULT_SHARING_KEY, RECENT_GROUPS_KEY])
          .toArray()) as unknown as UserSettingRow[]
      ).filter((r) => !r.deleted)
      return {
        personal: sharesOf(rows.find((r) => r.key === DEFAULT_SHARING_KEY)?.value),
        recent: groupIdsOf(rows.find((r) => r.key === RECENT_GROUPS_KEY)?.value),
      }
    },
    { personal: [] as ShareSpec[], recent: [] as string[] },
  )
  return {
    personal: computed(() => live.value.value.personal),
    recent: computed(() => live.value.value.recent),
    loaded: live.loaded,
  }
}

/**
 * A create dialog's preselection, live (docs/12 §3.3): {@link preselectedShares} over the device's groups, the session's
 * groups and the personal default – `template` gives a template's default shares.
 */
export function usePreselectedShares(template: () => readonly ShareSpec[] = () => []) {
  const session = useSession()
  const groups = useGroups()
  const settings = useSharingSettings()
  return computed(() =>
    preselectedShares({
      template: template(),
      personal: settings.personal.value,
      groups: groups.value,
      myGroupIds: session.groupIds,
    }),
  )
}

/** What a create dialog says about its preselection, while it is unchanged. */
export const sourceHints: Record<ShareSource, string> = {
  template: 'The template’s default sharing.',
  personal: 'Your default sharing (Account).',
  preselected: 'Preselected for your groups by an administrator.',
  private: '',
}

/** Saves the personal default sharing (an empty list: none of one's own). */
export async function saveDefaultSharing(shares: readonly ShareSpec[]): Promise<void> {
  const value = { shares: shares.map((s) => ({ groupId: s.groupId, access: s.access })) }
  const row = await settingRow(DEFAULT_SHARING_KEY)
  if (!row) await repo.create('user_settings', { key: DEFAULT_SHARING_KEY, value })
  else if (JSON.stringify(row.value) !== JSON.stringify(value)) await repo.patch('user_settings', row.id, { value })
}

/** The groups of `shares` that the user added to `preselected` (only those count as used for `share:recent`). */
export function picked(shares: readonly ShareSpec[], preselected: readonly ShareSpec[]): string[] {
  return shares.filter((s) => !preselected.some((p) => p.groupId === s.groupId)).map((s) => s.groupId)
}

/** The groups just shared with go first in `share:recent`; a convenience, so a failure is ignored. */
export async function rememberRecentGroups(groupIds: readonly string[]): Promise<void> {
  if (!groupIds.length) return
  try {
    const row = await settingRow(RECENT_GROUPS_KEY)
    const next = [...new Set([...groupIds, ...groupIdsOf(row?.value)])].slice(0, RECENT_GROUPS_MAX)
    const value = { groupIds: next }
    if (!row) await repo.create('user_settings', { key: RECENT_GROUPS_KEY, value })
    else if (JSON.stringify(groupIdsOf(row.value)) !== JSON.stringify(next))
      await repo.patch('user_settings', row.id, { value })
  } catch {
    // Remembering is a convenience.
  }
}
