import Dexie from 'dexie'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { localDb, useDatabase, wipeLocalData } from '@/local/db'
import { memoryDb } from '@/test/memoryDb'
import { flushLocalCache } from './flush'

describe('Flush local cache (docs/01 §14.5)', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'serviceWorker')
    vi.unstubAllGlobals()
    useDatabase(null)
    localStorage.clear()
    sessionStorage.clear()
  })

  it('removes the stored app first, signs out, closes the page, then wipes what is left and loads from the server', async () => {
    const steps: string[] = []
    const registrations = ['/', '/old/'].map((scope) => ({
      scope,
      unregister: async () => {
        steps.push(`unregister ${scope}`)
        return true
      },
    }))
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistrations: async () => registrations },
    })
    const cached = new Set(['workbox-precache-v2-https://pgpm/', 'pgpm-files'])
    vi.stubGlobal('caches', {
      keys: async () => [...cached],
      delete: async (name: string) => {
        steps.push(`delete cache ${name}`)
        return cached.delete(name)
      },
    })
    const db = memoryDb()
    useDatabase(db)
    await db.setMeta('userId', 'u1')
    localStorage.setItem('pgpm.preferences', '{"theme":"dark"}')
    localStorage.setItem('pgpm.session', '{}')
    sessionStorage.setItem('pgpm.tab', 'x')

    let storedAtLoad = -1
    await flushLocalCache({
      signOut: async () => {
        // The stored app is gone before the sign-out: a tab reloading meanwhile loads from the server.
        steps.push('sign out')
        await wipeLocalData()
      },
      leave: async () => {
        steps.push('leave')
        // An editor closing with the page writes its draft: into a new database and localStorage.
        await localDb().drafts.put({ key: 'item:x:description', revision: 1, text: 'late', savedAt: '2026-11-27' })
        localStorage.setItem('pgpm.draft.mirror', '{}')
      },
      load: () => {
        steps.push('load')
        storedAtLoad = localStorage.length + sessionStorage.length
      },
    })

    expect(steps).toEqual([
      'unregister /',
      'unregister /old/',
      'delete cache workbox-precache-v2-https://pgpm/',
      'delete cache pgpm-files',
      'sign out',
      'leave',
      'load',
    ])
    expect(cached.size).toBe(0)
    expect(storedAtLoad).toBe(0)
    // The user's database went with the sign-out, the one the closing editor wrote into before the load.
    expect(await Dexie.exists(db.name)).toBe(false)
    expect(await Dexie.exists('pgpm')).toBe(false)
  })

  it('still signs out and loads without a service worker or Cache Storage, and when the page won’t close', async () => {
    const steps: string[] = []
    localStorage.setItem('pgpm.preferences', '{}')
    await flushLocalCache({
      signOut: async () => void steps.push('sign out'),
      leave: () => Promise.reject(new Error('navigation aborted')),
      load: () => void steps.push('load'),
    })
    expect(steps).toEqual(['sign out', 'load'])
    expect(localStorage.length).toBe(0)
  })
})
