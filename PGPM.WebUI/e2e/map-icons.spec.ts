import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { createTeam, problems, signInAs, type Team, type TestUser } from './helpers'

/**
 * Icons on maps (doc 21 §7) in two browsers: Ana picks *Accepted* in the *Icon* tool's palette and places it; Ben sees it
 * live; Ana changes it to *Declined* with a caption in the side panel; Ben sees that too. axe-core checks the palette.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let team: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Ana', 'Ben'], { Maps: 'Create' })
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  await team.admin.dispose()
})

async function device(browser: Browser, user: TestUser, path = '/maps'): Promise<Page> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  await signInAs(page, user, path)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')
  return page
}

test('an icon is picked in the palette, placed, changed and captioned; a colleague sees it live', async ({
  browser,
}) => {
  const [ana, ben] = await Promise.all([device(browser, team.users[0]!), device(browser, team.users[1]!)])
  const seen = problems(ana)
  const name = `Votes ${Date.now().toString(36)}`
  await ana.getByRole('button', { name: 'New map' }).click()
  await ana.getByRole('menuitem', { name: 'Canvas map' }).click()
  const dialog = ana.getByRole('dialog', { name: 'New canvas map' })
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByRole('button', { name: 'Create map' }).click()
  await expect(ana.getByRole('heading', { level: 1, name })).toBeVisible()
  const id = /\/maps\/([0-9a-f-]{36})/.exec(ana.url())![1]!
  await ben.goto(`/maps/${id}`)
  await expect(ben.getByRole('heading', { level: 1, name })).toBeVisible()

  // The palette: eleven icons; Accepted, then a click on the canvas.
  await ana.getByRole('button', { name: 'Icon…' }).click()
  const palette = ana.getByTestId('icon-palette')
  await expect(palette.getByRole('button')).toHaveCount(11)
  const audit = await new AxeBuilder({ page: ana }).include('[data-testid="icon-palette"]').withTags(TAGS).analyze()
  expect(audit.violations.map((v) => v.id)).toEqual([])
  await palette.getByRole('button', { name: 'Accepted' }).click()
  const svg = ana.getByTestId('map-canvas').locator('svg.surface')
  const box = (await svg.boundingBox())!
  await ana.mouse.click(box.x + 260, box.y + 220)
  await expect(ana.getByRole('img', { name: 'Icon: Accepted' })).toBeVisible()
  await expect(ben.getByRole('img', { name: 'Icon: Accepted' })).toBeVisible()

  // Selected, the side panel changes it and captions it.
  await ana.getByRole('img', { name: 'Icon: Accepted' }).click()
  const section = ana.getByTestId('icon-section')
  await section.getByRole('button', { name: 'Declined' }).click()
  await ana.getByRole('textbox', { name: 'Caption' }).fill('Not this quarter')
  await ana.getByRole('textbox', { name: 'Caption' }).blur()
  await expect(ben.getByRole('img', { name: 'Icon: Declined – Not this quarter' })).toBeVisible()
  expect(seen).toEqual([])
})
