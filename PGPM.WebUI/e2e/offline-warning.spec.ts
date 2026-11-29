import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type Route } from '@playwright/test'
import { createTeam, problems, signInAs, transitionsOver, type Team } from './helpers'

/**
 * The red "not synced" note (docs/19 §5): changes waiting on the device that don't get through show in the app bar –
 * offline at once, a push the server never answers (a silent network loss: the live channel still looks open) after
 * 5 s, an error answer with it – on a phone too and legible in both themes; back online, the changes that went out are
 * confirmed.
 */

let team: Team

test.beforeEach(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Ana'])
})

test.afterEach(async () => {
  await team.admin.dispose()
})

const indicator = (page: Page) => page.getByTestId('sync-indicator')

/** Signed in, a note of one's own created and open – numbered, so it is on the server – and nothing pending. */
async function noteOpen(page: Page, title: string) {
  await signInAs(page, team.users[0]!)
  await expect(page.getByRole('heading', { level: 1, name: 'Notes' })).toBeVisible()
  await expect(indicator(page)).toContainText('Live')
  await page.getByRole('button', { name: 'New note' }).click()
  const dialog = page.getByRole('dialog', { name: 'New note' })
  await dialog.getByLabel('Title').fill(title)
  await dialog.getByRole('button', { name: 'Create note' }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(page.getByText('Assigned at the first sync')).toHaveCount(0)
  await expect(page.getByTestId('sync-pending')).toHaveCount(0)
}

/** The inline title of the open note: edit, type, Enter – saved on the device. */
async function editTitle(page: Page, title: string) {
  await page.getByRole('button', { name: 'Edit Title' }).click()
  await page.getByRole('textbox', { name: 'Title' }).fill(title)
  await page.getByRole('textbox', { name: 'Title' }).press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
}

const live = /(^|\s)live(\s|$)/

test('offline: red within a second of the change, explained in the dialog; back online: Live and “1 change synced”', async ({
  page,
  context,
}) => {
  const seen = problems(page)
  await noteOpen(page, 'Written on the train')
  await context.setOffline(true)
  // Offline with nothing waiting stays grey.
  await expect(indicator(page)).toHaveAttribute('aria-label', 'Sync: Offline')
  await expect(indicator(page)).not.toHaveClass(/not-synced/)

  await editTitle(page, 'Written in the tunnel')
  await expect(indicator(page)).toHaveClass(/not-synced/, { timeout: 1000 })
  await expect(indicator(page)).toHaveText('Offline · 1 change not synced')
  await expect(indicator(page)).toHaveAttribute('aria-label', 'Sync: Offline, 1 change not synced')
  await expect(page.getByTestId('sync-announcement')).toHaveText('Offline. 1 change not synced.')

  await indicator(page).click()
  const dialog = page.getByTestId('sync-dialog')
  await expect(dialog.getByTestId('sync-not-synced')).toContainText('Offline · 1 change not synced')
  await expect(dialog.getByTestId('sync-not-synced')).toContainText(
    'Your changes are saved on this device only. They are sent automatically when the connection is back',
  )
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()

  await context.setOffline(false)
  await expect(page.getByText('1 change synced')).toBeVisible()
  await expect(indicator(page)).toHaveAttribute('aria-label', 'Sync: Live')
  await expect(page.getByTestId('sync-announcement')).toHaveText('')
  expect(seen).toEqual([])
})

test('a push the server never answers while the live channel stays open: red after 5 s, “Not syncing”', async ({
  page,
}) => {
  const seen = problems(page)
  await noteOpen(page, 'Behind a captive portal')
  // The pushes go nowhere; the WebSocket isn't routed and keeps its heartbeat.
  const held: Route[] = []
  let heldAt = 0
  await page.route('**/api/v1/sync', (route) => {
    heldAt ||= Date.now()
    held.push(route)
  })
  await editTitle(page, 'Sent into the void')
  await expect.poll(() => held.length).toBeGreaterThan(0)
  await expect(indicator(page)).toHaveClass(/not-synced/, { timeout: 10_000 })
  const waited = Date.now() - heldAt
  expect(waited, 'red after the 5 s').toBeGreaterThan(4000)
  expect(waited, 'red after the 5 s').toBeLessThan(8000)
  await expect(indicator(page)).toHaveText('Not syncing · 1 change not synced')
  await expect(indicator(page)).toHaveClass(live)

  // The answer comes after all: the note goes, the change is confirmed.
  for (const route of held) await route.continue()
  await page.unroute('**/api/v1/sync')
  await expect(page.getByText('1 change synced')).toBeVisible()
  await expect(indicator(page)).not.toHaveClass(/not-synced/)
  await expect(indicator(page)).toHaveAttribute('aria-label', 'Sync: Live')
  expect(seen).toEqual([])
})

test('the server answers the push with an error: red “Not syncing” at once; Sync now once it works again', async ({
  page,
}) => {
  const seen = problems(page)
  await noteOpen(page, 'Server trouble')
  await page.route('**/api/v1/sync', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/problem+json',
      body: JSON.stringify({ title: 'Internal server error', status: 500 }),
    }),
  )
  await editTitle(page, 'Refused for now')
  await expect(indicator(page)).toHaveText('Not syncing · 1 change not synced', { timeout: 3000 })
  await expect(indicator(page)).toHaveClass(live)

  await page.unroute('**/api/v1/sync')
  await indicator(page).click()
  const dialog = page.getByTestId('sync-dialog')
  await expect(dialog.getByTestId('sync-not-synced')).toContainText('Not syncing · 1 change not synced')
  await expect(dialog).toContainText('Internal server error')
  await dialog.getByRole('button', { name: 'Sync now' }).click()
  await expect(dialog.getByTestId('sync-not-synced')).toHaveCount(0)
  await expect(page.getByText('1 change synced')).toBeVisible()
  await expect(indicator(page)).toHaveAttribute('aria-label', 'Sync: Live')
  expect(seen.filter((p) => !/the server responded with a status of 500/.test(p))).toEqual([])
})

