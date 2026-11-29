import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeResponse } from '@/api/auth'
import { formatDayTime } from '@/format'
import { useDatabase } from '@/local/db'
import { fieldLabel } from '@/local/lookups'
import { clearEditing, receiveEditing } from '@/local/presence'
import { setRepoContext } from '@/local/repo'
import type { ItemRow, Stored } from '@/local/rows'
import { useSession } from '@/stores/session'
import { memoryDb, until } from '@/test/memoryDb'
import StatusLineBox from './StatusLineBox.vue'

const { start, stop } = vi.hoisted(() => ({
  start: vi.fn(() => Promise.resolve()),
  stop: vi.fn(() => Promise.resolve()),
}))
vi.mock('@/api/sync', async (original) => ({
  ...(await original<typeof import('@/api/sync')>()),
  editingApi: { start, stop },
}))

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }
const at = '2026-11-27T13:32:00.000000Z'

function project(extra: Partial<ItemRow> = {}): Stored<ItemRow> {
  return {
    ...synced,
    id: 'p42',
    type: 'project',
    number: 42,
    title: 'Invoice capture with AI',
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
    leadOrganisation: null,
    leadValue: null,
    leadCurrency: null,
    leadProbability: null,
    leadDecisionDate: null,
    leadNextAction: null,
    leadNextActionDue: null,
    leadSource: null,
    projectTemplateId: null,
    projectStartDate: null,
    projectEndDate: null,
    statusLine: null,
    statusLineChangedAt: null,
    statusLineChangedBy: null,
    access: 'edit',
    createdAt: at,
    createdBy: 'u-ana',
    updatedAt: at,
    updatedBy: 'u-ana',
    ...extra,
  }
}

