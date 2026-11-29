import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { useDatabase } from '@/local/db'
import { initiativeDraftKey } from '@/local/initiatives'
import { setRepoContext } from '@/local/repo'
import type { ItemRow } from '@/local/rows'
import { G_TEAM, seedConfig, seedInitiatives } from '@/test/configFixture'
import { memoryDb, until } from '@/test/memoryDb'
import { signIn, type PageUser } from '@/test/mountPage'
import { submittedBanner } from './submit'
import SubmitInitiativeView from './SubmitInitiativeView.vue'

const { push, replace } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ push, replace, resolve: () => ({ meta: {} }) }),
  onBeforeRouteLeave: () => {},
}))

/** The Markdown editor as far as the page needs it: its text, and `current()` (the real one is MarkdownEditor's tests'). */
const EditorStub = defineComponent({
  name: 'MarkdownEditor',
  props: { modelValue: { type: String, default: '' }, mode: { type: String, default: 'page' } },
  emits: ['update:modelValue'],
  setup(props, { emit, expose }) {
    expose({ saved: () => {}, current: () => props.modelValue })
    return () =>
      h('textarea', {
        'data-testid': `editor-${props.mode}`,
        value: props.modelValue,
        onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLTextAreaElement).value),
      })
  },
})

const ANA = 'u-ana'
const PERSON = '01970000-0000-7000-8000-00000000b001'
const submitter: PageUser = { id: ANA, personId: PERSON, rights: { Initiatives: 'Create' }, groupIds: [G_TEAM] }

