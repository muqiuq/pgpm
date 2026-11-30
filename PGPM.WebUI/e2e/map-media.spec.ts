import AxeBuilder from '@axe-core/playwright'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { generateNKeysBetween } from 'fractional-indexing'
import {
  Api,
  createTeam,
  offlineReady,
  pngWithMetadata,
  problems,
  pullAll,
  pushInserts,
  signInAs,
  uuidv7,
  transitionsOver,
  type Team,
  type TestUser,
  type WireRow,
} from './helpers'

/**
 * Persons and videos on maps (doc 13 §6) in the real app: person cards placed by the toolbar and by the library, *Show
 * assignments*; a small MP4 uploaded with its poster made by the browser and played in the side panel; a YouTube link's
 * tile and its youtube-nocookie.com frame (stubbed: the tests reach no other site); offline the poster and *Plays when
 * online*; maps with videos open without delay offline and ask nothing for the videos or other sites, online nothing
 * until *Play*; a poster missing from the cache is the tile at once; axe on the side panel with a player.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
const clip = readFileSync(new URL('./fixtures/clip.mp4', import.meta.url))

let team: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Ana', 'Ben'], { Maps: 'Create', Ideas: 'Create', Notes: 'Create' })
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  await team.admin.dispose()
})

async function device(browser: Browser, user: TestUser, path = '/maps'): Promise<Page> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  // No other site in the tests: YouTube's player is a page of our own.
  await context.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>Player</title><p>YouTube player</p>',
    }),
  )
  await signInAs(page, user, path)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')
  return page
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

/** A file's bytes through the chunk endpoints (one chunk) and the commit, as the device's pipeline sends them. */
async function upload(api: Api, id: string, bytes: Buffer) {
  const token = (await api.context.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value ?? ''
  const chunk = await api.context.fetch(`/api/v1/files/${id}/chunks/0`, {
    method: 'PUT',
    headers: { 'X-XSRF-TOKEN': token, 'Content-Type': 'application/octet-stream' },
    data: bytes,
  })
  expect(chunk.ok(), await chunk.text()).toBe(true)
  await api.call('POST', `/api/v1/files/${id}/commit`, { sha256: sha256(bytes), size: bytes.length })
}

/** A canvas map of the user's shared with the team, with its layer; answers the ids. */
function mapRows(groupId: string, name: string) {
  const mapId = uuidv7()
  const layerId = uuidv7()
  const rows: { table: string; row: WireRow }[] = [
    { table: 'maps', row: { id: mapId, kind: 'canvas', name, settings: { grid: false } } },
    { table: 'map_shares', row: { id: uuidv7(), mapId, groupId, access: 'edit' } },
    {
      table: 'map_layers',
      row: { id: layerId, mapId, name: 'Base', sortOrder: 'a0', isVisible: true, isLocked: false },
    },
  ]
  return { mapId, layerId, rows }
}

function fileRow(mapId: string, purpose: string, name: string, type: string, bytes: Buffer): WireRow {
  return {
    id: uuidv7(),
    mapId,
    purpose,
    fileName: name,
    contentType: type,
    sizeBytes: bytes.length,
    sha256: sha256(bytes),
  }
}

/** Two maps of the docs/07 §2.2 kind: 50 image elements, and 50 video elements (an upload with its poster). */
async function imageAndVideoMaps(api: Api, groupId: string, count = 50) {
  const poster = pngWithMetadata()
  const images = mapRows(groupId, 'Fifty images')
  const videos = mapRows(groupId, 'Fifty videos')
  const image = fileRow(images.mapId, 'map_image', 'still.png', 'image/png', poster)
  const posterFile = fileRow(videos.mapId, 'map_image', 'poster.png', 'image/png', poster)
  const video = fileRow(videos.mapId, 'map_video', 'clip.mp4', 'video/mp4', clip)
  const at = (i: number) => ({ x: (i % 10) * 340, y: Math.floor(i / 10) * 200, width: 320, height: 180 })
  const keys = generateNKeysBetween(null, null, count)
  const z = (i: number) => keys[i]!
  expect(new Set(await pushInserts(api, [...images.rows, { table: 'files', row: image }]))).toEqual(
    new Set(['accepted']),
  )
  expect(
    new Set(
      await pushInserts(api, [...videos.rows, { table: 'files', row: posterFile }, { table: 'files', row: video }]),
    ),
  ).toEqual(new Set(['accepted']))
  await upload(api, image.id, poster)
  await upload(api, posterFile.id, poster)
  await upload(api, video.id, clip)
  const elements = (map: typeof images, row: (i: number) => Record<string, unknown>) =>
    Array.from({ length: count }, (_, i) => ({
      table: 'map_elements',
      row: { id: uuidv7(), mapId: map.mapId, layerId: map.layerId, z: z(i), style: {}, ...at(i), ...row(i) },
    }))
  expect(
    new Set(
      await pushInserts(
        api,
        elements(images, () => ({ kind: 'image', fileId: image.id })),
      ),
    ),
  ).toEqual(new Set(['accepted']))
  expect(
    new Set(
      await pushInserts(
        api,
        elements(videos, (i) => ({
          kind: 'video',
          fileId: video.id,
          config: { source: 'file', posterFileId: posterFile.id, durationS: 2.6, title: `Clip ${i}` },
        })),
      ),
    ),
  ).toEqual(new Set(['accepted']))
  return { images: images.mapId, videos: videos.mapId, videoFile: video.id, posterFile: posterFile.id }
}

/** From the maps list: the time until the map's elements are all drawn with their posters or images; back to the list. */
async function openTime(page: Page, name: string, count: number): Promise<number> {
  const link = page.getByRole('link', { name, exact: true })
  await expect(link).toBeVisible()
  const started = await page.evaluate(() => performance.now())
  await link.click()
  await page.waitForFunction(
    (n) => {
      const drawn = document.querySelectorAll('[data-testid="map-canvas"] [data-element-id]')
      if (drawn.length < n) return false
      return [...drawn].every((el) => el.querySelector('image')?.getAttribute('href')?.startsWith('blob:'))
    },
    count,
    { timeout: 30_000 },
  )
  const time = (await page.evaluate(() => performance.now())) - started
  await page.getByRole('button', { name: 'All maps' }).click()
  return time
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!

test('persons are placed by the toolbar and the library; Show assignments connects them to their items', async ({
  browser,
  baseURL,
}) => {
  const [ana, ben] = team.users as [TestUser, TestUser]
  const api = await Api.create(baseURL)
  await api.signIn(ana.username, ana.password)
  const people = (await pullAll(api)).persons ?? []
  const anaPerson = people.find((p) => p.userId === ana.id)!
  const status = (await pullAll(api)).statuses!.find((s) => s.itemType === 'idea' && s.isDefault)!
  const idea = uuidv7()
  const { mapId, layerId, rows } = mapRows(team.group.id, 'Stakeholders')
  expect(
    new Set(
      await pushInserts(api, [
        { table: 'items', row: { id: idea, type: 'idea', title: 'Chatbot for HR', statusId: status.id } },
        { table: 'item_shares', row: { id: uuidv7(), itemId: idea, groupId: team.group.id, access: 'edit' } },
        {
          table: 'assignments',
          row: { id: uuidv7(), itemId: idea, personId: anaPerson.id, role: 'Owner', sortOrder: 'a0' },
        },
        ...rows,
        {
          table: 'map_elements',
          row: {
            id: uuidv7(),
            mapId,
            layerId,
            kind: 'item',
            itemId: idea,
            z: 'a0',
            x: 600,
            y: 0,
            width: 220,
            height: 92,
            style: {},
            config: { size: 'compact' },
          },
        },
      ]),
    ),
  ).toEqual(new Set(['accepted']))
  await api.dispose()
  // Ben shares a note with the team: he is one of the persons Ana works with, on her device (docs/18 §3.1).
  const benApi = await Api.create(baseURL)
  await benApi.signIn(ben.username, ben.password)
  const benNote = uuidv7()
  expect(
    await pushInserts(benApi, [
      { table: 'items', row: { id: benNote, type: 'note', title: 'Ben’s note', tags: [], pinned: false } },
      { table: 'item_shares', row: { id: uuidv7(), itemId: benNote, groupId: team.group.id, access: 'read' } },
    ]),
  ).toEqual(['accepted', 'accepted'])
  await benApi.dispose()

  const page = await device(browser, ana, `/maps/${mapId}`)
  const seen = problems(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Stakeholders' })).toBeVisible()
  // The toolbar's Person tool: a click on the map, the person picked.
  await page.getByRole('button', { name: 'Person', exact: true }).click()
  await page
    .getByTestId('map-canvas')
    .locator('svg.surface')
    .click({ position: { x: 300, y: 380 } })
  const dialog = page.getByRole('dialog', { name: 'Add a person' })
  await dialog.locator('#place-person').fill(ana.name)
  await page.getByRole('option', { name: new RegExp(ana.name) }).click()
  await dialog.getByRole('button', { name: 'Add to the map' }).click()
  await expect(dialog).toBeHidden()
  const anaCard = page.getByRole('button', { name: `Person: ${ana.name}` })
  await expect(anaCard).toBeVisible()
  // The side panel: where she is assigned. A person's page needs Persons: View, which the team hasn't (doc 22).
  await expect(page.getByRole('button', { name: 'Open in directory' })).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Assigned on' })).toContainText('Chatbot for HR')
  await expect(page.getByRole('list', { name: 'Assigned on' })).toContainText('Owner')
  await page.getByRole('complementary', { name: 'Details' }).getByRole('button', { name: 'Close' }).click()

  // The library's Persons tab: Ben with +.
  await page.getByRole('button', { name: 'Library', exact: true }).click()
  await page.getByTestId('library').getByRole('button', { name: 'Persons', exact: true }).click()
  await page.getByRole('textbox', { name: 'Search persons' }).fill(ben.name)
  await page.getByRole('button', { name: `Add ${ben.name} to the map` }).click()
  await expect(page.getByRole('button', { name: `Person: ${ben.name}` })).toBeVisible()

  // Show assignments: a connector from Ana's card to the idea, labelled with the role.
  await page.getByRole('complementary', { name: 'Details' }).getByRole('button', { name: 'Close' }).click()
  await page.getByText('Show assignments').click()
  const links = page.getByTestId('assignment-links')
  await expect(links.locator('path')).toHaveCount(1)
  await expect(links).toContainText('Owner')
  expect(seen).toEqual([])
})

test('a small MP4 is uploaded with a poster made by the browser and plays in the side panel; axe on the player', async ({
  browser,
}) => {
  const ana = team.users[0]!
  const page = await device(browser, ana)
  const seen = problems(page)
  await page.getByRole('button', { name: 'New map' }).click()
  await page.getByRole('menuitem', { name: 'Canvas map' }).click()
  const create = page.getByRole('dialog', { name: 'New canvas map' })
  await create.getByLabel('Name').fill('Demos')
  await create.getByRole('button', { name: 'Create map' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Demos' })).toBeVisible()

  await page.getByRole('button', { name: 'Video', exact: true }).click()
  await page
    .getByTestId('map-canvas')
    .locator('svg.surface')
    .click({ position: { x: 400, y: 300 } })
  const dialog = page.getByRole('dialog', { name: 'Add a video' })
  await dialog
    .getByTestId('video-input')
    .setInputFiles({ name: 'Customer pitch.mp4', mimeType: 'video/mp4', buffer: clip })
  const element = page.getByRole('button', { name: /^Video: Customer pitch \(0:03\)/ })
  await expect(element).toBeVisible()
  // The poster, made from the file before the upload; the upload goes after the sync.
  await expect(element.locator('image')).toHaveAttribute('href', /^blob:/)
  await expect(element).not.toHaveAttribute('aria-label', /Uploading|Waiting/, { timeout: 30_000 })
  const panel = page.getByTestId('video-player')
  await expect(panel).toBeVisible()
  await expect(panel.locator('video')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Play Customer pitch' }).click()
  const video = panel.locator('video')
  await expect(video).toHaveAttribute('src', /^\/api\/v1\/files\/[0-9a-f-]{36}\/Customer%20pitch\.mp4$/)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 20_000 })
    .toBeGreaterThan(0.3)

  await transitionsOver(page)
  const result = await new AxeBuilder({ page }).include('.map-drawer').withTags(TAGS).analyze()
  const found = result.violations.map(
    (v) => `${v.id} (${v.impact}) ${v.help}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`,
  )
  expect(found, 'axe on the side panel with a player').toEqual([])
  expect(seen).toEqual([])
})

test('a YouTube link shows its tile, plays through youtube-nocookie.com, and offline says Plays when online', async ({
  browser,
}) => {
  const ana = team.users[0]!
  const page = await device(browser, ana)
  const seen = problems(page)
  await page.getByRole('button', { name: 'New map' }).click()
  await page.getByRole('menuitem', { name: 'Canvas map' }).click()
  const create = page.getByRole('dialog', { name: 'New canvas map' })
  await create.getByLabel('Name').fill('Talks')
  await create.getByRole('button', { name: 'Create map' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Talks' })).toBeVisible()

  await page.getByRole('button', { name: 'Video', exact: true }).click()
  await page
    .getByTestId('map-canvas')
    .locator('svg.surface')
    .click({ position: { x: 400, y: 300 } })
  const dialog = page.getByRole('dialog', { name: 'Add a video' })
  await dialog.getByLabel(/A link from/).fill('https://evil.example.com/video')
  await dialog.getByRole('button', { name: 'Add link' }).click()
  await expect(dialog).toContainText('Not a video of a site PGPM plays.')
  await dialog.getByLabel(/A link from/).fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  await dialog.getByRole('button', { name: 'Add link' }).click()
  const tile = page.getByRole('button', { name: /^Video: youtube\.com, YouTube/ })
  await expect(tile).toBeVisible()
  await expect(tile.locator('image')).toHaveCount(0)
  await expect(tile.locator('text.site')).toHaveText('YouTube')
  const panel = page.getByTestId('video-player')
  await expect(panel.locator('iframe')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Play youtube.com' }).click()
  await expect(panel.locator('iframe')).toHaveAttribute(
    'src',
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1',
  )
  await expect(page.frameLocator('[data-testid="video-player"] iframe').getByText('YouTube player')).toBeVisible()

  await offlineReady(page)
  await page.context().setOffline(true)
  await expect(page.getByTestId('sync-indicator')).toContainText('Offline')
  await expect(panel.locator('iframe')).toHaveCount(0)
  await expect(panel.getByTestId('video-blocked')).toContainText('Plays when online.')
  await expect(tile).toHaveAttribute('aria-label', /Plays when online/)
  expect(seen).toEqual([])
})

test('maps with videos open without delay offline and ask nothing of the videos; online nothing until Play', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(180_000)
  const ana = team.users[0]!
  const api = await Api.create(baseURL)
  await api.signIn(ana.username, ana.password)
  const maps = await imageAndVideoMaps(api, team.group.id)
  await api.dispose()

  const page = await device(browser, ana)
  const seen = problems(page)
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))
  // Online: the posters come with the prefetch; the video's bytes only once a player starts.
  await page.goto(`/maps/${maps.videos}`)
  await expect(page.getByTestId('map-canvas').locator('[data-element-id]')).toHaveCount(50)
  await expect
    .poll(() => page.locator('[data-testid="map-canvas"] [data-element-id] image[href^="blob:"]').count(), {
      timeout: 30_000,
    })
    .toBe(50)
  await page.waitForTimeout(1000)
  const videoUrl = `/api/v1/files/${maps.videoFile}/`
  expect(requests.filter((u) => u.includes(videoUrl))).toEqual([])
  await page.getByRole('button', { name: /^Video: Clip 7 / }).click()
  await expect(page.getByTestId('video-player')).toBeVisible()
  await page.waitForTimeout(500)
  expect(requests.filter((u) => u.includes(videoUrl))).toEqual([])
  await page.getByRole('button', { name: 'Play Clip 7' }).click()
  await expect.poll(() => requests.filter((u) => u.includes(videoUrl)).length).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Close' }).click()
  // The images' map too, so that both are on the device.
  await page.goto(`/maps/${maps.images}`)
  await expect
    .poll(() => page.locator('[data-testid="map-canvas"] [data-element-id] image[href^="blob:"]').count(), {
      timeout: 30_000,
    })
    .toBe(50)

  await offlineReady(page)
  await page.context().setOffline(true)
  await page.goto('/maps')
  await expect(page.getByTestId('sync-indicator')).toContainText('Offline')
  requests.splice(0)
  const times = { images: [] as number[], videos: [] as number[] }
  for (let i = 0; i < 4; i++) {
    times.images.push(await openTime(page, 'Fifty images', 50))
    times.videos.push(await openTime(page, 'Fifty videos', 50))
  }
  const [images, videos] = [median(times.images), median(times.videos)]
  const report = `offline open, median of 4: 50 images ${images.toFixed(0)} ms, 50 videos ${videos.toFixed(0)} ms (${JSON.stringify(times)})`
  console.log(report)
  test.info().annotations.push({ type: 'map with videos, offline (ms)', description: report })
  // Within 10 %, a frame (the timer's grain on a fast machine) and 1 ms per video for drawing its bar, title, play button
  // and note, which CI's small runners take (35–45 % there, under 10 % on a developer's machine): what this guards against
  // – reading or fetching a video's bytes before drawing – costs far more.
  expect(videos, report).toBeLessThanOrEqual(images * 1.1 + 17 + 50)
  // Nothing asked of the videos, nor of any other site, while they opened.
  const origin = new URL(page.url()).origin
  expect(requests.filter((u) => u.includes(videoUrl))).toEqual([])
  expect(requests.filter((u) => !u.startsWith(origin) && !u.startsWith('blob:') && !u.startsWith('data:'))).toEqual([])
  // The player offline: the poster, *Plays when online*, nothing tried.
  await page.getByRole('link', { name: 'Fifty videos', exact: true }).click()
  await page.getByRole('button', { name: /^Video: Clip 3 / }).click()
  const panel = page.getByTestId('video-player')
  await expect(panel.locator('img.poster')).toHaveAttribute('src', /^blob:/)
  await expect(panel.getByTestId('video-blocked')).toContainText('Plays when online.')
  await expect(panel.getByRole('button', { name: 'Play', exact: true })).toBeDisabled()
  expect(seen).toEqual([])
})

test('a poster missing from the cache shows the tile at once, offline too', async ({ browser, baseURL }) => {
  const ana = team.users[0]!
  const api = await Api.create(baseURL)
  await api.signIn(ana.username, ana.password)
  const maps = await imageAndVideoMaps(api, team.group.id, 3)
  await api.dispose()
  const page = await device(browser, ana, `/maps/${maps.videos}`)
  await expect
    .poll(() => page.locator('[data-testid="map-canvas"] [data-element-id] image[href^="blob:"]').count(), {
      timeout: 30_000,
    })
    .toBe(3)
  await offlineReady(page)
  await page.goto('/maps')
  await expect(page.getByRole('link', { name: 'Fifty videos', exact: true })).toBeVisible()
  // Offline, then the poster's bytes evicted from the cache.
  await page.context().setOffline(true)
  await page.evaluate(
    (id) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('pgpm')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction('blobs', 'readwrite')
          tx.objectStore('blobs').delete(id)
          tx.oncomplete = () => {
            open.result.close()
            resolve()
          }
        }
      }),
    maps.posterFile,
  )
  const started = Date.now()
  await page.getByRole('link', { name: 'Fifty videos', exact: true }).click()
  const elements = page.getByTestId('map-canvas').locator('[data-element-id]')
  await expect(elements).toHaveCount(3)
  // Neither its bytes nor a thumbnail (a poster made through the API has none) here: the tile, no spinner, no waiting.
  await expect(elements.first().locator('rect.tile')).toBeVisible()
  await expect(elements.first().locator('image')).toHaveCount(0)
  expect(Date.now() - started).toBeLessThan(5_000)
  await expect(page.locator('.p-progressspinner')).toHaveCount(0)
})
