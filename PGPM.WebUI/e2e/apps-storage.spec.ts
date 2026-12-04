import { expect, test, type Page } from '@playwright/test'
import { createTeam, problems, pullAll, pushInserts, signInAs, uuidv7, type Team } from './helpers'

/**
 * An app's storage in real browsers (docs/29-app-storage.md §4.6, §7.4): two users of one shared app vote, and each sees
 * both votes after the sync – a vote is a shared entry under its user's id, so they never collide. One votes again
 * offline: the screen has it at once, and the server once the connection is back. The storage drawer lists the entries
 * and offers no Clear to someone who only uses the app. An app that reads items without the Write flag refuses a shared
 * write at its line, with the guard's reason.
 */

const POLL = `const options = ['Lake', 'Mountains', 'City']
const votes = pgpm.shared('votes')
function draw() {
  const all = votes.values()
  pgpm.ui([
    pgpm.heading('Offsite poll'),
    pgpm.text(all.length + ' votes: ' + options.map((o) => o + ' ' + all.filter((v) => v.choice === o).length).join(', ')),
    ...options.map((o) => pgpm.button('vote_' + o, o)),
  ])
}
for (const o of options) pgpm.on('vote_' + o, () => { votes.set(pgpm.me.userId, { choice: o, name: pgpm.me.name }); draw() })
draw()`

const GUARDED = `pgpm.on('share', () => pgpm.shared('titles').set('all', pgpm.data.items.map((i) => i.title)))
pgpm.ui([pgpm.heading('Guarded'), pgpm.button('share', 'Share the titles')])`

let team: Team
let poll: string
let guarded: string

test.beforeAll(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Ana', 'Ben'], { Notes: 'Create' })
  poll = uuidv7()
  guarded = uuidv7()
  for (const [id, name, code, datasets] of [
    [poll, `E2E poll ${poll.slice(-6)}`, POLL, []],
    [guarded, `E2E guarded ${guarded.slice(-6)}`, GUARDED, ['items']],
  ] as const) {
    expect(
      await pushInserts(team.admin, [
        {
          table: 'apps',
          row: {
            id,
            name,
            description: null,
            icon: null,
            code,
            datasets: [...datasets],
            contexts: [],
            mode: 'run',
            settings: {},
            write: false,
            saveNew: false,
            delete: false,
            ai: false,
          },
        },
        { table: 'app_shares', row: { id: uuidv7(), appId: id, groupId: team.group.id, userId: null, access: 'read' } },
      ]),
    ).toEqual(['accepted', 'accepted'])
  }
})

async function openApp(page: Page, id: string) {
  await page.goto(`/apps/${id}`)
  const screen = page.getByRole('region', { name: 'App' })
  await expect(screen.getByRole('heading').first()).toBeVisible({ timeout: 30_000 })
  return screen
}

test('two users vote in a shared app, offline too, and see each other’s votes', async ({ browser }) => {
  const [ana, ben] = team.users as [Team['users'][0], Team['users'][0]]
  const anaContext = await browser.newContext()
  const benContext = await browser.newContext()
  const anaPage = await anaContext.newPage()
  const benPage = await benContext.newPage()
  const seen = [...problems(anaPage), ...problems(benPage)]
  try {
    await signInAs(anaPage, ana, `/apps/${poll}`)
    const anaScreen = await openApp(anaPage, poll)
    await expect(anaScreen.getByText('0 votes')).toBeVisible()
    await anaScreen.getByRole('button', { name: 'Lake' }).click()
    await expect(anaScreen.getByText('1 votes: Lake 1, Mountains 0, City 0')).toBeVisible()

    await signInAs(benPage, ben, `/apps/${poll}`)
    const benScreen = await openApp(benPage, poll)
    // Ana's vote reaches Ben's device with the sync; the app runs again on it.
    await expect(benScreen.getByText('1 votes: Lake 1, Mountains 0, City 0')).toBeVisible({ timeout: 30_000 })
    await benScreen.getByRole('button', { name: 'City' }).click()
    await expect(benScreen.getByText('2 votes: Lake 1, Mountains 0, City 1')).toBeVisible()
    // And Ben's reaches Ana's, which runs again by itself (a data change).
    await expect(anaScreen.getByText('2 votes: Lake 1, Mountains 0, City 1')).toBeVisible({ timeout: 30_000 })

    // The drawer: the shared collection, its two entries, and no Clear for someone who only uses the app.
    await anaPage.getByRole('button', { name: 'More for this app' }).click()
    await anaPage.getByRole('menuitem', { name: 'Storage' }).click()
    const drawer = anaPage.getByTestId('app-storage')
    await expect(drawer.getByRole('button', { name: /votes\s*2/ })).toBeVisible()
    await expect(drawer.locator('[data-button="clear-all"]')).toHaveCount(0)
    await expect(drawer.getByText('"choice":"City"')).toBeVisible()
    await anaPage.keyboard.press('Escape')

    // Offline: Ana changes her vote; the screen has it at once, the server once she is back.
    await anaContext.setOffline(true)
    await anaScreen.getByRole('button', { name: 'Mountains' }).click()
    await expect(anaScreen.getByText('2 votes: Lake 0, Mountains 1, City 1')).toBeVisible()
    await anaContext.setOffline(false)
    await expect
      .poll(
        async () =>
          ((await pullAll(team.admin)).app_records ?? [])
            .filter((r) => r.appId === poll && !r.deleted)
            .map((r) => (r.value as { choice: string }).choice)
            .sort(),
        { timeout: 30_000 },
      )
      .toEqual(['City', 'Mountains'])
    await expect(benScreen.getByText('2 votes: Lake 0, Mountains 1, City 1')).toBeVisible({ timeout: 30_000 })
    expect(seen).toEqual([])
  } finally {
    await anaContext.close()
    await benContext.close()
  }
})

test('an app that reads items without the Write flag refuses a shared write, with why', async ({ page }) => {
  await signInAs(page, team.users[0]!, `/apps/${guarded}`)
  const screen = await openApp(page, guarded)
  await screen.getByRole('button', { name: 'Share the titles' }).click()
  await expect(page.locator('[data-test="app-failure"]')).toContainText(
    'saving to this app’s shared storage needs the app’s Write flag',
  )
})
