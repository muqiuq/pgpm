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
 * Report on milestones (doc 20 §4.7, end to end) against the e2e stack: a project owner who may only report (a *report*
 * share, doc 15) opens *Report on this milestone* on the Milestones tab – the editor with the milestone selected and
 * *Milestone reached* suggested –, ticks two criteria and *completed*, sees the override warning for the one left open,
 * and submits offline; the card says *Reported done – not synced yet*. Back online it waits for its review (doc 21 §4.5):
 * *Reported done – awaiting review*, the milestone not done. Ana, an editor, finds it first under *To review*, reviews it
 * and accepts what it reports; Olga's Milestones tab shows the milestone done live, *by report*. axe-core's WCAG 2.1 A and
 * AA rules (as a11y.spec.ts) check the tab, the editor's block and the review.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let staff: Team
let owners: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  staff = await createTeam(baseURL, ['Ana'], { Projects: 'Create', History: 'View' })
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

/** Ana's project – shared with her team at edit, with the owners at report – with a milestone of three criteria and a gate. */
async function project(baseURL: string | undefined, ana: TestUser, title: string) {
  const api = await Api.create(baseURL)
  await api.signIn(ana.username, ana.password)
  const [projectId, prototype, gate] = [uuidv7(), uuidv7(), uuidv7()]
  const criteria = { concept: uuidv7(), data: uuidv7(), evaluation: uuidv7(), goals: uuidv7() }
  const dod = (id: string, milestoneId: string, text: string, sortOrder: string) => ({
    table: 'dod_items',
    row: { id, milestoneId, text, state: 'open', sortOrder },
  })
  const rows = [
    { table: 'items', row: { id: projectId, type: 'project', title, tags: [] } },
    { table: 'item_shares', row: { id: uuidv7(), itemId: projectId, groupId: staff.group.id, access: 'edit' } },
    { table: 'item_shares', row: { id: uuidv7(), itemId: projectId, groupId: owners.group.id, access: 'report' } },
    {
      table: 'milestones',
      row: {
        id: prototype,
        itemId: projectId,
        kind: 'milestone',
        title: 'Prototype built',
        status: 'in_progress',
        dueDate: '2026-12-03',
        sortOrder: 'a0',
      },
    },
    dod(criteria.concept, prototype, 'Test concept', 'a0'),
    dod(criteria.data, prototype, 'Test data', 'a1'),
    dod(criteria.evaluation, prototype, 'Evaluation criteria', 'a2'),
    {
      table: 'milestones',
      row: {
        id: gate,
        itemId: projectId,
        kind: 'gate',
        title: 'PoC decision',
        status: 'planned',
        decision: 'pending',
        dueDate: '2026-12-17',
        sortOrder: 'a1',
      },
    },
    dod(criteria.goals, gate, 'Goals and success criteria defined', 'a0'),
  ]
  expect([...new Set(await pushInserts(api, rows))]).toEqual(['accepted'])
  await api.dispose()
  return { projectId, prototype, gate, criteria }
}

