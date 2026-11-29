import { mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDatabase, type PgpmDb } from '@/local/db'
import { setRepoContext } from '@/local/repo'
import { seedConfig } from '@/test/configFixture'
import { memoryDb, until } from '@/test/memoryDb'
import { signIn } from '@/test/mountPage'
import FieldEditView from './FieldEditView.vue'

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({ push: vi.fn() }) }))

const ANA = '01970000-0000-7000-8000-00000000a001'
const PROJECT = '01970000-0000-7000-8000-00000000b001'
const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null, _local: { serverRev: 1, pending: false } }

describe('a Markdown field on its own page (docs/03 §18.2)', () => {
  let db: PgpmDb
  const mounted: { unmount(): void }[] = []

  beforeEach(async () => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: ANA, changed: null })
    await seedConfig(db)
    await db.synced('items').put({
      ...synced,
      id: PROJECT,
      type: 'project',
      number: 4,
      title: 'Invoice capture',
      description: null,
      ownerUserId: 'u-bob',
      statusId: null,
      access: 'report',
    })
    await db.synced('persons').put({ ...synced, id: 'person-ana', displayName: 'Ana', userId: ANA, isActive: true })
  })
  afterEach(async () => {
    for (const w of mounted.splice(0)) w.unmount()
    setRepoContext({ userId: null })
    useDatabase(null)
    await db.delete()
  })

  function open() {
    const pinia = signIn({ id: ANA, personId: 'person-ana' })
    const wrapper = mount(FieldEditView, {
      props: { type: 'project', id: PROJECT, fieldKey: 'notes_md' },
      attachTo: document.body,
      global: {
        plugins: [[PrimeVue, { unstyled: true }], ToastService, pinia],
        stubs: { MarkdownEditor: { template: '<div data-testid="editor" />' }, ItemPicker: true },
      },
    })
    mounted.push(wrapper)
    return wrapper
  }

  it('is read-only with report access alone', async () => {
    const wrapper = open()
    await until(() => wrapper.text().includes('You can read this item, not change it.'), 'the read-only page')
    expect(wrapper.find('[data-testid="editor"]').exists()).toBe(false)
  })

  it('opens the editor with report access while a form request names the user for the section (doc 17 §4)', async () => {
    // The section's *Edit* offers it then: the page must not refuse what the section allows (doc 20 §5.2's sweep).
    await db.synced('form_requests').put({
      ...synced,
      id: 'fr-1',
      itemId: PROJECT,
      sectionId: 'sec-data',
      personId: 'person-ana',
      message: null,
      dueOn: null,
      state: 'open',
      submittedAt: null,
      submittedBy: null,
      endedWhy: null,
      revision: null,
    })
    const wrapper = open()
    await until(() => wrapper.find('[data-testid="editor"]').exists(), 'the editor')
    expect(wrapper.text()).not.toContain('You can read this item')
  })
})