test.describe('on a phone (390 × 844)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('the red note never folds away: “1 not synced”, in view, as tall as specified', async ({ page, context }) => {
    const seen = problems(page)
    await noteOpen(page, 'On the go')
    await context.setOffline(true)
    await expect(indicator(page)).toHaveAttribute('aria-label', 'Sync: Offline')
    await editTitle(page, 'On the go, offline')
    await expect(indicator(page)).toHaveClass(/not-synced/, { timeout: 1000 })
    await expect(indicator(page)).toBeInViewport({ ratio: 1 })
    await expect(indicator(page)).toHaveText('1 not synced', { useInnerText: true })
    expect((await indicator(page).boundingBox())!.height).toBeGreaterThanOrEqual(35)
    // Nothing scrolls sideways for it.
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false)

    await context.setOffline(false)
    await expect(page.getByText('1 change synced')).toBeVisible()
    expect(seen).toEqual([])
  })
})

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme })

    test(`the red note and the dialog’s block pass axe, contrast included (${colorScheme})`, async ({
      page,
      context,
    }) => {
      await noteOpen(page, `Contrast ${colorScheme}`)
      await context.setOffline(true)
      await editTitle(page, `Contrast ${colorScheme}, offline`)
      await expect(indicator(page)).toHaveClass(/not-synced/)
      await audit(page, '.app-bar', `the app bar with the red note (${colorScheme})`)
      await indicator(page).click()
      await expect(page.getByTestId('sync-not-synced')).toBeVisible()
      await audit(page, '[data-testid="sync-dialog"]', `the sync dialog with its red block (${colorScheme})`)
      await context.setOffline(false)
      await expect(page.getByTestId('sync-not-synced')).toHaveCount(0)
    })

    test(`the dialog's warning with the server's error passes axe, contrast included (${colorScheme})`, async ({
      page,
    }) => {
      await noteOpen(page, `Warning ${colorScheme}`)
      await page.route('**/api/v1/sync', (route) =>
        route.fulfill({
          status: 500,
          contentType: 'application/problem+json',
          body: JSON.stringify({ title: 'Internal server error', status: 500 }),
        }),
      )
      await editTitle(page, `Warning ${colorScheme}, refused`)
      await expect(indicator(page)).toHaveClass(/not-synced/, { timeout: 3000 })
      await indicator(page).click()
      await expect(page.getByTestId('sync-error')).toContainText('Internal server error')
      await audit(page, '[data-testid="sync-dialog"]', `the sync dialog with the server's error (${colorScheme})`)
      await page.unroute('**/api/v1/sync')
    })
  })
}

/** axe-core's WCAG 2.1 A and AA rules on a part of the page, once its transitions are over (as a11y.spec.ts). */
async function audit(page: Page, selector: string, what: string) {
  await transitionsOver(page)
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .include(selector)
    .analyze()
  const found = result.violations.map(
    (v) =>
      `${v.id} (${v.impact}) ${v.help}: ${v.nodes
        .slice(0, 4)
        .map((n) => n.target.join(' '))
        .join(' | ')}`,
  )
  expect(found, `axe on ${what}`).toEqual([])
}
