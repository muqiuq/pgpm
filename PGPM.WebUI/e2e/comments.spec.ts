import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  createTeam,
  localRows,
  problems,
  pushInserts,
  signInAs,
  signInAsAdmin,
  uuidv7,
  Api,
  type Team,
  type TestUser,
} from './helpers'

/**
 * Field comments (docs/08 §7): an admin switches comments on for a rating in *Administration → Sections & Fields*; Ana
 * comments while offline and Ben sees it live once she is back; Ana's rating and Ben's comment, changed at the same
 * time, are no conflict; a reader sees the text without a button. A section of the test's own, not default for ideas
 * (added to the test's idea only), so the other tests' ideas never show it.
 */

interface Device {
  context: BrowserContext
  page: Page
  seen: string[]
}

let team: Team
let readers: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Ana', 'Ben'], { Ideas: 'Create' })
  readers = await createTeam(baseURL, ['Cleo'], { Ideas: 'Create' })
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  await team.admin.dispose()
  await readers.admin.dispose()
})

async function device(browser: Browser, user: TestUser, path: string): Promise<Device> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  const seen = problems(page)
  await signInAs(page, user, path)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')
  return { context, page, seen }
}

/** Until the device's outbox is empty: its changes are on the server. */
async function sent(page: Page) {
  await expect.poll(async () => (await localRows(page, 'outbox')).length, { timeout: 10_000 }).toBe(0)
}

/** The page's errors, without what going offline on purpose brings (the server unreachable meanwhile). */
function expectNoProblems(...devices: Device[]) {
  for (const d of devices)
    expect(d.seen.filter((s) => !/Failed to fetch|NetworkError|net::ERR_INTERNET_DISCONNECTED/.test(s))).toEqual([])
}

