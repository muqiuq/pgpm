import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import {
  Api,
  createTeam,
  pullAll,
  pushInserts,
  signInAs,
  transitionsOver,
  uuidv7,
  type Team,
  type TestUser,
} from './helpers'

/**
 * Recent changes on the Dashboard (doc 31): Ben changes a note shared with Ana's group and keeps a private one; Ana's open
 * Dashboard shows one sentence for the shared note – created, then updated, with a dot once it is new –, never the private
 * one; with *History: View* its time opens the History at the change. Without *Recent changes: View* there is no block.
 * axe-core's WCAG 2.1 A and AA rules check the block, light and dark.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let team: Team
let ben: Api

test.beforeEach(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Ana', 'Ben'], { Notes: 'Create', RecentChanges: 'View', History: 'View' })
  const [, user] = team.users as [TestUser, TestUser]
  ben = await Api.create(baseURL)
  await ben.signIn(user.username, user.password)
})

test.afterEach(async () => {
  await ben.dispose()
  await team.admin.dispose()
})

async function audit(page: Page, what: string) {
  await transitionsOver(page)
  const result = await new AxeBuilder({ page }).include('[data-testid="recent-changes"]').withTags(TAGS).analyze()
  expect(
    result.violations.map((v) => `${v.id} (${v.impact}) ${v.help}`),
    `axe on ${what}`,
  ).toEqual([])
}

/** A note of Ben's, shared with the team or private; its id. */
async function note(title: string, shared: boolean): Promise<string> {
  const id = uuidv7()
  const rows = [{ table: 'items', row: { id, type: 'note', title, description: null, pinned: false, tags: [] } }]
  if (shared)
    rows.push({
      table: 'item_shares',
      row: { id: uuidv7(), itemId: id, groupId: team.group.id, access: 'edit' } as never,
    })
  expect(await pushInserts(ben, rows)).toEqual(rows.map(() => 'accepted'))
  return id
}

/** Ben renames a note. */
async function rename(id: string, from: string, to: string) {
  const rows = await pullAll(ben)
  const row = rows.items!.find((r) => r.id === id)!
  const answer = await ben.call<{ results: { status: string }[] }>('POST', '/api/v1/sync', {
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
        table: 'items',
        id,
        op: 'patch',
        baseRev: row.rev,
        changes: { title: { old: from, new: to } },
        row: null,
        clientChangedAt: new Date().toISOString(),
      },
    ],
  })
  expect(answer.results.map((r) => r.status)).toEqual(['accepted'])
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme })

    test(`Ana sees what Ben changed on what she can read, live (${colorScheme})`, async ({ page }) => {
      test.setTimeout(180_000)
      const stamp = Date.now().toString(36)
      const [ana, benUser] = team.users as [TestUser, TestUser]
      const shared = await note(`Shared minutes ${stamp}`, true)
      await note(`Ben's private plan ${stamp}`, false)

      await signInAs(page, ana, '/dashboard')
      const block = page.getByTestId('recent-changes')
      await expect(block).toBeVisible()
      const line = block.locator(`li[data-object="${shared}"]`)
      await expect(line).toContainText(`${benUser.name} created note N-`)
      await expect(line).toContainText(`Shared minutes ${stamp}`)
      await expect(block).not.toContainText(`Ben's private plan ${stamp}`)
      await expect(line.locator('.dot.on'), 'nothing is new on the first visit').toHaveCount(0)
      await audit(page, 'Recent changes')

      // Seen after 3 s in view; Ben's rename arrives with the next pull, read again at most once a minute (docs/35
      // §7.1): updated, and new.
      await page.waitForFunction(() => !!localStorage.getItem('pgpm.dashboard.recent-seen'))
      await rename(shared, `Shared minutes ${stamp}`, `Shared minutes v2 ${stamp}`)
      await expect(line).toContainText(`${benUser.name} updated note N-`, { timeout: 75_000 })
      await expect(line).toContainText(`Shared minutes v2 ${stamp}`)
      await expect(line.locator('.dot.on')).toHaveCount(1)
      await expect(page.getByTestId('tile-recent-changes')).toContainText('New changes')

      // The time opens the note's History at the rename.
      await line.locator('a.history').click()
      await expect(page).toHaveURL(new RegExp(`/notes/${shared}/history\\?operation=`))
      await expect(page.locator('.operation.selected')).toContainText(benUser.name)
    })
  })
}

test('without Recent changes: View there is no block', async ({ page, baseURL }) => {
  const other = await createTeam(baseURL, ['Cleo'], { Notes: 'Create' })
  try {
    await signInAs(page, other.users[0]!, '/dashboard')
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
    await expect(page.getByTestId('greeting')).toBeVisible()
    await expect(page.getByTestId('recent-changes')).toHaveCount(0)
  } finally {
    await other.admin.dispose()
  }
})
