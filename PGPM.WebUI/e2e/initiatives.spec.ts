import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import {
  Api,
  createTeam,
  problems,
  pullAll,
  pushInserts,
  signInAs,
  uuidv7,
  transitionsOver,
  type Team,
  type WireRow,
} from './helpers'

/**
 * Initiatives (doc 20 §6, the item type and its forms – the submission page comes with the next part) against the e2e stack:
 * an admin makes a form going to a triage group; a user of a group whose only right is *Initiatives: Create* submits through
 * the API, claiming another status. The server gives it the form's status; the submitter lands on the *Dashboard*, finds it under
 * *Initiatives* (axe-core's WCAG 2.1 A and AA rules check the list) and on its page with the form's tag and without the
 * *Reports* and *Milestones* tabs. A colleague of another group never receives it.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let triage: Team
let submitters: Team
let colleagues: Team

test.beforeEach(async ({ baseURL }) => {
  triage = await createTeam(baseURL, ['Tara'], { Initiatives: 'Triage' })
  // Groups whose only right is to submit (decision #8: every group's).
  submitters = await createTeam(baseURL, ['Sam'], { Initiatives: 'Create' })
  colleagues = await createTeam(baseURL, ['Cleo'], { Initiatives: 'Create' })
})

test.afterEach(async () => {
  for (const team of [triage, submitters, colleagues]) await team.admin.dispose()
})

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

async function pullAs(baseURL: string | undefined, user: { username: string; password: string }) {
  const api = await Api.create(baseURL)
  await api.signIn(user.username, user.password)
  const rows = await pullAll(api)
  await api.dispose()
  return rows
}

test('a user who may only submit sends an initiative to the form’s group: forced status, list, page, not for others', async ({
  page,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const [sam] = submitters.users
  const [cleo] = colleagues.users
  const [tara] = triage.users
  // core 1.4.0's initiative statuses (doc 20 §6.6): Submitted is the default, In review another.
  const statuses = ((await pullAll(triage.admin)).statuses ?? []).filter(
    (s) => s.itemType === 'initiative' && !s.deleted,
  )
  const submitted = statuses.find((s) => s.name === 'Submitted')!
  const inReview = statuses.find((s) => s.name === 'In review')!
  expect(submitted.isDefault).toBe(true)
  const formName = `Proposal ${stamp}`
  const form = await triage.admin.call<{ id: string }>('POST', '/api/v1/config/initiative-forms', {
    name: formName,
    intro: 'Describe a task where AI could help.',
    titleLabel: 'Name of the use case',
    descriptionLabel: 'What should AI do?',
    descriptionRequired: false,
    allowFiles: true,
    defaultStatusId: submitted.id,
    fields: [],
    goesTo: [{ groupId: triage.group.id, access: 'edit' }],
    availableTo: [],
  })

  // Sam submits as his device would, claiming In review: the server keeps the form's Submitted.
  const api = await Api.create(baseURL)
  await api.signIn(sam!.username, sam!.password)
  const id = uuidv7()
  const title = `Automated invoice recognition ${stamp}`
  const row: WireRow = { id, type: 'initiative', title, tags: [], initiativeFormId: form.id, statusId: inReview.id }
  expect(
    await pushInserts(api, [
      { table: 'items', row },
      { table: 'item_shares', row: { id: uuidv7(), itemId: id, groupId: triage.group.id, access: 'edit' } },
    ]),
  ).toEqual(['accepted', 'accepted'])
  await api.dispose()
  const mine = (await pullAs(baseURL, sam!)).items?.find((i) => i.id === id)
  expect([mine?.statusId, mine?.access]).toEqual([submitted.id, 'manage'])
  expect((await pullAs(baseURL, tara!)).items?.find((i) => i.id === id)?.access).toBe('edit')
  const cleosRows = await pullAs(baseURL, cleo!)
  expect((cleosRows.items ?? []).filter((i) => i.id === id)).toEqual([])
  expect((cleosRows.initiative_forms ?? []).some((f) => f.id === form.id)).toBe(true)

  // Only Initiatives: Create is no create right: Sam lands on the Dashboard; Initiatives is in his sidebar.
  const seen = problems(page)
  await signInAs(page, sam!, '/')
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.getByRole('link', { name: 'Initiatives', exact: true }).click()
  await expect(page).toHaveURL(/\/initiatives$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Initiatives' })).toBeVisible()
  const line = page.getByRole('row', { name: new RegExp(title) })
  await expect(line).toBeVisible()
  await expect(line).toContainText('Submitted')
  await expect(line).toContainText(formName)
  await expect(line).toContainText(sam!.name)
  await expect(page.getByRole('main').getByRole('button', { name: /^New/ })).toHaveCount(0)
  await audit(page, 'the initiatives list')

  // Its page: the form's tag, the status as the form set it (read-only for its submitter), no Reports and no Milestones.
  await line.getByRole('link', { name: title }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(page.getByTestId('initiative-form')).toHaveText(formName)
  const main = page.getByRole('main')
  await expect(main.getByRole('link', { name: 'Overview', exact: true })).toBeVisible()
  await expect(main.getByRole('link', { name: /^Reports/ })).toHaveCount(0)
  await expect(main.getByRole('link', { name: /^Milestones/ })).toHaveCount(0)
  await expect(page.getByText('Submitted by', { exact: true })).toBeVisible()
  await expect(page.getByText('Submitted on', { exact: true })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveCount(0)

  // Cleo, of another group: the list holds nothing of Sam's.
  const other = await page.context().browser()!.newContext()
  const cleosPage = await other.newPage()
  await signInAs(cleosPage, cleo!, '/initiatives')
  await expect(cleosPage.getByRole('heading', { level: 1, name: 'Initiatives' })).toBeVisible()
  await expect(cleosPage.getByRole('row', { name: new RegExp(title) })).toHaveCount(0)
  await other.close()

  expect(seen).toEqual([])
})