test('a rating’s comment: switched on by an admin, written offline, live elsewhere, no conflict with the value, read-only for readers', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const label = `Data access ${stamp}`
  const section = await team.admin.call<{ id: string }>('POST', '/api/v1/config/sections', {
    name: `Assessment ${stamp}`,
    description: null,
    appliesTo: ['idea'],
    defaultFor: [],
    collapsedByDefault: false,
    access: [],
  })
  await team.admin.call('POST', '/api/v1/config/fields', {
    sectionId: section.id,
    key: `data_access_${stamp}`,
    label,
    helpText: null,
    type: 'rating',
    config: { min: 0, max: 5 },
    required: false,
    defaultValue: null,
  })

  // Ana's idea with the section, shared with the team (edit) and with Cleo's group (read).
  const anaApi = await Api.create(baseURL)
  await anaApi.signIn(team.users[0]!.username, team.users[0]!.password)
  const idea = uuidv7()
  const title = `Commented idea ${stamp}`
  expect(
    await pushInserts(anaApi, [
      { table: 'items', row: { id: idea, type: 'idea', title, tags: [] } },
      { table: 'item_shares', row: { id: uuidv7(), itemId: idea, groupId: team.group.id, access: 'edit' } },
      { table: 'item_shares', row: { id: uuidv7(), itemId: idea, groupId: readers.group.id, access: 'read' } },
      { table: 'item_sections', row: { id: uuidv7(), itemId: idea, sectionId: section.id, sortOrder: 10 } },
    ]),
  ).toEqual(['accepted', 'accepted', 'accepted', 'accepted'])
  await anaApi.dispose()

  const ana = await device(browser, team.users[0]!, `/ideas/${idea}`)
  const ben = await device(browser, team.users[1]!, `/ideas/${idea}`)
  for (const d of [ana, ben]) await expect(d.page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  const field = (page: Page) => page.locator(`dd[data-field="data_access_${stamp}"]`)
  await expect(field(ana.page).getByRole('group', { name: label })).toBeVisible()
  await expect(field(ana.page).getByRole('button', { name: `Add comment to ${label}` })).toHaveCount(0)

  // The admin switches comments on, with a placeholder: the Comment tag, and the devices get the button live.
  const admin = await browser.newContext()
  contexts.push(admin)
  const adminPage = await admin.newPage()
  await signInAsAdmin(adminPage)
  await adminPage.goto('/admin/sections')
  await adminPage.getByRole('button', { name: `Fields of Assessment ${stamp}` }).click()
  await adminPage.getByRole('button', { name: `Edit ${label}` }).click()
  const dialog = adminPage.getByRole('dialog', { name: `Edit field ${label}` })
  await dialog.getByLabel('Allow a comment', { exact: true }).check()
  await dialog.getByLabel('Comment placeholder').fill('Why this rating?')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(adminPage.getByText('Field saved')).toBeVisible()
  await expect(adminPage.getByTestId(`field-data_access_${stamp}`)).toContainText('Comment')
  for (const d of [ana, ben])
    await expect(field(d.page).getByRole('button', { name: `Add comment to ${label}` })).toBeVisible()

  // Ana rates, then comments offline: on her device at once, at Ben's once she is back.
  await field(ana.page)
    .getByRole('button', { name: `${label}: 3`, exact: true })
    .click()
  await sent(ana.page)
  await ana.context.setOffline(true)
  await expect(ana.page.getByTestId('sync-indicator')).toContainText('Offline')
  await field(ana.page)
    .getByRole('button', { name: `Add comment to ${label}` })
    .click()
  const input = field(ana.page).getByRole('textbox', { name: `${label} comment` })
  await expect(input).toHaveAttribute('placeholder', 'Why this rating?')
  await input.fill('Only via a CSV export')
  await input.press('Enter')
  const shown = (page: Page, text: string) =>
    field(page).getByRole('button', { name: `Edit ${label} comment: ${text}`, exact: true })
  await expect(shown(ana.page, 'Only via a CSV export')).toBeVisible()
  await expect(ana.page.getByTestId('sync-pending')).toHaveText('1')
  await expect(field(ben.page).getByText('Only via a CSV export')).toHaveCount(0)
  await ana.context.setOffline(false)
  await expect(shown(ben.page, 'Only via a CSV export')).toBeVisible()

  // Ben opens the comment's editor: Ana sees him editing it.
  await shown(ben.page, 'Only via a CSV export').click()
  await expect(field(ana.page).getByText(`${team.users[1]!.name} is editing`)).toBeVisible()
  await field(ben.page)
    .getByRole('textbox', { name: `${label} comment` })
    .press('Escape')

  // Both offline: Ana changes the rating, Ben the comment. Back online, both changes stand, no conflict.
  await ana.context.setOffline(true)
  await ben.context.setOffline(true)
  await expect(ben.page.getByTestId('sync-indicator')).toContainText('Offline')
  await field(ana.page)
    .getByRole('button', { name: `${label}: 4`, exact: true })
    .click()
  await shown(ben.page, 'Only via a CSV export').click()
  await field(ben.page)
    .getByRole('textbox', { name: `${label} comment` })
    .fill('API planned for Q2')
  await field(ben.page)
    .getByRole('textbox', { name: `${label} comment` })
    .press('Enter')
  await ana.context.setOffline(false)
  await sent(ana.page)
  await ben.context.setOffline(false)
  await sent(ben.page)
  for (const d of [ana, ben]) {
    await expect(shown(d.page, 'API planned for Q2')).toBeVisible()
    await expect(field(d.page).getByRole('button', { name: `${label}: 4`, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(d.page.getByTestId('sync-conflicts')).toHaveCount(0)
  }

  // Cleo only reads: the text, no button.
  const cleo = await device(browser, readers.users[0]!, `/ideas/${idea}`)
  await expect(field(cleo.page).getByText('API planned for Q2')).toBeVisible()
  await expect(field(cleo.page).getByRole('button', { name: /comment/ })).toHaveCount(0)
  expectNoProblems(ana, ben, cleo)
})
