import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { Api, createTeam, pushInserts, signInAs, uuidv7, transitionsOver, type Team, type TestUser } from './helpers'

/**
 * A project's status line (doc 10) in two browsers against the e2e stack: Ana sets it offline, and once she is back
 * Ben sees it on the project's page – with her name – and on the project's card on a map, without reloading. axe-core's
 * WCAG 2.1 A and AA rules (as a11y.spec.ts) check the project page with the box empty and filled, in both themes.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let team: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Ana', 'Ben'], { Projects: 'Create', Maps: 'Create' })
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  await team.admin.dispose()
})

async function device(browser: Browser, user: TestUser, path: string): Promise<Page> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  await signInAs(page, user, path)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')
  return page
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

/** A project shared with the team at edit and a canvas map with its compact card, as the user's device pushes them. */
async function projectOnMap(baseURL: string | undefined, user: TestUser, title: string) {
  const api = await Api.create(baseURL)
  await api.signIn(user.username, user.password)
  const [projectId, mapId, layerId] = [uuidv7(), uuidv7(), uuidv7()]
  const groupId = team.group.id
  // No status: the server gives the project its type's default.
  const project = await pushInserts(api, [
    { table: 'items', row: { id: projectId, type: 'project', title, tags: [] } },
    { table: 'item_shares', row: { id: uuidv7(), itemId: projectId, groupId, access: 'edit' } },
  ])
  const map = await pushInserts(api, [
    { table: 'maps', row: { id: mapId, kind: 'canvas', name: `${title} map`, settings: {} } },
    { table: 'map_shares', row: { id: uuidv7(), mapId, groupId, access: 'edit' } },
    {
      table: 'map_layers',
      row: { id: layerId, mapId, name: 'Base', sortOrder: 'a0', isVisible: true, isLocked: false },
    },
    {
      table: 'map_elements',
      row: {
        id: uuidv7(),
        mapId,
        layerId,
        kind: 'item',
        itemId: projectId,
        z: 'a0',
        x: 0,
        y: 0,
        width: 220,
        height: 92,
        style: {},
        config: { size: 'compact' },
      },
    },
  ])
  expect([...new Set([...project, ...map])]).toEqual(['accepted'])
  await api.dispose()
  return { projectId, mapId }
}

test('a status line set offline reaches the other user’s project page and map card', async ({ browser, baseURL }) => {
  const stamp = Date.now().toString(36)
  const title = `Invoice capture ${stamp}`
  const line = `Waiting for the vendor contract, PoC starts on 3 Dec ${stamp}`
  const [anaUser, benUser] = team.users as [TestUser, TestUser]
  const { projectId, mapId } = await projectOnMap(baseURL, anaUser, title)

  const ana = await device(browser, anaUser, `/projects/${projectId}`)
  await expect(ana.getByRole('heading', { level: 1, name: title })).toBeVisible()
  const box = ana.getByTestId('status-line')
  await expect(box).toContainText('No status line yet')
  await audit(ana, 'a project’s Overview with no status line')

  const ben = await device(browser, benUser, `/projects/${projectId}`)
  await expect(ben.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(ben.getByTestId('status-line')).toContainText('No status line yet')

  // Offline, Ana's line waits on her device.
  await ana.context().setOffline(true)
  await box.getByRole('button', { name: 'Add status line' }).click()
  const input = box.getByRole('textbox', { name: 'Status line' })
  await input.fill(line)
  await input.press('Enter')
  await expect(box.getByRole('button', { name: `Edit Status line: ${line}` })).toBeVisible()
  await expect(box).toContainText('Not synced yet')
  await ana.waitForTimeout(1000)
  await expect(ben.getByTestId('status-line')).toContainText('No status line yet')

  // Back online: it is sent, the server records who and when, and Ben's page shows it live.
  await ana.context().setOffline(false)
  await expect(box).toContainText(`${anaUser.name} ·`, { timeout: 15_000 })
  const benBox = ben.getByTestId('status-line')
  await expect(benBox).toContainText(line, { timeout: 10_000 })
  await expect(benBox).toContainText(`${anaUser.name} ·`)
  await audit(ben, 'a project’s Overview with its status line')
  await ben.emulateMedia({ colorScheme: 'dark' })
  await audit(ben, 'a project’s Overview with its status line (dark)')
  await ben.emulateMedia({ colorScheme: 'light' })

  // On the map: the card's second line, in its name too; the side panel has the box.
  await ben.goto(`/maps/${mapId}`)
  const card = ben.locator('g.item-card')
  await expect(card).toHaveAccessibleName(new RegExp(`status line: ${line}$`))
  await expect(card.locator('.status-line')).toHaveText(line)
  await card.click()
  await expect(ben.getByTestId('item-quick-edit').getByTestId('status-line')).toContainText(line)
})
