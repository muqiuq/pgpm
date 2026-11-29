import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createTeam, problems, signInAsAdmin, transitionsOver, type Team } from './helpers'

/**
 * *Administration → Initiative forms* (doc 20 §6.4) against the e2e stack: an admin makes a form in the editor – two fields of
 * a section of its own (for initiatives, Normal, without groups), one required, one preset, going to a triage group – and
 * finds it in the list; a change of that section the form can't follow is refused, naming the form; the form is archived.
 * axe-core's WCAG 2.1 A and AA rules check the list and the editor. The stack's first start imported `innovation-ai` 1.3.0:
 * its *AI use case proposal* is there, with the fields of doc 20 §6.8. Nothing of the packages' configuration changes here
 * (funnel.spec.ts re-imports them).
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

async function audit(page: Page, what: string) {
  await expect(page.locator('.p-progressspinner')).toHaveCount(0)
  await transitionsOver(page)
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  const found = result.violations.map(
    (v) =>
      `${v.id} (${v.impact}) ${v.help}: ${v.nodes
        .slice(0, 4)
        .map((n) => n.target.join(' '))
        .join(' | ')}`,
  )
  expect(found, `axe on ${what}`).toEqual([])
}

/** Picks an option of a Select (PrimeVue) by the combobox's name, and waits for its list to close (the next one's alone then). */
async function choose(page: Page, combobox: string, option: string) {
  await page.getByRole('combobox', { name: combobox, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
  await expect(page.getByRole('listbox')).toHaveCount(0)
}

interface FormItem {
  id: string
  name: string
  descriptionLabel: string | null
  titleLabel: string | null
  allowFiles: boolean
  isArchived: boolean
  fields: { fieldId: string; mode: string; presetValue: unknown }[]
  goesTo: { groupId: string; groupName: string; access: string }[]
  availableTo: { groupId: string }[]
}

let triage: Team

test.beforeEach(async ({ baseURL }) => {
  triage = await createTeam(baseURL, ['Tia'], { Initiatives: 'Manage' })
})

test.afterEach(async () => {
  await triage.admin.dispose()
})

test('an admin makes a form in the editor, a section change it can’t follow is refused naming it, the form is archived', async ({
  page,
}) => {
  const stamp = Date.now().toString(36)
  const admin = triage.admin
  // A section of its own, so that nothing of the packages changes.
  const sectionName = `Proposal ${stamp}`
  const section = await admin.call<{ id: string }>('POST', '/api/v1/config/sections', {
    name: sectionName,
    description: null,
    appliesTo: ['initiative'],
    defaultFor: [],
    collapsedByDefault: false,
    access: [],
    level: 1,
  })
  const field = (key: string, label: string, type: string, config: object = {}) =>
    admin.call<{ id: string }>('POST', '/api/v1/config/fields', {
      sectionId: section.id,
      key,
      label,
      helpText: null,
      type,
      config,
      required: false,
      defaultValue: null,
    })
  const problem = await field(`problem_${stamp}`, `Problem ${stamp}`, 'textarea')
  const source = await field(`source_${stamp}`, `Source ${stamp}`, 'select', {
    options: [
      { id: 'workshop', label: 'Workshop' },
      { id: 'initiative', label: 'Initiative form' },
    ],
  })

  const seen = problems(page)
  await signInAsAdmin(page)
  await page.goto('/admin/initiative-forms')
  await expect(page.getByRole('heading', { level: 1, name: 'Initiative forms' })).toBeVisible()
  const list = page.getByRole('region', { name: 'Initiative forms' })
  // Each row's name opens it (its button is named by all it shows: Open, the name, the summary).
  await expect(list.getByRole('button', { name: /^Open General initiative/ })).toBeVisible()
  await expect(list.getByRole('button', { name: /^Open AI use case proposal/ })).toBeVisible()
  await audit(page, 'the initiative forms')

  // The editor: a name, an intro with its preview, the title's label.
  await page.getByRole('button', { name: 'New form' }).click()
  await expect(page).toHaveURL(/\/admin\/initiative-forms\/new$/)
  await expect(page.getByRole('heading', { level: 1, name: 'New initiative form' })).toBeVisible()
  const formName = `Process idea ${stamp}`
  await page.getByLabel('Name', { exact: true }).fill(formName)
  await page.getByLabel('Intro').fill('Tell us where **work** gets stuck.')
  await expect(page.getByTestId('intro-preview').locator('strong')).toHaveText('work')
  await page.getByLabel('Title label').fill('Name of the idea')
  await expect(page.getByRole('combobox', { name: 'Status of new initiatives' })).toHaveText('Submitted')

  // Two fields: only those every submitter may fill in are offered (not the review board's section, say).
  await page.getByRole('combobox', { name: 'Add a field' }).click()
  await expect(page.getByRole('option', { name: 'Decision', exact: true })).toHaveCount(0)
  await page.getByRole('option', { name: `Problem ${stamp}`, exact: true }).click()
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await choose(page, 'Add a field', `Source ${stamp}`)
  await choose(page, `How the form uses Problem ${stamp}`, 'Required')
  await choose(page, `How the form uses Source ${stamp}`, 'Preset')
  await choose(page, `Preset value of Source ${stamp}`, 'Initiative form')

  // It goes to the triage group, at edit.
  const goesTo = page.getByTestId('goes-to')
  await goesTo.getByRole('combobox', { name: 'Add group' }).fill(triage.group.name)
  await page.getByRole('option', { name: new RegExp(`^${triage.group.name}`) }).click()
  await expect(goesTo.getByRole('combobox', { name: triage.group.name })).toHaveText('Edit')
  await audit(page, 'the initiative form editor')

  await page.getByRole('button', { name: 'Create form' }).click()
  await expect(page.getByText('Form created')).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/initiative-forms\/[0-9a-f-]{36}$/)
  const id = page.url().split('/').pop()!
  const stored = await admin.call<FormItem>('GET', `/api/v1/config/initiative-forms/${id}`)
  expect(stored).toMatchObject({ name: formName, titleLabel: 'Name of the idea', allowFiles: true, isArchived: false })
  expect(stored.fields).toEqual([
    { fieldId: problem.id, mode: 'require', presetValue: null },
    { fieldId: source.id, mode: 'preset', presetValue: 'initiative' },
  ])
  expect(stored.goesTo.map((s) => [s.groupId, s.access])).toEqual([[triage.group.id, 'edit']])
  expect(stored.availableTo).toEqual([])

  // Its section can't leave initiatives any more: the refusal names the form.
  await page.goto('/admin/sections')
  await page.getByRole('button', { name: `Edit ${sectionName}`, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: `Edit section ${sectionName}` })
  await dialog.locator('label[for="sc-applies-initiative"]').click()
  await dialog.locator('label[for="sc-applies-idea"]').click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByTestId('section-forms-error')).toContainText(
    `Initiative forms ask for its fields: ${formName}`,
  )
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)

  // Archived: gone from the list until asked for, still there for the initiatives that have it.
  await page.goto('/admin/initiative-forms')
  await page.getByRole('button', { name: `More actions for ${formName}` }).click()
  await page.getByRole('menuitem', { name: 'Archive' }).click()
  await expect(page.getByText(`${formName} is archived`)).toBeVisible()
  await expect(list.getByRole('button', { name: new RegExp(`^Open ${formName}`) })).toHaveCount(0)
  await page.locator('label[for="if-archived"]').click()
  const row = list.getByRole('listitem').filter({ hasText: formName })
  await expect(row).toContainText('Archived')
  expect((await admin.call<FormItem>('GET', `/api/v1/config/initiative-forms/${id}`)).isArchived).toBe(true)

  // The refused section change is the one 409 the browser reports.
  const conflicts = seen.filter((p) => /the server responded with a status of 409/.test(p))
  expect(conflicts).toHaveLength(1)
  expect(seen.filter((p) => !conflicts.includes(p))).toEqual([])
})

