import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useDatabase } from '@/local/db'
import { newDraftKey } from '@/local/reports'
import { setRepoContext } from '@/local/repo'
import { useSession } from '@/stores/session'
import { memoryDb, until } from '@/test/memoryDb'
import { signIn } from '@/test/mountPage'
import ReportEditView from './ReportEditView.vue'

const { push, replace, route } = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  route: { query: {} as Record<string, string> },
}))
vi.mock('vue-router', () => ({
  useRoute: () => route,
  useRouter: () => ({ push, replace }),
  onBeforeRouteLeave: () => {},
}))

/** The editor as far as this page needs it: the text, the details, Save (the real one is MarkdownEditor's tests'). */
const EditorStub = defineComponent({
  name: 'MarkdownEditor',
  props: {
    modelValue: { type: String, default: '' },
    saveLabel: { type: String, default: 'Save' },
    detailsOpen: Boolean,
  },
  emits: ['update:modelValue', 'save', 'cancel', 'discarded', 'update:detailsOpen'],
  setup(props, { emit, slots, expose }) {
    expose({ saved: () => {} })
    return () =>
      h('div', [
        h('div', { class: 'title' }, slots.title?.()),
        h('textarea', {
          'data-testid': 'body',
          value: props.modelValue,
          onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLTextAreaElement).value),
        }),
        h('div', { class: 'details' }, slots.details?.()),
        h(
          'button',
          {
            'data-testid': 'save',
            onClick: () =>
              emit('save', { markdown: props.modelValue, base: '', revision: null, overwrite: false, close: true }),
          },
          props.saveLabel,
        ),
      ])
  },
})

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }
const at = '2026-11-20T10:00:00Z'
const project = (access = 'report') => ({
  ...synced,
  id: 'p1',
  type: 'project',
  number: 42,
  title: 'Invoice capture',
  access,
  statusLine: 'Pilot in two branches',
})
const type = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  ...synced,
  id,
  name,
  description: null,
  icon: 'pi-clock',
  color: '#d97706',
  appliesTo: ['idea', 'lead', 'project'],
  needsAttention: false,
  bodyTemplate: null,
  sortOrder: 10,
  isArchived: false,
  ...extra,
})

