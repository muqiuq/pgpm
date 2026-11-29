import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { Api, createTeam, problems, pullAll, pushInserts, signInAs, uuidv7, type Team, type TestUser } from './helpers'

/**
 * Saving in place (doc 21 §6): Ctrl/⌘ S saves a note's text and the page stays open with *Saved hh:mm*; *Save & close*
 * goes back to the note. On *Submit an initiative* Ctrl/⌘ S never submits: it keeps the draft, which is offered again
 * after a reload.
 */

let team: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Ana'], { Notes: 'Create', Initiatives: 'Create' })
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

test('Ctrl/⌘ S saves a note’s text and stays; Save & close goes back', async ({ browser, baseURL }) => {
  const [ana] = team.users as [TestUser]
  const api = await Api.create(baseURL)
  await api.signIn(ana.username, ana.password)
  const noteId = uuidv7()
  await pushInserts(api, [
    {
      table: 'items',
      row: { id: noteId, type: 'note', title: `Saving in place ${Date.now().toString(36)}`, tags: [] },
    },
  ])
  await api.dispose()

  const page = await device(browser, ana, `/notes/${noteId}/edit`)
  const seen = problems(page)
  await page.locator('.ProseMirror').click()
  await page.keyboard.type('First words.')
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.getByTestId('saved-note')).toContainText('Saved')
  await expect(page).toHaveURL(new RegExp(`/notes/${noteId}/edit$`))
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible()

  // Reloaded, the text is the saved one; more of it, then Save & close.
  await page.reload()
  await expect(page.locator('.ProseMirror')).toContainText('First words.')
  await page.locator('.ProseMirror').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' And more.')
  await page.getByTestId('save-close').click()
  await expect(page).toHaveURL(new RegExp(`/notes/${noteId}$`))
  await expect(page.getByText('First words. And more.')).toBeVisible()
  expect(seen).toEqual([])
})

test('Ctrl/⌘ S on Submit an initiative keeps the draft and submits nothing', async ({ browser }) => {
  const [ana] = team.users as [TestUser]
  const stamp = Date.now().toString(36)
  const submitted = ((await pullAll(team.admin)).statuses ?? []).find(
    (s) => s.itemType === 'initiative' && s.name === 'Submitted' && !s.deleted,
  )!
  const form = await team.admin.call<{ id: string }>('POST', '/api/v1/config/initiative-forms', {
    name: `Shortcut form ${stamp}`,
    intro: null,
    titleLabel: null,
    descriptionLabel: null,
    descriptionRequired: false,
    allowFiles: false,
    defaultStatusId: submitted.id,
    fields: [],
    goesTo: [{ groupId: team.group.id, access: 'edit' }],
    availableTo: [team.group.id],
  })
  const page = await device(browser, ana, `/initiatives/new/${form.id}`)
  const title = `Never sent by a shortcut ${stamp}`
  await page.locator('#initiative-title').fill(title)
  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.getByTestId('saved-note')).toContainText('Draft saved on this device')
  await expect(page).toHaveURL(new RegExp(`/initiatives/new/${form.id}$`))

  await page.reload()
  await expect(page.locator('#initiative-title')).toHaveValue(title)
  await page.goto('/initiatives')
  await expect(page.getByText(title)).toHaveCount(0)
})
