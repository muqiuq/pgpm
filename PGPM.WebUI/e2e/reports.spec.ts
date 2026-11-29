import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  Api,
  createTeam,
  offlineReady,
  problems,
  pullAll,
  pushInserts,
  signInAs,
  uuidv7,
  transitionsOver,
  type Team,
  type TestUser,
} from './helpers'

/**
 * Status reports (doc 16 §7, end to end) against the e2e stack: a project owner who may only report (a *report* share,
 * doc 15) writes a *Delay* offline – the type's template, an attached PDF, a new status line – and submits it; once the
 * connection is back, the report, its file and the status line reach the server, and a colleague sees the report in
 * the project's Reports tab live, the status line on the map card and the card's *Last report* badge in the warning
 * colour. axe-core's WCAG 2.1 A and AA rules (as a11y.spec.ts) check the tab and the editor.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let staff: Team
let owners: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  staff = await createTeam(baseURL, ['Ana'], { Projects: 'Create', Maps: 'Create' })
  owners = await createTeam(baseURL, ['Olga'], {})
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  await staff.admin.dispose()
  await owners.admin.dispose()
})

async function device(browser: Browser, user: TestUser, path: string): Promise<Page> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  await signInAs(page, user, path)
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

/** Ana's project – shared with her team at edit, with the owners at report – and her map with its card and the badge. */
async function projectOnMap(baseURL: string | undefined, ana: TestUser, title: string) {
  const api = await Api.create(baseURL)
  await api.signIn(ana.username, ana.password)
  const [projectId, mapId, layerId] = [uuidv7(), uuidv7(), uuidv7()]
  const batch = [
    { table: 'items', row: { id: projectId, type: 'project', title, tags: [], statusLine: 'Pilot in two branches' } },
    { table: 'item_shares', row: { id: uuidv7(), itemId: projectId, groupId: staff.group.id, access: 'edit' } },
    { table: 'item_shares', row: { id: uuidv7(), itemId: projectId, groupId: owners.group.id, access: 'report' } },
  ]
  const map = [
    {
      table: 'maps',
      row: { id: mapId, kind: 'canvas', name: `${title} map`, settings: { cardBadges: ['report:last'] } },
    },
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
  ]
  expect([...new Set([...(await pushInserts(api, batch)), ...(await pushInserts(api, map))])]).toEqual(['accepted'])
  await api.dispose()
  return { projectId, mapId }
}

