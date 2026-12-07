import { ref, shallowRef, watch, type Ref } from 'vue'
import { FLAG_CODES } from './flags/codes.generated'

/**
 * Country flags on maps (doc 32 §10): every ISO 3166-1 alpha-2 country's and the EU's and UN's, 4:3. Their markup is one
 * generated chunk (scripts/gen-flags.mjs, flag-icons, MIT) loaded the first time a map shows a flag or the picker opens –
 * never with the app's start; the service worker keeps it for offline use like every chunk. A flag is drawn as one image
 * from a `blob:` URL (the CSP allows `img-src blob:`), made once per flag: a coat of arms of thousands of paths costs the
 * map one element, not thousands. Names come from the browser (`Intl.DisplayNames`): translated, offline, nothing shipped.
 */

export { FLAG_CODES }

type FlagSet = Readonly<Record<string, { readonly body: string; readonly color: string }>>

let loading: Promise<FlagSet> | null = null
const loaded = shallowRef<FlagSet | null>(null)

/** The flags' markup: loaded once, then at hand. */
export function loadFlags(): Promise<FlagSet> {
  loading ??= import('./flags/flags.generated').then((m) => (loaded.value = m.FLAGS))
  return loading
}

export function isFlagCode(code: unknown): code is string {
  return typeof code === 'string' && FLAG_CODES.includes(code)
}

const urls = new Map<string, string>()

/** A flag as an SVG image's `blob:` URL, made once per flag; null for an unknown code. */
export async function flagUrl(code: string): Promise<string | null> {
  if (!isFlagCode(code)) return null
  const known = urls.get(code)
  if (known) return known
  const flag = (await loadFlags())[code]
  if (!flag) return null
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 640 480">${flag.body}</svg>`
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  urls.set(code, url)
  return url
}

/** A flag's URL as a ref, following its code. */
export function useFlagUrl(code: () => string | null | undefined): Ref<string | null> {
  const url = ref<string | null>(null)
  watch(
    code,
    async (c) => {
      url.value = c ? (urls.get(c) ?? (await flagUrl(c)) ?? null) : null
    },
    { immediate: true },
  )
  return url
}

/** The flag's main colour (a far zoom draws only that); grey until the set is loaded. */
export function flagColor(code: string | null | undefined): string {
  return (code && loaded.value?.[code]?.color) || '#cbd5e1'
}

const special: Record<string, string> = { eu: 'European Union', un: 'United Nations' }

let names: Intl.DisplayNames | null | undefined
let english: Intl.DisplayNames | null | undefined
function displayNames(locales?: readonly string[]): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames(locales ? [...locales] : undefined, { type: 'region' })
  } catch {
    return null
  }
}

/** The flag's name in the user's language (*Schweiz*, *Switzerland*), its code if the browser has none. */
export function flagName(code: string): string {
  names ??= displayNames(typeof navigator !== 'undefined' ? navigator.languages : undefined)
  const name = names?.of(code.toUpperCase())
  return name && name !== code.toUpperCase() ? name : (special[code] ?? code.toUpperCase())
}

function englishName(code: string): string {
  english ??= displayNames(['en'])
  return special[code] ?? english?.of(code.toUpperCase()) ?? code.toUpperCase()
}

/** Every flag by name in the user's language. */
export function sortedFlags(): string[] {
  const collator = new Intl.Collator(undefined, { sensitivity: 'base' })
  return [...FLAG_CODES].sort((a, b) => collator.compare(flagName(a), flagName(b)))
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The flags a search finds: by its code (*CH*), its name in the user's language (*Schweiz*) or in English. */
export function searchFlags(query: string, codes: readonly string[] = sortedFlags()): string[] {
  const q = fold(query.trim())
  if (!q) return [...codes]
  return codes.filter((c) => c === q || fold(flagName(c)).includes(q) || fold(englishName(c)).includes(q))
}

const RECENT_KEY = 'pgpm.flags.recent'
const MAX_RECENT = 8

/** The flags last placed on this device, newest first. */
export function recentFlags(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown
    return Array.isArray(list) ? list.filter(isFlagCode).slice(0, MAX_RECENT) : []
  } catch {
    return []
  }
}

export function rememberFlag(code: string): void {
  if (!isFlagCode(code)) return
  try {
    localStorage.setItem(
      RECENT_KEY,
      JSON.stringify([code, ...recentFlags().filter((c) => c !== code)].slice(0, MAX_RECENT)),
    )
  } catch {
    // Storage full or off: only the recents are lost.
  }
}

/** The flag the next click on the canvas places (the toolbar's picker chose it). */
export const chosenFlag = ref<string>('ch')
