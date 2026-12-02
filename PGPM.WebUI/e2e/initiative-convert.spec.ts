import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  Api,
  createTeam,
  problems,
  pullAll,
  pushInserts,
  signInAs,
  uuidv7,
  transitionsOver,
  type Team,
  type TestUser,
} from './helpers'

/**
 * Converting initiatives (doc 20 §6.7) against the e2e stack: an admin makes a section of initiatives and ideas with a
 * text and a select, and a form asking for them that goes to a triage group. A submitter submits two initiatives through
 * the API, assigning herself as *Submitter* (core's role: report, requests). A triager with *Initiatives: Triage* and the
 * right to create ideas and notes – not projects – converts the first into an idea: the dialog offers *Idea* and *Note*
 * only (axe-core's WCAG 2.1 A and AA rules check it), the idea has the values in its section and shows its origin, the
 * initiative reads *Accepted* and *Converted to I-…*. The second becomes a note, the values as text. The submitter
 * follows the idea through the role carried along (decision #10): she may read it and report on it.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let triage: Team
let submitters: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  triage = await createTeam(baseURL, ['Tara'], { Initiatives: 'Triage', Ideas: 'Create', Notes: 'Create' })
  submitters = await createTeam(baseURL, ['Sam'], { Initiatives: 'Create' })
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  for (const team of [triage, submitters]) await team.admin.dispose()
})

async function device(browser: Browser, user: TestUser, path: string): Promise<{ page: Page; seen: string[] }> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  const seen = problems(page)
  await signInAs(page, user, path)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')
  return { page, seen }
}

async function audit(page: Page, what: string, include: string) {
  await expect(page.locator('.p-progressspinner')).toHaveCount(0)
  await transitionsOver(page)
  const result = await new AxeBuilder({ page }).withTags(TAGS).include(include).analyze()
  const found = result.violations.map(
    (v) =>
      `${v.id} (${v.impact}) ${v.help}: ${v.nodes
        .slice(0, 4)
        .map((n) => n.target.join(' '))
        .join(' | ')}`,
  )
  expect(found, `axe on ${what}`).toEqual([])
}

test('a triager converts one initiative into an idea and one into a note; the submitter follows the idea', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const [tara] = triage.users
  const [sam] = submitters.users
  const admin = triage.admin

  // A section of initiatives and ideas (Normal, unrestricted: a form may ask for it), its fields, a form to the triage group.
  const sectionName = `Use case profile ${stamp}`
  const section = await admin.call<{ id: string }>('POST', '/api/v1/config/sections', {
    name: sectionName,
    description: null,
    appliesTo: ['initiative', 'idea'],
    defaultFor: [],
    collapsedByDefault: false,
  })
  const field = (key: string, label: string, type: string, config: object = {}) =>
    admin.call<{ id: string }>('POST', '/api/v1/config/fields', {
      sectionId: section.id,
      key: `${key}_${stamp}`,
      label,
      helpText: null,
      type,
      config,
      required: false,
      defaultValue: null,
    })
  const problem = await field('problem', `Which problem ${stamp}`, 'text')
  const unit = await field('unit', `Business unit ${stamp}`, 'select', {
    options: [
      { id: 'fin', label: 'Finance' },
      { id: 'hr', label: 'HR' },
    ],
  })
  const config = await pullAll(admin)
  const initiativeStatuses = (config.statuses ?? []).filter((s) => s.itemType === 'initiative' && !s.deleted)
  const submitted = initiativeStatuses.find((s) => s.isDefault)!
  // core 1.4.0 sets Accepted on conversion (doc 20 §6.7).
  expect(initiativeStatuses.find((s) => s.onConvert === true)?.name).toBe('Accepted')
  const submitter = (config.assignment_roles ?? []).find((r) => r.name === 'Submitter' && !r.deleted)!
  const form = await admin.call<{ id: string }>('POST', '/api/v1/config/initiative-forms', {
    name: `Proposal ${stamp}`,
    intro: 'Describe a task where AI could help.',
    titleLabel: 'Name of the use case',
    descriptionLabel: null,
    descriptionRequired: false,
    allowFiles: false,
    defaultStatusId: submitted.id,
    fields: [
      { fieldId: problem.id, mode: 'require' },
      { fieldId: unit.id, mode: 'ask' },
    ],
    goesTo: [{ groupId: triage.group.id, access: 'edit' }],
    availableTo: [],
  })

  // Sam submits two, as his device would: the values in the section, himself as Submitter.
  const api = await Api.create(baseURL)
  await api.signIn(sam!.username, sam!.password)
  const samPerson = (await api.call<{ user: { personId: string } }>('GET', '/api/v1/auth/me')).user.personId
  const submit = async (title: string, text: string) => {
    const id = uuidv7()
    expect(
      await pushInserts(api, [
        {
          table: 'items',
          row: {
            id,
            type: 'initiative',
            title,
            description: 'Read the invoices.',
            tags: [],
            initiativeFormId: form.id,
          },
        },
        { table: 'item_sections', row: { id: uuidv7(), itemId: id, sectionId: section.id, sortOrder: 10 } },
        { table: 'field_values', row: { id: uuidv7(), itemId: id, fieldId: problem.id, value: text } },
        { table: 'field_values', row: { id: uuidv7(), itemId: id, fieldId: unit.id, value: 'fin' } },
        {
          table: 'assignments',
          row: {
            id: uuidv7(),
            itemId: id,
            personId: samPerson,
            role: 'Submitter',
            roleId: submitter.id,
            sortOrder: 'a0',
          },
        },
      ]),
    ).toEqual(['accepted', 'accepted', 'accepted', 'accepted', 'accepted'])
    return id
  }
  const ideaTitle = `Invoice recognition ${stamp}`
  const noteTitle = `Invoice archive ${stamp}`
  const toIdea = await submit(ideaTitle, 'We type every invoice.')
  const toNote = await submit(noteTitle, 'Nobody finds old invoices.')
  await api.dispose()

  // Tara converts the first: Idea or Note, not Project (she may not create projects).
  const { page, seen } = await device(browser, tara!, `/initiatives/${toIdea}`)
  await expect(page.getByRole('heading', { level: 1, name: ideaTitle })).toBeVisible()
  await page.getByRole('button', { name: 'Convert…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Convert initiative' })
  const choices = dialog.getByTestId('convert-target')
  await expect(choices.getByRole('button')).toHaveText(['Idea', 'Note'])
  await expect(dialog.getByLabel('Idea title')).toHaveValue(ideaTitle)
  await expect(dialog).toContainText('the sections and field values that apply to ideas')
  await expect(dialog).toContainText('moves to Accepted')
  await audit(page, 'the convert dialog', '[role="dialog"]')
  await dialog.getByRole('button', { name: 'Convert', exact: true }).click()
  await expect(page).toHaveURL(/\/ideas\/[0-9a-f-]{36}$/)
  const ideaId = /\/ideas\/([0-9a-f-]{36})/.exec(page.url())![1]!
  await expect(page.getByRole('heading', { level: 1, name: ideaTitle })).toBeVisible()
  await expect(page.getByTestId('sync-pending')).toHaveCount(0, { timeout: 15_000 })
  // The values in the idea's section, its origin.
  const ideaSection = page.getByTestId(`section-${section.id}`)
  await expect(ideaSection).toContainText('We type every invoice.')
  await expect(ideaSection).toContainText('Finance')
  await expect(page.getByTestId('origin')).toContainText(/initiative IN-\d+/)
  await expect(page.getByTestId('origin')).toContainText(ideaTitle)
  const ideaKey = (await page
    .getByText(/^I-\d+$/)
    .first()
    .textContent())!.trim()

  // The initiative: Accepted, converted to the idea, no second conversion.
  await page.goto(`/initiatives/${toIdea}`)
  await expect(page.getByRole('heading', { level: 1, name: ideaTitle })).toBeVisible()
  await expect(page.getByText(`Converted to ${ideaKey}`)).toBeVisible()
  await expect(page.getByText('Accepted').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Convert…' })).toHaveCount(0)

  // The second into a note: the submitted values as text.
  await page.goto(`/initiatives/${toNote}`)
  await expect(page.getByRole('heading', { level: 1, name: noteTitle })).toBeVisible()
  await page.getByRole('button', { name: 'Convert…' }).click()
  const second = page.getByRole('dialog', { name: 'Convert initiative' })
  await second.getByTestId('convert-target').getByRole('button', { name: 'Note' }).click()
  await expect(second.getByLabel('Note title')).toHaveValue(noteTitle)
  await expect(second).toContainText('the description, then the submitted values as a list')
  await expect(second.getByLabel('Status')).toHaveCount(0)
  await second.getByRole('button', { name: 'Convert', exact: true }).click()
  await expect(page).toHaveURL(/\/notes\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('heading', { level: 1, name: noteTitle })).toBeVisible()
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: /^From initiative IN-\d+$/ })).toBeVisible()
  await expect(
    main.getByRole('listitem').filter({ hasText: `Which problem ${stamp}: Nobody finds old invoices.` }),
  ).toBeVisible()
  await expect(main.getByRole('listitem').filter({ hasText: `Business unit ${stamp}: Finance` })).toBeVisible()
  await expect(page.getByTestId('origin')).toContainText(noteTitle)
  await expect(page.getByTestId('sync-pending')).toHaveCount(0, { timeout: 15_000 })
  expect(seen).toEqual([])

  // Sam follows the idea: the Submitter came along, he may read it and report on it.
  const samDevice = await device(browser, sam!, `/ideas/${ideaId}`)
  await expect(samDevice.page.getByRole('heading', { level: 1, name: ideaTitle })).toBeVisible({ timeout: 15_000 })
  await expect(samDevice.page.getByTestId('report-access')).toHaveText('Read and report')
  await expect(samDevice.page.getByTestId('assignments')).toContainText('Submitter')
  expect(samDevice.seen).toEqual([])
})
