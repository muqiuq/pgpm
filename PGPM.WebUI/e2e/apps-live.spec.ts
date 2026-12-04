import { expect, test } from '@playwright/test'
import { adminApi, problems, pushInserts, signInAsAdmin, uuidv7 } from './helpers'

/**
 * Live apps in real browsers (docs/30-live-apps.md §5.5–§5.7, §6): a session that waits in the engine between events –
 * with JSPI where the browser has it, the Asyncify engine where it hasn't, and with the fallback forced
 * (`?engine=asyncify`) – under the production CSP. It ticks by itself, a press confirms and proposes through `ev`, an
 * error in a handler leaves the session running, Stop ends it and Restart starts it again. Run in Chromium, Firefox and
 * WebKit (playwright.config.ts): the engine each used is printed.
 */

const CODE = `let ticks = 0
let said = 'nothing yet'
pgpm.render(() => [
  pgpm.heading('Live in the browser'),
  pgpm.text('Ticks: ' + ticks),
  pgpm.text('Said: ' + said),
  pgpm.text('Engine: ' + pgpm.session.engine),
  pgpm.button('ask', 'Ask'),
  pgpm.button('boom', 'Fail once'),
])
pgpm.every(1000, () => {
  ticks += 1
})
pgpm.on('ask', async (ev) => {
  said = (await ev.confirm('Really?', { ok: 'Yes' })) ? 'yes' : 'no'
  if (said === 'yes') ev.update(pgpm.data.items[0].id, { statusLine: 'From a live app' })
})
pgpm.on('boom', () => {
  throw new Error('a handler failed')
})`

async function liveApp(baseURL: string | undefined) {
  const admin = await adminApi(baseURL)
  const note = uuidv7()
  const app = uuidv7()
  await pushInserts(admin, [
    { table: 'items', row: { id: note, type: 'note', title: 'A live app reads me', pinned: false, tags: [] } },
  ])
  expect(
    await pushInserts(admin, [
      {
        table: 'apps',
        row: {
          id: app,
          name: `E2E live ${app.slice(-6)}`,
          description: null,
          icon: null,
          code: CODE,
          datasets: ['items'],
          contexts: [],
          mode: 'live',
          settings: {},
          write: true,
          saveNew: false,
          delete: false,
          ai: false,
        },
      },
    ]),
  ).toEqual(['accepted'])
  return app
}

for (const forced of [false, true]) {
  test(`a live app ticks, waits for a confirmation, survives an error and restarts${forced ? ' (Asyncify forced)' : ''}`, async ({
    page,
    baseURL,
    browserName,
  }) => {
    test.skip(forced && browserName !== 'chromium', 'The forced fallback runs once, in Chromium.')
    const seen = problems(page)
    const app = await liveApp(baseURL)
    await signInAsAdmin(page)
    await page.goto(`/apps/${app}${forced ? '?engine=asyncify' : ''}`)
    const screen = page.getByRole('region', { name: 'App' })
    await expect(screen.getByRole('heading', { name: 'Live in the browser' })).toBeVisible({ timeout: 30_000 })
    const engine = (await screen.getByText(/^Engine: /).textContent())?.replace('Engine: ', '')
    console.log(`${browserName}${forced ? ' (forced)' : ''}: the session waits with ${engine}`)
    if (forced) expect(engine).toBe('asyncify')
    else expect(['jspi', 'asyncify']).toContain(engine)

    // It ticks by itself.
    const ticks = async () => Number((await screen.getByText(/^Ticks: \d+$/).textContent())?.replace('Ticks: ', ''))
    await expect.poll(ticks, { timeout: 15_000 }).toBeGreaterThanOrEqual(3)

    // A press waits for the user's answer, then proposes through ev.
    await screen.getByRole('button', { name: 'Ask' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Yes' }).click()
    await expect(screen.getByText('Said: yes')).toBeVisible()
    await expect(page.getByText('From a live app').first()).toBeVisible()

    // An error in a handler is the strip's; the session goes on ticking.
    await screen.getByRole('button', { name: 'Fail once' }).click()
    await expect(page.locator('[data-test="app-failure"]')).toContainText('a handler failed')
    const before = await ticks()
    await expect.poll(ticks, { timeout: 10_000 }).toBeGreaterThan(before)

    // Stop ends it, Restart starts a new session.
    await page.locator('[data-button="stop"]').click()
    await expect(page.locator('[data-button="restart"]')).toBeVisible({ timeout: 10_000 })
    await page.locator('[data-button="restart"]').click()
    await expect(page.locator('[data-test="app-status"]')).toContainText('Live', { timeout: 20_000 })
    expect(seen).toEqual([])
  })
}
