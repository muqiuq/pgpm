import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  Api,
  createTeam,
  localRows,
  offlineReady,
  problems,
  pullAll,
  pushInserts,
  signInAs,
  uuidv7,
  type Team,
  type TestUser,
  type WireRow,
} from './helpers'

/**
 * Only the persons one works with on the device (docs/18): in a tenant of 5,000 persons, a fresh device holds the own
 * person and those of the user's items, nothing else of the directory; a person found by the picker's directory search is
 * assigned and shows at once, and a colleague's device gets the person live; unsharing the item takes its persons off the
 * colleague's device after the next sync; offline the picker warns as soon as it opens and says when someone isn't on the
 * device.
 */
let team: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  // No Persons right: picking from the whole directory is everyone's, only browsing it needs Persons: View (doc 22).
  team = await createTeam(baseURL, ['Ana', 'Ben'], { Notes: 'Create' })
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  await team.admin.dispose()
})

/** `count` manual persons of the directory, made by the admin in requests of 200. */
async function directory(count: number): Promise<WireRow[]> {
  const prefix = `Dir${Date.now().toString(36)}`
  const rows: WireRow[] = Array.from({ length: count }, (_, i) => ({
    id: uuidv7(),
    displayName: `${prefix} Person ${String(i).padStart(4, '0')}`,
    email: `${prefix.toLowerCase()}.${i}@directory.example`,
    department: i % 2 ? 'Finance' : 'Sales',
    isActive: true,
  }))
  for (let i = 0; i < rows.length; i += 200) {
    const codes = await pushInserts(
      team.admin,
      rows.slice(i, i + 200).map((row) => ({ table: 'persons', row })),
    )
    expect(new Set(codes)).toEqual(new Set(['accepted']))
  }
  return rows
}

async function signedIn(baseURL: string | undefined, user: TestUser): Promise<Api> {
  const api = await Api.create(baseURL)
  await api.signIn(user.username, user.password)
  return api
}

async function device(browser: Browser, user: TestUser, path: string): Promise<Page> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  await signInAs(page, user, path)
  return page
}

/** The live persons of the page's device, by id. */
async function personsOnDevice(page: Page): Promise<string[]> {
  return (await localRows(page, 'persons'))
    .filter((p) => p.deleted !== true)
    .map((p) => String(p.id))
    .sort()
}

