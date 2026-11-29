/* eslint-disable vue/one-component-per-file -- stand-ins for the components around the one tested */
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ConfirmationService from 'primevue/confirmationservice'
import ConfirmDialog from 'primevue/confirmdialog'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { usePreferences } from '@/stores/preferences'
import EditingPage from './EditingPage.vue'

// PNMTD docs/locations-knowledge-plan.md §5.9: the drawer as a rail while editing (the preference
// untouched), Ctrl/⌘ S, and leaving with unsaved changes asks.

const dirty = ref(false)
const submits = ref(false)
const saves = vi.fn()
const keeps = vi.fn()

const Editing = defineComponent({
  setup: () => () =>
    h(
      EditingPage,
      {
        backLabel: 'P-0042',
        dirty: dirty.value,
        submits: submits.value,
        saveLabel: submits.value ? 'Submit' : 'Save',
        onSave: saves,
        onKeepDraft: keeps,
      },
      { default: () => h('p', 'the editor') },
    ),
})

const button = (label: string) =>
  Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent?.trim() === label)

async function setup() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/projects/42/edit', component: Editing },
      { path: '/projects/42', component: { render: () => h('p', 'reading') } },
    ],
  })
  await router.push('/projects/42/edit')
  const app = mount(defineComponent({ setup: () => () => [h(RouterView), h(ConfirmDialog)] }), {
    attachTo: document.body,
    global: {
      plugins: [router, [PrimeVue, { unstyled: true }], ToastService, ConfirmationService],
      directives: { tooltip: Tooltip },
    },
  })
  await flushPromises()
  return { router, app }
}

beforeEach(() => {
  setActivePinia(createPinia())
  dirty.value = false
  submits.value = false
  saves.mockReset()
  keeps.mockReset()
})

describe('EditingPage', () => {
  it('holds the drawer as a rail while open, without changing the preference', async () => {
    const preferences = usePreferences()
    const { router, app } = await setup()
    expect(preferences.railHeld).toBe(true)
    expect(preferences.drawerCollapsed).toBe(false)
    await router.push('/projects/42')
    await flushPromises()
    expect(preferences.railHeld).toBe(false)
    expect(preferences.drawerCollapsed).toBe(false)
    app.unmount()
  })

  it('saves and stays with Ctrl/⌘ S and Save, saves and closes with Save & close (doc 21 §6.2)', async () => {
    const { app } = await setup()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'S', metaKey: true, cancelable: true }))
    expect(saves.mock.calls).toEqual([[false], [false]])
    button('Save')!.click()
    button('Save & close')!.click()
    expect(saves.mock.calls.slice(2)).toEqual([[false], [true]])
    expect(keeps).not.toHaveBeenCalled()
    app.unmount()
  })

  it('says Close with nothing unsaved, Cancel with changes', async () => {
    const { app } = await setup()
    expect(button('Close')).toBeDefined()
    dirty.value = true
    await flushPromises()
    expect(button('Close')).toBeUndefined()
    expect(button('Cancel')).toBeDefined()
    app.unmount()
  })

  it('never submits with Ctrl/⌘ S on a page that submits: it keeps the draft', async () => {
    submits.value = true
    const { app } = await setup()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }))
    expect(saves).not.toHaveBeenCalled()
    expect(keeps).toHaveBeenCalledTimes(1)
    expect(button('Save & close')).toBeUndefined()
    expect(button('Cancel')).toBeDefined()
    button('Submit')!.click()
    expect(saves.mock.calls).toEqual([[true]])
    app.unmount()
  })

  it('leaves at once without changes, and asks first with them', async () => {
    const { router, app } = await setup()
    dirty.value = true
    await flushPromises()
    const leaving = router.push('/projects/42')
    await flushPromises()
    expect(document.body.textContent).toContain('Leave without saving?')
    Array.from(document.body.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Keep editing')!
      .click()
    await leaving
    expect(router.currentRoute.value.path).toBe('/projects/42/edit')

    dirty.value = false
    await flushPromises()
    await router.push('/projects/42')
    expect(router.currentRoute.value.path).toBe('/projects/42')
    app.unmount()
  })
})