test('the stack’s innovation-ai 1.3.0 brings the AI use case proposal with the fields of doc 20 §6.8', async ({
  page,
}) => {
  const admin = triage.admin
  const forms = await admin.call<FormItem[]>('GET', '/api/v1/config/initiative-forms')
  const ai = forms.find((f) => f.name === 'AI use case proposal' && !f.isArchived)!
  expect(ai).toMatchObject({
    titleLabel: 'Name of the use case',
    descriptionLabel: 'What should AI do? (in your words)',
    allowFiles: true,
  })
  expect(ai.goesTo.map((s) => `${s.groupName} ${s.access}`).sort()).toEqual([
    'Innovation team edit',
    'Review board read',
  ])
  expect(ai.fields.map((f) => f.mode)).toEqual([
    'require',
    'ask',
    'ask',
    'ask',
    'ask',
    'preset',
    'ask',
    'ask',
    'ask',
    'ask',
    'ask',
  ])
  expect(ai.fields[5]!.presetValue).toBe('initiative')

  // In the editor: the fields in order, the problem required, the source preset to Initiative form.
  const seen = problems(page)
  await signInAsAdmin(page)
  await page.goto(`/admin/initiative-forms/${ai.id}`)
  await expect(page.getByRole('heading', { level: 1, name: 'AI use case proposal' })).toBeVisible()
  await expect(page.getByLabel('Title label')).toHaveValue('Name of the use case')
  const rows = page.locator('[data-testid^="if-field-"]')
  await expect(rows).toHaveCount(11)
  await expect(rows.first()).toContainText('Addressed problem')
  await expect(rows.first()).toContainText('Use case profile')
  await expect(page.getByRole('combobox', { name: 'How the form uses Addressed problem' })).toHaveText('Required')
  await expect(page.getByRole('combobox', { name: 'How the form uses Source of the idea' })).toHaveText('Preset')
  await expect(page.getByRole('combobox', { name: 'Preset value of Source of the idea' })).toHaveText('Initiative form')
  await expect(rows.last()).toContainText('Exceptional risks')
  expect(seen).toEqual([])
})
