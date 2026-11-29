import Toast from 'primevue/toast'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useDatabase, type PgpmDb } from '@/local/db'
import { setRepoContext } from '@/local/repo'
import type { FieldDefinitionRow, ItemRow, PersonRow } from '@/local/rows'
import { fields, seedConfig, seedInitiatives } from '@/test/configFixture'
import { memoryDb, until } from '@/test/memoryDb'
import { button, menuItem, mountPage } from '@/test/mountPage'
import ItemSections from '@/components/items/ItemSections.vue'
import RequestDialog from './RequestDialog.vue'

const { requestable } = vi.hoisted(() => ({ requestable: vi.fn() }))
vi.mock('@/api/sync', async (original) => ({
  ...(await original<typeof import('@/api/sync')>()),
  requestsApi: { requestable },
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

const ANNA = '01970000-0000-7000-8000-00000000a001'
const CLARA = '01970000-0000-7000-8000-00000000c001'
const P_CLARA = 'p-clara'
const P_BEN = 'p-ben'
const ITEM = 'i-project'
const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, createdBy: null, updatedBy: null }
const at = '2026-11-28T09:00:00.000Z'
const local = { _local: { serverRev: 1, pending: false } }
const row = (values: Record<string, unknown>) => ({ ...synced, createdAt: at, updatedAt: at, ...values, ...local })
const person = (id: string, displayName: string, userId: string | null) =>
  row({ id, displayName, userId, source: 'manual', isActive: true, email: null }) as unknown as PersonRow

/** The *Value* section with its number required. */
const required: FieldDefinitionRow = { ...fields.find((f) => f.key === 'business_value_chf')!, required: true }

describe('form requests in the item’s sections (doc 17 §2.1–§2.3)', () => {
  let db: PgpmDb

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    requestable.mockReset()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    // jsdom has no ResizeObserver, which the auto-resizing Textarea uses.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    await seedConfig(db)
    await db.synced('field_definitions').put({ ...required, ...local } as never)
    await db
      .synced('persons')
      .bulkPut([
        person(P_CLARA, 'Clara Roth', CLARA),
        person(P_BEN, 'Ben Manual', null),
        person('p-anna', 'Anna Muster', ANNA),
      ] as never[])
    await db.synced('assignment_roles').put(
      row({
        id: 'r-po',
        name: 'Project owner',
        sortOrder: 40,
        isArchived: false,
        grants: 'report',
        receivesRequests: true,
      }) as never,
    )
    await db.synced('items').put(
      row({
        id: ITEM,
        type: 'project',
        number: 12,
        title: 'Invoice bot',
        access: 'manage',
        ownerUserId: ANNA,
        statusId: null,
      }) as never,
    )
    await db
      .synced('item_sections')
      .put(row({ id: 'is-1', itemId: ITEM, sectionId: 'sec-value', sortOrder: 10 }) as never)
    await db.synced('assignments').bulkPut([
      row({
        id: 'a1',
        itemId: ITEM,
        milestoneId: null,
        personId: P_CLARA,
        role: 'Project owner',
        roleId: 'r-po',
        sortOrder: 'a0',
      }),
      row({
        id: 'a2',
        itemId: ITEM,
        milestoneId: null,
        personId: P_BEN,
        role: 'Contact',
        roleId: null,
        sortOrder: 'a1',
      }),
    ] as never[])
  })
  afterEach(async () => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    setRepoContext({ userId: null })
    useDatabase(null)
    await db.delete()
  })

  const item = async () => (await db.synced('items').get(ITEM)) as unknown as ItemRow
  const request = (values: Record<string, unknown> = {}) =>
    db.synced('form_requests').put(
      row({
        id: 'fr-1',
        itemId: ITEM,
        sectionId: 'sec-value',
        personId: P_CLARA,
        message: 'The savings for 2027, please.',
        dueOn: '2026-12-05',
        state: 'open',
        submittedAt: null,
        submittedBy: null,
        endedWhy: null,
        revision: null,
        createdBy: ANNA,
        ...values,
      }) as never,
    )
  const section = () => document.body.querySelector('[data-testid="section-sec-value"]') as HTMLElement | null

  it('asks the project owner: the dialog preselects them, greys out who can’t be asked, and queues the request', async () => {
    requestable.mockResolvedValue([
      { personId: P_CLARA, reason: null },
      { personId: P_BEN, reason: 'no_account' },
    ])
    setRepoContext({ userId: ANNA })
    const wrapper = mountPage(ItemSections, { item: await item(), canEdit: true }, { id: ANNA, personId: 'p-anna' })
    await until(() => !!section(), 'the section')
    ;(section()!.querySelector('[aria-label="More actions for Value"]') as HTMLElement).click()
    await until(() => !!menuItem('Request from project owner…'), 'the menu')
    ;(menuItem('Request from project owner…')!.firstElementChild as HTMLElement).click()
    await until(() => !!document.body.querySelector('[data-testid="request-person-p-clara"]'), 'the dialog')
    await until(() => requestable.mock.calls.length === 1, 'the online check')
    const choice = (id: string) => document.body.querySelector(`[data-testid="request-person-${id}"]`)!
    await until(() => (choice(P_CLARA).querySelector('input') as HTMLInputElement).checked, 'Clara preselected')
    expect(choice(P_BEN).textContent).toContain('(no account)')
    expect((choice(P_BEN).querySelector('input') as HTMLInputElement).disabled).toBe(true)
    const message = document.body.querySelector('textarea') as HTMLTextAreaElement
    message.value = 'Before the review board'
    message.dispatchEvent(new Event('input'))
    button('Send request')!.click()
    await until(async () => (await db.outbox.count()) === 1, 'the request queued')
    const [insert] = await db.outbox.toArray()
    expect([insert!.table, insert!.op, insert!.row]).toEqual([
      'form_requests',
      'insert',
      expect.objectContaining({ personId: P_CLARA, sectionId: 'sec-value', message: 'Before the review board' }),
    ])
    await until(() => !!section()?.querySelector('[data-testid="request-state"]'), 'the header state')
    expect(section()!.querySelector('[data-testid="request-state"]')!.textContent).toBe(
      'Requested from Clara Roth · open',
    )
    wrapper.unmount()
  })

  it('asks an initiative’s submitter for more: Request from submitter…, the submitter preselected (doc 20 §6.2)', async () => {
    await seedInitiatives(db)
    requestable.mockResolvedValue([{ personId: P_CLARA, reason: null }])
    const initiative = 'i-initiative'
    await db.synced('items').put(
      row({
        id: initiative,
        type: 'initiative',
        number: 7,
        title: 'Invoice recognition',
        access: 'edit',
        ownerUserId: CLARA,
        statusId: 's-initiative-submitted',
        initiativeFormId: 'form-ai',
      }) as never,
    )
    await db
      .synced('item_sections')
      .put(row({ id: 'is-2', itemId: initiative, sectionId: 'sec-proposal', sortOrder: 10 }) as never)
    await db.synced('assignments').put(
      row({
        id: 'a3',
        itemId: initiative,
        milestoneId: null,
        personId: P_CLARA,
        role: 'Submitter',
        roleId: 'role-submitter',
        sortOrder: 'a0',
      }) as never,
    )
    setRepoContext({ userId: ANNA })
    const current = (await db.synced('items').get(initiative)) as unknown as ItemRow
    const wrapper = mountPage(ItemSections, { item: current, canEdit: true }, { id: ANNA, personId: 'p-anna' })
    const proposal = () => document.body.querySelector('[data-testid="section-sec-proposal"]') as HTMLElement | null
    await until(() => !!proposal(), 'the section')
    ;(proposal()!.querySelector('[aria-label="More actions for Proposal"]') as HTMLElement).click()
    await until(() => !!menuItem('Request from submitter…'), 'the menu')
    ;(menuItem('Request from submitter…')!.firstElementChild as HTMLElement).click()
    const choice = () => document.body.querySelector(`[data-testid="request-person-${P_CLARA}"]`)
    await until(() => !!choice(), 'the dialog')
    await until(() => (choice()!.querySelector('input') as HTMLInputElement).checked, 'the submitter preselected')
    expect(choice()!.textContent).toContain('Submitter')
    wrapper.unmount()
  })

  it('offline, greys out only who has no account (the server checks the rest)', async () => {
    requestable.mockRejectedValue(new Error('offline'))
    const wrapper = mountPage(
      RequestDialog,
      { item: await item(), section: (await db.synced('sections').get('sec-value'))!, visible: true },
      {},
    )
    const choice = (id: string) => document.body.querySelector(`[data-testid="request-person-${id}"]`)
    await until(() => !!choice(P_CLARA), 'the persons')
    expect(choice(P_CLARA)!.textContent).not.toContain('(')
    expect(choice(P_BEN)!.textContent).toContain('(no account)')
    wrapper.unmount()
  })

  it('shows the requested person the banner: progress over the required fields, Submit refused until they are filled', async () => {
    await db.synced('items').update(ITEM, { access: 'report' } as never)
    await request()
    setRepoContext({ userId: CLARA })
    const current = await item()
    const WithToasts = defineComponent({ render: () => [h(ItemSections, { item: current, canEdit: false }), h(Toast)] })
    const wrapper = mountPage(WithToasts, {}, { id: CLARA, personId: P_CLARA })
    const banner = () => section()?.querySelector('[data-testid="request-banner"]') as HTMLElement | null
    await until(() => !!banner(), 'the banner')
    expect(banner()!.textContent).toContain('asked you to fill out this section by')
    expect(banner()!.textContent).toContain('“The savings for 2027, please.”')
    expect(banner()!.querySelector('[data-testid="request-progress"]')!.textContent).toBe(
      '0 of 1 required field filled',
    )
    // The fields are editable for her now, the item itself not.
    expect(
      section()!.querySelector(
        'dd[data-field="business_value_chf"] button[aria-label^="Edit Estimated business value"]',
      ),
    ).not.toBeNull()
    expect(section()!.querySelector('[aria-label="Read-only for you"]')).toBeNull()
    ;(banner()!.querySelector('button') as HTMLElement).click()
    await until(() => document.body.textContent!.includes('Not submitted yet'), 'the refusal')
    expect(document.body.textContent).toContain('This required field has no value yet: Estimated business value.')
    expect(await db.outbox.count()).toBe(0)

    await db.synced('field_values').put(row({ id: 'v1', itemId: ITEM, fieldId: required.id, value: 120000 }) as never)
    await until(() => banner()!.textContent!.includes('1 of 1 required field filled'), 'the progress')
    ;(banner()!.querySelector('button') as HTMLElement).click()
    await until(async () => (await db.outbox.count()) === 1, 'the submission queued')
    const [patch] = await db.outbox.toArray()
    expect([patch!.table, patch!.changes]).toEqual(['form_requests', { state: { old: 'open', new: 'submitted' } }])
    await until(() => !banner(), 'the banner gone')
    wrapper.unmount()
  })

  it('gives the requester Edit, Cancel and – after the submission – Request again, with the revision in the header', async () => {
    await request({ state: 'submitted', submittedAt: new Date().toISOString(), submittedBy: CLARA, revision: 2 })
    const wrapper = mountPage(
      ItemSections,
      { item: await item(), canEdit: true },
      { id: ANNA, personId: 'p-anna', rights: { History: 'View' } },
    )
    await until(() => !!section()?.querySelector('[data-testid="request-state"]'), 'the state')
    expect(section()!.querySelector('[data-testid="request-state"]')!.textContent).toMatch(
      /^Revision 2 submitted by Clara Roth on .+ · History$/,
    )
    ;(section()!.querySelector('[aria-label="More actions for Value"]') as HTMLElement).click()
    await until(() => !!menuItem('Request again…'), 'the menu')
    expect(menuItem('Edit request…')).toBeUndefined()
    wrapper.unmount()

    await request({ id: 'fr-2' })
    const again = mountPage(ItemSections, { item: await item(), canEdit: true }, { id: ANNA, personId: 'p-anna' })
    await until(
      () => !!section()?.querySelector('[data-testid="request-state"]')?.textContent?.startsWith('Requested from'),
      'open again',
    )
    ;(section()!.querySelector('[aria-label="More actions for Value"]') as HTMLElement).click()
    await until(() => !!menuItem('Edit request…'), 'the menu')
    expect(menuItem('Cancel request')).toBeDefined()
    expect(menuItem('Request again…')).toBeUndefined()
    again.unmount()
  })
})
