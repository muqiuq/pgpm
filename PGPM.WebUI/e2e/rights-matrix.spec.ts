import { expect, test } from '@playwright/test'
import { createTeam, pushInserts, signInAsAdmin, uuidv7 } from './helpers'

test('locked defaults, a stronger individual share and its matrix are consistent', async ({ page, baseURL }) => {
  const team = await createTeam(baseURL, ['Jo'], {})
  const user = team.users[0]!
  const id = uuidv7()
  const title = 'Rights matrix ' + id
  try {
    expect(
      await pushInserts(team.admin, [{ table: 'items', row: { id, type: 'note', title, pinned: false, tags: [] } }]),
    ).toEqual(['accepted'])
    await signInAsAdmin(page)
    await page.goto('/admin/groups/' + team.group.id)
    const defaults = page.getByRole('region', { name: 'Default Share' })
    await defaults.getByRole('group', { name: 'Notes', exact: true }).getByRole('button', { name: 'Read' }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
    await page.goto('/notes/' + id)
    await page.getByRole('button', { name: /^Share ·/ }).click()
    const share = page.getByTestId('share-dialog')
    await expect(share.getByRole('list', { name: 'Default Share' })).toContainText(team.group.name)
    const audience = share.getByRole('region', { name: 'People with access' })
    const row = audience.locator('li', { hasText: user.name })
    await expect(row).toContainText('Default Share')
    await audience.getByLabel('Share with a person').fill(user.name)
    await page.getByRole('option', { name: user.name }).click()
    await audience.getByRole('combobox', { name: 'Level of the direct share' }).click()
    await page.getByRole('option', { name: 'Edit', exact: true }).click()
    await audience.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(row).toContainText('Direct share: Edit')
    await row.getByRole('button', { name: `Remove ${user.name}'s direct share` }).click()
    await expect(row).not.toContainText('Direct share')
    await expect(row).toContainText('Default Share')
    await page.goto('/admin/groups')
    await page.getByRole('link', { name: 'Rights matrices' }).click()
    await page.getByTestId('matrix-axis').click()
    await page.getByRole('option', { name: 'Groups × Notes' }).click()
    await page.getByRole('textbox', { name: 'Search groups' }).fill(team.group.name)
    await page.getByRole('textbox', { name: 'Search notes' }).fill(title)
    // The note's own cell: other notes of the run carry the same level until the search has narrowed the columns.
    await page.getByRole('button', { name: `${team.group.name}, ${title}: Read · Default Share` }).click()
    await page.getByTestId('matrix-cell').getByRole('link', { name: 'Default Share of the group' }).click()
    await expect(page).toHaveURL(new RegExp(team.group.id + '#default-share-title$'))
    await expect(
      page
        .getByRole('region', { name: 'Default Share' })
        .getByRole('group', { name: 'Notes', exact: true })
        .getByRole('button', { name: 'Read' }),
    ).toHaveAttribute('aria-pressed', 'true')
  } finally {
    try {
      await team.admin.call('PUT', '/api/v1/groups/' + team.group.id + '/default-shares', { levels: { Notes: 'none' } })
    } finally {
      await team.admin.dispose()
    }
  }
})
