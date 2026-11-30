import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import {
  adminApi,
  createTeam,
  localRows,
  problems,
  pushInserts,
  signInAs,
  signInAsAdmin,
  transitionsOver,
  type Api,
  type Team,
  type TestUser,
  uuidv7,
} from './helpers'

/**
 * Groups at scale (docs/12 §7): a stack with 2,000 groups – created through the admin API before and deleted again
 * after, so the shared configuration is left as it was found – where an item is shared by searching a group, the Share
 * dialog opens in under 200 ms and says how many people have access, three members join a group by pasting their e-mail
 * addresses, the create dialog preselects the personal default sharing, a group's page lists the projects shared with it
 * (doc 24 §7), and axe finds nothing in the dialogs.
 */

const COUNT = 2000
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
const scaleName = (n: number) => `Scale ${stamp} ${String(n).padStart(4, '0')}`
let admin: Api
let team: Team
const scale: { id: string; name: string }[] = []
let joiners: TestUser[] = []

/** Calls in batches of `width` at a time. */
async function inBatches<T>(items: T[], width: number, call: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += width) await Promise.all(items.slice(i, i + width).map(call))
}

test.beforeAll(async ({}, info) => {
  test.setTimeout(600_000)
  const baseURL = info.project.use.baseURL
  admin = await adminApi(baseURL)
  const numbers = Array.from({ length: COUNT }, (_, i) => i)
  await inBatches(numbers, 16, async (n) => {
    const group = await admin.call<{ id: string; name: string }>('POST', '/api/v1/groups', {
      name: scaleName(n),
      description: n % 10 === 0 ? `Department ${Math.floor(n / 10)} of the scale test` : null,
    })
    scale[n] = group
  })
  team = await createTeam(baseURL, ['Ana'], { Notes: 'Create', Ideas: 'Create', Maps: 'Create' })
  // Three people with e-mail addresses, to be pasted into a group.
  joiners = []
  for (const name of ['Paula', 'Quentin', 'Rita']) {
    const username = `${name.toLowerCase()}-${stamp}`
    const created = await admin.call<{ user: { id: string } }>('POST', '/api/v1/users', {
      username,
      displayName: `${name} ${stamp}`,
      email: `${name.toLowerCase()}.${stamp}@example.com`,
    })
    joiners.push({ id: created.user.id, username, password: '', name: `${name} ${stamp}` })
  }
})

test.afterAll(async () => {
  test.setTimeout(600_000)
  await inBatches(scale.filter(Boolean), 16, (g) => admin.call('DELETE', `/api/v1/groups/${g.id}`))
  await team?.admin.dispose()
  await admin?.dispose()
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

/** Ana, signed in, her first sync (with the 2,000 groups) done. */
async function ana(page: Page, path = '/notes') {
  await signInAs(page, team.users[0]!, path)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live', { timeout: 30_000 })
}

async function newNote(page: Page, title: string) {
  await page
    .getByRole('complementary', { name: 'Navigation' })
    .getByRole('link', { name: 'Notes', exact: true })
    .click()
  await page.getByRole('button', { name: 'New note' }).click()
  const dialog = page.getByRole('dialog', { name: 'New note' })
  await dialog.getByLabel('Title').fill(title)
  return dialog
}

/** From the click on *Share* to the dialog's list on screen, in ms, on the browser's clock. */
function openShareTimed(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const button = [...document.querySelectorAll('button')].find((b) =>
          b.textContent?.trim().startsWith('Share ·'),
        )!
        const start = performance.now()
        button.click()
        const shown = () =>
          document.querySelector('[data-testid="share-dialog"] li[data-group]')
            ? requestAnimationFrame(() => resolve(performance.now() - start))
            : requestAnimationFrame(shown)
        shown()
      }),
  )
}

