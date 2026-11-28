import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { engine } from '@/local/boot'
import { useDatabase, type PgpmDb } from '@/local/db'
import { memoryDb } from '@/test/memoryDb'
import { savedLocally, useNotify } from './useNotify'

const { add } = vi.hoisted(() => ({ add: vi.fn() }))
vi.mock('primevue/usetoast', () => ({ useToast: () => ({ add }) }))

describe('a local action’s confirmation (docs/19 §3.3)', () => {
  let db: PgpmDb
  beforeEach(() => {
    db = memoryDb()
    useDatabase(db)
    setActivePinia(createPinia())
    add.mockReset()
  })
  afterEach(async () => {
    Object.assign(engine.status, { connection: 'stopped', pushWaitingSince: null, lastPushFailed: false })
    useDatabase(null)
    await db.delete()
  })

  it('online: as success', () => {
    engine.status.connection = 'live'
    const notify = useNotify()
    notify.saved('Map deleted', 'It is in the Trash.')
    notify.saved('Added to Board')
    expect(add.mock.calls).toEqual([
      [{ severity: 'success', summary: 'Map deleted', detail: 'It is in the Trash.', life: 3000 }],
      [{ severity: 'success', summary: 'Added to Board', detail: undefined, life: 3000 }],
    ])
  })

  it('while changes don’t get through: a second line says it is on this device only', () => {
    const notify = useNotify()
    engine.status.connection = 'offline'
    notify.saved('Map deleted', 'It is in the Trash.')
    engine.status.connection = 'live'
    engine.status.lastPushFailed = true
    notify.saved('Added to Board')
    expect(savedLocally).toBe('Saved on this device – sent when online')
    expect(add.mock.calls).toEqual([
      [{ severity: 'success', summary: 'Map deleted', detail: `It is in the Trash.\n${savedLocally}`, life: 5000 }],
      [{ severity: 'success', summary: 'Added to Board', detail: savedLocally, life: 5000 }],
    ])
    // success() stays as it is: the administration saves on the server.
    notify.success('Section saved')
    expect(add).toHaveBeenLastCalledWith({
      severity: 'success',
      summary: 'Section saved',
      detail: undefined,
      life: 3000,
    })
  })
})