describe('a project’s status line (doc 10 §2.1)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: 'u-ana', changed: null })
    start.mockClear()
    stop.mockClear()
    await db.synced('persons').bulkPut([
      { ...synced, id: 'person-ana', userId: 'u-ana', displayName: 'Ana Muster', isActive: true },
      { ...synced, id: 'person-ben', userId: 'u-ben', displayName: 'Ben Beispiel', isActive: true },
    ])
  })
  afterEach(async () => {
    for (const w of mounted.splice(0)) w.unmount()
    await new Promise((resolve) => setTimeout(resolve, 5))
    clearEditing()
    setRepoContext({ userId: null })
    useDatabase(null)
    await db.delete()
  })

  async function show(item: Stored<ItemRow>, canEdit = true, canReport = false) {
    await db.synced('items').put(item)
    const pinia = createPinia()
    setActivePinia(pinia)
    useSession().set({
      user: { id: 'u-ana', displayName: 'Ana Muster', groupIds: [], isAdmin: false, rights: {}, personId: null },
      flags: { mustChangePassword: false, totpSetupRequired: false },
      session: { totpDue: false },
    } as unknown as MeResponse)
    const wrapper = mount(StatusLineBox, {
      props: { item, canEdit, canReport },
      attachTo: document.body,
      global: { plugins: [[PrimeVue, { unstyled: true }], ToastService, pinia], directives: { tooltip: Tooltip } },
    })
    mounted.push(wrapper)
    await flushPromises()
    return wrapper
  }

  const stored = async () => (await db.synced('items').get('p42')) as Stored<ItemRow>

  it('adds one with Add: saved on the device, trimmed, announced while edited; who and when wait for the server', async () => {
    const box = await show(project())
    expect(box.text()).toContain('No status line yet')
    expect(box.text()).toContain('Its status is the lifecycle state')
    await box.find('button[aria-label="Add status line"]').trigger('click')
    const input = box.find('input')
    expect(input.attributes('maxlength')).toBe('200')
    expect(document.activeElement).toBe(input.element)
    expect(start).toHaveBeenCalledWith('p42', 'status_line')
    await input.setValue('  Waiting for the vendor’s contract, PoC starts on 3 Dec  ')
    await input.trigger('keydown', { key: 'Enter' })
    await until(async () => (await stored()).statusLine !== null, 'the saved line')
    const row = await stored()
    expect(row.statusLine).toBe('Waiting for the vendor’s contract, PoC starts on 3 Dec')
    expect(await db.outbox.toArray()).toMatchObject([
      { table: 'items', id: 'p42', op: 'patch', changes: { statusLine: { old: null, new: row.statusLine } } },
    ])
    expect(stop).toHaveBeenCalledWith('p42', 'status_line')
    await box.setProps({ item: row })
    expect(box.text()).toContain('Waiting for the vendor’s contract')
    expect(box.text()).toContain('Not synced yet')
    expect(box.find('button[aria-label="Add status line"]').exists()).toBe(false)
  })

  it('shows who wrote it when; Esc keeps it, an empty text removes it', async () => {
    const line = 'Pilot live in two branches'
    const box = await show(project({ statusLine: line, statusLineChangedBy: 'u-ben', statusLineChangedAt: at }))
    expect(box.text()).toContain(line)
    await until(() => box.text().includes('Ben Beispiel'), 'the author’s name')
    expect(box.text()).toContain(`Ben Beispiel · ${formatDayTime(at)}`)
    expect(box.find('time').attributes('datetime')).toBe(at)

    await box.find(`button[aria-label="Edit Status line: ${line}"]`).trigger('click')
    await box.find('input').setValue('Something else')
    await box.find('input').trigger('keydown', { key: 'Escape' })
    expect(box.find('input').exists()).toBe(false)
    expect(await db.outbox.count()).toBe(0)

    await box.find(`button[aria-label="Edit Status line: ${line}"]`).trigger('click')
    await box.find('input').setValue('   ')
    await box.find('input').trigger('keydown', { key: 'Enter' })
    await until(async () => (await stored()).statusLine === null && (await db.outbox.count()) === 1, 'the removed line')
  })

  it('refuses more than one line and more than 200 characters, as the server would', async () => {
    const box = await show(project())
    await box.find('button[aria-label="Add status line"]').trigger('click')
    for (const [text, reason] of [
      ['A\ttab', 'One line, without line breaks.'],
      ['x'.repeat(201), 'At most 200 characters.'],
    ]) {
      await box.find('input').setValue(text)
      await box.find('input').trigger('keydown', { key: 'Enter' })
      await until(() => box.find('[role="alert"]').exists(), reason!)
      expect(box.find('[role="alert"]').text()).toBe(reason)
    }
    expect(await db.outbox.count()).toBe(0)
  })

  it('is read-only for readers, and not there for them without a line', async () => {
    const box = await show(
      project({ statusLine: 'On hold', statusLineChangedBy: 'u-ben', statusLineChangedAt: at }),
      false,
    )
    expect(box.text()).toContain('On hold')
    expect(box.find('button.shown').attributes('disabled')).toBeDefined()
    expect(box.find('button[aria-label^="Edit"]').exists()).toBe(false)
    box.unmount()
    mounted.pop()
    const none = await show(project(), false)
    expect(none.find('[data-testid="status-line"]').exists()).toBe(false)
  })

  it('stays for a user who may only report, with Report on this project while there is no line (doc 20 §4.1)', async () => {
    const box = await show(project({ access: 'report' }), false, true)
    expect(box.find('[data-testid="status-line"]').exists()).toBe(true)
    expect(box.text()).toContain('No status line yet')
    expect(box.text()).toContain('a status report can set it')
    expect(box.find('button[aria-label="Add status line"]').exists()).toBe(false)
    await box.find('[data-testid="report-on"]').trigger('click')
    expect(box.emitted('report')).toHaveLength(1)
    await box.setProps({ item: project({ access: 'report', statusLine: 'On hold' }) })
    expect(box.text()).toContain('On hold')
    expect(box.find('[data-testid="report-on"]').exists()).toBe(false)
  })

  it('says who else is editing the line, not the description, and never oneself', async () => {
    const box = await show(project({ statusLine: 'On hold' }))
    receiveEditing({ type: 'editing', itemId: 'p42', target: 'status_line', userId: 'u-ben', user: 'Ben Beispiel' })
    receiveEditing({ type: 'editing', itemId: 'p42', target: 'description', userId: 'u-cleo', user: 'Cleo' })
    receiveEditing({ type: 'editing', itemId: 'p42', target: 'status_line', userId: 'u-ana', user: 'Ana Muster' })
    await flushPromises()
    expect(box.text()).toContain('Ben Beispiel is editing')
    expect(box.text()).not.toContain('Cleo')
    expect(box.text()).not.toContain('Ana Muster is editing')
    receiveEditing({ type: 'editing_end', itemId: 'p42', target: 'status_line', userId: 'u-ben', user: 'Ben Beispiel' })
    await flushPromises()
    expect(box.text()).not.toContain('is editing')
  })

  it('is called Status line in the conflict dialog and the History', () => {
    expect(fieldLabel('items', 'statusLine', 'project')).toBe('Status line')
  })
})
