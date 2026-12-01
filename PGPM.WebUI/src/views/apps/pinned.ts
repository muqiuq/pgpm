import { computed, type ComputedRef } from 'vue'
import { localDb, type StoredRow } from '@/local/db'
import { repo } from '@/local/repo'
import { useLive } from '@/local/useLive'

/**
 * The apps a user shows on their *Dashboard* (docs/25-apps.md §6.5): `user_settings` `apps:pinned`, a list of app ids in
 * order – the Dashboard draws a tab per app after *Overview*. Synced: the same on the user's other devices.
 */
export const PINNED_KEY = 'apps:pinned'

async function row(): Promise<StoredRow | undefined> {
  return localDb()
    .synced('user_settings')
    .filter((r) => r.key === PINNED_KEY && r.deleted !== true)
    .first()
}

export async function readPinned(): Promise<string[]> {
  const value = (await row())?.value as { ids?: unknown } | undefined
  return Array.isArray(value?.ids) ? value.ids.filter((x): x is string => typeof x === 'string') : []
}

export function pinnedApps(): ComputedRef<string[]> {
  const live = useLive(readPinned, [] as string[])
  return computed(() => live.value.value)
}

export async function setPinned(appId: string, pinned: boolean): Promise<void> {
  const current = await readPinned()
  const ids = pinned ? [...current.filter((x) => x !== appId), appId] : current.filter((x) => x !== appId)
  const existing = await row()
  if (!existing) await repo.create('user_settings', { key: PINNED_KEY, value: { ids } })
  else await repo.patch('user_settings', existing.id, { value: { ids } })
}