test('a project owner reports a milestone done offline; an editor accepts it in the review; it is done live, by report', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const title = `Invoice capture ${stamp}`
  const [ana] = staff.users as [TestUser]
  const [olga] = owners.users as [TestUser]
  const { projectId, prototype, gate, criteria } = await project(baseURL, ana, title)

  // Ana watches the Milestones tab: nothing done yet; she may tick milestones herself.
  const colleague = await device(browser, ana, `/projects/${projectId}/milestones`)
  const colleagueSeen = problems(colleague)
  const theirs = colleague.getByTestId(`milestone-${prototype}`)
  await expect(theirs).toContainText('Prototype built')
  await expect(colleague.getByTestId('milestones-summary')).toHaveText('0 of 2 done')
  await expect(colleague.getByTestId('report-on-milestones')).toBeVisible()
  await expect(colleague.getByTestId('report-on-milestone')).toHaveCount(0)

  // Olga, who may read and report: the buttons, on the open milestone and the gate.
  const page = await device(browser, olga, `/projects/${projectId}/milestones`)
  const seen = problems(page)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(page.getByTestId('report-access')).toHaveText('Read and report')
  await expect(page.getByTestId('report-on-milestone')).toHaveCount(2)
  await audit(page, 'the Milestones tab of a project owner')
  await page.getByRole('button', { name: 'Report on this milestone: Prototype built' }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/reports/new\\?`))
  const block = page.getByTestId('report-milestones')
  await expect(block.getByTestId(`report-milestone-${prototype}`)).toHaveClass(/focused/)
  await expect(page.getByRole('combobox', { name: 'Type' })).toContainText('Milestone reached')
  await expect(block.getByLabel('Test concept')).toBeVisible()
  await expect(block.getByTestId(`report-milestone-${gate}`)).toContainText(
    'criteria only – the deciders record the decision',
  )

  // Offline: two criteria and completed – one criterion stays open, which the warning says.
  await offlineReady(page)
  await page.context().setOffline(true)
  await expect(page.getByTestId('sync-indicator')).toContainText('Offline')
  await block.getByLabel('Test concept').check()
  await block.getByLabel('Test data').check()
  await block.getByRole('checkbox', { name: /^Prototype built.*completed$/ }).check()
  await expect(block.getByTestId('override-warning')).toContainText('1 criterion still open')
  await expect(page.locator('#report-title')).toHaveValue('Prototype built reached')
  await audit(page, 'the report editor’s block Milestones')
  await page.locator('#report-summary').fill('The prototype runs on the test data; the evaluation follows next week.')
  await page.getByRole('button', { name: 'Submit report' }).click()
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/reports/[0-9a-f-]{36}$`))
  const reportId = /reports\/([0-9a-f-]{36})$/.exec(page.url())![1]!
  const mine = page.getByTestId(`report-${reportId}`)
  await expect(mine).toContainText('Not synced yet')
  await expect(mine.getByTestId('report-outcome')).toContainText('Reports done: Prototype built')
  await expect(mine.getByTestId('report-outcome')).toContainText('Reports met: Test concept, Test data')
  await expect(mine.getByTestId('report-to-review')).toBeVisible()
  await page.getByRole('link', { name: 'Milestones', exact: true }).click()
  const card = page.getByTestId(`milestone-${prototype}`)
  await expect(card.getByTestId('reported-pending')).toHaveText('Reported done – not synced yet')
  await page.waitForTimeout(1000)
  await expect(theirs).not.toHaveClass(/\bdone\b/)

  // Back online: it waits for its review (doc 21 §4.5) – on both tabs, the milestone not done.
  await page.context().setOffline(false)
  await expect(card.getByTestId('reported-awaiting')).toHaveText('Reported done – awaiting review', { timeout: 20_000 })
  await expect(card.getByTestId('reported-pending')).toHaveCount(0)
  await expect(theirs.getByTestId('reported-awaiting')).toBeVisible({ timeout: 20_000 })
  await expect(theirs).not.toHaveClass(/\bdone\b/)

  // Ana opens it from the card: first under To review, the claims ticked; she accepts them with a note.
  await theirs.getByTestId('reported-awaiting').click()
  await expect(colleague.getByTestId('reports-pending').getByTestId(`report-${reportId}`)).toBeVisible()
  const report = colleague.getByTestId(`report-${reportId}`)
  await report.getByTestId('report-review-button').click()
  const review = report.getByTestId('report-review')
  await expect(review.getByRole('checkbox', { name: /^Prototype built.*completed$/ })).toBeChecked()
  await expect(review.getByLabel('Test concept')).toBeChecked()
  await review.getByTestId('review-note').fill('Thanks – the evaluation next.')
  await audit(colleague, 'the review')
  await review.getByTestId('review-submit').click()
  await expect(colleague.getByTestId('reports-reviewed').getByTestId(`report-${reportId}`)).toBeVisible()

  // Olga's tab shows it done, by report, without reloading; and so does Ana's.
  await expect(card.getByTestId('by-report')).toContainText('Prototype built reached', { timeout: 20_000 })
  await expect(card.getByTestId('reported-awaiting')).toHaveCount(0)
  await colleague.getByRole('link', { name: 'Milestones', exact: true }).click()
  await expect(theirs.getByTestId('by-report')).toContainText('Prototype built reached', { timeout: 20_000 })
  await expect(theirs).toHaveClass(/\bdone\b/)
  await expect(colleague.getByTestId('milestones-summary')).toHaveText('1 of 2 done')
  await expect(theirs.getByTestId('dod-progress')).toHaveText('2 / 3')
  await expect
    .poll(
      async () => {
        const api = await Api.create(baseURL)
        await api.signIn(ana.username, ana.password)
        const rows = await pullAll(api)
        await api.dispose()
        const state = (id: string) => (rows.dod_items ?? []).find((d) => d.id === id)
        return [
          (rows.milestones ?? []).filter((m) => m.id === prototype).map((m) => m.status),
          [criteria.concept, criteria.data, criteria.evaluation].map(
            (id) => `${state(id)?.state} ${state(id)?.stateChangedBy ?? ''}`,
          ),
          (rows.status_reports ?? [])
            .filter((r) => r.id === reportId)
            .map((r) => [r.reviewState, r.reviewedBy, r.reviewNote, r.acceptedMilestones]),
        ]
      },
      { timeout: 20_000 },
    )
    .toEqual([
      ['done'],
      [`done ${ana.id}`, `done ${ana.id}`, 'open '],
      [['reviewed', ana.id, 'Thanks – the evaluation next.', [prototype]]],
    ])
  // The History names it: by report.
  await colleague.getByRole('link', { name: 'History' }).click()
  await expect(colleague.getByText('by report').first()).toBeVisible({ timeout: 20_000 })

  expect(seen).toEqual([])
  expect(colleagueSeen).toEqual([])
})

