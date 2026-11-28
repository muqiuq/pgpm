import AxeBuilder from '@axe-core/playwright'
import { createHash } from 'node:crypto'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import {
  createTeam,
  localRows,
  offlineReady,
  pngWithMetadata,
  problems,
  pushInserts,
  signInAs,
  uuidv7,
  Api,
  type Team,
  type TestUser,
} from './helpers'

/**
 * Confidentiality levels (docs/14 §7): Clara (cleared for *Strictly confidential*) writes a marker text with an image into a
 * level-2 and a level-3 Markdown field of an idea she shares with her team. On the devices of Uwe (Normal) and Dora
 * (Confidential), after their sync, every IndexedDB store, Cache Storage, localStorage and sessionStorage is read: the
 * marker – and the image, its name, the sections and fields – of a level above their clearance is nowhere, and Uwe's page
 * and History show no trace of it. Clara edits the level-3 section offline; it syncs when she is back. Dora's clearance
 * lowered, her device starts over and the check passes for her too. Sections and groups of the test's own, never default
 * for ideas, so the other tests never see them.
 */

interface Device {
  context: BrowserContext
  page: Page
  seen: string[]
}

let team: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Clara', 'Dora', 'Uwe'], { Ideas: 'Create', History: 'View' })
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  await team.admin.dispose()
})

async function device(browser: Browser, user: TestUser, path: string): Promise<Device> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  const seen = problems(page)
  await signInAs(page, user, path)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')
  return { context, page, seen }
}

/**
 * Everything the browser keeps for the app, as text: every store of every IndexedDB database (bytes decoded as UTF-8),
 * every entry of Cache Storage (its URL and body), localStorage and sessionStorage.
 */
async function storage(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const parts: string[] = []
    const decode = (bytes: ArrayBuffer | ArrayBufferView) =>
      new TextDecoder('utf-8', { fatal: false }).decode(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes)
    const text = (value: unknown): string =>
      JSON.stringify(value, (_key, v: unknown) =>
        v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? decode(v as ArrayBuffer) : v instanceof Blob ? '[blob]' : v,
      )
    for (const info of await indexedDB.databases()) {
      if (!info.name) continue
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(info.name!)
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      for (const store of [...db.objectStoreNames]) {
        const rows = await new Promise<unknown[]>((resolve, reject) => {
          const read = db.transaction(store, 'readonly').objectStore(store).getAll()
          read.onsuccess = () => resolve(read.result)
          read.onerror = () => reject(read.error)
        })
        for (const row of rows) parts.push(text(row))
        // Blobs are read for their bytes too.
        for (const row of rows as Record<string, unknown>[])
          for (const value of Object.values(row ?? {}))
            if (value instanceof Blob) parts.push(decode(await value.arrayBuffer()))
      }
      db.close()
    }
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) {
        parts.push(request.url)
        const response = await cache.match(request)
        if (response) parts.push(decode(await response.arrayBuffer()))
      }
    }
    for (const area of [localStorage, sessionStorage])
      for (let i = 0; i < area.length; i++) parts.push(`${area.key(i)}=${area.getItem(area.key(i)!)}`)
    return parts.join('\n')
  })
}

