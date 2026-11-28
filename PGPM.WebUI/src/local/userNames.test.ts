import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { memoryDb, until } from '@/test/memoryDb'
import { useDatabase } from './db'
import { useUserPersons } from './lookups'
import { storeDirectoryPerson } from './persons'
import type { PersonRow } from './rows'

const Names = defineComponent({
  setup() {
    const users = useUserPersons()
    return () => h('p', ['u-ben', 'u-gone', null].map((id) => users.nameOf(id)).join(' | '))
  },
})

describe('names of users (docs/18 §6: never *Someone* while online)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(() => {
    db = memoryDb()
    useDatabase(db)
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    useDatabase(null)
    await db.delete()
  })

  function names(online: boolean) {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
    return mount(Names, { global: { plugins: [createPinia()] } })
  }

  it('online, a user not on the device yet is “…” until the reconcile brings the person; unknown ones fall back', async () => {
    await db.setMeta('personsUnknown', { persons: [], users: ['u-gone'] })
    const wrapper = names(true)
    await until(() => wrapper.text() === '… | Someone | Someone', 'waiting for the person')
    await storeDirectoryPerson(
      { id: 'p-ben', displayName: 'Ben Beispiel', userId: 'u-ben', rev: 1, seq: 9 } as PersonRow,
      db,
    )
    await until(() => wrapper.text() === 'Ben Beispiel | Someone | Someone', 'the name after the reconcile')
    expect(wrapper.text()).not.toContain('…')
    wrapper.unmount()
  })

  it('offline, a missing name falls back at once', async () => {
    const wrapper = names(false)
    await until(() => wrapper.text() === 'Someone | Someone | Someone', 'the fallbacks')
    expect(wrapper.text()).not.toContain('…')
    wrapper.unmount()
  })
})
