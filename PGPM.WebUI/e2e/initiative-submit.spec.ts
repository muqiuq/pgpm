import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  Api,
  createTeam,
  offlineReady,
  problems,
  pullAll,
  signInAs,
  transitionsOver,
  type Team,
  type TestUser,
} from './helpers'

/**
 * Submitting an initiative (doc 20 §6.3, end to end) against the e2e stack: an admin makes a section for initiatives with
 * a required and an asked field and two forms for the submitters' group – one with the section, going to a staff group
 * at edit, one with the title only. A submitter whose only right is *Initiatives: Create* opens *Submit an initiative*
 * from the top bar, picks the form in the chooser, leaves the required field empty (the page names it), fills the form,
 * attaches a file, goes offline and submits: the initiative's page says who will look at it, its key waits for the sync
 * and the red not-synced note shows. Back online, the staff user's Initiatives list shows it live, its page the values
 * and the file; the submitter finds it in the Dashboard under *Submitter*. axe-core's WCAG 2.1 A and AA rules (as
 * a11y.spec.ts) check the chooser, the page and the new initiative's page.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let staff: Team
let submitters: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  staff = await createTeam(baseURL, ['Tara'], { Initiatives: 'Triage' })
  // A group whose only right is to submit (decision #8).
  submitters = await createTeam(baseURL, ['Sam'], { Initiatives: 'Create' })
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  await staff.admin.dispose()
  await submitters.admin.dispose()
})

async function device(browser: Browser, user: TestUser, path: string): Promise<Page> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  await signInAs(page, user, path)
  return page
}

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

test('a user who may only submit fills a form offline; the staff group sees it live with its values; the Dashboard has it', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const [sam] = submitters.users as [TestUser]
  const [tara] = staff.users as [TestUser]
  const admin = staff.admin
  const submitted = ((await pullAll(admin)).statuses ?? []).find(
    (s) => s.itemType === 'initiative' && s.name === 'Submitted' && !s.deleted,
  )!
  // A section for initiatives (Normal, unrestricted): a required and an asked field.
  const sectionName = `Use case ${stamp}`
  const section = await admin.call<{ id: string }>('POST', '/api/v1/config/sections', {
    name: sectionName,
    description: null,
    appliesTo: ['initiative'],
    defaultFor: [],
    collapsedByDefault: false,
    access: [],
  })
  const field = (key: string, label: string, type: string) =>
    admin.call<{ id: string }>('POST', '/api/v1/config/fields', {
      sectionId: section.id,
      key: `${key}_${stamp}`,
      label,
      helpText: null,
      type,
      config: {},
      required: false,
      defaultValue: null,
    })
  const problemLabel = `Which problem does it solve ${stamp}?`
  const unitLabel = `Business unit ${stamp}`
  const problem = await field('problem', problemLabel, 'textarea')
  const unit = await field('unit', unitLabel, 'text')
  const formName = `AI use case proposal ${stamp}`
  const form = await admin.call<{ id: string }>('POST', '/api/v1/config/initiative-forms', {
    name: formName,
    intro: 'Describe a task where AI could help.\n\nThe staff looks at every proposal within two weeks.',
    titleLabel: 'Name of the use case',
    descriptionLabel: 'What should AI do?',
    descriptionRequired: false,
    allowFiles: true,
    defaultStatusId: submitted.id,
    fields: [
      { fieldId: problem.id, mode: 'require' },
      { fieldId: unit.id, mode: 'ask' },
    ],
    goesTo: [{ groupId: staff.group.id, access: 'edit' }],
    availableTo: [submitters.group.id],
  })
  await admin.call('POST', '/api/v1/config/initiative-forms', {
    name: `Quick idea ${stamp}`,
    intro: null,
    titleLabel: null,
    descriptionLabel: null,
    descriptionRequired: false,
    allowFiles: false,
    defaultStatusId: submitted.id,
    fields: [],
    goesTo: [{ groupId: staff.group.id, access: 'edit' }],
    availableTo: [submitters.group.id],
  })

  // Tara of the staff group watches the Initiatives list.
  const colleague = await device(browser, tara, '/initiatives')
  const colleagueSeen = problems(colleague)
  await expect(colleague.getByRole('heading', { level: 1, name: 'Initiatives' })).toBeVisible()

  // Sam may only submit: he lands on the Dashboard, with the button in the top bar and at the top of the page.
  const page = await device(browser, sam, '/')
  const seen = problems(page)
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')
  // Two forms: a tile for each in the Dashboard's initiative box (doc 21 §2.5).
  await expect(page.getByTestId('initiative-box').getByTestId('initiative-forms')).toBeVisible()
  await page.getByTestId('submit-initiative-bar').click()
  const chooser = page.getByRole('dialog', { name: 'Submit an initiative' })
  await expect(chooser.getByRole('link', { name: `${formName} Describe a task where AI could help.` })).toBeVisible()
  await expect(chooser.getByRole('link', { name: `Quick idea ${stamp}` })).toBeVisible()
  await audit(page, 'the form chooser')
  await chooser.getByRole('link', { name: new RegExp(formName) }).click()

  // The page: the intro, the form's labels, the section's fields, where it goes.
  await expect(page).toHaveURL(new RegExp(`/initiatives/new/${form.id}$`))
  await expect(page.getByRole('heading', { level: 1, name: `Submit an initiative · ${formName}` })).toBeVisible()
  await expect(page.getByTestId('initiative-intro')).toContainText('Describe a task where AI could help.')
  await expect(page.getByRole('heading', { level: 2, name: sectionName })).toBeVisible()
  await expect(page.getByTestId('initiative-goes-to')).toHaveText(`Goes to: ${staff.group.name}`)
  const description = page.getByRole('group', { name: 'What should AI do?' }).locator('[contenteditable="true"]')
  await expect(description).toBeVisible()
  await audit(page, 'the submission page')

  // The required field left empty: the page names it, nothing is written.
  await page.getByLabel('Name of the use case').fill(`Automated invoice recognition ${stamp}`)
  await page.getByTestId('initiative-submit-button').click()
  await expect(page.getByTestId('initiative-refusal')).toHaveText(`Not submitted. Missing: ${problemLabel}.`)
  await expect(page).toHaveURL(new RegExp(`/initiatives/new/${form.id}$`))

  // Filled in, a file attached – offline.
  await offlineReady(page)
  await page.context().setOffline(true)
  await expect(page.getByTestId('sync-indicator')).toContainText('Offline')
  await description.click()
  await page.keyboard.type('Read the invoices and book them.')
  await page.getByLabel(problemLabel).fill('We type every invoice by hand.')
  await page.getByLabel(unitLabel).fill('Finance')
  await page.getByTestId('initiative-file-input').setInputFiles({
    name: 'invoice-samples.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% Three invoices\n'),
  })
  await expect(page.getByTestId('initiative-attachments')).toContainText('invoice-samples.pdf')
  await page.getByTestId('initiative-submit-button').click()

  // Its page: who will look at it, the key waiting for the sync, the red note.
  await expect(page).toHaveURL(/\/initiatives\/[0-9a-f-]{36}$/)
  const id = /initiatives\/([0-9a-f-]{36})$/.exec(page.url())![1]!
  const title = `Automated invoice recognition ${stamp}`
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(page.getByTestId('submitted-banner')).toContainText(`Submitted. ${staff.group.name} will look at it.`)
  await expect(page.getByText('Saved on this device – sent when online')).toBeVisible()
  const header = page.locator('header.page-header')
  await expect(header.getByText('IN-…', { exact: true })).toBeVisible()
  await expect(header.getByText('Not synced yet')).toBeVisible()
  const indicator = page.getByTestId('sync-indicator')
  await expect(indicator).toHaveClass(/not-synced/)
  await expect(indicator).toHaveText(/^Offline · \d+ changes not synced$/)
  await audit(page, 'the submitted initiative')
  await page.waitForTimeout(1000)
  await expect(colleague.getByRole('row', { name: new RegExp(title) })).toHaveCount(0)

  // Back online: numbered; Tara's list shows it without reloading; its page the values and the file.
  await page.context().setOffline(false)
  await expect(header.getByText('Not synced yet')).toHaveCount(0, { timeout: 20_000 })
  await expect(header.getByText(/^IN-\d+$/)).toBeVisible()
  await expect(indicator).not.toHaveClass(/not-synced/)
  const line = colleague.getByRole('row', { name: new RegExp(title) })
  await expect(line).toBeVisible({ timeout: 20_000 })
  await expect(line).toContainText('Submitted')
  await expect(line).toContainText(formName)
  await expect(line).toContainText(sam.name)
  await line.getByRole('link', { name: title }).click()
  await expect(colleague.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(colleague.getByRole('main')).toContainText('Read the invoices and book them.')
  const panel = colleague.getByTestId(`section-${section.id}`)
  await expect(panel.locator(`dd[data-field="problem_${stamp}"]`)).toContainText('We type every invoice by hand.')
  await expect(panel.locator(`dd[data-field="unit_${stamp}"]`)).toContainText('Finance')
  await expect(colleague.getByRole('main')).toContainText('invoice-samples.pdf', { timeout: 20_000 })
  await expect
    .poll(
      async () => {
        const api = await Api.create(baseURL)
        await api.signIn(tara.username, tara.password)
        const rows = await pullAll(api)
        await api.dispose()
        return [
          (rows.items ?? []).filter((i) => i.id === id).map((i) => `${i.statusId} ${i.ownerUserId} ${i.access}`),
          (rows.files ?? []).filter((f) => f.itemId === id).map((f) => `${f.fileName} ${f.status}`),
          (rows.assignments ?? []).filter((a) => a.itemId === id).map((a) => a.role),
        ]
      },
      { timeout: 20_000 },
    )
    .toEqual([[`${submitted.id} ${sam.id} edit`], ['invoice-samples.pdf available'], ['Submitter']])

  // Sam's the Dashboard: under Submitter, his own.
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
  const mine = page.getByTestId('my-items').locator('[data-role="Submitter"]')
  await expect(mine).toContainText(title, { timeout: 20_000 })
  await expect(mine).toContainText('your initiative')

  expect(seen).toEqual([])
  expect(colleagueSeen).toEqual([])
})
