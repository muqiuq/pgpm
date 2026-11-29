import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { memoryDb, until } from '@/test/memoryDb'
import { brandingCache, refreshBranding, useBranding } from './branding'
import { useDatabase } from './db'
import { uuidv7 } from './uuid'

describe('the branding before the sign-in (doc 21 §3.4)', () => {
  beforeEach(() => {
    localStorage.clear()
    brandingCache.value = { text: null, sha: null, type: null, data: null }
  })

  it('keeps the second line and fetches the logo once per hash, into localStorage', async () => {
    const fetcher = vi.fn(
      async () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/webp' } }),
    )
    await refreshBranding({ logoText: 'Innovation Hub', logo: 'abc' }, fetcher as unknown as typeof fetch)
    expect(fetcher).toHaveBeenCalledWith('/api/v1/info/logo/abc', { credentials: 'same-origin' })
    expect(brandingCache.value).toMatchObject({ text: 'Innovation Hub', sha: 'abc', type: 'image/webp', data: 'AQID' })
    expect(JSON.parse(localStorage.getItem('pgpm.branding')!)).toMatchObject({ sha: 'abc' })

    // The same hash: no fetch; a new text is taken.
    await refreshBranding({ logoText: 'Hub', logo: 'abc' }, fetcher as unknown as typeof fetch)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(brandingCache.value.text).toBe('Hub')

    // Back to the PGPM mark, no text: nothing kept.
    await refreshBranding({ logoText: null, logo: null }, fetcher as unknown as typeof fetch)
    expect(brandingCache.value).toEqual({ text: null, sha: null, type: null, data: null })
    expect(localStorage.getItem('pgpm.branding')).toBeNull()
  })

  it('keeps what it had when the logo can’t be fetched (offline)', async () => {
    brandingCache.value = { text: 'Hub', sha: 'old', type: 'image/png', data: 'AA==' }
    const fetcher = vi.fn(async () => {
      throw new TypeError('offline')
    })
    await refreshBranding({ logoText: 'Hub', logo: 'new' }, fetcher as unknown as typeof fetch)
    expect(brandingCache.value.sha).toBe('old')
  })
})

describe('the branding signed out and in (doc 21 §3.3)', () => {
  afterEach(() => useDatabase(null))

  it('signed out shows the cache and opens no database (a sign-out has just deleted it); signed in, the synced row', async () => {
    localStorage.clear()
    brandingCache.value = { text: 'From the cache', sha: null, type: null, data: null }
    const name = `test-${uuidv7()}`
    const writer = memoryDb(name)
    await writer.synced('app_settings').put({ id: uuidv7(), logoText: 'From the row', deleted: false, rev: 1, seq: 1 })
    writer.close()
    const db = memoryDb(name)
    useDatabase(db)

    const signedIn = ref(false)
    const scope = effectScope()
    const branding = scope.run(() => useBranding(() => signedIn.value))!
    await new Promise((r) => setTimeout(r, 50))
    expect(branding.value.text).toBe('From the cache')
    expect(db.isOpen()).toBe(false)

    signedIn.value = true
    await until(() => branding.value.text === 'From the row', 'the row’s text')
    expect(JSON.parse(localStorage.getItem('pgpm.branding')!)).toMatchObject({ text: 'From the row' })
    scope.stop()
    db.close()
  })
})
