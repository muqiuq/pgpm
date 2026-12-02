import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  Api,
  adminApi,
  createTeam,
  groupByName,
  localRows,
  offlineReady,
  problems,
  pullAll,
  signInAs,
  transitionsOver,
  type Team,
  type TestUser,
  type WireRow,
} from './helpers'

/**
 * Initiatives end to end (doc 20 §6.11) with the seeded configuration of the e2e stack's first start: `innovation-ai`
 * 1.3.0's form *AI use case proposal*, its groups *Innovation team* (Initiatives: Triage) and *Review board* (the form's
 * read share), the section *Triage* (editable by the innovation team only) and the shared view *Initiatives to triage*.
 *
 * A user whose only right is *Initiatives: Create* submits the form offline through its page and sees the red
 * not-synced note; the preset *Source of the idea* is not asked. Back online, an innovation-team member sees it arrive
 * live in *Initiatives to triage*, sets *In review*, writes the triage feedback and converts it into an idea: the
 * submitted values – the preset too – are in the idea's *Use case profile* and *Value*, the initiative reads *Accepted*
 * and *Converted to I-…* and leaves the view. The submitter sees the status and the feedback live, can't change the
 * status or the Triage section (nor can his device's server writes), and follows the idea through the *Submitter* role
 * carried along (report access, in *the Dashboard → My items*). A review-board member reads the initiative and can change
 * nothing; a colleague of an unrelated group never receives it. axe-core's WCAG 2.1 A and AA rules (as a11y.spec.ts)
 * check the submission page, the view, the initiative with its Triage section (the triager's and the submitter's) and
 * the convert dialog.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
const FORM = 'AI use case proposal'

let admin: Api
let submitters: Team
let others: Team
const contexts: BrowserContext[] = []

test.setTimeout(240_000)

test.beforeEach(async ({ baseURL }) => {
  admin = await adminApi(baseURL)
  // A group whose only right is to submit (decision #8), and an unrelated one alike.
  submitters = await createTeam(baseURL, ['Sam'], { Initiatives: 'Create' })
  others = await createTeam(baseURL, ['Cleo'], { Initiatives: 'Create' })
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  for (const api of [admin, submitters.admin, others.admin]) await api.dispose()
})

/** A user in the seeded group of that name only, added to it through the admin API, the temporary password changed. */
async function memberOf(baseURL: string | undefined, name: string, groupName: string): Promise<TestUser> {
  const group = await groupByName(admin, groupName)
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  const username = `${name.toLowerCase()}-${stamp}`
  const created = await admin.call<{ user: { id: string }; temporaryPassword: { password: string } }>(
    'POST',
    '/api/v1/users',
    { username, displayName: `${name} ${stamp}`, groupIds: [] },
  )
  await admin.call('POST', `/api/v1/groups/${group.id}/members`, { userIds: [created.user.id] })
  const password = `e2e-${stamp}-${name.toLowerCase()}-pw`
  const own = await Api.create(baseURL)
  await own.signIn(username, created.temporaryPassword.password)
  await own.changePassword(created.temporaryPassword.password, password)
  await own.dispose()
  return { id: created.user.id, username, password, name: `${name} ${stamp}` }
}

async function device(browser: Browser, user: TestUser, path: string): Promise<{ page: Page; seen: string[] }> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  const seen = problems(page)
  await signInAs(page, user, path)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')
  return { page, seen }
}

async function audit(page: Page, what: string, include?: string) {
  await expect(page.locator('.p-progressspinner')).toHaveCount(0)
  await transitionsOver(page)
  const builder = new AxeBuilder({ page }).withTags(TAGS)
  const result = await (include ? builder.include(include) : builder).analyze()
  const found = result.violations.map(
    (v) =>
      `${v.id} (${v.impact}) ${v.help}: ${v.nodes
        .slice(0, 4)
        .map((n) => n.target.join(' '))
        .join(' | ')}`,
  )
  expect(found, `axe on ${what}`).toEqual([])
}

