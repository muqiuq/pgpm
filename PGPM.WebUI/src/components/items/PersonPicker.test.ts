import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDatabase } from '@/local/db'
import type { PersonRow } from '@/local/rows'
import { memoryDb, until } from '@/test/memoryDb'
import { mountWithUi } from '@/test/mount'
import PersonPicker from './PersonPicker.vue'

const { api } = vi.hoisted(() => ({ api: { search: vi.fn() } }))
vi.mock('@/api/persons', async (original) => ({
  ...(await original<typeof import('@/api/persons')>()),
  personsApi: api,
}))

const person = (id: string, name: string, extra: Partial<PersonRow> = {}) =>
  ({
    id,
    displayName: name,
    email: null,
    isActive: true,
    deleted: false,
    source: 'microsoft',
    rev: 1,
    seq: 1,
    ...extra,
  }) as PersonRow

describe('the person picker (docs/18 §3.2, §3.6)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    api.search.mockReset()
    await db
      .synced('persons')
      .bulkPut([person('p-ana', 'Ana Muster'), person('p-old', 'Old Timer', { isActive: false })])
  })
  afterEach(async () => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    useDatabase(null)
    await db.delete()
  })

  function mountPicker(online: boolean) {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
    return mountWithUi(PersonPicker, {
      attachTo: document.body,
      props: { inputId: 'pick', modelValue: null },
      global: { plugins: [[PrimeVue, { unstyled: true }], createPinia()] },
    })
  }

  const input = () => document.body.querySelector<HTMLInputElement>('#pick')!
  /** The persons offered (a block's label is an option without a name). */
  const options = () =>
    [...document.body.querySelectorAll<HTMLElement>('li[role="option"][aria-label]')].map((o) => o.textContent?.trim())
  /** The field, once the device's persons are read. */
  async function ready() {
    await until(() => !!document.body.querySelector('#pick'), 'the field')
    await new Promise((r) => setTimeout(r, 50))
  }
  function type(text: string) {
    input().value = text
    input().dispatchEvent(new Event('input'))
  }

  it('offline: says at once that only the device’s persons can be picked, and when one isn’t on it', async () => {
    const wrapper = mountPicker(false)
    await ready()
    // Screen readers hear it with the field.
    const described = input().getAttribute('aria-describedby')
    expect(document.getElementById(described!)!.textContent).toContain(
      'only people already on this device can be picked',
    )
    input().focus()
    await until(
      () => !!document.body.querySelector('[data-testid="offline-persons"]'),
      'the warning as the picker opens',
    )
    expect(options().some((o) => o?.includes('Ana Muster'))).toBe(true)
    expect(options().some((o) => o?.includes('Old Timer'))).toBe(false)
    type('zora')
    await until(
      () => document.body.textContent!.includes('Not on this device. Connect to search the whole directory.'),
      'the empty search',
    )
    expect(api.search).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('online: the device’s persons first, then *From the directory* – for every user, no right needed (doc 22); a pick from it is stored on the device', async () => {
    api.search.mockResolvedValue([
      person('p-ana', 'Ana Muster'),
      person('p-dora', 'Dora Directory', { department: 'Finance', seq: 77 }),
    ])
    // Signed in by none: the picker asks no right, the server's search answers every user.
    const wrapper = mountPicker(true)
    await ready()
    expect(input().getAttribute('aria-describedby')).toBeNull()
    input().focus()
    type('a')
    await until(() => options().length === 1, 'the device’s match')
    expect(api.search).not.toHaveBeenCalled()
    type('an')
    await until(() => options().length === 2, 'the directory’s block', 2000)
    expect(api.search).toHaveBeenCalledWith('an')
    expect(document.body.textContent).toContain('On this device')
    expect(document.body.textContent).toContain('From the directory')
    expect(document.body.querySelector('[data-testid="offline-persons"]')).toBeNull()
    const dora = [...document.body.querySelectorAll<HTMLElement>('li[role="option"][aria-label]')].find((o) =>
      o.textContent?.includes('Dora Directory'),
    )!
    expect(dora.textContent).toContain('Finance')
    dora.click()
    await until(() => !!wrapper.emitted('update:modelValue'), 'the pick')
    expect(wrapper.emitted('update:modelValue')!.at(-1)).toEqual(['p-dora'])
    expect(await db.synced('persons').get('p-dora')).toMatchObject({
      displayName: 'Dora Directory',
      _local: { serverRev: 1 },
    })
    wrapper.unmount()
  })
})
