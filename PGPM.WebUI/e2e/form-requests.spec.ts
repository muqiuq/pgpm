import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  Api,
  createTeam,
  localRows,
  offlineReady,
  problems,
  pushInserts,
  signInAs,
  uuidv7,
  transitionsOver,
  type Team,
  type TestUser,
} from './helpers'

/**
 * Form requests (doc 17 §6, end to end) against the e2e stack: Anna asks her project owner Clara (report access through a
 * role that receives requests) to fill out a section; Clara finds it in the *Dashboard*, fills two fields offline, reconnects
 * and submits; Anna sees the revision in the header and the History – Clara's values marked for her request, *revision
 * 1* –, restores one old value from the History, asks again, and after the second submission compares it with the
 * first. Clara can no longer edit the section. axe-core's WCAG 2.1 A and AA rules check the dialog and the banner.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let staff: Team
let owners: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  staff = await createTeam(baseURL, ['Anna'], { Projects: 'Create', History: 'View' })
  owners = await createTeam(baseURL, ['Clara'], {})
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  await staff.admin.dispose()
  await owners.admin.dispose()
})

interface Device {
  context: BrowserContext
  page: Page
  seen: string[]
}

async function device(browser: Browser, user: TestUser, path: string): Promise<Device> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  const seen = problems(page)
  await signInAs(page, user, path)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')
  return { context, page, seen }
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

test('Anna requests a section from her project owner Clara, who fills it out offline and submits; revisions in the History', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const [anna] = staff.users
  const [clara] = owners.users
  // The section, its required number and a text; a role of this test's own granting report, receiving requests.
  const sectionName = `Value ${stamp}`
  const section = await staff.admin.call<{ id: string }>('POST', '/api/v1/config/sections', {
    name: sectionName,
    description: null,
    appliesTo: ['project'],
    defaultFor: [],
    collapsedByDefault: false,
  })
  const field = async (key: string, label: string, type: string, required: boolean) =>
    staff.admin.call<{ id: string }>('POST', '/api/v1/config/fields', {
      sectionId: section.id,
      key,
      label,
      helpText: null,
      type,
      config: {},
      required,
      defaultValue: null,
    })
  const savings = { key: `savings_${stamp}`, label: `Savings ${stamp}` }
  const fte = { key: `fte_${stamp}`, label: `FTE ${stamp}` }
  const savingsField = await field(savings.key, savings.label, 'number', true)
  await field(fte.key, fte.label, 'text', false)
  const roleName = `Owner ${stamp}`
  const role = await staff.admin.call<{ id: string }>('POST', '/api/v1/config/roles', {
    name: roleName,
    description: null,
    grants: 'report',
    receivesRequests: true,
  })
  const claraApi = await Api.create(baseURL)
  await claraApi.signIn(clara!.username, clara!.password)
  const claraPerson = (await claraApi.call<{ user: { personId: string } }>('GET', '/api/v1/auth/me')).user.personId
  await claraApi.dispose()

  // Anna's project: the section with a first value, Clara as its project owner.
  const api = await Api.create(baseURL)
  await api.signIn(anna!.username, anna!.password)
  const project = uuidv7()
  const title = `Invoice capture ${stamp}`
  expect(
    await pushInserts(api, [
      { table: 'items', row: { id: project, type: 'project', title, tags: [] } },
      { table: 'item_sections', row: { id: uuidv7(), itemId: project, sectionId: section.id, sortOrder: 10 } },
      { table: 'field_values', row: { id: uuidv7(), itemId: project, fieldId: savingsField.id, value: 90000 } },
      {
        table: 'assignments',
        row: { id: uuidv7(), itemId: project, personId: claraPerson, role: roleName, roleId: role.id, sortOrder: 'a0' },
      },
    ]),
  ).toEqual(['accepted', 'accepted', 'accepted', 'accepted'])
  await api.dispose()

  // Anna asks: the dialog offers her project owner, preselected.
  const annaDevice = await device(browser, anna!, `/projects/${project}`)
  const annaPage = annaDevice.page
  const annaSection = annaPage.getByTestId(`section-${section.id}`)
  await annaSection.getByRole('button', { name: `More actions for ${sectionName}` }).click()
  await annaPage.getByRole('menuitem', { name: `Request from owner ${stamp}…` }).click()
  const dialog = annaPage.getByRole('dialog', { name: `Request ${sectionName}` })
  await expect(dialog.getByRole('radio', { name: new RegExp(clara!.name) })).toBeChecked()
  await audit(annaPage, 'the request dialog', '[role="dialog"]')
  await dialog.getByLabel('Message').fill('Please add the expected savings for 2027.')
  await dialog.getByLabel('Due on').fill('2027-01-15')
  await dialog.getByRole('button', { name: 'Send request' }).click()
  await expect(dialog).toBeHidden()
  await expect(annaSection.getByTestId('request-state')).toContainText(`Requested from ${clara!.name}`)

  // Clara: the Dashboard lists it; the item opens at the section, with the banner.
  const claraDevice = await device(browser, clara!, '/')
  const claraPage = claraDevice.page
  await expect(claraPage).toHaveURL(/\/dashboard$/)
  const mine = claraPage.getByTestId('requests-mine')
  await expect(mine).toContainText(sectionName)
  await expect(mine).toContainText(`From ${anna!.name}`)
  await expect(mine).toContainText('Please add the expected savings for 2027.')
  await mine.getByRole('link', { name: new RegExp(title) }).click()
  const claraSection = claraPage.getByTestId(`section-${section.id}`)
  const banner = claraSection.getByTestId('request-banner')
  await expect(banner).toContainText(`${anna!.name} asked you to fill out this section by`)
  await expect(banner.getByTestId('request-progress')).toHaveText('1 of 1 required field filled')
  await audit(claraPage, 'the item with the banner')

  // Offline, she fills two fields; back online, they sync and she submits.
  await offlineReady(claraPage)
  await claraDevice.context.setOffline(true)
  await expect(claraPage.getByTestId('sync-indicator')).toContainText('Offline')
  const savingsCell = claraSection.locator(`dd[data-field="${savings.key}"]`)
  await savingsCell.getByRole('button', { name: new RegExp(`^Edit ${savings.label}`) }).click()
  await savingsCell.getByRole('spinbutton', { name: savings.label }).fill('120000')
  await savingsCell.getByRole('spinbutton', { name: savings.label }).press('Enter')
  const fteCell = claraSection.locator(`dd[data-field="${fte.key}"]`)
  await fteCell.getByRole('button', { name: new RegExp(`^Edit ${fte.label}`) }).click()
  await fteCell.getByRole('textbox', { name: fte.label }).fill('4')
  await fteCell.getByRole('textbox', { name: fte.label }).press('Enter')
  await expect(claraPage.getByTestId('sync-pending')).toHaveText('2')
  await claraDevice.context.setOffline(false)
  await expect.poll(async () => (await localRows(claraPage, 'outbox')).length, { timeout: 20_000 }).toBe(0)
  await banner.getByRole('button', { name: 'Submit' }).click()
  await expect(banner).toBeHidden()
  await expect.poll(async () => (await localRows(claraPage, 'outbox')).length, { timeout: 20_000 }).toBe(0)
  // Submitted: the section is read-only for her again.
  await expect(savingsCell.getByRole('button', { name: new RegExp(`^Edit ${savings.label}`) })).toHaveCount(0)

  // Anna sees the revision, and the History lists Clara's values for her request and revision 1.
  await expect(annaSection.getByTestId('request-state')).toContainText(`Revision 1 submitted by ${clara!.name}`, {
    timeout: 20_000,
  })
  await annaSection.getByTestId('request-state').getByRole('link', { name: 'History' }).click()
  await expect(annaPage).toHaveURL(/\/history\?what=requests/)
  const history = annaPage.locator('.days')
  await expect(history).toContainText(`Submitted ${sectionName} revision 1 for ${anna!.name}'s request`)
  await expect(history).toContainText(`Requested ${sectionName} from ${clara!.name}`)
  const savingsLine = history.locator('.history-line', { hasText: `${sectionName} › ${savings.label}` })
  await expect(savingsLine).toContainText(`for ${anna!.name}'s request`)
  await expect(history.locator('.history-line', { hasText: `${sectionName} › ${fte.label}` })).toContainText(
    `for ${anna!.name}'s request`,
  )

  // She restores the old savings: the field is unchanged since, so at once.
  await savingsLine.getByRole('button', { name: 'Restore this value' }).click()
  await expect(annaPage.getByText('Value restored')).toBeVisible()
  await expect
    .poll(async () => (await localRows(annaPage, 'field_values')).find((v) => v.fieldId === savingsField.id)?.value)
    .toBe(90000)

  // A second request and submission: the History compares it with the first.
  await annaPage.goto(`/projects/${project}`)
  await annaSection.getByRole('button', { name: `More actions for ${sectionName}` }).click()
  await annaPage.getByRole('menuitem', { name: 'Request again…' }).click()
  await expect(dialog.getByRole('radio', { name: new RegExp(clara!.name) })).toBeChecked()
  await dialog.getByRole('button', { name: 'Send request' }).click()
  await expect(dialog).toBeHidden()
  await expect(banner).toBeVisible({ timeout: 20_000 })
  await banner.getByRole('button', { name: 'Submit' }).click()
  await expect(banner).toBeHidden()
  await expect(annaSection.getByTestId('request-state')).toContainText(`Revision 2 submitted by ${clara!.name}`, {
    timeout: 20_000,
  })
  await annaPage.goto(`/projects/${project}/history?what=requests`)
  await annaPage.getByRole('button', { name: 'Compare with 1' }).click()
  const revision = annaPage.getByTestId('revision-view')
  await expect(revision).toContainText(savings.label)
  await expect(revision).toContainText(/120,?000 → 90,?000/)
  await annaPage.keyboard.press('Escape')

  // Clara can no longer edit the section.
  await expect(savingsCell.getByRole('button', { name: new RegExp(`^Edit ${savings.label}`) })).toHaveCount(0)
  expect((await localRows(claraPage, 'form_requests')).map((r) => r.state).sort()).toEqual(['submitted', 'submitted'])

  expect(annaDevice.seen).toEqual([])
  expect(claraDevice.seen).toEqual([])
})
