import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { createTeam, offlineReady, problems, signInAs, type Team, type TestUser } from './helpers'

/**
 * Files on maps (doc 21 §5) against the e2e stack: Ana adds a three-page PDF with the *File* tool – the browser draws its
 * first page once, and the card shows that picture –; Ben sees it live; reloaded offline the map shows the picture with
 * nothing of pdf.js loaded (§5.5); the viewer pages through it, shows page 2 on the map and opens it in a new tab; a
 * .docx is a tile of its type.
 */

let team: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  team = await createTeam(baseURL, ['Ana', 'Ben'], { Maps: 'Create' })
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  await team.admin.dispose()
})

async function device(browser: Browser, user: TestUser, path = '/maps'): Promise<Page> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  await signInAs(page, user, path)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live')
  return page
}

/** A small valid PDF of `pages` A4 pages, each saying *Page n* in Helvetica. */
function pdfOf(pages: number): Buffer {
  const objects: string[] = []
  const kids = Array.from({ length: pages }, (_, i) => `${3 + i} 0 R`).join(' ')
  const font = 3 + pages * 2
  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`)
  for (let i = 0; i < pages; i++)
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${3 + pages + i} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`,
    )
  for (let i = 0; i < pages; i++) {
    const text = `BT /F1 64 Tf 72 700 Td (Page ${i + 1}) Tj ET`
    objects.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`)
  }
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((o, i) => {
    offsets.push(body.length)
    body += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const o of offsets) body += `${String(o).padStart(10, '0')} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(body, 'latin1')
}

/** Whether the page loaded anything of pdf.js (its chunk or its worker). */
const pdfJsLoaded = (page: Page) =>
  page.evaluate(() => performance.getEntriesByType('resource').some((r) => /\/assets\/pdf(\.worker)?[.-]/.test(r.name)))

test('a PDF on a map shows its first page drawn once; offline too, without pdf.js; the viewer shows another page', async ({
  browser,
}) => {
  const [ana, ben] = await Promise.all([device(browser, team.users[0]!), device(browser, team.users[1]!)])
  const seen = problems(ana)
  const name = `Documents ${Date.now().toString(36)}`
  await ana.getByRole('button', { name: 'New map' }).click()
  await ana.getByRole('menuitem', { name: 'Canvas map' }).click()
  const dialog = ana.getByRole('dialog', { name: 'New canvas map' })
  await dialog.getByLabel('Name').fill(name)
  await dialog.getByRole('button', { name: 'Create map' }).click()
  await expect(ana.getByRole('heading', { level: 1, name })).toBeVisible()
  const mapUrl = ana.url()
  await ben.goto(mapUrl)
  await expect(ben.getByRole('heading', { level: 1, name })).toBeVisible()
  expect(await pdfJsLoaded(ana)).toBe(false)

  // The File tool, a click on the canvas, the file chooser.
  await ana.getByRole('button', { name: 'File', exact: true }).click()
  const svg = ana.getByTestId('map-canvas').locator('svg.surface')
  const box = (await svg.boundingBox())!
  const [chooser] = await Promise.all([ana.waitForEvent('filechooser'), ana.mouse.click(box.x + 300, box.y + 260)])
  await chooser.setFiles({ name: 'Business case.pdf', mimeType: 'application/pdf', buffer: pdfOf(3) })
  const card = ana.getByRole('img', { name: /^File: Business case, PDF, 3 pages/ })
  await expect(card).toBeVisible({ timeout: 20_000 })
  await expect(card.locator('image')).toHaveAttribute('href', /^blob:/)
  await expect(card).toContainText('p. 1')
  await expect(ben.getByRole('img', { name: /^File: Business case, PDF, 3 pages/ })).toBeVisible({ timeout: 20_000 })

  // Offline, the map opens with the picture – and nothing of pdf.js is asked for (§5.5).
  await offlineReady(ana)
  await expect(ana.getByTestId('sync-indicator')).toContainText('Live')
  await ana.context().setOffline(true)
  await ana.reload()
  const offlineCard = ana.getByRole('img', { name: /^File: Business case, PDF, 3 pages/ })
  await expect(offlineCard).toBeVisible()
  await expect(offlineCard.locator('image')).toHaveAttribute('href', /^blob:/)
  expect(await pdfJsLoaded(ana)).toBe(false)
  await ana.context().setOffline(false)
  await expect(ana.getByTestId('sync-indicator')).toContainText('Live', { timeout: 20_000 })

  // The viewer: pages, another page on the map, a new tab. Selected first: the side panel opening moves the canvas, and a
  // double-click on an unselected element would end beside it.
  await offlineCard.click()
  await expect(ana.getByTestId('file-section')).toBeVisible()
  await offlineCard.dblclick()
  const viewer = ana.getByTestId('file-viewer')
  await expect(viewer.getByTestId('file-viewer-page')).toHaveText('Page 1 of 3', { timeout: 20_000 })
  await viewer.getByRole('button', { name: 'Next page' }).click()
  await expect(viewer.getByTestId('file-viewer-page')).toHaveText('Page 2 of 3')
  await viewer.getByTestId('file-viewer-show-page').click()
  await expect(ana.getByRole('img', { name: /^File: Business case/ })).toContainText('p. 2', { timeout: 20_000 })
  const [tab] = await Promise.all([ana.context().waitForEvent('page'), viewer.getByTestId('file-viewer-tab').click()])
  expect(tab.url()).toMatch(/^blob:/)
  await tab.close()
  await viewer.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(ben.getByRole('img', { name: /^File: Business case/ })).toContainText('p. 2', { timeout: 20_000 })

  // Another type: its tile, no picture.
  await ana.getByRole('button', { name: 'File', exact: true }).click()
  const [docx] = await Promise.all([ana.waitForEvent('filechooser'), ana.mouse.click(box.x + 620, box.y + 220)])
  await docx.setFiles({
    name: 'Minutes.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from('PK\u0003\u0004 not really a docx'),
  })
  const tile = ana.getByRole('img', { name: /^File: Minutes, DOCX/ })
  await expect(tile).toBeVisible({ timeout: 20_000 })
  await expect(tile.locator('image')).toHaveCount(0)
  expect(seen).toEqual([])
})
