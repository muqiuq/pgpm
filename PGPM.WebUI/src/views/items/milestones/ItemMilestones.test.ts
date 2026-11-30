import { flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Checkbox from 'primevue/checkbox'
import ConfirmDialog from 'primevue/confirmdialog'
import ConfirmationService from 'primevue/confirmationservice'
import Select from 'primevue/select'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import MoreMenu from '@/components/MoreMenu.vue'
import { useDatabase } from '@/local/db'
import { createItem } from '@/local/items'
import { createMilestone, dodItemsOf } from '@/local/milestones'
import { repo, setRepoContext } from '@/local/repo'
import type { Access, ItemRow, MilestoneRow } from '@/local/rows'
import { memoryDb, until } from '@/test/memoryDb'
import { signIn } from '@/test/mountPage'
import { formatDay } from '@/views/items/itemList'
import ItemMilestones from './ItemMilestones.vue'

const { push, route } = vi.hoisted(() => ({
  push: vi.fn(),
  route: { query: {} as Record<string, string>, fullPath: '/projects/p/milestones' },
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }), useRoute: () => route }))
vi.stubGlobal('matchMedia', (query: string) => ({
  matches: false,
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
}))
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)

const ANA = '01970000-0000-7000-8000-00000000a001'

describe('the Milestones tab (docs/01 §11)', () => {
  let db: ReturnType<typeof memoryDb>
  let project: ItemRow
  let gate: MilestoneRow
  let prototype: MilestoneRow

  beforeEach(async () => {
    push.mockReset()
    route.query = {}
    // The milestones' persons ask the session whether a name links to the person's page (doc 22).
    signIn()
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: ANA, changed: null })
    project = await repo.transaction((tx) =>
      createItem(tx, { type: 'project', title: 'Chat bot', statusId: 's-poc', shares: [] }),
    )
    prototype = await createMilestone(repo, project.id, {
      kind: 'milestone',
      title: 'Prototype built',
      dueDate: '2020-01-10',
    })
    gate = await createMilestone(repo, project.id, {
      kind: 'gate',
      title: 'PoC decision',
      dueDate: '2099-03-01',
      dod: ['Result documented', 'Make or buy decided'],
    })
  })
  afterEach(async () => {
    setRepoContext({ userId: null })
    useDatabase(null)
    await db.delete()
  })

  function view(canEdit = true, access?: Access) {
    const item = access ? { ...project, access } : project
    const Host = defineComponent({
      setup: () => () => [h(ConfirmDialog), h(ItemMilestones, { item, canEdit })],
    })
    return mount(Host, {
      attachTo: document.body,
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, ConfirmationService],
        directives: { tooltip: Tooltip },
        stubs: { RouterLink: { template: '<a><slot /></a>' }, MarkdownView: true },
      },
    })
  }

  const settle = async (wrapper: ReturnType<typeof view>, check: () => boolean, what: string) =>
    until(async () => {
      await flushPromises()
      return check()
    }, what).then(() => wrapper)

  it('lists milestones in order on a timeline, marks the overdue one and counts the DoD', async () => {
    const wrapper = view()
    await settle(wrapper, () => wrapper.findAll('section.milestone').length === 2, 'the milestones')
    expect(wrapper.findAll('section.milestone').map((s) => s.find('.title').text())).toEqual([
      'Prototype built',
      'PoC decision',
    ])
    expect(wrapper.find('[data-testid="milestones-summary"]').text()).toBe('0 of 2 done')
    const timeline = wrapper.find('[data-testid="milestone-timeline"]')
    expect(timeline.findAll('.mark')).toHaveLength(2)
    expect(timeline.findAll('.mark.gate rect')).toHaveLength(1)
    expect(timeline.find('.mark.overdue').attributes('aria-label')).toContain('Prototype built')
    expect(wrapper.findAll('.overdue').some((o) => o.text().includes('Overdue'))).toBe(true)
    await settle(wrapper, () => wrapper.find('[data-testid="dod-progress"]').exists(), 'the DoD')
    expect(wrapper.find('[data-testid="dod-progress"]').text()).toBe('0 / 2')
    wrapper.unmount()
  })

  it('duplicates a gate from its ⋯ menu: *Copy of …* right after it, its criteria open (doc 23 §7)', async () => {
    const wrapper = view()
    await settle(wrapper, () => wrapper.findAll('section.milestone').length === 2, 'the milestones')
    const menu = wrapper.findAllComponents(MoreMenu)[1]!
    const entry = (menu.props('items') as { label: string; command: () => void }[]).find(
      (i) => i.label === 'Duplicate',
    )!
    entry.command()
    await settle(wrapper, () => wrapper.findAll('section.milestone').length === 3, 'the copy')
    expect(wrapper.findAll('section.milestone').map((s) => s.find('.title').text())).toEqual([
      'Prototype built',
      'PoC decision',
      'Copy of PoC decision',
    ])
    const progress = () => wrapper.findAll('section.milestone')[2]!.find('[data-testid="dod-progress"]')
    await settle(wrapper, () => progress().exists(), 'its DoD')
    expect(progress().text()).toBe('0 / 2')
    wrapper.unmount()
  })

  it('asks for a note before n/a, ticks a criterion and confirms done as an override', async () => {
    const wrapper = view()
    await settle(wrapper, () => wrapper.findAll('[data-testid^="dod-"] li').length === 2, 'the criteria')
    const [result, makeOrBuy] = await dodItemsOf(db, gate.id)

    const na = wrapper
      .findAll('button')
      .find((b) => b.attributes('aria-label') === 'n/a (not applicable): Make or buy decided')!
    await na.trigger('click')
    await flushPromises()
    const form = wrapper.find('form.note-edit')
    await form.trigger('submit')
    expect(form.text()).toContain('n/a needs a note')
    await form.find('input').setValue('Bought: no make option')
    await form.trigger('submit')
    await until(async () => (await db.synced('dod_items').get(makeOrBuy!.id))?.state === 'na', 'n/a saved')
    expect(await db.synced('dod_items').get(makeOrBuy!.id)).toMatchObject({ note: 'Bought: no make option' })

    const box = wrapper.findAllComponents(Checkbox).find((c) => c.props('inputId') === `dod-${result!.id}`)!
    box.vm.$emit('update:modelValue', true)
    await until(async () => (await db.synced('dod_items').get(result!.id))?.state === 'done', 'done saved')
    await settle(wrapper, () => wrapper.find('[data-testid="dod-progress"]').text() === '1 / 1', 'the progress')

    // The DoD is complete, but no decision is recorded: marking the gate done is an override.
    const card = wrapper.find(`[data-testid="milestone-${gate.id}"]`)
    const select = wrapper.findAllComponents(Select).find((s) => card.element.contains(s.element))!
    select.vm.$emit('update:modelValue', 'done')
    await settle(wrapper, () => !!document.body.textContent?.includes('No gate decision is recorded'), 'the confirm')
    expect(document.body.textContent).toContain('The change is recorded in the History.')
    const accept = [...document.body.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Mark done anyway'),
    )!
    accept.click()
    await until(async () => (await db.synced('milestones').get(gate.id))?.status === 'done', 'the gate done')
    wrapper.unmount()
  })

  it('marks a milestone with a complete DoD done without asking', async () => {
    const wrapper = view()
    await settle(wrapper, () => wrapper.findAll('section.milestone').length === 2, 'the milestones')
    const first = wrapper.findAll('section.milestone')[0]!
    const select = wrapper.findAllComponents(Select).find((s) => first.element.contains(s.element))!
    select.vm.$emit('update:modelValue', 'done')
    const id = first.attributes('data-testid')!.replace('milestone-', '')
    await until(async () => (await db.synced('milestones').get(id))?.status === 'done', 'done')
    await settle(wrapper, () => wrapper.find('[data-testid="milestones-summary"]').text() === '1 of 2 done', 'count')
    wrapper.unmount()
  })

  it('is read-only with read access', async () => {
    const wrapper = view(false, 'read')
    await settle(wrapper, () => wrapper.findAll('section.milestone').length === 2, 'the milestones')
    expect(wrapper.findAll('button').some((b) => b.text().includes('New milestone'))).toBe(false)
    expect(wrapper.findAllComponents(Select)).toHaveLength(0)
    expect(wrapper.findAllComponents(Checkbox).every((c) => c.props('disabled'))).toBe(true)
    expect(wrapper.find('form.add').exists()).toBe(false)
    wrapper.unmount()
  })

  it('lets a project owner (report access) fill out the milestones without planning them (doc 20 §4.8)', async () => {
    await db.synced('items').put({ ...project, access: 'report' })
    const wrapper = view(false, 'report')
    await settle(wrapper, () => wrapper.findAll('[data-testid^="dod-"] li').length === 2, 'the criteria')
    const label = (b: { attributes(name: string): string | undefined; text(): string }) =>
      b.attributes('aria-label') ?? b.text()
    const labels = wrapper.findAll('button').map(label)
    // Nothing that plans: no new milestone or criterion, no moving, removing, colour, description or persons.
    expect(
      labels.filter((l) => /New milestone|^Move |^Remove |Change the colour|Edit the description/.test(l)),
    ).toEqual([])
    expect(wrapper.find('form.add').exists()).toBe(false)
    expect(wrapper.findAllComponents(MoreMenu)).toHaveLength(0)
    // The plain milestone's status only – a gate's goes with its decision; every criterion ticks, with n/a and a note.
    const card = (m: MilestoneRow) => wrapper.find(`[data-testid="milestone-${m.id}"]`)
    const selects = wrapper.findAllComponents(Select)
    expect(selects).toHaveLength(1)
    expect(card(prototype).element.contains(selects[0]!.element)).toBe(true)
    expect(wrapper.findAllComponents(Checkbox).every((c) => !c.props('disabled'))).toBe(true)
    expect(labels).toContain('Note for Result documented')
    expect(labels).toContain('n/a (not applicable): Make or buy decided')

    const [result] = await dodItemsOf(db, gate.id)
    const box = wrapper.findAllComponents(Checkbox).find((c) => c.props('inputId') === `dod-${result!.id}`)!
    box.vm.$emit('update:modelValue', true)
    await until(async () => (await db.synced('dod_items').get(result!.id))?.state === 'done', 'the gate’s criterion')
    selects[0]!.vm.$emit('update:modelValue', 'in_progress')
    await until(async () => (await db.synced('milestones').get(prototype.id))?.status === 'in_progress', 'the status')
    wrapper.unmount()
  })

  describe('report on milestones (doc 20 §4.2)', () => {
    const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null }
    const report = (id: string, completes: string[], pending: boolean, reviewed = false) => ({
      ...synced,
      id,
      itemId: project.id,
      typeId: 'reached',
      title: `${id} reached`,
      summary: 'Done.',
      body: null,
      occurredOn: '2026-11-20',
      level: 1,
      statusLine: null,
      completesMilestones: completes,
      meetsCriteria: [],
      reviewState: reviewed ? 'reviewed' : 'pending',
      acceptedMilestones: reviewed ? completes : [],
      acceptedCriteria: [],
      createdAt: '2026-11-20T10:00:00Z',
      createdBy: ANA,
      updatedAt: '2026-11-20T10:00:00Z',
      updatedBy: ANA,
      _local: pending ? { serverRev: null, pending: true } : { serverRev: 1, pending: false },
    })
    const cardButtons = (wrapper: ReturnType<typeof view>) => wrapper.findAll('[data-testid="report-on-milestone"]')
    const menuLabels = (wrapper: ReturnType<typeof view>) =>
      wrapper.findAllComponents(MoreMenu).map((m) => (m.props('items') as { label: string }[]).map((i) => i.label))

    it('offers Report on with report access as buttons, to editors in the ⋯ menu, and nothing to readers', async () => {
      const owner = view(false, 'report')
      await settle(owner, () => cardButtons(owner).length === 2, 'the buttons')
      const header = owner.find('[data-testid="report-on-milestones"]')
      expect(header.text()).toBe('Report on milestones')
      await header.trigger('click')
      expect(push).toHaveBeenLastCalledWith({
        name: 'project-report-new',
        params: { id: project.id },
        query: { back: '/projects/p/milestones', milestones: '1' },
      })
      await owner.find(`[data-testid="milestone-${gate.id}"] [data-testid="report-on-milestone"]`).trigger('click')
      expect(push).toHaveBeenLastCalledWith({
        name: 'project-report-new',
        params: { id: project.id },
        query: { back: '/projects/p/milestones', milestone: gate.id },
      })
      // Done or cancelled: nothing to report on.
      await db.synced('milestones').update(prototype.id, { status: 'done' })
      await settle(owner, () => cardButtons(owner).length === 1, 'one button')
      expect(owner.findAllComponents(MoreMenu)).toHaveLength(0)
      owner.unmount()

      const editor = view(true)
      await settle(editor, () => editor.findAll('section.milestone').length === 2, 'the milestones')
      expect(editor.find('[data-testid="report-on-milestones"]').exists()).toBe(true)
      expect(cardButtons(editor)).toHaveLength(0)
      expect(menuLabels(editor)).toEqual([
        ['Duplicate', 'Delete milestone…'],
        ['Report on this milestone', 'Duplicate', 'Delete gate…'],
      ])
      editor.unmount()

      const reader = view(false, 'read')
      await settle(reader, () => reader.findAll('section.milestone').length === 2, 'the milestones')
      expect(reader.find('[data-testid="report-on-milestones"]').exists()).toBe(false)
      expect(cardButtons(reader)).toHaveLength(0)
      reader.unmount()
    })

    it('says which report’s review completed a milestone, and that one reporting it done waits for the sync or its review', async () => {
      await db.synced('milestones').update(prototype.id, { status: 'done' })
      await db
        .synced('status_reports')
        .bulkPut([report('Prototype', [prototype.id], false, true), report('Gate', [gate.id], true)] as never[])
      const wrapper = view(false, 'report')
      await settle(wrapper, () => wrapper.find('[data-testid="by-report"]').exists(), 'by report')
      const done = wrapper.find(`[data-testid="milestone-${prototype.id}"]`)
      expect(done.find('[data-testid="by-report"]').text().replace(/\s+/g, ' ')).toBe(
        `by report Prototype reached · ${formatDay('2026-11-20')}`,
      )
      const waiting = wrapper.find(`[data-testid="milestone-${gate.id}"]`)
      expect(waiting.find('[data-testid="reported-pending"]').text()).toBe('Reported done – not synced yet')
      expect(done.find('[data-testid="reported-pending"]').exists()).toBe(false)
      // Synced, it waits for its review (doc 21 §4.5).
      await db.synced('status_reports').update('Gate', { _local: { serverRev: 1, pending: false } })
      await settle(wrapper, () => waiting.find('[data-testid="reported-awaiting"]').exists(), 'awaiting review')
      expect(waiting.find('[data-testid="reported-awaiting"]').text()).toBe('Reported done – awaiting review')
      wrapper.unmount()
    })

    it('selects the milestone a link names', async () => {
      route.query = { milestone: gate.id }
      const wrapper = view(false, 'report')
      const card = () => wrapper.find(`[data-testid="milestone-${gate.id}"]`)
      await settle(wrapper, () => card().exists() && card().classes().includes('selected'), 'selected')
      wrapper.unmount()
    })
  })
})