describe('submitting an initiative (doc 20 §6.3)', () => {
  let db: ReturnType<typeof memoryDb>
  const mounted: { unmount(): void }[] = []

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: ANA, changed: null })
    push.mockReset()
    replace.mockReset()
    submittedBanner.value = null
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
    await seedConfig(db)
    await seedInitiatives(db)
    await db.synced('persons').put({ id: PERSON, displayName: 'Ana Muster', userId: ANA, isActive: true } as never)
  })
  afterEach(async () => {
    for (const m of mounted.splice(0)) m.unmount()
    setRepoContext({ userId: null })
    useDatabase(null)
    vi.unstubAllGlobals()
    await db.delete()
  })

  async function view(formId = 'form-ai', user: PageUser = submitter) {
    const pinia = signIn(user)
    const wrapper = mount(SubmitInitiativeView, {
      props: { formId },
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
        stubs: { MarkdownEditor: EditorStub, RouterLink: { template: '<a><slot /></a>' } },
      },
    })
    mounted.push(wrapper)
    await until(async () => {
      await flushPromises()
      return (
        wrapper.find('[data-testid="initiative-submit"]').exists() || wrapper.text().includes('Submit an initiative')
      )
    }, 'the page')
    return wrapper
  }
  const field = (wrapper: Awaited<ReturnType<typeof view>>, key: string) =>
    wrapper.find(`[data-testid="initiative-field-${key}"]`)
  const submit = (wrapper: Awaited<ReturnType<typeof view>>) =>
    wrapper.find('[data-testid="initiative-submit-button"]').trigger('click')

  it('shows the intro, the form’s labels, the asked fields under their section and where it goes; no presets', async () => {
    const wrapper = await view()
    expect(wrapper.find('h1').text()).toBe('Submit an initiative · AI use case proposal')
    expect(wrapper.find('[data-testid="initiative-intro"]').text()).toContain('Describe a task where AI could help.')
    expect(wrapper.find('label[for="initiative-title"]').text()).toBe('Name of the use case * (required)')
    expect(wrapper.find('#initiative-description-label').text()).toBe('What should AI do? * (required)')
    const section = wrapper.find('[data-testid="initiative-section-sec-proposal"]')
    expect(section.find('h2').text()).toBe('Proposal')
    expect(section.findAll('.field > .label').map((l) => l.text())).toEqual([
      'Which problem does it solve? * (required)',
      'Expected output',
      'Notes',
      'Business unit',
    ])
    // The preset (Source) is the form's; the triage section isn't the submitter's.
    expect(wrapper.text()).not.toContain('Source')
    expect(wrapper.text()).not.toContain('Outcome')
    // An asked field starts with its own default; a Markdown field is the Markdown editor.
    expect((field(wrapper, 'expected_output').find('input').element as HTMLInputElement).value).toBe('A report')
    expect(field(wrapper, 'proposal_notes').find('[data-testid="editor-field"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="initiative-goes-to"]').text()).toBe('Goes to: Innovation team, Review board')
    expect(wrapper.text()).toContain('Attach a file')
  })

  it('names the required ones left empty and writes nothing', async () => {
    const wrapper = await view()
    await submit(wrapper)
    await flushPromises()
    expect(wrapper.text()).toContain('A title is needed.')
    expect(wrapper.text()).toContain('What should AI do? is required.')
    expect(field(wrapper, 'problem').text()).toContain('Which problem does it solve? is required.')
    expect(wrapper.find('[data-testid="initiative-refusal"]').text()).toBe(
      'Not submitted. Missing: Name of the use case, What should AI do?, Which problem does it solve?.',
    )
    expect(await db.outbox.count()).toBe(0)
    // Filling one in takes its mark away.
    await field(wrapper, 'problem').find('textarea').setValue('We type every invoice.')
    expect(field(wrapper, 'problem').text()).not.toContain('is required')
  })

  it('submits the whole initiative in one batch, opens its page with who will look at it; the draft goes', async () => {
    const wrapper = await view()
    await wrapper.find('#initiative-title').setValue('Invoice recognition')
    await wrapper.find('[data-testid="editor-page"]').setValue('Read the invoices for us.')
    await field(wrapper, 'problem').find('textarea').setValue('We type every invoice.  ')
    await field(wrapper, 'business_unit').find('input').setValue('Finance')
    await until(async () => (await db.drafts.count()) === 1, 'the draft')
    await submit(wrapper)
    await until(() => replace.mock.calls.length > 0, 'the initiative’s page')
    const outbox = await db.outbox.orderBy('seq').toArray()
    expect(new Set(outbox.map((e) => e.batch)).size).toBe(1)
    const item = outbox[0]!.row as Partial<ItemRow>
    expect(item).toMatchObject({
      type: 'initiative',
      title: 'Invoice recognition',
      description: 'Read the invoices for us.',
      initiativeFormId: 'form-ai',
    })
    const values = outbox.filter((e) => e.table === 'field_values').map((e) => [e.row!.fieldId, e.row!.value])
    expect(values).toEqual(
      expect.arrayContaining([
        ['f-problem', 'We type every invoice.'],
        ['f-expected_output', 'A report'],
        ['f-business_unit', 'Finance'],
        ['f-idea_source', 'initiative_form'],
      ]),
    )
    expect(outbox.some((e) => e.table === 'assignments' && e.row!.personId === PERSON)).toBe(true)
    expect(replace).toHaveBeenCalledWith({ name: 'initiative', params: { id: outbox[0]!.id } })
    expect(submittedBanner.value).toEqual({
      itemId: outbox[0]!.id,
      text: 'Submitted. Innovation team and Review board will look at it.',
    })
    expect(await db.drafts.count()).toBe(0)
  })

  it('keeps a crash-safe draft per form and offers it again; Discard starts over', async () => {
    const wrapper = await view()
    await wrapper.find('#initiative-title').setValue('Half written')
    await field(wrapper, 'business_unit').find('input').setValue('Finance')
    await until(async () => (await db.drafts.count()) === 1, 'the draft')
    const [draft] = await db.drafts.toArray()
    expect(draft!.key).toMatch(/^new:initiatives:form-ai:/)
    expect(JSON.parse(draft!.text)).toMatchObject({
      formId: 'form-ai',
      title: 'Half written',
      values: { 'f-expected_output': 'A report', 'f-business_unit': 'Finance' },
    })
    wrapper.unmount()
    mounted.splice(0)

    const again = await view()
    expect((again.find('#initiative-title').element as HTMLInputElement).value).toBe('Half written')
    expect((field(again, 'business_unit').find('input').element as HTMLInputElement).value).toBe('Finance')
    expect(again.text()).toContain('is back')
    const discard = again.findAll('button').find((b) => b.text() === 'Discard')!
    await discard.trigger('click')
    await until(async () => {
      await flushPromises()
      return !again.text().includes('is back')
    }, 'the draft gone')
    expect(await db.drafts.count()).toBe(0)
    expect((again.find('#initiative-title').element as HTMLInputElement).value).toBe('')
    expect((field(again, 'expected_output').find('input').element as HTMLInputElement).value).toBe('A report')
    expect(again.text()).not.toContain('is back')
    // The fields' own defaults alone are no draft.
    await new Promise((r) => setTimeout(r, 900))
    expect(await db.drafts.count()).toBe(0)
  })

  it('brings a submission the server refused back with the reason', async () => {
    const id = '01970000-0000-7000-8000-0000000000d1'
    await db.drafts.put({
      key: initiativeDraftKey('form-ai', id),
      revision: null,
      text: JSON.stringify({
        id,
        formId: 'form-ai',
        title: 'Refused one',
        description: 'Read the invoices.',
        values: { 'f-problem': 'We type every invoice.' },
        files: [],
        refused: 'You submitted 20 initiatives within the last 24 hours, the most there may be.',
      }),
      savedAt: '2026-11-29T10:00:00.000Z',
    })
    const wrapper = await view()
    expect(wrapper.text()).toContain(
      'Not submitted: You submitted 20 initiatives within the last 24 hours, the most there may be. It was kept as a draft.',
    )
    expect((wrapper.find('#initiative-title').element as HTMLInputElement).value).toBe('Refused one')
    expect((wrapper.find('[data-testid="editor-page"]').element as HTMLTextAreaElement).value).toBe(
      'Read the invoices.',
    )
    expect((field(wrapper, 'problem').find('textarea').element as HTMLTextAreaElement).value).toBe(
      'We type every invoice.',
    )
  })

  it('attaches files the form takes, held for its draft until submitted', async () => {
    const wrapper = await view()
    const input = wrapper.find('[data-testid="initiative-file-input"]')
    Object.defineProperty(input.element, 'files', {
      value: [new File([new Uint8Array([37, 80, 68, 70])], 'brief.pdf', { type: 'application/pdf' })],
      configurable: true,
    })
    await input.trigger('change')
    await until(() => wrapper.find('[data-testid="initiative-attachments"]').exists(), 'the attachment')
    expect(wrapper.find('[data-testid="initiative-attachments"]').text()).toContain('brief.pdf')
    await until(async () => (await db.drafts.count()) === 1, 'the draft')
    expect((await db.blobs.toArray()).map((b) => b.held)).toEqual([(await db.drafts.toArray())[0]!.key])
    await wrapper.find('#initiative-title').setValue('With a brief')
    await wrapper.find('[data-testid="editor-page"]').setValue('See the brief.')
    await field(wrapper, 'problem').find('textarea').setValue('We type every invoice.')
    await submit(wrapper)
    await until(() => replace.mock.calls.length > 0, 'the initiative’s page')
    const outbox = await db.outbox.orderBy('seq').toArray()
    expect(outbox.at(-1)).toMatchObject({ table: 'files', row: { fileName: 'brief.pdf', purpose: 'attachment' } })
    expect((await db.blobs.toArray()).map((b) => b.held)).toEqual([undefined])
  })

  it('has no attachments where the form takes none, and says when a form isn’t offered', async () => {
    const general = await view('form-general', { ...submitter, groupIds: ['01970000-0000-7000-8000-0000000000a2'] })
    expect(general.find('label[for="initiative-title"]').text()).toBe('Title * (required)')
    expect(general.find('#initiative-description-label').text()).toBe('Description')
    expect(general.text()).not.toContain('Attach a file')
    expect(general.find('[data-testid="initiative-goes-to"]').text()).toBe('Goes to: Innovation team')
    general.unmount()
    mounted.splice(0)
    // The general form is the review board's only.
    const other = await view('form-general')
    expect(other.text()).toContain('This form isn’t offered to you (any more).')
    other.unmount()
    mounted.splice(0)
    const reader = await view('form-ai', { ...submitter, rights: {} })
    expect(reader.text()).toContain('Your rights don’t include submitting initiatives.')
  })
})
