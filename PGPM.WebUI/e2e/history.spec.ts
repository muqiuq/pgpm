import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createTeam, localRows, problems, signInAs, transitionsOver, type Team } from './helpers'

/**
 * The readable History (docs/11 §7): a project created from the *AI use case* template, its status changed and one
 * statement rated – the History tab shows three operations in words, grouped by day with a time each, and no id
 * anywhere on the page; the *What* filter runs on the server and stays in the URL; axe finds nothing.
 * Against the e2e stack, which seeds `core` and `innovation-ai` on its first start.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

let team: Team

test.beforeEach(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Ana'], { Projects: 'Create', History: 'View' })
})

test.afterEach(async () => {
  await team.admin.dispose()
})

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

/** The page's visible text has no id in it. */
async function noIds(page: Page) {
  const text = await page.locator('body').innerText()
  expect(text.match(UUID)?.[0] ?? null, 'an id on the page').toBeNull()
}

test('a project from a template, a status change and a rating read as three entries in words', async ({ page }) => {
  const seen = problems(page)
  await signInAs(page, team.users[0]!, '/projects')
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')

  const title = `Invoice capture ${Date.now().toString(36)}`
  await page.getByRole('button', { name: 'New project' }).click()
  const dialog = page.getByRole('dialog', { name: 'New project' })
  await dialog.getByLabel('Title').fill(title)
  await dialog.getByLabel('Template').click()
  await page.getByRole('option', { name: /AI use case/ }).click()
  await expect(dialog.getByLabel('Status')).toContainText('Preparing test')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect.poll(async () => (await localRows(page, 'outbox')).length).toBe(0)

  await page.getByLabel('Status', { exact: true }).click()
  await page.getByRole('option', { name: 'Prototype / PoC' }).click()
  await expect.poll(async () => (await localRows(page, 'outbox')).length).toBe(0)
  const label = 'We have access to the data'
  await page
    .getByRole('group', { name: label })
    .getByRole('button', { name: `${label}: 4`, exact: true })
    .click()
  await expect.poll(async () => (await localRows(page, 'outbox')).length).toBe(0)

  await page.getByRole('navigation', { name: 'Project', exact: true }).getByRole('link', { name: 'History' }).click()
  const operations = page.locator('li.operation')
  await expect(operations).toHaveCount(3)
  await expect(page.getByRole('heading', { level: 3, name: 'Today' })).toBeVisible()
  await expect(operations.nth(0)).toContainText('Rated')
  await expect(operations.nth(0)).toContainText(`Feasibility › ${label}`)
  await expect(operations.nth(0)).toContainText('4 / 5')
  await expect(operations.nth(1)).toContainText('Status')
  await expect(operations.nth(1)).toContainText('Preparing test → Prototype / PoC')
  await expect(operations.nth(2)).toContainText(/Created project P-\d{4} from template AI use case/)
  await expect(operations.nth(2)).toContainText(/\d+ sections · \d+ milestones and gates/)
  for (let i = 0; i < 3; i++) await expect(operations.nth(i)).toContainText(team.users[0]!.name)
  await expect(operations.nth(0).locator('time')).toHaveText(/\d{1,2}:\d{2}/)
  await expect(page.getByTestId('history-timeline').getByRole('button')).toHaveCount(2)
  await noIds(page)

  await operations.nth(2).getByRole('button', { name: 'Show details' }).click()
  await expect(operations.nth(2)).toContainText('Added Section Feasibility')
  await expect(operations.nth(2)).toContainText('Title')
  await noIds(page)
  await audit(page, 'the History tab')

  // The filter runs on the server and is in the URL: a deep link opens the History filtered.
  await page.getByRole('combobox', { name: 'What' }).click()
  await page.getByRole('option', { name: 'Status', exact: true }).click()
  await expect(operations).toHaveCount(1)
  await expect(operations.first()).toContainText('Preparing test → Prototype / PoC')
  await expect(page).toHaveURL(/[?&]what=status/)
  await page.reload()
  await expect(page.locator('li.operation')).toHaveCount(1)
  await expect(page.getByRole('combobox', { name: 'What' })).toContainText('Status')
  await noIds(page)

  expect(seen).toEqual([])
})
