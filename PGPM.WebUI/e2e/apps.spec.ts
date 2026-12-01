import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { adminApi, problems, pushInserts, signInAsAdmin, transitionsOver, uuidv7 } from './helpers'

/**
 * Apps in a real browser (docs/25-apps.md §5, §7): an app made through the sync runs in the sandbox – QuickJS's
 * WebAssembly in a worker, under the production CSP (`script-src 'self' 'wasm-unsafe-eval'`) – and its screen is drawn:
 * a heading, a KPI from the device's data, a chart and a table. A button's press offers a file, Download saves it. The code view opens with
 * Monaco. No CSP violation, no script error; axe-core's WCAG 2.1 A and AA rules check the page.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

const CODE = `const items = pgpm.data.items
pgpm.on('export', () => pgpm.download('items.csv', 'key,title\\n' + items.map((i) => i.key + ',' + i.title).join('\\n')))
pgpm.ui([
  pgpm.heading('Hello from the sandbox'),
  pgpm.columns([
    pgpm.stat({ label: 'Items on this device', value: items.length }),
    pgpm.barChart('Items by type', pgpm.countBy(items, 'type')),
  ]),
  pgpm.table(items, ['key', 'title', 'status.name'], { title: 'Items', search: true }),
  pgpm.button('export', 'Export the items'),
])`

test('an app runs in the sandbox, draws its screen and offers a file; the code opens in Monaco', async ({
  page,
  baseURL,
}) => {
  const seen = problems(page)
  const admin = await adminApi(baseURL)
  const note = uuidv7()
  const app = uuidv7()
  expect(
    await pushInserts(admin, [
      { table: 'items', row: { id: note, type: 'note', title: 'An app reads me', pinned: false, tags: [] } },
    ]),
  ).toEqual(['accepted'])
  expect(
    await pushInserts(admin, [
      {
        table: 'apps',
        row: {
          id: app,
          name: 'E2E sandbox',
          description: null,
          icon: null,
          code: CODE,
          datasets: ['items'],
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

  await signInAsAdmin(page)
  await page.goto('/apps')
  await page.getByRole('link', { name: 'E2E sandbox' }).click()
  const screen = page.getByRole('region', { name: 'App' })
  await expect(screen.getByRole('heading', { name: 'Hello from the sandbox' })).toBeVisible({ timeout: 20_000 })
  await expect(screen.getByText('Items on this device')).toBeVisible()
  await expect(screen.getByText('An app reads me')).toBeVisible()
  await expect(screen.locator('svg').first()).toBeVisible()

  // A press offers the file (PLM's *Files from this run*); only Download writes it to the device.
  await screen.getByRole('button', { name: 'Export the items' }).click()
  const files = page.getByRole('region', { name: 'Files from this run' })
  await expect(files.getByText('items.csv')).toBeVisible()
  const download = page.waitForEvent('download')
  await files.getByRole('button', { name: 'Download' }).click()
  expect((await download).suggestedFilename()).toBe('items.csv')

  await transitionsOver(page)
  const audit = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  expect(audit.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).join(' | ')}`)).toEqual([])

  await page
    .getByRole('radio', { name: 'Code' })
    .or(page.getByRole('button', { name: 'Code' }))
    .first()
    .click()
  await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 20_000 })
  // Monaco draws token by token, its spaces as no-break spaces: a word of the code, not the line.
  await expect(page.locator('.monaco-editor .view-lines').first()).toContainText('pgpm.heading')

  expect(seen).toEqual([])
  await admin.dispose()
})
