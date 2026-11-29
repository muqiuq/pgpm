import { computed, ref, watch, type ComputedRef } from 'vue'
import type { BrandingInfoValue } from '@/api/app'
import { toBase64 } from './images'
import { useAppSettings, useLogoUrl } from './settings'

/**
 * The drawer's and the sign-in page's branding (doc 21 §3): the own logo and the second line. Signed in, they come from
 * the synced `app_settings` row (offline, live); before the sign-in, from `/api/v1/info` (anonymous) – both kept in
 * localStorage, so that the sign-in page and the first paint show them at once, offline too.
 */

export interface BrandingCache {
  text: string | null
  /** The logo's hash; null: the PGPM mark. */
  sha: string | null
  type: string | null
  /** Base64. */
  data: string | null
}

const cacheKey = 'pgpm.branding'
const empty: BrandingCache = { text: null, sha: null, type: null, data: null }

function readCache(): BrandingCache {
  try {
    const raw = localStorage.getItem(cacheKey)
    const value = raw ? (JSON.parse(raw) as Partial<BrandingCache>) : null
    return value ? { ...empty, ...value } : empty
  } catch {
    return empty
  }
}

/** The last branding this browser saw. */
export const brandingCache = ref<BrandingCache>(readCache())

function writeCache(next: BrandingCache) {
  const same =
    next.text === brandingCache.value.text &&
    next.sha === brandingCache.value.sha &&
    next.data === brandingCache.value.data
  if (same) return
  brandingCache.value = next
  try {
    if (next.text || next.sha) localStorage.setItem(cacheKey, JSON.stringify(next))
    else localStorage.removeItem(cacheKey)
  } catch {
    // Full or blocked: the next start asks the server again.
  }
}

/** A logo being fetched: two marks on a page ask once. */
let inFlight: { sha: string; done: Promise<void> } | null = null

/**
 * What `/api/v1/info` says (before the sign-in, and on every start): the text at once, the logo's bytes from its public
 * address when its hash is new. Offline the cache stays.
 */
export async function refreshBranding(info: BrandingInfoValue | null | undefined, fetcher: typeof fetch = fetch) {
  if (!info) return
  if (info.logo && inFlight?.sha === info.logo) return inFlight.done
  const done = refreshOnce(info, fetcher)
  if (info.logo) inFlight = { sha: info.logo, done }
  try {
    await done
  } finally {
    if (inFlight?.done === done) inFlight = null
  }
}

async function refreshOnce(info: BrandingInfoValue, fetcher: typeof fetch) {
  const cached = brandingCache.value
  if (!info.logo) {
    writeCache({ ...empty, text: info.logoText ?? null })
    return
  }
  if (info.logo === cached.sha && cached.data) {
    writeCache({ ...cached, text: info.logoText ?? null })
    return
  }
  try {
    const response = await fetcher(`/api/v1/info/logo/${encodeURIComponent(info.logo)}`, { credentials: 'same-origin' })
    if (!response.ok) return
    const blob = await response.blob()
    writeCache({
      text: info.logoText ?? null,
      sha: info.logo,
      type: blob.type || 'image/png',
      data: toBase64(new Uint8Array(await blob.arrayBuffer())),
    })
  } catch {
    // Unreachable: the cache stays.
  }
}

export interface Branding {
  /** The second line; null: none. */
  text: string | null
  /** The own logo's `blob:` URL; null: the PGPM mark. */
  logoUrl: string | null
}

/**
 * The branding to show: the synced row's once it is on the device (`signedIn`), else the cache. Signed in, the row's
 * values go into the cache too, for the next sign-in page; signed out, the database isn't opened.
 */
export function useBranding(signedIn: () => boolean): ComputedRef<Branding> {
  const { settings, loaded } = useAppSettings(signedIn)
  const fromRow = computed(() => signedIn() && loaded.value && settings.value !== null)
  const source = computed<BrandingCache>(() =>
    fromRow.value
      ? {
          text: settings.value!.logoText ?? null,
          sha: settings.value!.logoSha256 ?? null,
          type: settings.value!.logoContentType ?? null,
          data: settings.value!.logo ?? null,
        }
      : brandingCache.value,
  )
  watch(source, (next) => fromRow.value && writeCache(next), { immediate: true })
  const logoUrl = useLogoUrl(() => source.value)
  return computed(() => ({ text: source.value.text?.trim() || null, logoUrl: logoUrl.value }))
}