/** Picks an option of a Select (PrimeVue) by the combobox's name, and waits for its list to close. */
async function choose(page: Page, scope: Page | ReturnType<Page['locator']>, combobox: string, option: string) {
  await scope.getByRole('combobox', { name: combobox, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
  await expect(page.getByRole('listbox')).toHaveCount(0)
}

/** A section panel of the item's page by its name. */
const panel = (page: Page, name: string) =>
  page.locator('section.section-panel', { has: page.getByRole('button', { name, exact: true }) })

/** One patch as the user's device would push it; answers the result code. */
async function pushPatch(api: Api, table: string, row: WireRow, changes: Record<string, unknown>): Promise<string> {
  const answer = await api.call<{ results: { status: string; code?: string }[] }>('POST', '/api/v1/sync', {
    clientId: crypto.randomUUID(),
    appVersion: 'e2e',
    since: 0,
    limit: 1,
    pull: false,
    resolved: [],
    mutations: [
      {
        mutationId: crypto.randomUUID(),
        batch: crypto.randomUUID(),
        table,
        id: row.id,
        op: 'patch',
        baseRev: row.rev,
        changes: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, { old: row[k] ?? null, new: v }])),
        row: null,
        clientChangedAt: new Date().toISOString(),
      },
    ],
  })
  return answer.results.map((r) => r.code ?? r.status)[0]!
}