test('the report editor scrolls as one page: the details, then the editor, which has the window once scrolled to', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const [ana] = staff.users as [TestUser]
  const [olga] = owners.users as [TestUser]
  const { projectId } = await project(baseURL, ana, `Scrolling ${stamp}`)
  const page = await device(browser, olga, `/projects/${projectId}/milestones`)
  await page.setViewportSize({ width: 1180, height: 800 })
  const seen = problems(page)
  await page.getByTestId('report-on-milestones').click()
  await expect(page.getByTestId('report-milestones')).toBeVisible()
  const scroll = page.locator('.editing-scroll')
  const metrics = () =>
    scroll.evaluate((el) => {
      const details = el.querySelector<HTMLElement>('.details-body')!
      const surface = el.querySelector<HTMLElement>('.md-surface')!
      const top = el.getBoundingClientRect().top
      return {
        top: el.scrollTop,
        room: el.scrollHeight - el.clientHeight,
        view: el.clientHeight,
        detailsScrolls: details.scrollHeight > details.clientHeight + 1,
        surface: surface.getBoundingClientRect().height,
        surfaceAt: Math.round(surface.getBoundingClientRect().top - top),
        bar: Math.round((el.querySelector('.milkdown-top-bar')?.getBoundingClientRect().top ?? -1) - top),
      }
    })

  // The details at their length, no scroll of their own; the visual editor at least the window's height under them.
  await page.locator('.ProseMirror').click()
  for (let i = 1; i <= 40; i++) await page.keyboard.type(`Line ${i} of what happened.\n`)
  let m = await metrics()
  expect(m.detailsScrolls).toBe(false)
  expect(m.room).toBeGreaterThan(0)
  expect(m.surface).toBeGreaterThan(m.view)
  // Scrolled to its end, the editor's top bar stays at the top of the page's scroll.
  await scroll.evaluate((el) => (el.scrollTop = el.scrollHeight))
  m = await metrics()
  expect(m.surfaceAt).toBeLessThan(0)
  expect(m.bar).toBe(0)

  // Markdown scrolls inside, the window's height: over it, the page scrolls first, and writing in it gives it the window.
  await page.getByRole('button', { name: 'Markdown', exact: true }).click()
  await expect(page.locator('.monaco-editor')).toBeVisible()
  await scroll.evaluate((el) => (el.scrollTop = 0))
  m = await metrics()
  expect(Math.abs(m.surface - m.view)).toBeLessThanOrEqual(1)
  const box = (await page.locator('.monaco-editor').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, Math.min(box.y + 40, 780))
  await page.mouse.wheel(0, 200)
  await expect.poll(async () => (await metrics()).top).toBeGreaterThan(0)
  await page.mouse.click(box.x + box.width / 2, Math.min(box.y + 40, 780) - (await metrics()).top)
  await expect.poll(async () => Math.abs((await metrics()).surfaceAt)).toBeLessThanOrEqual(1)
  expect(seen).toEqual([])
})

