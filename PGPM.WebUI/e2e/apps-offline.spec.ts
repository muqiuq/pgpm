import { expect, test } from '@playwright/test'
import { adminApi, localRows, offlineReady, problems, pushInserts, signInAsAdmin, uuidv7 } from './helpers'

/**
 * Offline after a cold start (docs/25 §7, doc 23 §6, doc 28): a full page load with no network opens the precached app;
 * an app runs on the device's data – QuickJS's WebAssembly and the worker from the precache – while the server's dataset
 * it also reads waits for the connection (doc 28 M4); its Versions say they are online only and its Share reads the
 * shares from the device, without an error (doc 28 S1, S2); a note is duplicated; back online, everything is sent and
 * nothing refused. No script error, no CSP violation.
 */

const CODE = `const items = pgpm.data.items
pgpm.on('history', () => pgpm.print('History: ' + pgpm.data.history.length))
pgpm.ui([
  pgpm.heading('Offline sandbox'),
  pgpm.stat({ label: 'Items on this device', value: items.length }),
  pgpm.table(items, ['key', 'title'], { title: 'Items' }),
  pgpm.button('history', 'Read the history'),
])`

test('offline cold start: an app runs, its online parts say so, a note is duplicated, all synced afterwards', async ({
  page,
  baseURL,
}) => {
  const seen = problems(page)
  const admin = await adminApi(baseURL)
  const note = uuidv7()
  const app = uuidv7()
  const title = `Offline note ${Date.now().toString(36)}`
  expect(
    await pushInserts(admin, [{ table: 'items', row: { id: note, type: 'note', title, pinned: false, tags: [] } }]),
  ).toEqual(['accepted'])
  expect(
    await pushInserts(admin, [
      {
        table: 'apps',
        row: {
          id: app,
          name: 'Offline sandbox',
          description: null,
          icon: null,
          code: CODE,
          datasets: ['items', 'history'],
          contexts: [],
          settings: {},
          write: false,
          saveNew: false,
          delete: false,
          ai: false,
        },
      },
    ]),
  ).toEqual(['accepted'])

  try {
    await signInAsAdmin(page)
    await page.goto('/apps')
    await expect(page.getByTestId('sync-indicator')).toContainText('Live', { timeout: 60_000 })
    await expect(page.getByRole('link', { name: 'Offline sandbox' })).toBeVisible()
    await offlineReady(page)

    // A full page load without a network: the service worker's shell, the Dashboard from IndexedDB.
    await page.context().setOffline(true)
    await page.goto('/dashboard')
    await expect(page.getByTestId('sync-indicator')).toContainText('Offline')
    await expect(page.getByTestId('user-menu')).toBeVisible()

    // The app runs on the device's data; the history it also reads isn't needed until a press reads it.
    await page.goto('/apps')
    await page.getByRole('link', { name: 'Offline sandbox' }).click()
    const screen = page.getByRole('region', { name: 'App' })
    await expect(screen.getByRole('heading', { name: 'Offline sandbox' })).toBeVisible({ timeout: 30_000 })
    await expect(screen.getByText(title)).toBeVisible()
    await expect(page.locator('[data-test="app-failure"]')).toHaveCount(0)
    await screen.getByRole('button', { name: 'Read the history' }).click()
    await expect(page.locator('[data-test="app-failure"]')).toContainText('pgpm.data.history needs a connection')
    await expect(page.getByRole('button', { name: 'Fix with AI' })).toHaveCount(0)

    // Versions: online only, and it says so.
    await page.getByRole('button', { name: 'More for this app' }).click()
    await page.getByRole('menuitem', { name: 'Versions' }).click()
    await expect(page.getByTestId('app-versions').getByTestId('offline-hint')).toContainText('Available online only')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('app-versions')).toBeHidden()

    // Share: the shares from the device, changes need a connection, no error.
    await page.getByRole('button', { name: 'Share', exact: true }).click()
    const share = page.getByTestId('app-share-dialog')
    await expect(share).toContainText('Changing the sharing needs a connection.')
    await page.waitForTimeout(500)
    await expect(page.getByText('The sharing could not be read')).toHaveCount(0)
    await share.getByRole('button', { name: 'Cancel' }).click()

    // Duplicate… on the device (doc 23 §6).
    await page.goto(`/notes/${note}`)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await page.getByRole('button', { name: 'More note actions' }).click()
    await page.getByRole('menuitem', { name: 'Duplicate…' }).click()
    await page.getByRole('dialog', { name: 'Duplicate note' }).getByRole('button', { name: 'Duplicate' }).click()
    await expect(page.getByRole('heading', { level: 1, name: `Copy of ${title}` })).toBeVisible()
    expect((await localRows(page, 'outbox')).length).toBeGreaterThan(0)

    // Back online: everything goes through, nothing refused.
    await page.context().setOffline(false)
    await expect.poll(async () => (await localRows(page, 'outbox')).length, { timeout: 30_000 }).toBe(0)
    expect(await localRows(page, 'conflicts')).toEqual([])
    expect(seen).toEqual([])
  } finally {
    await page.context().setOffline(false)
    await admin.dispose()
  }
})
