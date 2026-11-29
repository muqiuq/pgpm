import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDatabase } from '@/local/db'
import { G_BOARD, G_TEAM, seedConfig, seedInitiatives } from '@/test/configFixture'
import { memoryDb, until } from '@/test/memoryDb'
import { button, mountPage, type PageUser } from '@/test/mountPage'
import { createRequested } from '@/views/items/createRequest'
import SubmitInitiativeButton from './SubmitInitiativeButton.vue'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

const may = (groupIds: string[], extra: PageUser = {}): PageUser => ({
  rights: { Initiatives: 'Create' },
  groupIds,
  ...extra,
})

describe('Submit an initiative: the button and the chooser (doc 20 §6.3)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    push.mockReset()
    createRequested.value = null
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    await seedConfig(db)
  })
  afterEach(async () => {
    for (const m of mounted.splice(0)) m.unmount()
    useDatabase(null)
    vi.unstubAllGlobals()
    await db.delete()
  })

  /** Mounted and settled: the forms read (the button shows, or – after a pause – it doesn't). */
  async function show(user: PageUser, props: Record<string, unknown> = {}) {
    const wrapper = mountPage(SubmitInitiativeButton, props, user)
    mounted.push(wrapper)
    await flushPromises()
    await new Promise((r) => setTimeout(r, 50))
    await flushPromises()
    return wrapper
  }
  const chooser = () => document.body.querySelector<HTMLElement>('[data-testid="initiative-chooser"]')

  it('shows to who may submit and has a form: by the right and the forms available to them', async () => {
    await seedInitiatives(db)
    const cases: [string, PageUser, boolean][] = [
      ['the right, a form for everyone', may([G_TEAM]), true],
      ['no right', { groupIds: [G_TEAM, G_BOARD] }, false],
      ['an admin, without the right', { isAdmin: true }, true],
    ]
    for (const [what, user, shown] of cases) {
      const wrapper = await show(user)
      expect(!!button('Submit an initiative'), what).toBe(shown)
      wrapper.unmount()
      mounted.splice(0)
    }
  })

  it('doesn’t show without a form available, whatever the right', async () => {
    await show(may([G_TEAM, G_BOARD]))
    expect(button('Submit an initiative')).toBeUndefined()
    // A form arrives (the sync): the button follows, live.
    await seedInitiatives(db)
    await until(() => !!button('Submit an initiative'), 'the button')
  })

  it('opens the one form available; with several, a chooser lists them with the first line of their intro', async () => {
    await seedInitiatives(db)
    const one = await show(may([G_TEAM]))
    button('Submit an initiative')!.click()
    await flushPromises()
    expect(push).toHaveBeenCalledWith({ name: 'initiative-new', params: { formId: 'form-ai' } })
    expect(chooser()).toBeNull()
    one.unmount()
    mounted.splice(0)

    push.mockReset()
    await show(may([G_BOARD]))
    button('Submit an initiative')!.click()
    await until(() => !!chooser(), 'the chooser')
    expect(push).not.toHaveBeenCalled()
    const dialog = chooser()!
    expect(dialog.textContent).toContain('Submit an initiative')
    const links = [...dialog.querySelectorAll('a')]
    expect(links.map((a) => a.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'AI use case proposal Describe a task where AI could help.',
      'General initiative',
    ])
    expect(links.map((a) => JSON.parse(a.dataset.to!))).toEqual([
      { name: 'initiative-new', params: { formId: 'form-ai' } },
      { name: 'initiative-new', params: { formId: 'form-general' } },
    ])
    // The archived form isn't offered.
    expect(dialog.textContent).not.toContain('Old form')
  })

  it('is the icon alone, named, in the top bar on a phone', async () => {
    await seedInitiatives(db)
    await show(may([G_TEAM]), { bar: true, compact: true })
    const icon = button('Submit an initiative')!
    expect(icon.getAttribute('aria-label')).toBe('Submit an initiative')
    expect(icon.textContent?.trim()).toBe('')
  })

  it('answers /initiatives?new=1 (the installed app’s shortcut) once the forms are here', async () => {
    await seedInitiatives(db)
    createRequested.value = 'initiative'
    await show(may([G_TEAM]), { request: true })
    await until(() => push.mock.calls.length > 0, 'the form')
    expect(push).toHaveBeenCalledWith({ name: 'initiative-new', params: { formId: 'form-ai' } })
    expect(createRequested.value).toBeNull()
  })

  it('tells who may not submit why the shortcut does nothing', async () => {
    await seedInitiatives(db)
    createRequested.value = 'initiative'
    await show({ groupIds: [G_TEAM] }, { request: true })
    await until(() => createRequested.value === null, 'the request taken')
    expect(push).not.toHaveBeenCalled()
    // Without the right: no button, and the request is answered (the toast says the rights don't include it).
    expect(button('Submit an initiative')).toBeUndefined()
  })
})
