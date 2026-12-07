import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeResponse } from '@/api/auth'
import { useDatabase } from '@/local/db'
import { setRepoContext } from '@/local/repo'
import type { ItemRow } from '@/local/rows'
import { useSession } from '@/stores/session'
import { memoryDb, until } from '@/test/memoryDb'
import { submittedBanner } from '@/views/initiatives/submit'
import ItemView from './ItemView.vue'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {}, params: {}, fullPath: '/' }),
  useRouter: () => ({ push, replace: vi.fn() }),
}))

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }
const at = '2026-10-01T10:00:00Z'
const status = (id: string, itemType: string, name: string, extra: Record<string, unknown> = {}) => ({
  ...synced,
  id,
  itemType,
  name,
  color: '#64748b',
  icon: null,
  category: 'open',
  sortOrder: 10,
  isDefault: false,
  maxDays: null,
  isArchived: false,
  ...extra,
})
const item = (id: string, type: ItemRow['type'], title: string, extra: Partial<ItemRow> = {}) => ({
  ...synced,
  id,
  type,
  number: 7,
  title,
  description: null,
  color: null,
  imageFileId: null,
  ownerUserId: 'u-ana',
  statusId: null,
  statusChangedAt: at,
  tags: [],
  originItemId: null,
  convertedToItemId: null,
  pinned: false,
  access: 'edit',
  createdAt: at,
  createdBy: 'u-ana',
  updatedAt: at,
  updatedBy: 'u-ana',
  ...extra,
})