test('a device holds the persons of its user’s items; a directory pick shows at once and live elsewhere; unsharing takes them off', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(240_000)
  const [ana, ben] = team.users as [TestUser, TestUser]
  const people = await directory(5000)
  const [assigned, picked] = [people[0]!, people[1]!]

  // Ben's note, shared with the team to edit, with one person of the directory.
  const benApi = await signedIn(baseURL, ben)
  const note = uuidv7()
  expect(
    await pushInserts(benApi, [
      { table: 'items', row: { id: note, type: 'note', title: 'Directory note', tags: [], pinned: false } },
      { table: 'item_shares', row: { id: uuidv7(), itemId: note, groupId: team.group.id, access: 'edit' } },
      { table: 'assignments', row: { id: uuidv7(), itemId: note, personId: assigned.id, sortOrder: 'a0' } },
    ]),
  ).toEqual(['accepted', 'accepted', 'accepted'])
  const benPerson = ((await pullAll(benApi)).persons ?? []).find((p) => p.userId === ben.id)!
  const anaApi = await signedIn(baseURL, ana)
  /** The persons the server lets Ana have (her data's, the map templates' owners), by id. */
  const anasPersons = async () => ((await pullAll(anaApi)).persons ?? []).map((p) => p.id).sort()
  const anaPerson = ((await pullAll(anaApi)).persons ?? []).find((p) => p.userId === ana.id)!
  const expected = await anasPersons()
  const seeded = new Set(people.map((p) => p.id))
  expect(expected).toEqual(expect.arrayContaining([anaPerson.id, benPerson.id, assigned.id]))
  expect(expected.filter((id) => seeded.has(id))).toEqual([assigned.id])
  expect(expected.length).toBeLessThan(10)

  // Ana's fresh device: her own person, Ben (the note's owner) and the assigned person – not the directory's 5,000.
  const started = Date.now()
  const anaPage = await device(browser, ana, `/notes/${note}`)
  const anaSeen = problems(anaPage)
  await expect(anaPage.getByTestId('sync-indicator')).toContainText('Live', { timeout: 60_000 })
  const firstSync = Date.now() - started
  await expect.poll(() => personsOnDevice(anaPage), { timeout: 15_000 }).toEqual(expected)
  console.log(
    `P9 first sync of a fresh device in a 5,000-person tenant: ${firstSync} ms, ${expected.length} persons stored`,
  )
  await expect(anaPage.getByTestId('assignments')).toContainText(String(assigned.displayName))

  const benPage = await device(browser, ben, `/notes/${note}`)
  const benSeen = problems(benPage)
  await expect(benPage.getByTestId('sync-indicator')).toContainText('Live', { timeout: 60_000 })
  await expect(benPage.getByTestId('assignments')).toContainText(String(assigned.displayName))

  // Ana picks someone from the directory – without Persons: View (doc 22): the name at once on her device, live on Ben's;
  // a name, not a link to the directory's person page.
  await anaPage.getByRole('button', { name: 'Assign person' }).click()
  await anaPage.locator('#assign-person').fill(String(picked.displayName))
  await expect(anaPage.getByRole('option', { name: 'From the directory' })).toBeVisible()
  await anaPage.getByRole('option', { name: String(picked.displayName) }).click()
  await anaPage.getByRole('button', { name: 'Assign', exact: true }).click()
  await expect(anaPage.getByTestId('assignments')).toContainText(String(picked.displayName))
  await expect(anaPage.getByTestId('assignments').getByRole('link', { name: String(picked.displayName) })).toHaveCount(
    0,
  )
  await expect(benPage.getByTestId('assignments')).toContainText(String(picked.displayName), { timeout: 15_000 })
  await expect.poll(() => personsOnDevice(benPage), { timeout: 15_000 }).toContain(picked.id)

  // Ben unshares the note: after the next sync its persons are gone from Ana's device.
  await benApi.call('PUT', `/api/v1/items/${note}/shares`, [])
  await benApi.dispose()
  const after = await anasPersons()
  await anaApi.dispose()
  expect(after).not.toContain(benPerson.id)
  expect(after).not.toContain(assigned.id)
  expect(after).not.toContain(picked.id)
  expect(after).toContain(anaPerson.id)
  await expect.poll(() => personsOnDevice(anaPage), { timeout: 20_000 }).toEqual(after)
  expect(anaSeen).toEqual([])
  expect(benSeen).toEqual([])
})

test('offline, the picker warns as soon as it opens and says when someone isn’t on the device', async ({
  browser,
  baseURL,
}) => {
  const ana = team.users[0]!
  const [stranger] = await directory(1)
  const anaApi = await signedIn(baseURL, ana)
  const note = uuidv7()
  expect(
    await pushInserts(anaApi, [
      { table: 'items', row: { id: note, type: 'note', title: 'Offline picks', tags: [], pinned: false } },
    ]),
  ).toEqual(['accepted'])
  await anaApi.dispose()
  const page = await device(browser, ana, `/notes/${note}`)
  const seen = problems(page)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live', { timeout: 60_000 })
  await offlineReady(page)
  await page.context().setOffline(true)

  await page.getByRole('button', { name: 'Assign person' }).click()
  await page.locator('#assign-person').click()
  const warning = page.getByTestId('offline-persons').filter({ visible: true })
  await expect(warning).toBeVisible()
  await expect(warning).toContainText('Offline: only people already on this device can be picked.')
  // Herself, on the device: offered.
  await expect(page.getByRole('option', { name: ana.name })).toBeVisible()
  await page.locator('#assign-person').fill(String(stranger!.displayName))
  await expect(page.getByText('Not on this device. Connect to search the whole directory.').first()).toBeVisible()
  await page.context().setOffline(false)
  expect(seen).toEqual([])
})
