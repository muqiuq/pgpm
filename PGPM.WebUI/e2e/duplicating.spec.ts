import { expect, test, type Page } from '@playwright/test'
import { adminApi, createTeam, localRows, problems, signInAs, signInAsAdmin } from './helpers'

/**
 * Duplicating (doc 23) against the e2e stack. An admin duplicates the template *AI use case*: the copy opens in the editor,
 * disabled, keeps every section and milestone, isn't offered in *New project* until its switch is on, and is switched off
 * again (renamed first: the other specs pick *AI use case* by its name). A project from the template is duplicated from its
 * ⋯ menu: the copy has the milestones, every one starting over.
 */

/** Whether *New project* offers a template of that name (the dialog closed again). */
async function offered(page: Page, name: string): Promise<boolean> {
  await page.goto('/projects')
  await page.getByRole('button', { name: 'New project' }).click()
  const dialog = page.getByRole('dialog', { name: 'New project' })
  await dialog.getByLabel('Template').click()
  await expect(page.getByRole('option', { name: /Blank project/ })).toBeVisible()
  const found = (await page.getByRole('option', { name: new RegExp(name) }).count()) > 0
  await page.keyboard.press('Escape')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  return found
}

test('an admin duplicates a template: the copy is disabled, offered for new projects once switched on', async ({
  page,
  baseURL,
}) => {
  const admin = await adminApi(baseURL)
  const stamp = Date.now().toString(36)
  const name = `Light use case ${stamp}`
  let copyId: string | null = null
  try {
    const seen = problems(page)
    await signInAsAdmin(page)
    await page.goto('/admin/templates')
    await page.getByRole('button', { name: 'More actions for AI use case' }).click()
    await page.getByRole('menuitem', { name: 'Duplicate' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Copy of AI use case' })).toBeVisible()
    await expect(page).toHaveURL(/\/admin\/templates\/[0-9a-f-]{36}$/)
    copyId = page.url().split('/').pop()!
    await expect(page.getByRole('switch', { name: 'Offered for new projects' })).not.toBeChecked()

    // Everything below the template came along: its rows on this device, as many as the original's.
    const live = async (store: string, templateId: string) =>
      (await localRows(page, store)).filter((r) => r.templateId === templateId && !r.deleted).length
    const originalId = (await localRows(page, 'project_templates')).find((t) => t.name === 'AI use case')!.id as string
    await expect.poll(() => live('template_milestones', copyId!)).toBeGreaterThan(0)
    for (const store of ['template_statuses', 'template_sections', 'template_field_defaults', 'template_milestones'])
      expect(await live(store, copyId!), store).toBe(await live(store, originalId))

    // Renamed and saved, still disabled: not offered.
    await page.getByLabel('Name', { exact: true }).fill(name)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Template saved')).toBeVisible()
    expect(await offered(page, name)).toBe(false)

    // Switched on in the list: offered.
    await page.goto('/admin/templates')
    const enabled = page.getByRole('switch', { name: `Enabled: ${name}` })
    await expect(enabled).not.toBeChecked()
    await expect(
      page.getByRole('region', { name: 'Project templates' }).getByRole('listitem').filter({ hasText: name }),
    ).toContainText('Disabled')
    await enabled.click()
    await expect(page.getByText(`${name} is offered again`)).toBeVisible()
    await expect
      .poll(async () => (await localRows(page, 'project_templates')).find((t) => t.id === copyId)?.isArchived)
      .toBe(false)
    expect(await offered(page, name)).toBe(true)
    expect(seen).toEqual([])
  } finally {
    if (copyId) await admin.call('POST', `/api/v1/config/templates/${copyId}/archive`)
    await admin.dispose()
  }
})

test('a project is duplicated from its ⋯ menu: the copy has its milestones, starting over', async ({
  page,
  baseURL,
}) => {
  const team = await createTeam(baseURL, ['Ana'], { Projects: 'Create' })
  try {
    const seen = problems(page)
    await signInAs(page, team.users[0]!, '/projects')
    await expect(page.getByTestId('sync-indicator')).toContainText('Live')
    const title = `Invoice capture ${Date.now().toString(36)}`
    await page.getByRole('button', { name: 'New project' }).click()
    const create = page.getByRole('dialog', { name: 'New project' })
    await create.getByLabel('Title').fill(title)
    await create.getByLabel('Template').click()
    await page.getByRole('option', { name: /^AI use case/ }).click()
    await create.getByRole('button', { name: 'Create project' }).click()
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect.poll(async () => (await localRows(page, 'outbox')).length).toBe(0)
    await page.getByRole('link', { name: 'Milestones' }).click()
    // The summary fills in with the milestones (a live query): waited for, then read.
    await expect(page.getByTestId('milestones-summary')).toHaveText(/^0 of [1-9]\d* done\s*$/)
    const summary = await page.getByTestId('milestones-summary').innerText()

    await page.getByRole('button', { name: 'More project actions' }).click()
    await page.getByRole('menuitem', { name: 'Duplicate…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Duplicate project' })
    await expect(dialog.getByLabel('Title')).toHaveValue(`Copy of ${title}`)
    await expect(dialog.getByLabel('Milestones and gates, starting over')).toBeChecked()
    await expect(dialog.getByLabel('Assigned persons and their roles')).not.toBeChecked()
    await dialog.getByRole('button', { name: 'Duplicate' }).click()
    await expect(page.getByRole('heading', { level: 1, name: `Copy of ${title}` })).toBeVisible()
    await expect.poll(async () => (await localRows(page, 'outbox')).length).toBe(0)
    await page.getByRole('link', { name: 'Milestones' }).click()
    await expect(page.getByTestId('milestones-summary')).toHaveText(summary)
    expect(seen).toEqual([])
  } finally {
    await team.admin.dispose()
  }
})