describe('an item’s page (docs/01 §4.4)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: 'u-ana', changed: null })
    push.mockReset()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    await db
      .synced('statuses')
      .bulkPut([
        status('s-lead-new', 'lead', 'New', { isDefault: true, maxDays: 30 }),
        status('s-lead-won', 'lead', 'Won', { sortOrder: 40, category: 'closed', onConvert: true }),
        status('s-project-draft', 'project', 'Draft', { isDefault: true }),
      ])
    await db.synced('persons').put({ ...synced, id: 'p1', displayName: 'Petra Partner', isActive: true })
    await db.synced('items').bulkPut([
      item('l1', 'lead', 'ACME deal', {
        statusId: 's-lead-new',
        leadOrganisation: 'ACME AG',
        leadValue: 120000,
        leadCurrency: 'CHF',
        leadNextActionDue: '2026-10-15',
      }),
      item('p9', 'project', 'Website relaunch', { number: 9, statusId: 's-project-draft' }),
    ])
    await db.synced('assignments').put({
      ...synced,
      id: 'a1',
      itemId: 'l1',
      milestoneId: null,
      personId: 'p1',
      role: 'Contact',
      sortOrder: 'a0',
    })
    await db.synced('item_links').bulkPut([
      { ...synced, id: 'k1', fromItemId: 'l1', toItemId: 'p9', relation: 'related' },
      { ...synced, id: 'k2', fromItemId: 'l1', toItemId: 'not-here', relation: 'depends_on' },
    ])
  })
  afterEach(async () => {
    for (const w of mounted.splice(0)) w.unmount()
    vi.unstubAllGlobals()
    setRepoContext({ userId: null })
    useDatabase(null)
    await db.delete()
  })

  function open(props: { type: ItemRow['type']; id: string; tab?: string }, rights: Record<string, string>) {
    const pinia = createPinia()
    setActivePinia(pinia)
    useSession().set({
      user: { id: 'u-ana', displayName: 'Ana', groupIds: [], isAdmin: false, rights, personId: null },
      flags: { mustChangePassword: false, totpSetupRequired: false },
      session: { totpDue: false },
    } as unknown as MeResponse)
    const wrapper = mount(ItemView, {
      props,
      attachTo: document.body,
      global: {
        plugins: [
          [PrimeVue, { unstyled: true }],
          ToastService,
          ConfirmationService,
          pinia,
          [VueQueryPlugin, { queryClient: new QueryClient() }],
        ],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { props: ['to'], template: '<a><slot /></a>' } },
      },
    })
    mounted.push(wrapper)
    return wrapper
  }

  const button = (name: string) =>
    [...document.body.querySelectorAll('button')].find(
      (b) =>
        b.getAttribute('aria-label') === name ||
        b.getAttribute('aria-label')?.startsWith(`${name}: `) ||
        b.textContent?.trim() === name,
    )

  it('shows a lead with its fixed fields, status with overdue, persons, and offers the conversion', async () => {
    const wrapper = open({ type: 'lead', id: 'l1' }, { Leads: 'Create', Projects: 'Create' })
    await until(() => wrapper.text().includes('ACME AG'), 'the lead')
    await until(() => wrapper.text().includes('Petra Partner'), 'the person')
    const text = wrapper.text()
    expect(wrapper.find('h1').text()).toBe('ACME deal')
    expect(text).toContain('L-7')
    expect(text).toContain('New')
    expect(text).toContain('Overdue')
    expect(text).toContain('Organisation')
    expect(text).toContain('CHF')
    expect(text).toContain('Next action due')
    expect(text).toContain('Contact')
    expect(button('Convert to project')).toBeDefined()
    expect(button('Edit description')).toBeDefined()
    expect(button('Edit Organisation')?.disabled).toBe(false)
  })

  it('is read-only with read access: no edit, no conversion', async () => {
    await db.synced('items').put(item('l1', 'lead', 'ACME deal', { statusId: 's-lead-new', access: 'read' }))
    const wrapper = open({ type: 'lead', id: 'l1' }, { Leads: 'Create', Projects: 'Create' })
    await until(() => wrapper.text().includes('Read only'), 'the read-only lead')
    expect(button('Convert to project')).toBeUndefined()
    expect(button('Edit description')).toBeUndefined()
    expect(button('Assign person')).toBeUndefined()
    expect(document.body.querySelector('button[aria-label^="Edit Title"]')).toBeNull()
  })

  it('lists links both ways on the Links tab, an unreadable target as restricted', async () => {
    const wrapper = open({ type: 'lead', id: 'l1', tab: 'links' }, { Leads: 'Create' })
    await until(() => wrapper.text().includes('Website relaunch'), 'the links')
    expect(wrapper.text()).toContain('related to')
    expect(wrapper.text()).toContain('depends on')
    expect(wrapper.text()).toContain('Restricted')
    const project = open({ type: 'project', id: 'p9', tab: 'links' }, {})
    await until(() => project.text().includes('ACME deal'), 'the incoming link')
  })

  it('has a History tab only with History: View (docs/11 §2.5)', async () => {
    const tabs = (w: ReturnType<typeof open>) => w.findAll('a').map((a) => a.text())
    const without = open({ type: 'lead', id: 'l1', tab: 'history' }, { Leads: 'Create' })
    await until(() => without.text().includes('ACME AG'), 'the lead')
    expect(tabs(without)).not.toContain('History')
    expect(without.text()).toContain('Organisation')
    const withRight = open({ type: 'lead', id: 'l1' }, { Leads: 'Create', History: 'View' })
    await until(() => withRight.text().includes('ACME AG'), 'the lead')
    expect(tabs(withRight)).toContain('History')
  })

  it('is read-only with report access, says so, and has the reader’s tabs (doc 15 §2.1, §2.3)', async () => {
    await db
      .synced('items')
      .put(item('p9', 'project', 'Website relaunch', { statusId: 's-project-draft', access: 'report' }))
    const tabs = (w: ReturnType<typeof open>) => w.findAll('.tab-nav a, nav a').map((a) => a.text())
    const owner = open({ type: 'project', id: 'p9' }, {})
    await until(() => !!owner.find('[data-testid="report-access"]').exists(), 'the report tag')
    expect(owner.find('[data-testid="report-access"]').text()).toBe('Read and report')
    expect(owner.text()).not.toContain('Read only')
    expect(button('Edit description')).toBeUndefined()
    expect(button('Assign person')).toBeUndefined()
    expect(tabs(owner)).toEqual(expect.arrayContaining(['Overview', 'Milestones', 'Links', 'Maps']))
    expect(tabs(owner)).not.toContain('History')
    const withRight = open({ type: 'project', id: 'p9' }, { History: 'View' })
    await until(() => withRight.find('[data-testid="report-access"]').exists(), 'the report tag')
    expect(tabs(withRight)).toContain('History')
  })

  it('offers Share only with manage; below, the Overview’s Shared with says who has access (doc 20 decision #6)', async () => {
    const share = () =>
      [...document.body.querySelectorAll('button')].find((b) => /^Share · /.test(b.textContent!.trim()))
    for (const access of ['read', 'report', 'edit'] as const) {
      await db.synced('items').put(item('p9', 'project', 'Website relaunch', { statusId: 's-project-draft', access }))
      const wrapper = open({ type: 'project', id: 'p9' }, { Projects: 'Create' })
      await until(() => wrapper.text().includes('Shared with'), `the ${access} project`)
      expect(share(), access).toBeUndefined()
      wrapper.unmount()
    }
    await db
      .synced('items')
      .put(item('p9', 'project', 'Website relaunch', { statusId: 's-project-draft', access: 'manage' }))
    const manager = open({ type: 'project', id: 'p9' }, { Projects: 'Create' })
    await until(() => manager.text().includes('Shared with'), 'the managed project')
    expect(share()).toBeDefined()
  })

  it('converts the lead into a project on the device and opens it', async () => {
    const wrapper = open({ type: 'lead', id: 'l1' }, { Leads: 'Create', Projects: 'Create' })
    await until(() => !!button('Convert to project'), 'the button')
    button('Convert to project')!.click()
    await until(() => !!button('Convert'), 'the dialog')
    expect(document.body.textContent).toContain('moves to Won')
    button('Convert')!.click()
    await until(() => push.mock.calls.length > 0, 'the project page')
    const target = push.mock.calls[0]![0] as { name: string; params: { id: string } }
    expect(target.name).toBe('project')
    const project = (await db.synced('items').get(target.params.id)) as unknown as ItemRow
    expect(project).toMatchObject({
      type: 'project',
      title: 'ACME deal',
      originItemId: 'l1',
      statusId: 's-project-draft',
    })
    expect((await db.synced('items').get('l1'))?.statusId).toBe('s-lead-won')
    expect(await db.synced('assignments').where('itemId').equals(project.id).count()).toBe(1)
    await flushPromises()
    expect(wrapper.exists()).toBe(true)
  })

  it('duplicates the lead from the ⋯ menu – with edit and Leads: Create only – and opens the copy (doc 23 §6)', async () => {
    const menuItems = async () => {
      button('More lead actions')!.click()
      await until(() => !!document.body.querySelector('[role="menuitem"]'), 'the menu')
      return [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    }
    // Without Leads: Create, nothing to duplicate (and with edit only, nothing to delete): no menu.
    const without = open({ type: 'lead', id: 'l1' }, { Projects: 'Create' })
    await until(() => document.body.textContent!.includes('ACME deal'), 'the lead')
    expect(button('More lead actions')).toBeUndefined()
    without.unmount()

    open({ type: 'lead', id: 'l1' }, { Leads: 'Create' })
    await until(() => !!button('More lead actions'), 'the menu button')
    const entry = (await menuItems()).find((m) => m.textContent?.trim() === 'Duplicate…')!
    ;(entry.querySelector('a, div') as HTMLElement | null)?.click()
    await until(() => !!document.body.querySelector<HTMLInputElement>('#duplicate-title'), 'the dialog')
    expect(document.body.querySelector<HTMLInputElement>('#duplicate-title')!.value).toBe('Copy of ACME deal')
    expect(document.body.querySelector('#duplicate-milestones')).toBeNull()
    expect(document.body.querySelector<HTMLInputElement>('#duplicate-persons')!.checked).toBe(false)
    button('Duplicate')!.click()
    await until(() => push.mock.calls.length > 0, 'the copy’s page')
    const target = push.mock.calls[0]![0] as { name: string; params: { id: string } }
    expect(target.name).toBe('lead')
    expect(await db.synced('items').get(target.params.id)).toMatchObject({
      type: 'lead',
      title: 'Copy of ACME deal',
      leadOrganisation: 'ACME AG',
      statusId: 's-lead-new',
      originItemId: null,
    })
    expect(await db.synced('assignments').where('itemId').equals(target.params.id).count()).toBe(0)
    expect(await db.synced('item_links').where('fromItemId').equals(target.params.id).count()).toBe(2)
  })

  it('shows an initiative with its form, who submitted it when, no Reports and Milestones, its status by Manage only', async () => {
    await db.synced('statuses').put(status('s-sub', 'initiative', 'Submitted', { isDefault: true, maxDays: 14 }))
    await db
      .synced('persons')
      .put({ ...synced, id: 'p-ana', displayName: 'Ana Muster', userId: 'u-ana', isActive: true })
    await db
      .synced('initiative_forms')
      .put({ ...synced, id: 'form-ai', name: 'AI use case proposal', isArchived: false })
    await db.synced('items').put(
      item('in4', 'initiative', 'Invoice recognition', {
        number: 4,
        statusId: 's-sub',
        initiativeFormId: 'form-ai',
        access: 'manage',
      }),
    )
    const tabs = (w: ReturnType<typeof open>) => w.findAll('.tab-nav a').map((a) => a.text())
    const submitter = open({ type: 'initiative', id: 'in4' }, { Initiatives: 'Create', History: 'View' })
    await until(() => submitter.find('[data-testid="initiative-form"]').exists(), 'the form tag')
    expect(submitter.find('[data-testid="initiative-form"]').text()).toBe('AI use case proposal')
    const text = submitter.text()
    expect(text).toContain('IN-4')
    expect(text).toContain('Submitted by')
    expect(text).toContain('Submitted on')
    expect(text).not.toContain('Owner')
    await until(() => submitter.text().includes('Ana Muster'), 'the submitter')
    expect(tabs(submitter)).toEqual(['Overview', 'Meetings', 'Comments', 'Links', 'Maps', 'History'])
    expect(button('Convert to project')).toBeUndefined()
    // The submitter edits it as its owner, but the status takes Initiatives: Triage (doc 20 §6.5).
    expect(button('Edit description')).toBeDefined()
    expect(submitter.find('.status-select').exists()).toBe(false)
    const triage = open({ type: 'initiative', id: 'in4' }, { Initiatives: 'Triage' })
    await until(() => triage.find('[data-testid="initiative-form"]').exists(), 'the form tag')
    expect(triage.find('.status-select').exists()).toBe(true)
  })
  it('converts an initiative with Initiatives: Triage into a type the user may create: the dialog asks which (doc 20 §6.7)', async () => {
    await db
      .synced('statuses')
      .bulkPut([
        status('s-sub', 'initiative', 'Submitted', { isDefault: true }),
        status('s-acc', 'initiative', 'Accepted', { sortOrder: 30, category: 'closed', onConvert: true }),
        status('s-idea-new', 'idea', 'New', { isDefault: true }),
      ])
    await db.synced('items').put(
      item('in4', 'initiative', 'Invoice recognition', {
        number: 4,
        statusId: 's-sub',
        description: 'Read the invoices.',
        initiativeFormId: 'form-ai',
      }),
    )
    // Its submitter (no Manage) and a triager who may create nothing it becomes: no button.
    const refused: Record<string, string>[] = [
      { Initiatives: 'Create', Ideas: 'Create' },
      { Initiatives: 'Triage', Leads: 'Create' },
    ]
    for (const rights of refused) {
      const w = open({ type: 'initiative', id: 'in4' }, rights)
      await until(() => w.text().includes('IN-4'), 'the initiative')
      await flushPromises()
      expect(button('Convert…'), JSON.stringify(rights)).toBeUndefined()
      w.unmount()
    }
    open({ type: 'initiative', id: 'in4' }, { Initiatives: 'Triage', Ideas: 'Create', Notes: 'Create' })
    await until(() => !!button('Convert…'), 'the button')
    button('Convert…')!.click()
    await until(() => !!document.body.querySelector('[data-testid="convert-target"]'), 'the dialog')
    const dialog = () => document.body.querySelector('[role="dialog"]')!
    expect(dialog().textContent).toContain('Convert initiative')
    // Only the types the user may create: no Project.
    const choices = () => [...dialog().querySelectorAll('[data-testid="convert-target"] button')] as HTMLButtonElement[]
    expect(choices().map((b) => b.textContent?.trim())).toEqual(['Idea', 'Note'])
    expect(dialog().textContent).toContain('Idea title')
    expect(dialog().textContent).toContain('the sections and field values that apply to ideas')
    expect(dialog().textContent).toContain('moves to Accepted')
    expect(dialog().querySelector('#convert-status')).not.toBeNull()
    // A note: no status, the values as text.
    choices()[1]!.click()
    await until(() => dialog().textContent!.includes('Note title'), 'the note')
    expect(dialog().textContent).toContain('the description, then the submitted values as a list')
    expect(dialog().querySelector('#convert-status')).toBeNull()
    button('Convert')!.click()
    await until(() => push.mock.calls.length > 0, 'the note page')
    const target = push.mock.calls[0]![0] as { name: string; params: { id: string } }
    expect(target.name).toBe('note')
    const note = (await db.synced('items').get(target.params.id)) as unknown as ItemRow
    expect(note).toMatchObject({ type: 'note', title: 'Invoice recognition', originItemId: 'in4', statusId: null })
    expect(note.description).toBe('Read the invoices.\n\n## From initiative IN-4\n')
    expect((await db.synced('items').get('in4'))?.statusId).toBe('s-acc')
  })

  it('shows where an item came from – the chain of origins – and what an initiative became (doc 20 §6.7)', async () => {
    await db
      .synced('statuses')
      .bulkPut([
        status('s-sub', 'initiative', 'Submitted', { isDefault: true }),
        status('s-idea-new', 'idea', 'New', { isDefault: true }),
      ])
    await db
      .synced('items')
      .bulkPut([
        item('in4', 'initiative', 'Invoice recognition', { number: 4, statusId: 's-sub', convertedToItemId: 'i43' }),
        item('i43', 'idea', 'Invoice reader', { number: 43, statusId: 's-idea-new', originItemId: 'in4' }),
        item('p9', 'project', 'Website relaunch', { number: 9, statusId: 's-project-draft', originItemId: 'i43' }),
      ])
    const project = open({ type: 'project', id: 'p9' }, { Projects: 'Create' })
    await until(
      () =>
        project.find('[data-testid="origin"]').exists() &&
        project.find('[data-testid="origin"]').text().includes('IN-4'),
      'the chain',
    )
    expect(project.find('[data-testid="origin"]').text().replace(/\s+/g, ' ')).toBe(
      'idea I-43 Invoice reader, from initiative IN-4 Invoice recognition',
    )
    project.unmount()
    const initiative = open({ type: 'initiative', id: 'in4' }, { Initiatives: 'Triage', Ideas: 'Create' })
    await until(() => initiative.text().includes('Converted to I-43'), 'the tag')
    expect(button('Convert…')).toBeUndefined()
  })

  it('says who will look at a just submitted initiative, its key pending until the sync, until dismissed', async () => {
    await db.synced('statuses').put(status('s-sub', 'initiative', 'Submitted', { isDefault: true }))
    await db.synced('items').put({
      ...item('in9', 'initiative', 'Invoice recognition', { statusId: 's-sub', access: 'manage' }),
      number: null,
      _local: { serverRev: null, pending: true },
    } as never)
    submittedBanner.value = { itemId: 'in9', text: 'Submitted. Innovation team will look at it.' }
    const other = open({ type: 'initiative', id: 'in4' }, { Initiatives: 'Create' })
    await flushPromises()
    expect(other.find('[data-testid="submitted-banner"]').exists()).toBe(false)
    const wrapper = open({ type: 'initiative', id: 'in9' }, { Initiatives: 'Create' })
    await until(() => wrapper.find('[data-testid="submitted-banner"]').exists(), 'the banner')
    expect(wrapper.find('[data-testid="submitted-banner"]').text()).toContain(
      'Submitted. Innovation team will look at it.',
    )
    expect(wrapper.text()).toContain('IN-…')
    expect(wrapper.text()).toContain('Not synced yet')
    await wrapper.find('[data-testid="submitted-banner"] button').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="submitted-banner"]').exists()).toBe(false)
    expect(submittedBanner.value).toBeNull()
  })
})
