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
            onClick: () => emit('save', { markdown: props.modelValue, base: '', revision: null, overwrite: false }),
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
    const pinia = signIn({ id: 'u-ana' })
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
        stubs: { MarkdownEditor: EditorStub, ItemPicker: true, RouterLink: true },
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
})
