import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { engine } from '@/local/boot'
import { useDatabase, type PgpmDb } from '@/local/db'
import { memoryDb, until } from '@/test/memoryDb'
import { useSyncStore } from '@/stores/sync'
import SyncIndicator from './SyncIndicator.vue'

const { success } = vi.hoisted(() => ({ success: vi.fn<(summary: string, detail?: string) => void>() }))
vi.mock('@/composables/useNotify', () => ({ useNotify: () => ({ success }) }))

describe('the sync indicator (docs/03 §12.6)', () => {
  let db: PgpmDb
  beforeEach(() => {
    db = memoryDb()
    success.mockReset()
  })
  afterEach(async () => {
    Object.assign(engine.status, { connection: 'stopped', pushWaitingSince: null, lastPushFailed: false })
    useDatabase(null)
    await db.delete()
  })

  function open() {
    useDatabase(db)
    const pinia = createPinia()
    const wrapper = mount(SyncIndicator, {
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, pinia],
        directives: { tooltip: Tooltip },
        stubs: { SyncDialog: true },
      },
    })
    const button = () => wrapper.get('[data-testid="sync-indicator"]')
    return { wrapper, pinia, button }
  }

  const entry = {
    mutationId: 'm',
    batch: 'b',
    table: 'items',
    op: 'delete' as const,
    baseRev: 1,
    changes: null,
    row: null,
    clientChangedAt: '2026-11-27T00:00:00Z',
  }

  const conflict = {
    id: 'c1',
    table: 'items',
    rowId: 'a',
    mapId: null,
    kind: 'field' as const,
    fields: {},
    baseRev: 1,
    createdAt: '2026-11-27T00:00:00Z',
  }

  it('shows live / offline, the pending changes and the conflicts, and opens the dialog', async () => {
    const { wrapper, pinia, button } = open()
    engine.status.connection = 'live'
    await until(() => button().text() === 'Live', 'live')
    await db.outbox.bulkAdd([
      { ...entry, id: 'a' },
      { ...entry, id: 'b' },
    ])
    await until(() => wrapper.find('[data-testid="sync-pending"]').exists(), 'the pending count')
    expect(wrapper.get('[data-testid="sync-pending"]').text()).toBe('2')
    expect(button().attributes('aria-label')).toBe('Sync: Live, 2 pending')
    // The bare number is in the name in words: hidden from assistive technology, so the visible label (Live, not Live2) is
    // part of the name (axe's label-content-name-mismatch, WCAG 2.5.3).
    expect(wrapper.get('[data-testid="sync-pending"]').attributes('aria-hidden')).toBe('true')
    expect(button().classes()).not.toContain('not-synced')
    await db.outbox.clear()
    engine.status.connection = 'offline'
    await until(() => button().text() === 'Offline', 'offline')
    // Offline without changes waiting: grey, as before (docs/19 decision #1).
    expect(button().classes()).not.toContain('not-synced')

    await db.conflicts.add(conflict)
    await until(() => wrapper.find('[data-testid="sync-conflicts"]').exists(), 'the conflict count')
    expect(button().attributes('aria-label')).toBe('Sync: Offline, 1 conflict')
    expect(wrapper.get('[data-testid="sync-conflicts"]').attributes('aria-hidden')).toBe('true')

    await button().trigger('click')
    const sync = useSyncStore(pinia)
    expect(sync.dialogOpen).toBe(true)
    expect(sync.dialogTab).toBe('conflicts')
    wrapper.unmount()
  })

  it('turns into the red note with changes that don’t get through, the conflicts beside it (docs/19 §3.2)', async () => {
    const { wrapper, button } = open()
    engine.status.connection = 'offline'
    await db.outbox.bulkAdd([
      { ...entry, id: 'a' },
      { ...entry, id: 'b' },
    ])
    await until(() => button().classes().includes('not-synced'), 'the red note')
    expect(button().text()).toBe('Offline · 2 changes not synced')
    expect(wrapper.get('[data-testid="sync-pending"]').text()).toBe('2')
    // On phones the reason and the noun go (*2 not synced*); there is no label to fold away.
    expect(button().find('.reason').text()).toBe('Offline ·')
    expect(button().find('.noun').text()).toBe('changes')
    expect(button().find('.label').exists()).toBe(false)
    expect(button().find('.pi-exclamation-triangle').exists()).toBe(true)
    expect(button().attributes('aria-label')).toBe('Sync: Offline, 2 changes not synced')

    await db.conflicts.add(conflict)
    await until(() => wrapper.find('[data-testid="sync-conflicts"]').exists(), 'the conflict count')
    expect(button().attributes('aria-label')).toBe('Sync: Offline, 2 changes not synced, 1 conflict')

    engine.status.connection = 'live'
    engine.status.lastPushFailed = true
    await until(() => button().text().startsWith('Not syncing · 2 changes not synced'), 'not syncing')
    engine.status.connection = 'signed-out'
    await until(() => button().text().startsWith('Sign in to sync · 2 changes not synced'), 'signed out')
    await db.outbox.delete(1)
    await until(() => button().text().startsWith('Sign in to sync · 1 change not synced'), 'one change')
    wrapper.unmount()
  })

  it('announces turning red once, pulses with each further change, and confirms what got through', async () => {
    const { wrapper, button } = open()
    const announced = () => wrapper.get('[data-testid="sync-announcement"]')
    const pulsing = () =>
      button()
        .classes()
        .find((c) => c.startsWith('pulse-'))
    engine.status.connection = 'live'
    await db.outbox.add({ ...entry, id: 'a' })
    await until(() => wrapper.find('[data-testid="sync-pending"]').exists(), 'the pending count')
    expect(announced().attributes('role')).toBe('status')
    expect(announced().text()).toBe('')

    engine.status.connection = 'offline'
    await until(() => button().classes().includes('not-synced'), 'the red note')
    expect(announced().text()).toBe('Offline. 1 change not synced.')
    // Turning red doesn't pulse; a further change does, a change coalesced into a waiting one too.
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(pulsing()).toBeUndefined()
    await db.outbox.add({ ...entry, id: 'b', mutationId: 'm2', clientChangedAt: '2026-11-27T00:01:00Z' })
    await until(() => pulsing() === 'pulse-1', 'a pulse')
    await db.outbox.update(1, { clientChangedAt: '2026-11-27T00:02:00Z' })
    await until(() => pulsing() === 'pulse-0', 'the next pulse')
    // Announced once: the count going up says nothing new.
    expect(announced().text()).toBe('Offline. 1 change not synced.')
    expect(button().text()).toBe('Offline · 2 changes not synced')

    // Back: answered, then the outbox empties – one confirmation.
    engine.status.connection = 'online'
    await until(() => !button().classes().includes('not-synced'), 'not red')
    expect(announced().text()).toBe('')
    expect(pulsing()).toBeUndefined()
    expect(success).not.toHaveBeenCalled()
    await db.outbox.clear()
    await until(() => success.mock.calls.length === 1, 'the confirmation')
    expect(success).toHaveBeenCalledWith('2 changes synced')

    // Gone with a sign-out's wipe is not synced: no confirmation.
    engine.status.connection = 'offline'
    await db.outbox.add({ ...entry, id: 'c', mutationId: 'm3' })
    await until(() => button().classes().includes('not-synced'), 'red again')
    engine.status.connection = 'stopped'
    await db.outbox.clear()
    await until(() => !wrapper.find('[data-testid="sync-pending"]').exists(), 'emptied')
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(success).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})
