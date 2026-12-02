import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  Api,
  createTeam,
  localRows,
  problems,
  pullAll,
  pushInserts,
  signInAs,
  signInAsAdmin,
  uuidv7,
  transitionsOver,
  type Team,
  type TestUser,
} from './helpers'

/**
 * Project owners (doc 15 §6, end to end) against the e2e stack: an admin makes a role grant *report* in the roles admin
 * and assigns a fresh user's person to a staff project with it in the persons panel. That user – no create right –
 * lands on the *Dashboard* with exactly that project; its page is read-only with the report tag and without the section only
 * staff may see. Removing the assignment takes the project from their device live. axe-core's WCAG 2.1 A and AA rules
 * (as a11y.spec.ts) check the *Dashboard*. The *Reports* tab offers *New report* (doc 16; reports.spec.ts writes one).
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let staff: Team
let owners: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  staff = await createTeam(baseURL, ['Ana'], { Projects: 'Create' })
  // The project owners' group: no rights, so no History and nothing to create (doc 15 §2.3).
  owners = await createTeam(baseURL, ['Olga'], {})
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  await staff.admin.dispose()
  await owners.admin.dispose()
})

async function browserPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext()
  contexts.push(context)
  return context.newPage()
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

/** Ana's project, shared with the staff at edit, with a section only the staff may see and a value in it. */
async function staffProject(baseURL: string | undefined, ana: TestUser, stamp: string) {
  const section = await staff.admin.call<{ id: string }>('POST', '/api/v1/config/sections', {
    name: `Staff only ${stamp}`,
    description: null,
    appliesTo: ['project'],
    defaultFor: [],
    collapsedByDefault: false,
    access: [{ groupId: staff.group.id, level: 'view' }],
  })
  const field = await staff.admin.call<{ id: string }>('POST', '/api/v1/config/fields', {
    sectionId: section.id,
    key: `margin_${stamp}`,
    label: `Margin ${stamp}`,
    helpText: null,
    type: 'text',
    config: {},
    required: false,
    defaultValue: null,
  })
  const api = await Api.create(baseURL)
  await api.signIn(ana.username, ana.password)
  const id = uuidv7()
  const title = `Invoice capture ${stamp}`
  expect(
    await pushInserts(api, [
      { table: 'items', row: { id, type: 'project', title, tags: [] } },
      { table: 'item_shares', row: { id: uuidv7(), itemId: id, groupId: staff.group.id, access: 'edit' } },
      { table: 'item_sections', row: { id: uuidv7(), itemId: id, sectionId: section.id, sortOrder: 10 } },
      { table: 'field_values', row: { id: uuidv7(), itemId: id, fieldId: field.id, value: `Secret margin ${stamp}` } },
    ]),
  ).toEqual(['accepted', 'accepted', 'accepted', 'accepted'])
  await api.dispose()
  return { id, title, sectionName: `Staff only ${stamp}`, fieldId: field.id }
}

