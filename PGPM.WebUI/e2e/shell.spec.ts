import { expect, test, type Page } from '@playwright/test'
import { problems, signInAsAdmin } from './helpers'

/**
 * The walking skeleton (docs/05 §3 phase 0): the shell with the PGPM menu, installable as a PWA, and opening offline once
 * the service worker has cached it – signed in as the admin (phase 1), whose session the app keeps for offline starts.
 */

/** Waits until a service worker controls the page (the first one claims it: src/sw.ts). */
async function controlled(page: Page) {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 30_000 })
}

test.beforeEach(async ({ page }) => {
  await signInAsAdmin(page)
})

test('the shell shows the PGPM menu, folded administration and the System page', async ({ page }) => {
  const seen = problems(page)
  await page.goto('/')
  // Everyone lands on the Dashboard (doc 21 decision #1); its credits under the drawer (doc 21 §3.5).
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  await expect(page.getByTestId('credits-repository')).toHaveAttribute('href', 'https://github.com/muqiuq/pgpm')
  await expect(page.getByTestId('credits-author')).toHaveAttribute('href', 'https://uisa.ch')
  await page.goto('/maps')
  await expect(page.getByRole('heading', { level: 1, name: 'Maps' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Maps' }).getByRole('link', { name: 'Templates' })).toBeVisible()
  await expect(page).toHaveTitle('Maps · PGPM')

  const nav = page.getByRole('navigation', { name: 'Navigation' }).or(page.locator('nav.drawer-nav'))
  for (const entry of ['Maps', 'Projects', 'Leads', 'Ideas', 'Notes', 'Trash', 'Persons']) {
    await expect(nav.getByRole('link', { name: entry, exact: true })).toBeVisible()
  }
  const administration = page.getByRole('button', { name: 'Administration' })
  await expect(administration).toHaveAttribute('aria-expanded', 'false')
  await expect(nav.getByRole('link', { name: 'Users', exact: true })).toHaveCount(0)
  await administration.click()
  await expect(administration).toHaveAttribute('aria-expanded', 'true')
  for (const entry of [
    'Users',
    'Groups & Rights',
    'MCP',
    'Statuses',
    'Sections & Fields',
    'Project Templates',
    'Initiative forms',
    'Configuration packages',
    'Microsoft integration',
    'Audit log',
    'System',
  ]) {
    await expect(nav.getByRole('link', { name: entry, exact: true })).toBeVisible()
  }

  await nav.getByRole('link', { name: 'System', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/system$/)
  await expect(page.getByRole('heading', { level: 1, name: 'System' })).toBeVisible()
  // Administration → System (phase 7): the instance and this browser among the devices.
  await expect(page.getByRole('region', { name: 'Instance' })).toContainText(/PGPM \d+\.\d+\.\d+/)
  await expect(page.getByRole('region', { name: 'Devices' })).toBeVisible()

  // The app bar: the global search (a combobox, phase 3), sync indicator, theme toggle, the drawer's footer with the
  // server's version.
  await expect(page.getByRole('combobox', { name: 'Search' })).toBeVisible()
  // The admin's first sync carries what every spec before made (a used stack: thousands of rows).
  await expect(page.getByTestId('sync-indicator')).toContainText('Live', { timeout: 30_000 })
  await page.getByRole('button', { name: 'Dark theme' }).click()
  await expect(page.locator('html')).toHaveClass(/pgpm-dark/)
  await expect(page.locator('.drawer-footer')).toHaveText(/PGPM \d+\.\d+\.\d+/)

  expect(seen).toEqual([])
})

test('High Contrast is a persistent user menu preference in both themes', async ({ page }) => {
  const menuButton = page.getByTestId('user-menu')
  const contrast = page.getByRole('menuitemcheckbox', { name: 'High Contrast' })
  const current = page.locator('.drawer-nav a[aria-current="page"]').first()
  const background = () => current.evaluate((link) => getComputedStyle(link).backgroundColor)
  const textContrast = () =>
    current.evaluate((link) => {
      function luminance(rgb: string) {
        const [r, g, b] = rgb.match(/\d+/g)!.map((channel) => {
          const value = Number(channel) / 255
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
      }
      const style = getComputedStyle(link)
      const text = luminance(style.color)
      const fill = luminance(style.backgroundColor)
      return (Math.max(text, fill) + 0.05) / (Math.min(text, fill) + 0.05)
    })

  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/maps')
  const regularLight = await background()
  expect(await textContrast()).toBeGreaterThanOrEqual(4.5)
  await menuButton.click()
  await expect(contrast).not.toBeChecked()
  await contrast.click()
  await expect(current).not.toHaveCSS('background-color', regularLight)
  const contrastLight = await background()
  expect(await textContrast()).toBeGreaterThanOrEqual(7)

  await page.reload()
  await expect(current).toHaveCSS('background-color', contrastLight)
  await page.getByRole('button', { name: 'Dark theme' }).click()
  await expect(current).not.toHaveCSS('background-color', contrastLight)
  const contrastDark = await background()
  expect(await textContrast()).toBeGreaterThanOrEqual(7)
  await menuButton.press('Enter')
  await expect(contrast).toBeChecked()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menu')).toHaveAttribute('aria-activedescendant', (await contrast.getAttribute('id'))!)
  await page.keyboard.press('Enter')
  await expect(current).not.toHaveCSS('background-color', contrastDark)
  await page.getByRole('button', { name: 'Light theme' }).click()
  await expect(current).toHaveCSS('background-color', regularLight)
})

test('the app is installable: manifest, icons and a service worker', async ({ page, context }) => {
  await page.goto('/maps')
  const manifest = await (await page.request.get('/manifest.webmanifest')).json()
  expect(manifest).toMatchObject({
    id: '/',
    name: 'PGPM',
    start_url: '/',
    display: 'standalone',
    launch_handler: { client_mode: 'focus-existing' },
    theme_color: '#3b59a5',
  })
  for (const icon of manifest.icons as { src: string }[]) {
    expect((await page.request.get(icon.src)).ok(), icon.src).toBe(true)
  }
  await controlled(page)
  // Chromium's own verdict on installability (what decides whether it offers Install).
  const cdp = await context.newCDPSession(page)
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  expect(installabilityErrors).toEqual([])
})

test('the shell opens offline after the first load', async ({ page, context }) => {
  const seen = problems(page)
  await page.goto('/ideas')
  await expect(page.getByRole('heading', { level: 1, name: 'Ideas' })).toBeVisible()
  await controlled(page)
  // Everything the worker precaches is in its cache before it controls the page; the fonts and icons with it.
  const cached = await page.evaluate(async () => {
    const names = await caches.keys()
    const all = await Promise.all(names.map(async (n) => (await (await caches.open(n)).keys()).map((r) => r.url)))
    return all.flat()
  })
  expect(cached.some((url) => /\/index\.html/.test(url))).toBe(true)
  expect(cached.some((url) => /\/assets\/.+\.woff2/.test(url))).toBe(true)

  await context.setOffline(true)
  try {
    // The server is out of reach for the page …
    const direct = await page.evaluate(() =>
      fetch('/healthz', { cache: 'no-store' }).then(
        (r) => r.status,
        () => 'unreachable',
      ),
    )
    expect(direct).toBe('unreachable')
    // … and for the service worker, so whatever opens next comes from its cache.
    const [worker] = context.serviceWorkers()
    expect(worker).toBeDefined()
    const fromWorker = await worker!.evaluate(() =>
      fetch('/healthz', { cache: 'no-store' }).then(
        (r) => r.status,
        () => 'unreachable',
      ),
    )
    expect(fromWorker).toBe('unreachable')

    // … and the shell still opens: a reload, and a deep link never visited before.
    const reloaded = await page.reload()
    expect(reloaded?.fromServiceWorker()).toBe(true)
    await expect(page.getByRole('heading', { level: 1, name: 'Ideas' })).toBeVisible()
    await expect(page.getByTestId('sync-indicator')).toContainText('Offline')
    await page.goto('/admin/audit-log')
    await expect(page.getByRole('heading', { level: 1, name: 'Audit log' })).toBeVisible()
    await expect(page.getByTestId('user-menu')).toBeVisible()
    await page.getByRole('link', { name: 'Notes', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Notes' })).toBeVisible()
  } finally {
    await context.setOffline(false)
  }

  expect(seen).toEqual([])
})

test('Flush local cache: the stored app and the data go, signed out, the app loads from the server', async ({
  page,
}) => {
  const seen = problems(page)
  await page.goto('/ideas')
  await expect(page.getByRole('heading', { level: 1, name: 'Ideas' })).toBeVisible()
  await controlled(page)
  const indicator = page.getByTestId('sync-indicator')
  await expect(indicator).toContainText('Live', { timeout: 30_000 })
  await page.evaluate(() => {
    localStorage.setItem('pgpm.e2e-marker', '1')
    sessionStorage.setItem('pgpm.e2e-marker', '1')
  })

  await indicator.click()
  await page.getByTestId('sync-dialog').getByRole('button', { name: 'Flush local cache' }).click()
  await expect(page.getByText('Flush the local cache?')).toBeVisible()
  const loaded = page.waitForResponse(
    (r) => r.request().isNavigationRequest() && new URL(r.url()).pathname === '/sign-in',
  )
  await page.getByRole('button', { name: 'Flush and sign out' }).click()

  // The sign-in came from the server, not from the service worker that held the app.
  expect((await loaded).fromServiceWorker()).toBe(false)
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  const left = await page.evaluate(async () => {
    const rows = await new Promise<number>((resolve) => {
      void indexedDB.databases().then((dbs) => {
        if (!dbs.some((d) => d.name === 'pgpm')) return resolve(0)
        const open = indexedDB.open('pgpm')
        open.onerror = () => resolve(0)
        open.onsuccess = () => {
          const db = open.result
          const stores = ['items', 'meta'].filter((s) => db.objectStoreNames.contains(s))
          if (!stores.length) {
            db.close()
            return resolve(0)
          }
          const tx = db.transaction(stores, 'readonly')
          let total = 0
          for (const s of stores) {
            const count = tx.objectStore(s).count()
            count.onsuccess = () => (total += count.result)
          }
          tx.oncomplete = () => {
            db.close()
            resolve(total)
          }
        }
      })
    })
    return {
      rows,
      local: localStorage.getItem('pgpm.e2e-marker'),
      session: sessionStorage.getItem('pgpm.e2e-marker'),
      signedIn: localStorage.getItem('pgpm.session'),
    }
  })
  expect(left).toEqual({ rows: 0, local: null, session: null, signedIn: null })

  // Signed in again: the current version installs afresh and syncs everything down.
  await signInAsAdmin(page)
  await controlled(page)
  await expect(indicator).toContainText('Live', { timeout: 30_000 })
  expect(seen).toEqual([])
})