describe('writing a report (doc 16 §2.2)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: 'u-ana', changed: null })
    push.mockReset()
    replace.mockReset()
    route.query = {}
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
    await db.synced('items').put(project() as never)
    await db.synced('report_types').bulkPut([
      type('progress', 'Progress update', { sortOrder: 10 }),
      type('delay', 'Delay', {
        sortOrder: 20,
        needsAttention: true,
        appliesTo: ['project'],
        description: 'Something is late.',
        bodyTemplate: '## What is late\n\n## Why\n',
      }),
      type('contact', 'Customer contact', { sortOrder: 30, appliesTo: ['lead'] }),
      type('old', 'Old type', { sortOrder: 40, isArchived: true }),
    ] as never[])
  })
  afterEach(async () => {
    for (const m of mounted.splice(0)) m.unmount()
    setRepoContext({ userId: null })
    useDatabase(null)
    vi.unstubAllGlobals()
    await db.delete()
  })

  async function view(props: Record<string, unknown> = {}, clearance = 1) {
    const pinia = signIn({ id: 'u-ana', personId: 'per-ana' })
    const session = useSession()
    if (clearance > 1) session.set({ ...session.$state, user: { ...session.user!, clearance } } as never)
    const wrapper = mount(ReportEditView, {
      props: { type: 'project', id: 'p1', ...props },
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
        stubs: { MarkdownEditor: EditorStub, ItemPicker: true, RouterLink: { template: '<a><slot /></a>' } },
      },
    })
    mounted.push(wrapper)
    await until(async () => {
      await flushPromises()
      return wrapper.find('[data-testid="report-form"]').exists() || wrapper.text().includes('not')
    }, 'the page')
    return wrapper
  }

  const typeSelect = (wrapper: Awaited<ReturnType<typeof view>>) =>
    wrapper.findComponent({ name: 'Select' }) as unknown as {
      vm: { $emit(e: string, v: unknown): void }
      props(k: string): unknown
    }

  it('offers the types of projects, and picking one fills an empty long description with its template', async () => {
    const wrapper = await view()
    expect(wrapper.find('.title').text()).toContain('New report')
    const select = typeSelect(wrapper)
    expect((select.props('options') as { id: string }[]).map((o) => o.id)).toEqual(['progress', 'delay'])
    select.vm.$emit('update:modelValue', 'delay')
    await flushPromises()
    expect((wrapper.find('[data-testid="body"]').element as HTMLTextAreaElement).value).toBe(
      '## What is late\n\n## Why\n',
    )
    expect(wrapper.text()).toContain('Something is late.')
    // A written text stays.
    await wrapper.find('[data-testid="body"]').setValue('Mine')
    select.vm.$emit('update:modelValue', 'progress')
    select.vm.$emit('update:modelValue', 'delay')
    await flushPromises()
    expect((wrapper.find('[data-testid="body"]').element as HTMLTextAreaElement).value).toBe('Mine')
  })

  it('checks the fields before submitting, then submits offline with the new status line', async () => {
    const wrapper = await view()
    await wrapper.find('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('Pick a type.')
    expect(wrapper.text()).toContain('A title is needed.')
    expect(wrapper.text()).toContain('A short description is needed.')
    expect(await db.outbox.count()).toBe(0)
    typeSelect(wrapper).vm.$emit('update:modelValue', 'delay')
    await wrapper.find('#report-title').setValue('Vendor contract signed two weeks late')
    await wrapper.find('#report-summary').setValue('The PoC start moves from 19 Nov to 3 Dec.')
    await wrapper.find('#report-update-line').setValue(true)
    await flushPromises()
    expect((wrapper.find('#report-status-line').element as HTMLInputElement).value).toBe('Pilot in two branches')
    await wrapper.find('#report-status-line').setValue('PoC starts on 3 Dec')
    expect(wrapper.find('[data-testid="save"]').text()).toBe('Submit report')
    await wrapper.find('[data-testid="save"]').trigger('click')
    await until(async () => (await db.outbox.count()) > 0, 'the outbox')
    const [entry] = await db.outbox.toArray()
    expect(entry).toMatchObject({ table: 'status_reports', op: 'insert' })
    expect(entry!.row).toMatchObject({
      itemId: 'p1',
      typeId: 'delay',
      title: 'Vendor contract signed two weeks late',
      body: '## What is late\n\n## Why\n',
      level: 1,
      statusLine: 'PoC starts on 3 Dec',
    })
    await until(() => replace.mock.calls.length > 0, 'the report')
    expect(replace).toHaveBeenCalledWith({ name: 'project-report', params: { id: 'p1', rid: entry!.id } })
    expect(await db.drafts.count()).toBe(0)
  })

  it('keeps a crash-safe draft, and the next New report brings it back', async () => {
    const wrapper = await view()
    await wrapper.find('#report-title').setValue('Half written')
    await until(async () => (await db.drafts.count()) === 1, 'the draft', 3000)
    const [draft] = await db.drafts.toArray()
    expect(draft!.key).toMatch(/^new:status_reports:p1:/)
    expect(JSON.parse(draft!.text).form.title).toBe('Half written')
    wrapper.unmount()
    mounted.splice(0)
    const again = await view()
    expect((again.find('#report-title').element as HTMLInputElement).value).toBe('Half written')
    expect(again.text()).toContain('is back')
  })

  it('shows why the server refused a draft it brings back', async () => {
    const draft = {
      id: '01970000-0000-7000-8000-0000000000d1',
      itemId: 'p1',
      form: {
        typeId: 'delay',
        title: 'Refused one',
        summary: 'S.',
        body: '',
        occurredOn: '2026-11-27',
        level: 1,
        updateStatusLine: false,
        statusLine: '',
      },
      files: [],
      refused: 'You need report access to the item.',
    }
    await db.drafts.put({ key: newDraftKey('p1', draft.id), revision: null, text: JSON.stringify(draft), savedAt: at })
    route.query = { draft: draft.id }
    const wrapper = await view()
    expect(wrapper.text()).toContain('Not submitted: You need report access to the item.')
    expect((wrapper.find('#report-title').element as HTMLInputElement).value).toBe('Refused one')
  })

  it('offers the levels up to the clearance', async () => {
    const normal = await view()
    expect(normal.find('#report-level').exists()).toBe(false)
    normal.unmount()
    mounted.splice(0)
    const cleared = await view({}, 2)
    const levels = cleared.findAllComponents({ name: 'Select' }).map((s) => s.props('options') as { label?: string }[])
    expect(levels.some((o) => o.map((l) => l.label).join() === 'Normal,Confidential')).toBe(true)
  })

  it('edits a report: its fields, one patch, no status line', async () => {
    await db.synced('status_reports').put({
      ...synced,
      id: 'r1',
      itemId: 'p1',
      typeId: 'old',
      title: 'Written before',
      summary: 'Short.',
      body: 'Long.',
      occurredOn: '2026-11-20',
      level: 1,
      statusLine: null,
      createdAt: at,
      createdBy: 'u-ana',
      updatedAt: at,
      updatedBy: 'u-ana',
      reviewState: 'pending',
    } as never)
    const wrapper = await view({ reportId: 'r1' })
    expect(wrapper.find('.title').text()).toContain('Edit report')
    expect((typeSelect(wrapper).props('options') as { id: string }[]).map((o) => o.id)).toEqual([
      'progress',
      'delay',
      'old',
    ])
    expect(wrapper.find('#report-update-line').exists()).toBe(false)
    await wrapper.find('#report-title').setValue('Written before (edited)')
    await wrapper.find('[data-testid="save"]').trigger('click')
    await until(async () => (await db.outbox.count()) > 0, 'the patch')
    const [entry] = await db.outbox.toArray()
    expect(entry).toMatchObject({
      table: 'status_reports',
      op: 'patch',
      id: 'r1',
      changes: { title: { old: 'Written before', new: 'Written before (edited)' } },
    })
    await until(() => push.mock.calls.length > 0, 'back to the report')
    expect(push).toHaveBeenCalledWith({ name: 'project-report', params: { id: 'p1', rid: 'r1' } })
  })

  it('tells a reader they may not report', async () => {
    await db.synced('items').put(project('read') as never)
    const wrapper = await view()
    expect(wrapper.text()).toContain('You can read this project, not report on it.')
    expect(wrapper.find('[data-testid="report-form"]').exists()).toBe(false)
  })

  describe('the block Milestones (doc 20 §4.3)', () => {
    const milestone = (id: string, title: string, more: Record<string, unknown> = {}) => ({
      ...synced,
      id,
      itemId: 'p1',
      kind: 'milestone',
      title,
      description: null,
      dueDate: null,
      status: 'planned',
      completedAt: null,
      decision: null,
      decisionNote: null,
      color: null,
      sortOrder: 'a0',
      ...more,
    })
    const criterion = (id: string, milestoneId: string, text: string, sortOrder: string, state = 'open') => ({
      ...synced,
      id,
      milestoneId,
      text,
      state,
      note: null,
      sortOrder,
    })

    beforeEach(async () => {
      await db.synced('report_types').put(
        type('reached', 'Milestone reached', {
          sortOrder: 15,
          appliesTo: ['project'],
          forMilestones: true,
          bodyTemplate: '## What was reached\n',
        }) as never,
      )
      await db.synced('milestones').bulkPut([
        milestone('mvp', 'MVP live with pilot group', { dueDate: '2027-02-01', sortOrder: 'a1' }),
        milestone('gate', 'PoC decision', {
          kind: 'gate',
          decision: 'pending',
          dueDate: '2026-12-17',
          sortOrder: 'a2',
        }),
        milestone('proto', 'Prototype built', { status: 'in_progress', dueDate: '2026-12-03', sortOrder: 'a0' }),
        milestone('done', 'Kick-off', { status: 'done', sortOrder: 'Zz' }),
      ] as never[])
      await db
        .synced('dod_items')
        .bulkPut([
          criterion('concept', 'proto', 'Test concept', 'a0'),
          criterion('data', 'proto', 'Test data', 'a1'),
          criterion('runs', 'proto', 'Prototype runs', 'a2'),
          criterion('goals', 'gate', 'Goals defined', 'a0'),
          criterion('result', 'gate', 'Result documented', 'a1', 'done'),
        ] as never[])
      await db.synced('assignments').put({
        ...synced,
        id: 'as1',
        itemId: null,
        milestoneId: 'mvp',
        personId: 'per-ana',
        role: 'Responsible',
        sortOrder: 'a0',
      } as never)
    })

    const block = (wrapper: Awaited<ReturnType<typeof view>>) => wrapper.find('[data-testid="report-milestones"]')
    const tick = async (wrapper: Awaited<ReturnType<typeof view>>, label: string) => {
      const input = block(wrapper)
        .findAll('label')
        .find((l) => l.text().startsWith(label))!
      await wrapper.find(`#${input.attributes('for')}`).setValue(true)
      await flushPromises()
    }

    it('lists the open milestones, the user’s first; completing one picks the type and title; submits the selection', async () => {
      const wrapper = await view()
      expect(block(wrapper).text()).toContain('3 open')
      expect(block(wrapper).find('[data-testid^="report-milestone-"]').exists()).toBe(false)
      await block(wrapper).find('button.head').trigger('click')
      const rows = block(wrapper).findAll('[data-testid^="report-milestone-"]')
      expect(rows.map((r) => r.attributes('data-testid'))).toEqual([
        'report-milestone-mvp',
        'report-milestone-proto',
        'report-milestone-gate',
      ])
      expect(rows[0]!.text()).toContain('(yours)')
      expect(rows[2]!.text()).toContain('criteria only – the deciders record the decision')
      expect(rows[2]!.find('input[type="checkbox"]').exists()).toBe(false)

      await tick(wrapper, 'Prototype built')
      expect(typeSelect(wrapper).props('modelValue')).toBe('reached')
      expect((wrapper.find('#report-title').element as HTMLInputElement).value).toBe('Prototype built reached')
      expect((wrapper.find('[data-testid="body"]').element as HTMLTextAreaElement).value).toBe('## What was reached\n')
      const proto = block(wrapper).find('[data-testid="report-milestone-proto"]')
      expect(proto.findAll('.criterion').map((c) => c.text())).toEqual(['Test concept', 'Test data', 'Prototype runs'])
      expect(proto.find('[data-testid="override-warning"]').text()).toContain('3 criteria still open')
      await tick(wrapper, 'Test concept')
      await tick(wrapper, 'Test data')
      expect(proto.find('[data-testid="override-warning"]').text()).toContain('1 criterion still open')
      // A gate's criteria, without completing it.
      await block(wrapper).find('[data-testid="report-milestone-gate"] button').trigger('click')
      await tick(wrapper, 'Goals defined')
      expect(block(wrapper).find('button.head').text()).toContain('1 completed · 3 criteria met')

      await wrapper.find('#report-summary').setValue('It runs on the test data.')
      await wrapper.find('[data-testid="save"]').trigger('click')
      await until(async () => (await db.outbox.count()) > 0, 'the outbox')
      const [entry] = await db.outbox.toArray()
      expect(entry!.row).toMatchObject({
        typeId: 'reached',
        title: 'Prototype built reached',
        completesMilestones: ['proto'],
        meetsCriteria: ['concept', 'data', 'goals'],
      })
    })

    it('opens with the milestone selected and the suggested type for Report on this milestone, and goes back', async () => {
      route.query = { milestone: 'gate', back: '/projects/p1/milestones' }
      const wrapper = await view()
      expect(block(wrapper).find('[data-testid="report-milestone-gate"]').classes()).toContain('focused')
      expect(block(wrapper).find('[data-testid="report-milestone-gate"]').text()).toContain('Goals defined')
      expect(block(wrapper).find('[data-testid="report-milestone-gate"]').text()).not.toContain('Result documented')
      expect(typeSelect(wrapper).props('modelValue')).toBe('reached')
      expect((wrapper.find('#report-title').element as HTMLInputElement).value).toBe('')
      // Nothing written yet: no draft is kept for it.
      await new Promise((r) => setTimeout(r, 1000))
      expect(await db.drafts.count()).toBe(0)
      wrapper.findComponent({ name: 'MarkdownEditor' }).vm.$emit('cancel')
      await until(() => push.mock.calls.length > 0, 'back')
      expect(push).toHaveBeenCalledWith('/projects/p1/milestones')
    })

    it('leaves out what was done meanwhile, and shows an edited report’s milestones read-only', async () => {
      const wrapper = await view({}, 1)
      await block(wrapper).find('button.head').trigger('click')
      await tick(wrapper, 'Prototype built')
      await wrapper.find('#report-summary').setValue('Done.')
      // A colleague completes it meanwhile: it leaves the list and the report.
      await db.synced('milestones').update('proto', { status: 'done' })
      await until(() => !block(wrapper).find('[data-testid="report-milestone-proto"]').exists(), 'the list')
      await wrapper.find('[data-testid="save"]').trigger('click')
      await until(async () => (await db.outbox.count()) > 0, 'the outbox')
      expect((await db.outbox.toArray())[0]!.row).toMatchObject({ completesMilestones: [], meetsCriteria: [] })
      wrapper.unmount()
      mounted.splice(0)

      await db.synced('status_reports').put({
        ...synced,
        id: 'r9',
        itemId: 'p1',
        typeId: 'reached',
        title: 'Prototype built reached',
        summary: 'Done.',
        body: null,
        occurredOn: '2026-11-20',
        level: 1,
        statusLine: null,
        completesMilestones: ['proto'],
        meetsCriteria: ['data'],
        reviewState: 'pending',
        createdAt: at,
        createdBy: 'u-ana',
        updatedAt: at,
        updatedBy: 'u-ana',
      } as never)
      const edit = await view({ reportId: 'r9' })
      expect(edit.find('[data-testid="report-milestones"]').exists()).toBe(false)
      await until(async () => {
        await flushPromises()
        return edit.find('[data-testid="report-outcome"]').exists()
      }, 'the outcome')
      expect(edit.find('[data-testid="report-milestones-done"]').text().replace(/\s+/g, ' ')).toContain(
        'Reports done: Prototype built · Reports met: Test data – awaiting review',
      )
    })
  })
})