test('a project owner reports on their project only: the Dashboard, read-only, no staff section, gone when unassigned', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const [ana] = staff.users
  const [olga] = owners.users
  const project = await staffProject(baseURL, ana!, stamp)
  // A role of this test's own, granting nothing yet: the admin makes it grant report.
  const roleName = `Owner ${stamp}`
  await staff.admin.call('POST', '/api/v1/config/roles', { name: roleName, description: null, grants: 'none' })

  const admin = await browserPage(browser)
  const adminProblems = problems(admin)
  await signInAsAdmin(admin)
  await admin.goto('/admin/roles')
  await admin.getByRole('button', { name: `Edit ${roleName}` }).click()
  const dialog = admin.getByRole('dialog', { name: `Edit role ${roleName}` })
  await dialog.getByRole('combobox', { name: 'Grants access' }).click()
  await admin.getByRole('option', { name: 'Report', exact: true }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  const roleRow = admin.locator('li', { hasText: roleName })
  await expect(roleRow.getByTestId('grants-access')).toHaveText('Report access')

  // Olga's person, assigned with the role in the project's persons panel.
  await admin.goto(`/projects/${project.id}`)
  await expect(admin.getByRole('heading', { level: 1, name: project.title })).toBeVisible()
  await admin.getByRole('button', { name: 'Assign person' }).click()
  await admin.locator('#assign-person').fill(olga!.name)
  await admin.getByRole('option', { name: new RegExp(olga!.name) }).click()
  await admin.locator('#assign-role').fill(roleName)
  await admin.getByRole('option', { name: `${roleName} · report access` }).click()
  await admin.getByRole('button', { name: 'Assign', exact: true }).click()
  const panel = admin.getByTestId('assignments')
  await expect(panel.locator('li', { hasText: olga!.name })).toContainText('→ report access')
  await expect(panel.locator('li', { hasText: olga!.name })).not.toContainText('No account yet')
  // The Share dialog lists her access through the role.
  await admin.getByRole('button', { name: /^Share · / }).click()
  await expect(admin.getByTestId('share-audience').locator('li', { hasText: olga!.name })).toContainText(
    `${roleName} (role)`,
  )
  await admin.getByRole('button', { name: 'Cancel' }).click()

  // The server: her pull holds the project, not the staff section's value.
  await expect
    .poll(async () => {
      const api = await Api.create(baseURL)
      await api.signIn(olga!.username, olga!.password)
      const rows = await pullAll(api)
      await api.dispose()
      return [
        (rows.items ?? []).filter((i) => i.id === project.id).map((i) => i.access),
        (rows.field_values ?? []).filter((v) => v.fieldId === project.fieldId).length,
      ]
    })
    .toEqual([['report'], 0])

  // Olga lands on the Dashboard: exactly her project.
  const page = await browserPage(browser)
  const seen = problems(page)
  await signInAs(page, olga!, '/')
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  const myItems = page.getByTestId('my-items')
  await expect(myItems.getByRole('link', { name: project.title })).toBeVisible()
  await expect(myItems.locator('li')).toHaveCount(1)
  await expect(myItems.locator(`[data-role="${roleName}"]`)).toContainText('report access')
  await expect(page.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
  await audit(page, 'the Dashboard')

  // Its page: read-only, with the report tag, without the staff section.
  await myItems.getByRole('link', { name: project.title }).click()
  await expect(page.getByRole('heading', { level: 1, name: project.title })).toBeVisible()
  await expect(page.getByTestId('report-access')).toHaveText('Read and report')
  await expect(page.getByRole('button', { name: 'Assign person' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit description' })).toHaveCount(0)
  await expect(page.getByText(project.sectionName)).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'History' })).toHaveCount(0)
  expect((await localRows(page, 'field_values')).filter((v) => v.fieldId === project.fieldId)).toEqual([])
  // Her Reports tab: she may write a report (doc 16 §2.2).
  await page.getByRole('main').getByRole('link', { name: 'Reports', exact: true }).click()
  await expect(page.getByRole('button', { name: 'New report' })).toBeVisible()

  // Unassigned by the admin: the project leaves her device live.
  await page.goto('/dashboard')
  await expect(myItems.getByRole('link', { name: project.title })).toBeVisible()
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')
  await panel.getByRole('button', { name: `Remove ${olga!.name}` }).click()
  await expect(panel.locator('li', { hasText: olga!.name })).toHaveCount(0)
  await expect(page.getByText('Nothing is assigned to you yet.')).toBeVisible({ timeout: 20_000 })
  await expect
    .poll(async () => (await localRows(page, 'items')).filter((i) => i.id === project.id).length, { timeout: 20_000 })
    .toBe(0)
  await audit(page, 'the Dashboard, empty')

  expect(seen).toEqual([])
  expect(adminProblems).toEqual([])
})