test('a project owner reports a delay offline; a colleague sees it live, the status line and the badge', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const title = `Invoice capture ${stamp}`
  const reportTitle = `Vendor contract signed two weeks late ${stamp}`
  const line = `PoC starts on 3 Dec ${stamp}`
  const [ana] = staff.users as [TestUser]
  const [olga] = owners.users as [TestUser]
  const { projectId, mapId } = await projectOnMap(baseURL, ana, title)

  // Ana watches her map: the card, its status line, no report yet.
  const map = await device(browser, ana, `/maps/${mapId}`)
  const mapSeen = problems(map)
  const card = map.locator('g.item-card')
  await expect(card.locator('.status-line')).toHaveText('Pilot in two branches')
  await expect(card.locator('.badge.report')).toHaveCount(0)

  // Olga, who may read and report: the tab offers New report.
  const page = await device(browser, olga, `/projects/${projectId}/reports`)
  const seen = problems(page)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(page.getByTestId('report-access')).toHaveText('Read and report')
  await expect(page.getByText('No reports yet.')).toBeVisible()
  await audit(page, 'the Reports tab, empty')
  await page.getByRole('button', { name: 'New report' }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/reports/new`))
  await expect(page.getByTestId('report-form')).toBeVisible()
  await audit(page, 'the report editor')

  // The Markdown mode (its editor loaded while online), then offline: the type's template, the fields, a PDF, the new
  // status line.
  await page
    .getByRole('radio', { name: 'Markdown' })
    .or(page.getByRole('button', { name: 'Markdown' }))
    .first()
    .click()
  await expect(page.getByRole('button', { name: 'Attach a file' })).toBeVisible()
  await offlineReady(page)
  await page.context().setOffline(true)
  await expect(page.getByTestId('sync-indicator')).toContainText('Offline')
  await page.getByRole('combobox', { name: 'Type' }).click()
  await page.getByRole('option', { name: /^Delay/ }).click()
  await expect(page.locator('.editing-body')).toContainText('What is late')
  await page.locator('#report-title').fill(reportTitle)
  await page.locator('#report-summary').fill('The PoC start moves from 19 Nov to 3 Dec. Gate G1 follows by two weeks.')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Attach a file' }).click()
  await (
    await chooser
  ).setFiles({
    name: 'contract-timeline.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n% The vendor contract timeline\n'),
  })
  await expect(page.locator('.editing-body')).toContainText('contract-timeline.pdf')
  await page.getByLabel('Update the project’s status line').check()
  await expect(page.getByRole('textbox', { name: 'Status line' })).toHaveValue('Pilot in two branches')
  await page.getByRole('textbox', { name: 'Status line' }).fill(line)
  await page.getByRole('button', { name: 'Submit report' }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/reports/[0-9a-f-]{36}$`))
  const reportId = /reports\/([0-9a-f-]{36})$/.exec(page.url())![1]!
  const mine = page.getByTestId(`report-${reportId}`)
  await expect(mine).toContainText(reportTitle)
  await expect(mine).toContainText('Not synced yet')
  await expect(mine).toContainText('(needs attention)')
  await page.waitForTimeout(1000)
  await expect(card.locator('.status-line')).toHaveText('Pilot in two branches')

  // Back online: the report, then its file, reach the server; the status line is the project's, by Olga.
  await page.context().setOffline(false)
  await expect(mine).not.toContainText('Not synced yet', { timeout: 20_000 })
  await expect
    .poll(
      async () => {
        const api = await Api.create(baseURL)
        await api.signIn(ana.username, ana.password)
        const rows = await pullAll(api)
        await api.dispose()
        return [
          (rows.status_reports ?? []).filter((r) => r.id === reportId).map((r) => r.title),
          (rows.files ?? []).filter((f) => f.reportId === reportId).map((f) => `${f.fileName} ${f.status}`),
          (rows.items ?? []).filter((i) => i.id === projectId).map((i) => `${i.statusLine} ${i.statusLineChangedBy}`),
        ]
      },
      { timeout: 20_000 },
    )
    .toEqual([[reportTitle], ['contract-timeline.pdf available'], [`${line} ${olga.id}`]])

  // Ana's map: the new line and the badge, in the warning colour (a delay of today), without reloading.
  await expect(card.locator('.status-line')).toHaveText(line, { timeout: 20_000 })
  const badge = card.locator('.badge.report')
  await expect(badge).toHaveClass(/warn/)
  await expect(badge).toHaveAttribute('title', /^Last report: Delay, today/)

  // Ana's Reports tab: the report, live, with its attachment and long description.
  await map.goto(`/projects/${projectId}/reports`)
  const theirs = map.getByTestId(`report-${reportId}`)
  await expect(theirs).toContainText(reportTitle)
  await expect(theirs).toContainText(olga.name)
  await expect(theirs.getByLabel('1 attachment')).toBeVisible()
  await theirs.getByRole('button', { name: `Show all of ${reportTitle}` }).click()
  await expect(theirs.getByTestId('attachments')).toContainText('contract-timeline.pdf')
  await expect(theirs).toContainText('What is late')
  await expect(map.getByRole('link', { name: 'Reports (1)' })).toBeVisible()
  await audit(map, 'the Reports tab with an open report')
  // The Overview has the latest report in a line.
  await map.getByRole('link', { name: 'Overview' }).click()
  await expect(map.getByTestId('latest-report')).toContainText(reportTitle)

  expect(seen).toEqual([])
  expect(mapSeen).toEqual([])
})