test('a project owner fills out the milestones on the tab – criteria with a note, the status –; a colleague sees it live', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const [ana] = staff.users as [TestUser]
  const [olga] = owners.users as [TestUser]
  const { projectId, prototype, gate, criteria } = await project(baseURL, ana, `Filled out ${stamp}`)
  const colleague = await device(browser, ana, `/projects/${projectId}/milestones`)
  const theirs = colleague.getByTestId(`milestone-${prototype}`)
  await expect(theirs.getByTestId('dod-progress')).toHaveText('0 / 3')

  // Olga, the project owner (report access): she fills out, but doesn't plan – not a gate's status either.
  const page = await device(browser, olga, `/projects/${projectId}/milestones`)
  const seen = problems(page)
  const card = page.getByTestId(`milestone-${prototype}`)
  await expect(card).toContainText('Test concept')
  await expect(page.getByRole('button', { name: 'New milestone' })).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'New criterion' })).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Status of PoC decision' })).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Status of Prototype built' })).toBeVisible()
  await audit(page, 'the Milestones tab a project owner fills out')

  await card.getByRole('checkbox', { name: 'Done: Test concept' }).check()
  await card.getByRole('button', { name: 'Note for Test concept' }).click()
  await card.getByRole('textbox', { name: 'Note' }).fill('Concept v2 in the wiki')
  await card.getByRole('button', { name: 'Save note' }).click()
  await page
    .getByTestId(`milestone-${gate}`)
    .getByRole('checkbox', { name: 'Done: Goals and success criteria defined' })
    .check()
  await card.getByRole('combobox', { name: 'Status of Prototype built' }).click()
  await page.getByRole('option', { name: 'Done', exact: true }).click()
  await page.getByRole('button', { name: 'Mark done anyway' }).click()

  // Ana's tab follows live; the server took it from Olga.
  await expect(theirs.getByTestId('dod-progress')).toHaveText('1 / 3', { timeout: 20_000 })
  await expect(theirs).toContainText('Concept v2 in the wiki')
  await expect(theirs).toHaveClass(/\bdone\b/, { timeout: 20_000 })
  await expect(colleague.getByTestId(`milestone-${gate}`).getByTestId('dod-progress')).toHaveText('1 / 1')
  await expect
    .poll(
      async () => {
        const api = await Api.create(baseURL)
        await api.signIn(ana.username, ana.password)
        const rows = await pullAll(api)
        await api.dispose()
        const criterion = (rows.dod_items ?? []).find((d) => d.id === criteria.concept)
        return [
          (rows.milestones ?? [])
            .filter((m) => m.id === prototype || m.id === gate)
            .map((m) => `${m.title} ${m.status}`)
            .sort(),
          `${criterion?.state} ${criterion?.note} ${criterion?.stateChangedBy}`,
        ]
      },
      { timeout: 20_000 },
    )
    .toEqual([['PoC decision planned', 'Prototype built done'], `done Concept v2 in the wiki ${olga.id}`])
  expect(seen).toEqual([])
})
