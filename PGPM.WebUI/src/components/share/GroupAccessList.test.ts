/* eslint-disable vue/one-component-per-file -- hosts that keep the v-model of the component tested */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { useDatabase } from '@/local/db'
import type { GroupRow } from '@/local/rows'
import { memoryDb, until } from '@/test/memoryDb'
import { button, mountPage } from '@/test/mountPage'
import GroupAccessList, { type GroupAccessEntry } from './GroupAccessList.vue'
import GroupPicker from './GroupPicker.vue'

const synced = {
  seq: 1,
  rev: 1,
  deleted: false,
  deleteBatchId: null,
  createdAt: '',
  createdBy: null,
  updatedAt: '',
  updatedBy: null,
}
const groups: GroupRow[] = [
  { ...synced, id: 'g-team', name: 'Innovation team', description: 'Runs the workshops' },
  { ...synced, id: 'g-board', name: 'Review board', description: null },
  { ...synced, id: 'g-ms', name: 'Microsoft staff', description: null, managedByEntra: true },
  { ...synced, id: 'g-zh', name: 'Zürich office', description: null },
]
const levels = [
  { value: 'read', label: 'Read' },
  { value: 'edit', label: 'Edit' },
  { value: 'manage', label: 'Manage' },
]

/** The list with its v-model kept here. */
function mountList(initial: GroupAccessEntry[]) {
  const entries = ref(initial)
  const Host = defineComponent({
    render: () =>
      h(GroupAccessList, {
        modelValue: entries.value,
        'onUpdate:modelValue': (v: GroupAccessEntry[]) => (entries.value = v),
        groups,
        levels,
        defaultLevel: 'read',
        idPrefix: 't',
      }),
  })
  const wrapper = mountPage(Host, {}, { groupIds: ['g-team'] })
  return { wrapper, entries }
}

const input = () => document.body.querySelector<HTMLInputElement>('input[role="combobox"]')!
const options = () => [...document.body.querySelectorAll<HTMLElement>('li[role="option"]')]

/** Types into the picker and waits for its suggestions. */
async function typeIn(text: string, expected: (list: HTMLElement[]) => boolean) {
  input().focus()
  input().value = text
  input().dispatchEvent(new Event('input'))
  await until(() => expected(options()), `the suggestions for “${text}”`)
}

describe('GroupAccessList (docs/12 §3.2)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(() => {
    db = memoryDb()
    useDatabase(db)
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  })
  afterEach(async () => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    useDatabase(null)
    await db.delete()
  })

  it('lists only the groups with access; a group added by search starts at the level used most', async () => {
    const { wrapper, entries } = mountList([
      { groupId: 'g-team', level: 'edit' },
      { groupId: 'g-board', level: 'edit' },
    ])
    const rows = () => [...document.body.querySelectorAll('li[data-group]')].map((li) => li.textContent?.trim())
    expect(rows()).toEqual([expect.stringContaining('Innovation team'), expect.stringContaining('Review board')])
    expect(document.body.textContent).not.toContain('Zürich office')

    await typeIn('zurich', (list) => list.some((o) => o.textContent?.includes('Zürich office')))
    // The ones in the list already aren't offered.
    await typeIn('f', (list) => list.length === 2)
    // Each option is named by all it shows: the name, the tags, the description.
    expect(options().map((o) => o.getAttribute('aria-label'))).toEqual(['Microsoft staff, Microsoft', 'Zürich office'])
    expect(options()[0]!.textContent).toContain('Microsoft')
    options()[1]!.click()
    await until(() => entries.value.length === 3, 'the added group')
    expect(entries.value[2]).toEqual({ groupId: 'g-zh', level: 'edit' })
    await new Promise((r) => setTimeout(r, 20))
    expect(input().value).toBe('')
    wrapper.unmount()
  })

  it('empties its field after a pick made without typing, from the list opened on focus', async () => {
    const { wrapper, entries } = mountList([])
    input().focus()
    await until(() => options().length === 4, 'the suggestions on focus')
    options()
      .find((o) => o.textContent?.includes('Review board'))!
      .click()
    await until(() => entries.value.length === 1, 'the added group')
    await new Promise((r) => setTimeout(r, 20))
    // Not the picked group's name and description (PrimeVue's own value of the field).
    expect(input().value).toBe('')
    wrapper.unmount()
  })

  it('changes a level and removes a group', async () => {
    const { wrapper, entries } = mountList([{ groupId: 'g-board', level: 'read' }])
    button('Remove Review board')!.click()
    await until(() => entries.value.length === 0, 'the removal')
    expect(document.body.textContent).toContain('No groups.')

    // Without a level in the list, an added group starts at the default; Enter picks the first suggestion.
    input().focus()
    await until(() => options().length > 0, 'the suggestions on focus')
    expect(options()[0]!.getAttribute('aria-label')).toBe('Innovation team, Your group, Runs the workshops')
    // Its text has the same words, apart (axe's label in name compares them).
    expect(options()[0]!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Innovation team Your group Runs the workshops')
    expect(options()[0]!.textContent).toContain('Your group')
    input().dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true }))
    await until(() => entries.value.length === 1, 'the group added with Enter')
    expect(entries.value[0]).toEqual({ groupId: 'g-team', level: 'read' })

    document.body.querySelector<HTMLElement>('#t-g-team')!.click()
    await until(() => options().some((o) => o.getAttribute('aria-label') === 'Manage'), 'the levels')
    options()
      .find((o) => o.getAttribute('aria-label') === 'Manage')!
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await until(() => entries.value[0]?.level === 'manage', 'the new level')
    wrapper.unmount()
  })

  it('shows the picked groups as chips (filters, the user drawer); locked ones can’t be removed', async () => {
    const picked = ref(['g-ms', 'g-board'])
    const Host = defineComponent({
      render: () =>
        h(GroupPicker, {
          multiple: true,
          groups,
          locked: ['g-ms'],
          unpickable: (g: GroupRow) => (g.managedByEntra ? 'Set by Microsoft' : null),
          ariaLabel: 'Groups',
          modelValue: picked.value,
          'onUpdate:modelValue': (v: string[]) => (picked.value = v),
        }),
    })
    const wrapper = mountPage(Host)
    expect(button('Remove Microsoft staff')).toBeUndefined()
    button('Remove Review board')!.click()
    await until(() => picked.value.length === 1, 'the chip removed')
    await typeIn('team', (list) => list.length === 1)
    options()[0]!.click()
    await until(() => picked.value.length === 2, 'the chip added')
    expect(picked.value).toEqual(['g-ms', 'g-team'])
    wrapper.unmount()
  })
})