test('an item is shared by searching one of 2,000 groups; the Share dialog opens in under 200 ms', async ({ page }) => {
  const seen = problems(page)
  await ana(page)
  const dialog = await newNote(page, `Shared by search ${stamp}`)
  await expect(dialog.locator('li', { hasText: team.group.name }).getByRole('combobox')).toContainText('Edit')
  await dialog.getByRole('button', { name: 'Create note' }).click()
  await expect(page.getByRole('heading', { level: 1, name: `Shared by search ${stamp}` })).toBeVisible()
  const id = /\/notes\/([0-9a-f-]{36})/.exec(page.url())![1]!
  // On the server (its number assigned): the count of who has access is the server's.
  await expect(page.getByText('Assigned at the first sync')).toHaveCount(0)

  const ms = await openShareTimed(page)
  console.log(`The Share dialog opened in ${ms.toFixed(0)} ms with ${COUNT} groups on the device`)
  expect(ms).toBeLessThan(200)
  const share = page.getByTestId('share-dialog')
  // Only the groups with access are listed, not 2,000.
  await expect(share.locator('li[data-group]')).toHaveCount(1)
  await expect(share.getByTestId('share-reach')).toContainText(/people have access now|1 person has access now/)

  const target = scale[1234]!
  await share.getByRole('combobox', { name: 'Add group' }).fill(`${stamp} 1234`)
  await page.getByRole('option', { name: target.name, exact: true }).click()
  // It starts at the level used most in the list: Edit.
  await expect(share.locator('li', { hasText: target.name }).getByRole('combobox')).toContainText('Edit')
  await share.getByRole('combobox', { name: 'Add group' }).fill('department 12 of the')
  await expect(page.getByRole('option', { name: `${scaleName(120)}, Department 12 of the scale test` })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(share).toBeVisible()
  await share.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Sharing saved')).toBeVisible()
  await expect
    .poll(async () =>
      (await localRows(page, 'item_shares'))
        .filter((s) => s.itemId === id && !s.deleted)
        .map((s) => s.groupId)
        .sort(),
    )
    .toEqual([team.group.id, target.id].sort())
  expect(seen).toEqual([])
})

test('three members join a group by pasting their e-mail addresses', async ({ page }) => {
  const seen = problems(page)
  await signInAsAdmin(page)
  const target = scale[7]!
  await page.goto('/admin/groups')
  await page.getByRole('textbox', { name: 'Search name, description or app role' }).fill(target.name)
  // The server's search (2,000 groups, paged): one row left.
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByRole('link', { name: target.name, exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: target.name })).toBeVisible()
  await expect(page.getByText('Members (0)')).toBeVisible()

  await page.getByRole('button', { name: 'Paste a list…' }).click()
  const paste = page.getByTestId('paste-members')
  const lines = joiners.map((j) => `${j.username.split('-')[0]}.${stamp}@EXAMPLE.com`)
  await paste
    .getByLabel('Usernames or e-mail addresses, one per line')
    .fill([...lines, `nobody.${stamp}@example.com`].join('\n'))
  await paste.getByRole('button', { name: 'Find' }).click()
  await expect(paste.getByTestId('paste-found')).toContainText('3 found')
  await expect(paste.getByText(`Not found: nobody.${stamp}@example.com`)).toBeVisible()
  await audit(page, 'the Paste a list dialog')
  await paste.getByRole('button', { name: 'Add 3 members' }).click()
  await expect(page.getByText('3 members added')).toBeVisible()
  await expect(page.getByText('Members (3)')).toBeVisible()
  for (const j of joiners) await expect(page.locator('.members').getByText(j.username, { exact: true })).toBeVisible()
  await audit(page, 'a group’s page with members')
  expect(seen).toEqual([])
})

test('a group’s page lists the projects shared with it, each leading to its project (doc 24 §7)', async ({ page }) => {
  const seen = problems(page)
  const title = `Shared project ${stamp}`
  const id = uuidv7()
  // Pushed as the admin's device would: the item and its share in one batch; the server gives it the default status.
  expect(
    await pushInserts(admin, [
      { table: 'items', row: { id, type: 'project', title, statusId: null, tags: [] } },
      { table: 'item_shares', row: { id: uuidv7(), itemId: id, groupId: team.group.id, access: 'edit' } },
    ]),
  ).toEqual(['accepted', 'accepted'])
  await signInAsAdmin(page)
  await page.goto(`/admin/groups/${team.group.id}`)
  const panel = page.getByTestId('group-shares')
  await expect(panel.getByRole('combobox', { name: 'Shared items of type' })).toContainText('Projects (1)')
  const row = panel.getByRole('listitem').filter({ hasText: title })
  await expect(row).toContainText(/P-\d{4}/)
  await expect(row).toContainText('Edit')
  await audit(page, 'a group’s page with what it is shared with')
  await row.getByRole('link').click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  expect(seen).toEqual([])
})

test('the create dialog preselects the personal default sharing', async ({ page }) => {
  const seen = problems(page)
  await ana(page, '/account')
  const panel = page.getByTestId('default-sharing')
  const target = scale[42]!
  await panel.getByRole('combobox', { name: 'Add group' }).fill(target.name)
  await page.getByRole('option', { name: target.name, exact: true }).click()
  await expect(panel.locator('li', { hasText: target.name }).getByRole('combobox')).toContainText('Read')
  await panel.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Default sharing saved')).toBeVisible()
  await audit(page, 'the account page with the default sharing')

  const dialog = await newNote(page, `Default sharing ${stamp}`)
  await expect(dialog.locator('li', { hasText: target.name }).getByRole('combobox')).toContainText('Read')
  await expect(dialog.getByText('Your default sharing (Account).')).toBeVisible()
  // The team is preselected for new items, but the personal default comes first.
  await expect(dialog.locator('li', { hasText: team.group.name })).toHaveCount(0)
  await audit(page, 'the New note dialog with the personal default')
  await dialog.getByRole('combobox', { name: 'Add group' }).click()
  await expect(page.getByRole('option', { name: `${team.group.name}, Your group`, exact: true })).toBeVisible()
  await expect(page.getByRole('option').first()).toContainText('Your group')
  await audit(page, 'the New note dialog with the group picker open')
  expect(seen).toEqual([])
})