test('what is above a user’s clearance never reaches their device; the cleared work with it offline', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000)
  const admin = team.admin
  const [clara, dora, uwe] = team.users as [TestUser, TestUser, TestUser]
  const stamp = Date.now().toString(36)

  // The clearances: a board (Strictly confidential) for Clara, staff (Confidential) for Dora; Uwe is Normal.
  const board = await admin.call<{ id: string }>('POST', '/api/v1/groups', {
    name: `Board ${stamp}`,
    rights: {},
    clearance: 3,
  })
  const staff = await admin.call<{ id: string; name: string }>('POST', '/api/v1/groups', {
    name: `Staff ${stamp}`,
    rights: {},
    clearance: 2,
  })
  await admin.call('POST', `/api/v1/groups/${board.id}/members`, { userIds: [clara.id] })
  await admin.call('POST', `/api/v1/groups/${staff.id}/members`, { userIds: [dora.id] })

  // A Confidential and a Strictly confidential section, a Markdown field each; the strict one a text field too.
  const section = (name: string, level: number) =>
    admin.call<{ id: string }>('POST', '/api/v1/config/sections', {
      name,
      description: null,
      appliesTo: ['idea'],
      defaultFor: [],
      collapsedByDefault: false,
      access: [],
      level,
    })
  const field = (sectionId: string, key: string, label: string, type: string) =>
    admin.call<{ id: string }>('POST', '/api/v1/config/fields', {
      sectionId,
      key,
      label,
      helpText: null,
      type,
      config: {},
      required: false,
      defaultValue: null,
    })
  const names = { two: `Pricing ${stamp}`, three: `Takeover ${stamp}` }
  const two = await section(names.two, 2)
  const three = await section(names.three, 3)
  const keys = { two: `deal_${stamp}`, three: `target_${stamp}`, state: `state_${stamp}` }
  const notes2 = await field(two.id, keys.two, `Deal terms ${stamp}`, 'markdown')
  const notes3 = await field(three.id, keys.three, `Target ${stamp}`, 'markdown')
  const state = await field(three.id, keys.state, `Takeover state ${stamp}`, 'text')

  // Clara's idea: both sections, a marker and an image in each Markdown field, shared with the team.
  const markers = { two: `M2-${stamp}-confidential`, three: `M3-${stamp}-strict` }
  const claraApi = await Api.create(baseURL)
  await claraApi.signIn(clara.username, clara.password)
  const idea = uuidv7()
  const title = `Acquisition ${stamp}`
  const png = pngWithMetadata()
  const sha = createHash('sha256').update(png).digest('hex')
  const images = { two: uuidv7(), three: uuidv7() }
  const image = (id: string, sectionId: string, name: string) => ({
    table: 'files',
    row: {
      id,
      itemId: idea,
      sectionId,
      purpose: 'embedded',
      fileName: name,
      contentType: 'image/png',
      sizeBytes: png.length,
      sha256: sha,
    },
  })
  expect(
    await pushInserts(claraApi, [
      { table: 'items', row: { id: idea, type: 'idea', title, tags: [] } },
      { table: 'item_shares', row: { id: uuidv7(), itemId: idea, groupId: team.group.id, access: 'edit' } },
      { table: 'item_sections', row: { id: uuidv7(), itemId: idea, sectionId: two.id, sortOrder: 10 } },
      { table: 'item_sections', row: { id: uuidv7(), itemId: idea, sectionId: three.id, sortOrder: 20 } },
      image(images.two, two.id, `${markers.two}.png`),
      image(images.three, three.id, `${markers.three}.png`),
    ]),
  ).toEqual(['accepted', 'accepted', 'accepted', 'accepted', 'accepted', 'accepted'])
  for (const id of [images.two, images.three]) {
    const put = await claraApi.context.fetch(`/api/v1/files/${id}/chunks/0`, {
      method: 'PUT',
      headers: {
        'X-XSRF-TOKEN': (await claraApi.context.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')!.value,
        'Content-Type': 'application/octet-stream',
      },
      data: png,
    })
    expect(put.ok()).toBe(true)
    await claraApi.call('POST', `/api/v1/files/${id}/commit`, { sha256: sha, size: png.length })
  }
  const text = (marker: string, file: string) => `${marker} – see ![chart](/api/v1/files/${file}/${marker}.png)`
  expect(
    await pushInserts(claraApi, [
      {
        table: 'field_values',
        row: { id: uuidv7(), itemId: idea, fieldId: notes2.id, value: text(markers.two, images.two) },
      },
      {
        table: 'field_values',
        row: { id: uuidv7(), itemId: idea, fieldId: notes3.id, value: text(markers.three, images.three) },
      },
      { table: 'field_values', row: { id: uuidv7(), itemId: idea, fieldId: state.id, value: 'Due diligence' } },
    ]),
  ).toEqual(['accepted', 'accepted', 'accepted'])
  await claraApi.dispose()

  const above = (level: 1 | 2) => [
    markers.three,
    images.three,
    names.three,
    keys.three,
    keys.state,
    ...(level === 1 ? [markers.two, images.two, names.two, keys.two] : []),
  ]
  /** The device holds nothing above the clearance – once its sync and the image downloads are done. */
  async function clean(d: Device, level: 1 | 2) {
    await expect.poll(async () => (await localRows(d.page, 'outbox')).length).toBe(0)
    await expect
      .poll(
        async () => {
          const all = await storage(d.page)
          return above(level).filter((s) => all.includes(s))
        },
        { timeout: 30_000 },
      )
      .toEqual([])
  }

  // Uwe (Normal): the idea, nothing of either section – on the page, in the History, anywhere on the device.
  const uweDevice = await device(browser, uwe, `/ideas/${idea}`)
  await expect(uweDevice.page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(uweDevice.page.getByText(names.two)).toHaveCount(0)
  await expect(uweDevice.page.getByTestId('section-level')).toHaveCount(0)
  await clean(uweDevice, 1)
  await uweDevice.page
    .getByRole('navigation', { name: 'Idea', exact: true })
    .getByRole('link', { name: 'History' })
    .click()
  await expect(uweDevice.page.getByText(/Created idea/).first()).toBeVisible()
  for (const trace of [names.two, names.three, markers.two, markers.three, `${markers.two}.png`])
    await expect(uweDevice.page.getByText(trace)).toHaveCount(0)
  await expect(uweDevice.page.getByText(/\d+ sections?/)).toHaveCount(0)

  // Dora (Confidential): the level-2 section with its tag and image, nothing of level 3.
  const doraDevice = await device(browser, dora, `/ideas/${idea}`)
  const doraSection = doraDevice.page.getByTestId(`section-${two.id}`)
  await expect(doraSection).toContainText(markers.two)
  await expect(doraSection.getByTestId('section-level')).toHaveText('Confidential')
  await expect(doraDevice.page.getByTestId(`section-${three.id}`)).toHaveCount(0)
  await expect
    .poll(async () => (await localRows(doraDevice.page, 'blobs')).some((b) => b.id === images.two), { timeout: 30_000 })
    .toBe(true)
  await clean(doraDevice, 2)
  expect(await storage(doraDevice.page)).toContain(markers.two)

  // Clara (Strictly confidential), offline: the level-3 section shows and is edited; back online, it syncs.
  const claraDevice = await device(browser, clara, `/ideas/${idea}`)
  const strict = claraDevice.page.getByTestId(`section-${three.id}`)
  await expect(strict.getByTestId('section-level')).toHaveText('Strictly confidential')
  await expect(strict).toContainText(markers.three)
  await offlineReady(claraDevice.page)
  await claraDevice.context.setOffline(true)
  await expect(claraDevice.page.getByTestId('sync-indicator')).toContainText('Offline')
  await claraDevice.page.reload()
  await expect(strict).toContainText(markers.three)
  const stateField = claraDevice.page.locator(`dd[data-field="${keys.state}"]`)
  await stateField.getByRole('button', { name: `Edit Takeover state ${stamp}: Due diligence` }).click()
  await stateField.getByRole('textbox', { name: `Takeover state ${stamp}` }).fill('Signed')
  await stateField.getByRole('textbox', { name: `Takeover state ${stamp}` }).press('Enter')
  await expect(stateField).toContainText('Signed')
  await expect(claraDevice.page.getByTestId('sync-pending')).toHaveText('1')
  await claraDevice.context.setOffline(false)
  await expect.poll(async () => (await localRows(claraDevice.page, 'outbox')).length, { timeout: 20_000 }).toBe(0)
  const check = await Api.create(baseURL)
  await check.signIn(clara.username, clara.password)
  const values = await check.call<{ changes: Record<string, { fieldId: string; value: unknown }[]> }>(
    'POST',
    '/api/v1/sync',
    {
      clientId: crypto.randomUUID(),
      appVersion: 'e2e',
      since: 0,
      limit: 1000,
      mutations: [],
      resolved: [],
      pull: true,
    },
  )
  expect(values.changes.field_values?.find((v) => v.fieldId === state.id)?.value).toBe('Signed')
  await check.dispose()
  await clean(doraDevice, 2)

  // Axe on the page with the levels' tags.
  const audit = await new AxeBuilder({ page: claraDevice.page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(audit.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])

  // Dora's clearance lowered: her device starts over, and keeps nothing of level 2 either.
  await admin.call('PUT', `/api/v1/groups/${staff.id}`, { name: staff.name, clearance: 1 })
  await expect(doraDevice.page.getByTestId(`section-${two.id}`)).toHaveCount(0, { timeout: 30_000 })
  await clean(doraDevice, 1)

  for (const d of [uweDevice, doraDevice, claraDevice])
    expect(d.seen.filter((s) => !/Failed to fetch|NetworkError|net::ERR_INTERNET_DISCONNECTED/.test(s))).toEqual([])
})
