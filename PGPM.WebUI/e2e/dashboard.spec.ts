import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  createTeam,
  pngWithMetadata,
  signInAs,
  signInAsAdmin,
  signOut,
  transitionsOver,
  type Team,
  type TestUser,
} from './helpers'

/**
 * The Dashboard and the branding (doc 21 §2, §3) in two browsers: the admin writes the welcome box and the initiative
 * box's heading in *Administration → Settings*, uploads an own logo and a second line; Ana, who may submit initiatives,
 * sees all of it on her open Dashboard without reloading – the drawer's brand too –, and after signing out the sign-in
 * page shows the logo and the line. axe-core's WCAG 2.1 A and AA rules check the Dashboard and the settings. The
 * settings are the instance's: the test puts them back.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let team: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Ana'], { Initiatives: 'Create' })
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  // Back to the defaults: no welcome box, the PGPM mark.
  await team.admin.call('PUT', '/api/v1/config/settings', {
    welcomeShown: false,
    welcomeTitle: null,
    welcomeBody: null,
    initiativeTitle: null,
    initiativeText: null,
    logoText: null,
  })
  await team.admin.call('DELETE', '/api/v1/config/settings/logo')
  await team.admin.dispose()
})

async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext()
  contexts.push(context)
  return context.newPage()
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

test('the admin sets the welcome box and the branding; Ana sees them live, the sign-in page too', async ({
  browser,
}) => {
  const stamp = Date.now().toString(36)
  const [ana] = team.users as [TestUser]
  const colleague = await newPage(browser)
  await signInAs(colleague, ana, '/')
  await expect(colleague).toHaveURL(/\/dashboard$/)
  await expect(colleague.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible()
  await expect(colleague.getByTestId('greeting')).toContainText(ana.name.split(' ')[0]!)
  await expect(colleague.getByTestId('sync-indicator')).toContainText('Live')
  await expect(colleague.getByTestId('initiative-box')).toContainText('Have an idea?')
  await expect(colleague.getByTestId('welcome-box')).toHaveCount(0)

  const admin = await newPage(browser)
  await signInAsAdmin(admin)
  await admin.goto('/admin/settings')
  await expect(admin.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  await admin.getByLabel('Show on the dashboard').check()
  await admin.locator('#welcome-title').fill(`Welcome to the hub ${stamp}`)
  await admin.getByTestId('settings-dashboard').locator('.ProseMirror').click()
  await admin.keyboard.type('Read the playbook first.')
  await admin.locator('#initiative-title').fill('Got an idea?')
  await admin.getByTestId('settings-save').click()
  await expect(admin.getByText('Settings saved')).toBeVisible()
  await audit(admin, 'the settings')

  // Live on Ana's Dashboard.
  const welcome = colleague.getByTestId('welcome-box')
  await expect(welcome).toContainText(`Welcome to the hub ${stamp}`)
  await expect(welcome).toContainText('Read the playbook first.')
  await expect(colleague.getByTestId('initiative-box')).toContainText('Got an idea?')
  await audit(colleague, 'the Dashboard with its welcome box')
  // Folded, it stays folded on a reload.
  await welcome.getByTestId('welcome-fold').click()
  await expect(welcome).not.toContainText('Read the playbook first.')
  await colleague.reload()
  await expect(colleague.getByTestId('welcome-box')).toContainText(`Welcome to the hub ${stamp}`)
  await expect(colleague.getByTestId('welcome-box')).not.toContainText('Read the playbook first.')

  // The branding: an own logo and a second line, in Ana's drawer at once.
  await admin
    .getByTestId('logo-input')
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: pngWithMetadata() })
  await expect(admin.getByText('Logo saved')).toBeVisible()
  await admin.locator('#logo-text').fill(`Innovation Hub ${stamp}`)
  await admin.getByTestId('logo-text-save').click()
  await expect(admin.getByText('Second line saved')).toBeVisible()
  const drawer = colleague.getByRole('complementary', { name: 'Navigation' })
  await expect(drawer.getByTestId('brand-logo')).toBeVisible()
  await expect(drawer.getByTestId('brand-text')).toHaveText(`Innovation Hub ${stamp}`)
  await expect(colleague.getByRole('link', { name: `Innovation Hub ${stamp} home` })).toBeVisible()

  // Signed out, the sign-in page shows them (from /api/v1/info), with the credits.
  await signOut(colleague)
  await expect(colleague.getByTestId('brand-logo')).toBeVisible()
  await expect(colleague.getByTestId('brand-text')).toHaveText(`Innovation Hub ${stamp}`)
  await expect(colleague.getByTestId('credits-author')).toHaveAttribute('href', 'https://uisa.ch')
  await audit(colleague, 'the sign-in page with the branding')
})
