import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { engine } from '@/local/boot'
import { useDatabase, type PgpmDb } from '@/local/db'
import type { FlushSteps } from '@/pwa/flush'
import { useSession } from '@/stores/session'
import { useSyncStore } from '@/stores/sync'
import { memoryDb, until } from '@/test/memoryDb'
import SyncDialog from './SyncDialog.vue'

const { ask, flushLocalCache } = vi.hoisted(() => ({
  ask: vi.fn<(header: string, message: string, accept?: string) => Promise<boolean>>(),
  flushLocalCache: vi.fn<(steps: FlushSteps) => Promise<void>>(),
}))
vi.mock('@/composables/useActions', () => ({ useActions: () => ({ ask }) }))
vi.mock('@/pwa/flush', () => ({ flushLocalCache }))

describe('the sync dialog’s Flush local cache (docs/01 §14.5)', () => {
  let db: PgpmDb
  beforeEach(() => {
    db = memoryDb()
    useDatabase(db)
  })
  afterEach(async () => {
    engine.status.connection = 'stopped'
    document.body.innerHTML = ''
    useDatabase(null)
    await db.delete()
  })

  function open() {
    const pinia = createPinia()
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/notes', name: 'notes', component: { template: '<div />' } },
        { path: '/sign-in', name: 'sign-in', component: { template: '<div />' } },
      ],
    })
    const sync = useSyncStore(pinia)
    sync.openDialog()
    const wrapper = mount(SyncDialog, {
      attachTo: document.body,
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, pinia, router],
        directives: { tooltip: Tooltip },
      },
    })
    const button = () =>
      [...document.body.querySelectorAll('button')].find((b) => b.textContent?.includes('Flush local cache'))
    return { wrapper, sync, session: useSession(pinia), router, button }
  }

  async function pending(count: number) {
    const entry = { batch: 'b', table: 'items', op: 'delete' as const, baseRev: 1, changes: null, row: null }
    await db.outbox.bulkAdd(
      Array.from({ length: count }, (_, i) => ({
        ...entry,
        mutationId: `m${i}`,
        id: `i${i}`,
        clientChangedAt: '2026-11-27T00:00:00Z',
      })),
    )
  }

  it('asks first, naming the changes not sent; Cancel flushes nothing', async () => {
    engine.status.connection = 'live'
    const { wrapper, sync, button } = open()
    await pending(2)
    await until(() => sync.pendingCount === 2, 'the pending changes')
    ask.mockResolvedValueOnce(false)
    button()!.click()
    await flushPromises()

    expect(ask).toHaveBeenCalledOnce()
    const [header, message, accept] = ask.mock.calls[0]!
    expect(header).toBe('Flush the local cache?')
    expect(message).toContain('removes PGPM from this browser')
    expect(message).toContain('This device has 2 changes not sent yet: they are lost.')
    expect(accept).toBe('Flush and sign out')
    expect(flushLocalCache).not.toHaveBeenCalled()
    expect(sync.dialogOpen).toBe(true)
    wrapper.unmount()
  })

  it('confirmed, flushes: signs out with the session, leaves for the sign-in with the dialog closed', async () => {
    engine.status.connection = 'live'
    const { wrapper, sync, session, router, button } = open()
    await router.push({ name: 'notes' })
    const logout = vi.spyOn(session, 'logout').mockResolvedValue()
    ask.mockResolvedValueOnce(true)
    flushLocalCache.mockResolvedValueOnce()
    button()!.click()
    await flushPromises()

    expect(ask.mock.calls[0]![1]).not.toContain('they are lost')
    expect(flushLocalCache).toHaveBeenCalledOnce()
    const steps = flushLocalCache.mock.calls[0]![0]
    await steps.signOut()
    expect(logout).toHaveBeenCalledOnce()
    await steps.leave()
    expect(sync.dialogOpen).toBe(false)
    expect(router.currentRoute.value.name).toBe('sign-in')
    wrapper.unmount()
  })

  it('is off while offline: the app loads from the server afterwards', async () => {
    engine.status.connection = 'offline'
    const { wrapper, button } = open()
    await flushPromises()
    expect(button()!.disabled).toBe(true)
    expect(document.body.textContent).toContain('Flushing the local cache needs a connection')
    wrapper.unmount()
  })
})