test('a submitter proposes an AI use case offline; the innovation team triages it and converts it into an idea he follows', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const title = `Automated invoice recognition ${stamp}`
  const problem = `We type every supplier invoice by hand ${stamp}.`
  const feedback = `Promising: we assess it as an idea next week ${stamp}.`
  const [sam] = submitters.users as [TestUser]
  const [cleo] = others.users as [TestUser]
  const ines = await memberOf(baseURL, 'Ines', 'Innovation team')
  const rob = await memberOf(baseURL, 'Rob', 'Review board')

  // Ines of the innovation team opens the shared view Initiatives to triage.
  const triager = await device(browser, ines, '/initiatives')
  const triage = triager.page
  await expect(triage.getByRole('heading', { level: 1, name: 'Initiatives' })).toBeVisible()
  await triage.getByTestId('saved-views').click()
  await triage.getByRole('menuitem', { name: 'Initiatives to triage (shared)' }).click()
  await expect(triage.getByTestId('saved-views')).toHaveText('Initiatives to triage')
  await expect(triage.getByRole('columnheader')).toContainText([
    'Key',
    'Title',
    'Status',
    'Form',
    'Submitted by',
    'Submitted on',
    'Days in status',
  ])
  await audit(triage, 'the view Initiatives to triage')

  // Cleo, of an unrelated group, watches her Initiatives list all along.
  const colleague = await device(browser, cleo, '/initiatives')
  await expect(colleague.page.getByRole('heading', { level: 1, name: 'Initiatives' })).toBeVisible()

  // Sam may only submit: the Dashboard, the top bar's button, the chooser (core's form and this one), the AI form's page.
  const submitter = await device(browser, sam, '/')
  const page = submitter.page
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.getByTestId('submit-initiative-bar').click()
  const chooser = page.getByRole('dialog', { name: 'Submit an initiative' })
  await chooser.getByRole('link', { name: new RegExp(`^${FORM} Describe a task where AI could help\\.`) }).click()
  await expect(page).toHaveURL(/\/initiatives\/new\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('heading', { level: 1, name: `Submit an initiative · ${FORM}` })).toBeVisible()
  await expect(page.getByTestId('initiative-intro')).toContainText(
    'The innovation team looks at every proposal within two weeks',
  )
  for (const name of ['Use case profile', 'Value', 'Risk & responsibility'])
    await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible()
  // Only what a submitter answers: not the preset source, not the triage, not the assessment.
  await expect(page.getByTestId('initiative-field-problem')).toBeVisible()
  for (const key of ['idea_source', 'triage_feedback', 'triage_outcome', 'transformation_level', 'impact_reach'])
    await expect(page.getByTestId(`initiative-field-${key}`)).toHaveCount(0)
  await expect(page.getByTestId('initiative-goes-to')).toHaveText('Goes to: Innovation team, Review board')
  const description = page
    .getByRole('group', { name: 'What should AI do? (in your words)' })
    .locator('[contenteditable="true"]')
  await expect(description).toBeVisible()
  await audit(page, 'the submission page of the AI use case proposal')

  // Offline: the form filled in and submitted.
  await offlineReady(page)
  await page.context().setOffline(true)
  await expect(page.getByTestId('sync-indicator')).toContainText('Offline')
  await page.getByLabel('Name of the use case').fill(title)
  await description.click()
  await page.keyboard.type('Read the invoices and book them.')
  await page.getByLabel('Addressed problem').fill(problem)
  await page.getByLabel('Expected output').fill('A booking proposal per invoice.')
  await choose(page, page, 'Impact field', 'Process innovation & operating models')
  await page.getByLabel('Business unit').fill('Finance')
  // A MultiSelect opens from its box (its combobox is a hidden input under the label).
  await page.getByTestId('initiative-field-strategic_advantages').locator('.p-multiselect').click()
  await page.getByRole('option', { name: 'Reduced complexity or risk' }).click()
  await page.getByRole('option', { name: 'Better responsiveness or efficiency' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await page.getByLabel('Estimated business value').fill('15000')
  await page.getByLabel('Estimated business value').press('Tab')
  await page.getByTestId('initiative-field-personal_data').getByRole('button', { name: 'No', exact: true }).click()
  await page.getByTestId('initiative-submit-button').click()

  // Its page: who will look at it, the key waiting for the sync, the red note.
  await expect(page).toHaveURL(/\/initiatives\/[0-9a-f-]{36}$/)
  const id = /initiatives\/([0-9a-f-]{36})$/.exec(page.url())![1]!
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  // Who works on it, not the review board that only reads it (§6.3).
  await expect(page.getByTestId('submitted-banner')).toHaveText('Submitted. Innovation team will look at it.')
  const header = page.locator('header.page-header')
  await expect(header.getByText('IN-…', { exact: true })).toBeVisible()
  await expect(header.getByText('Not synced yet')).toBeVisible()
  const indicator = page.getByTestId('sync-indicator')
  await expect(indicator).toHaveClass(/not-synced/)
  await expect(indicator).toHaveText(/^Offline · \d+ changes not synced$/)
  await expect(triage.getByRole('row', { name: new RegExp(title) })).toHaveCount(0)

  // Back online: numbered, and live in Ines's view – submitted, with its form, by Sam.
  await page.context().setOffline(false)
  await expect(header.getByText('Not synced yet')).toHaveCount(0, { timeout: 20_000 })
  await expect(header.getByText(/^IN-\d+$/)).toBeVisible()
  const key = (await header.getByText(/^IN-\d+$/).textContent())!.trim()
  await expect(indicator).not.toHaveClass(/not-synced/)
  const line = triage.getByRole('row', { name: new RegExp(title) })
  await expect(line).toBeVisible({ timeout: 20_000 })
  await expect(line).toContainText(key)
  await expect(line).toContainText('Submitted')
  await expect(line).toContainText(FORM)
  await expect(line).toContainText(sam.name)

  // Ines opens it: the values, the preset source, the Triage section hers to edit.
  await line.getByRole('link', { name: title }).click()
  await expect(triage).toHaveURL(new RegExp(`/initiatives/${id}$`))
  await expect(triage.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(triage.getByTestId('initiative-form')).toHaveText(FORM)
  const profile = panel(triage, 'Use case profile')
  await expect(profile.locator('dd[data-field="problem"]')).toContainText(problem)
  await expect(profile.locator('dd[data-field="idea_source"]')).toContainText('Initiative form')
  await expect(profile.locator('dd[data-field="business_unit"]')).toContainText('Finance')
  const triageSection = panel(triage, 'Triage')
  await expect(triageSection.getByLabel('Read-only for you')).toHaveCount(0)

  // In review, the outcome and the feedback.
  await choose(triage, triage, 'Status', 'In review')
  await expect(triage.locator('header.page-header')).toContainText('In review')
  await choose(triage, triageSection, 'Triage outcome', 'Becomes an idea')
  await triageSection.getByRole('button', { name: 'Edit Triage feedback' }).click()
  await triageSection.getByRole('textbox', { name: 'Triage feedback' }).fill(feedback)
  await triageSection.getByRole('button', { name: 'Save Triage feedback' }).click()
  await expect(triageSection.locator('dd[data-field="triage_feedback"]')).toContainText(feedback)
  await audit(triage, 'the initiative with the Triage section')

  // Sam's page follows live: the status, the feedback – neither his to change.
  await expect(header).toContainText('In review', { timeout: 20_000 })
  const samTriage = panel(page, 'Triage')
  await expect(samTriage.locator('dd[data-field="triage_feedback"]')).toContainText(feedback, { timeout: 20_000 })

  // Ines converts it into an idea: the dialog offers what she may create, the initiative moves to Accepted.
  await triage.getByRole('button', { name: 'Convert…' }).click()
  const dialog = triage.getByRole('dialog', { name: 'Convert initiative' })
  await expect(dialog.getByTestId('convert-target').getByRole('button')).toHaveText(['Idea', 'Project', 'Note'])
  await dialog.getByTestId('convert-target').getByRole('button', { name: 'Idea' }).click()
  await expect(dialog.getByLabel('Idea title')).toHaveValue(title)
  await expect(dialog).toContainText('the sections and field values that apply to ideas')
  await expect(dialog).toContainText('moves to Accepted')
  await audit(triage, 'the convert dialog', '[role="dialog"]')
  await dialog.getByRole('button', { name: 'Convert', exact: true }).click()
  await expect(triage).toHaveURL(/\/ideas\/[0-9a-f-]{36}$/)
  const ideaId = /\/ideas\/([0-9a-f-]{36})/.exec(triage.url())![1]!
  await expect(triage.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(triage.getByTestId('sync-pending')).toHaveCount(0, { timeout: 20_000 })
  const ideaKey = (await triage
    .locator('header.page-header')
    .getByText(/^I-\d+$/)
    .textContent())!.trim()
  // The submitted values in the idea's sections – same fields, the preset too – and its origin.
  const ideaProfile = panel(triage, 'Use case profile')
  await expect(ideaProfile.locator('dd[data-field="problem"]')).toContainText(problem)
  await expect(ideaProfile.locator('dd[data-field="expected_output"]')).toContainText('A booking proposal per invoice.')
  await expect(ideaProfile.locator('dd[data-field="impact_field"]')).toContainText(
    'Process innovation & operating models',
  )
  await expect(ideaProfile.locator('dd[data-field="business_unit"]')).toContainText('Finance')
  await expect(ideaProfile.locator('dd[data-field="idea_source"]')).toContainText('Initiative form')
  const value = panel(triage, 'Value')
  await expect(value.locator('dd[data-field="strategic_advantages"]')).toContainText('Reduced complexity or risk')
  await expect(value.locator('dd[data-field="strategic_advantages"]')).toContainText(
    'Better responsiveness or efficiency',
  )
  await expect(value.locator('dd[data-field="business_value_chf"]')).toContainText(/15.?000/)
  await expect(panel(triage, 'Triage')).toHaveCount(0)
  await expect(triage.getByTestId('origin')).toContainText(`initiative ${key}`)
  await expect(triage.getByTestId('assignments')).toContainText('Submitter')

  // The initiative: Accepted, converted to the idea, no second conversion – and out of the view.
  await triage.goto(`/initiatives/${id}`)
  await expect(triage.getByRole('heading', { level: 1, name: title })).toBeVisible()
  const triageHeader = triage.locator('header.page-header')
  await expect(triageHeader).toContainText('Accepted')
  await expect(triageHeader.getByText(`Converted to ${ideaKey}`)).toBeVisible()
  await expect(triage.getByRole('button', { name: 'Convert…' })).toHaveCount(0)
  await triage.getByRole('complementary', { name: 'Navigation' }).getByRole('link', { name: 'Initiatives' }).click()
  await expect(triage.getByTestId('saved-views')).toHaveText('Initiatives to triage')
  await expect(triage.getByRole('row', { name: new RegExp(title) })).toHaveCount(0)

  // Sam: Accepted and converted, live; the feedback; no status to change, the Triage section read-only.
  await expect(header).toContainText('Accepted', { timeout: 20_000 })
  await expect(header.getByText(`Converted to ${ideaKey}`)).toBeVisible({ timeout: 20_000 })
  await expect(samTriage.locator('dd[data-field="triage_feedback"]')).toContainText(feedback)
  await expect(samTriage.getByLabel('Read-only for you')).toBeVisible()
  await expect(samTriage.getByRole('button', { name: /^Edit Triage/ })).toHaveCount(0)
  await expect(samTriage.getByRole('combobox')).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Status', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Convert…' })).toHaveCount(0)
  // His own fields stay his to edit (he owns it, §6.5).
  await expect(panel(page, 'Use case profile').getByRole('button', { name: /^Edit Business unit/ })).toBeVisible()
  await audit(page, 'the submitter’s initiative with the Triage section')
  // … and the server refuses what his device can't offer: the status, the triage feedback.
  const samApi = await Api.create(baseURL)
  await samApi.signIn(sam.username, sam.password)
  const samRows = await pullAll(samApi)
  const initiative = (samRows.items ?? []).find((i) => i.id === id)!
  const inReview = (samRows.statuses ?? []).find((s) => s.itemType === 'initiative' && s.name === 'In review')!
  const feedbackField = (samRows.field_definitions ?? []).find((f) => f.key === 'triage_feedback')!
  const feedbackRow = (samRows.field_values ?? []).find((v) => v.itemId === id && v.fieldId === feedbackField.id)!
  expect(feedbackRow.value).toBe(feedback)
  expect(await pushPatch(samApi, 'items', initiative, { statusId: inReview.id })).toBe('missing_right')
  expect(await pushPatch(samApi, 'field_values', feedbackRow, { value: 'Accepted at once.' })).toBe('missing_access')
  // The Submitter came along: the idea is his to read and report on.
  expect((samRows.items ?? []).find((i) => i.id === ideaId)?.access).toBe('report')
  await samApi.dispose()

  // the Dashboard → My items, under Submitter: his initiative, and the idea with the role's report access.
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
  const mine = page.getByTestId('my-items').locator('[data-role="Submitter"]')
  const own = mine.getByRole('listitem').filter({ has: page.getByText(key, { exact: true }) })
  await expect(own).toContainText('your initiative', { timeout: 20_000 })
  await expect(own).toContainText('Accepted')
  const followed = mine.getByRole('listitem').filter({ has: page.getByText(ideaKey, { exact: true }) })
  await expect(followed).toContainText('report access')
  await followed.getByRole('link', { name: title }).click()
  await expect(page).toHaveURL(new RegExp(`/ideas/${ideaId}$`))
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(page.getByTestId('report-access')).toHaveText('Read and report')
  await expect(page.getByTestId('assignments')).toContainText('Submitter')
  await expect(panel(page, 'Use case profile').locator('dd[data-field="problem"]')).toContainText(problem)

  // Rob of the review board (the form's read share) reads it and can change nothing.
  const board = await device(browser, rob, `/initiatives/${id}`)
  const boardHeader = board.page.locator('header.page-header')
  await expect(board.page.getByRole('heading', { level: 1, name: title })).toBeVisible({ timeout: 20_000 })
  await expect(boardHeader.getByText('Read only', { exact: true })).toBeVisible()
  await expect(boardHeader).toContainText('Accepted')
  const boardTriage = panel(board.page, 'Triage')
  await expect(boardTriage.locator('dd[data-field="triage_feedback"]')).toContainText(feedback)
  await expect(panel(board.page, 'Use case profile').locator('dd[data-field="problem"]')).toContainText(problem)
  await expect(board.page.getByRole('main').getByRole('button', { name: /^Edit / })).toHaveCount(0)
  await expect(board.page.getByRole('combobox', { name: 'Status', exact: true })).toHaveCount(0)
  await expect(board.page.getByRole('button', { name: 'Convert…' })).toHaveCount(0)
  await expect(board.page.getByRole('button', { name: /^Share/ })).toHaveCount(0)

  // Cleo never received it: not in her list, not on her device, not in her pull.
  await expect(colleague.page.getByRole('row', { name: new RegExp(title) })).toHaveCount(0)
  expect((await localRows(colleague.page, 'items')).filter((i) => i.id === id || i.id === ideaId)).toEqual([])
  const cleoApi = await Api.create(baseURL)
  await cleoApi.signIn(cleo.username, cleo.password)
  const cleoRows = await pullAll(cleoApi)
  await cleoApi.dispose()
  expect((cleoRows.items ?? []).filter((i) => i.id === id || i.id === ideaId)).toEqual([])
  expect((cleoRows.field_values ?? []).filter((v) => v.itemId === id)).toEqual([])

  for (const who of [triager, colleague, submitter, board]) expect(who.seen).toEqual([])
})
