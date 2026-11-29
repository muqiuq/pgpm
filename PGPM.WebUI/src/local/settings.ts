import { computed, onScopeDispose, watch, type ComputedRef } from 'vue'
import { localDb, type PgpmDb } from './db'
import { fromBase64 } from './images'
import type { AppSettingsRow } from './rows'
import { useLive } from './useLive'

/**
 * The instance's settings on the device (doc 21 §2.8): the one `app_settings` row – synced read-only to everyone, so
 * that the Dashboard's boxes and the drawer's logo are there offline and change live. No row: the defaults.
 */

/** The initiative box's heading and text when an admin set none (doc 21 §2.5). */
export const defaultInitiativeTitle = 'Have an idea?'
export const defaultInitiativeText = 'Propose it – the innovation team looks at every initiative.'

/** The limits the server checks (`AppSettingsService`), for the administration's counters. */
export const settingsLimits = {
  welcomeTitle: 120,
  welcomeBody: 20_000,
  initiativeTitle: 80,
  initiativeText: 300,
  logoText: 40,
  logoBytes: 64 * 1024,
  logoWidth: 464,
  logoHeight: 96,
} as const

/** The row, or null (none yet, or deleted). */
export async function readAppSettings(db: PgpmDb): Promise<AppSettingsRow | null> {
  const rows = (await db.synced('app_settings').toArray()) as unknown as AppSettingsRow[]
  return rows.find((r) => !r.deleted) ?? null
}

/** The welcome box, when it shows (doc 21 §2.4): switched on, with a title or content. */
export function welcomeOf(row: AppSettingsRow | null): { title: string | null; body: string | null } | null {
  if (!row?.welcomeShown) return null
  const title = row.welcomeTitle?.trim() || null
  const body = row.welcomeBody?.trim() ? row.welcomeBody : null
  return title || body ? { title, body } : null
}

/** The initiative box's heading and text, the defaults where none is set. */
export function initiativeBoxOf(row: AppSettingsRow | null): { title: string; text: string } {
  return {
    title: row?.initiativeTitle?.trim() || defaultInitiativeTitle,
    text: row?.initiativeText?.trim() || defaultInitiativeText,
  }
}

/** A short hash of a text (FNV-1a), for remembering a folded welcome box until its content changes. */
export function textHash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/**
 * The settings, live from the device. `enabled` false (signed out: the sign-in page's brand mark): null, and the database
 * not opened – a sign-out has just deleted it, and a connection opened again would be told of the flush's second deletion
 * and reload the page before it is done.
 */
export function useAppSettings(enabled: () => boolean = () => true): {
  settings: ComputedRef<AppSettingsRow | null>
  loaded: ComputedRef<boolean>
} {
  const live = useLive(() => (enabled() ? readAppSettings(localDb()) : null), null as AppSettingsRow | null, enabled)
  return { settings: computed(() => live.value.value), loaded: computed(() => live.loaded.value) }
}

/**
 * The own logo of a row as a `blob:` URL (the CSP allows `img-src blob:`, no `data:`), made once per logo and revoked when
 * it changes or the scope ends; null without one.
 */
export function useLogoUrl(
  logo: () => { data: string | null; type: string | null; sha: string | null },
): ComputedRef<string | null> {
  let url: string | null = null
  let made: string | null = null
  const current = computed(() => {
    const { data, type, sha } = logo()
    if (!data || !sha) return null
    if (made !== sha) {
      if (url) URL.revokeObjectURL(url)
      url = URL.createObjectURL(new Blob([fromBase64(data)], { type: type ?? 'image/png' }))
      made = sha
    }
    return url
  })
  watch(current, (value) => {
    if (!value && url) {
      URL.revokeObjectURL(url)
      url = null
      made = null
    }
  })
  onScopeDispose(() => {
    if (url) URL.revokeObjectURL(url)
  })
  return current
}
