import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'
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
  type TestUser,
} from './helpers'

/**
 * No dead controls (doc 20 §5, end to end): a read-only user – a group without rights, an idea and a canvas map shared
 * with it at read – and a report-only user – a project owner through the seeded *Project owner* role (doc 15) – see
 * exactly the drawer entries that hold something for them or let them create there, and walking every page they can
 * reach finds no visible, enabled control whose action the device or the server would refuse. The edit controls are
 * listed per page ({@link EDIT}): a page's new edit control joins its list, and the spec guards it from then on. The
 * lists that hold nothing for them say so. axe-core's WCAG 2.1 A and AA rules (as a11y.spec.ts) check the drawer.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

/** Where on a page a control is looked for: the page, or a part of it. */
type Find = (page: Page) => Locator
type Scope = (page: Page) => Page | Locator
const whole: Scope = (page) => page
/** An enabled control by its accessible name: a text names it exactly, a pattern as it says. */
const role =
  (kind: 'button' | 'menuitem' | 'combobox' | 'textbox', name: string | RegExp, within: Scope = whole): Find =>
  (page) =>
    within(page).getByRole(kind, { name, exact: typeof name === 'string', disabled: false })
const button = (name: string | RegExp, within?: Scope) => role('button', name, within)
const menuItem = (name: string | RegExp) => role('menuitem', name)
const combobox = (name: string | RegExp, within?: Scope) => role('combobox', name, within)
const textbox = (name: string | RegExp, within?: Scope) => role('textbox', name, within)
const testId =
  (id: string): Find =>
  (page) =>
    page.getByTestId(id)
/** The map's side panel of a selected card. */
const sidePanel: Scope = (page) => page.locator('.map-drawer')

/**
 * The controls that change something, by page: each would be refused for a user below *edit* without rights (the
 * report-only user's *New report* is theirs, and checked as present).
 */
const EDIT = {
  /** Sharing, deleting, converting: on every page. */
  everywhere: [
    button(/^Share · /),
    button('Share…'),
    menuItem('Share…'),
    button(/^Delete/),
    menuItem(/^Delete/),
    button(/^Convert/),
    button(/^New (note|idea|lead|project|map|person)$/),
  ],
  list: [
    testId('bulk-actions'),
    (page: Page) => page.locator('table').getByRole('checkbox'),
    (page: Page) => page.locator('table input[type="checkbox"]'),
  ],
  overview: [
    button(/^Edit (description|content)$/),
    button(/^Edit Title/),
    button('Change colour'),
    combobox('Status'),
    button('Assign person'),
    button(/^Edit role of /),
    button(/^Remove /),
    button('Remove'),
    button('Add section'),
    button('Add files'),
    button('Add cover image'),
    button('Replace'),
    button('Add status line'),
    button(/^Edit Status line/),
    button(/^More (note|idea|lead|project) actions$/),
    button('Pin'),
  ],
  reports: [button('New report'), button('Continue')],
  /** Planning milestones – a project owner (report) fills them out, the status and the criteria (doc 20 §4.8). */
  milestones: [
    button('New milestone'),
    button(/^Move .* (up|down)$/),
    button(/^More actions for /),
    button(/^Change the colour of /),
    button(/^Edit the description of /),
    button(/^Edit Title of /),
    button(/^Edit Due date of /),
    button('Assign person'),
    button('Add decider'),
    button(/^Remove /),
    textbox('New criterion'),
  ],
  /** Filling them out (doc 20 §4.8): editors and project owners. */
  milestoneProgress: [combobox(/^Status of /), (page: Page) => page.getByRole('checkbox', { disabled: false })],
  links: [button('Add link…'), button(/^Remove the link to /), combobox('Relation')],
  itemMaps: [button('Add to map…')],
  maps: [
    (page: Page) => page.getByRole('link', { name: /^Templates/ }),
    menuItem('Rename…'),
    menuItem('Duplicate…'),
    menuItem(/^Mark as template|^Unmark as template/),
    menuItem('New map from this template'),
  ],
  canvas: [
    ...['Note', 'Idea', 'Lead', 'Project', 'Milestone or gate', 'Milestone timeline', 'Rectangle', 'Ellipse'].map(
      (tool) => button(tool),
    ),
    ...['Line / arrow', 'Text', 'Image', 'Person', 'Video', 'Undo', 'Redo', 'Matrix settings'].map((b) => button(b)),
    button('Add layer'),
    button(/^(Lock|Unlock) /),
    button(/^Move .* (up|down)$/),
    button(/^Add .* to the map$/),
    button('Save default view'),
  ],
  card: [
    button('Duplicate', sidePanel),
    button('Remove from the map', sidePanel),
    button(/^Bring (to front|forward)$|^Send (backward|to back)$/, sidePanel),
    button(/^Place .* on the map$/, sidePanel),
    combobox('Status', sidePanel),
    button('Assign person', sidePanel),
    button('Add cover image', sidePanel),
    button('Add status line', sidePanel),
  ],
  persons: [button('Edit'), button('Edit notes'), button('More person actions')],
  trash: [button('Restore'), button('Delete permanently')],
}

/** None of the controls is visible and enabled on the page, once it has settled. */
async function noDeadControls(page: Page, where: string, ...lists: Find[][]) {
  await expect(page.locator('.p-progressspinner')).toHaveCount(0)
  for (const find of [...EDIT.everywhere, ...lists.flat()]) {
    const found = find(page).filter({ visible: true })
    await expect(found, `${where}: ${String(found)}`).toHaveCount(0)
  }
}

/** The drawer's entries, in order. */
async function expectDrawer(page: Page, labels: string[]) {
  await expect(page.locator('nav.drawer-nav a.nav-item .label')).toHaveText(labels)
}

/** axe-core on the drawer alone. */
async function auditDrawer(page: Page, what: string) {
  await transitionsOver(page)
  const result = await new AxeBuilder({ page }).include('aside[aria-label="Navigation"]').withTags(TAGS).analyze()
  const found = result.violations.map(
    (v) =>
      `${v.id} (${v.impact}) ${v.help}: ${v.nodes
        .slice(0, 4)
        .map((n) => n.target.join(' '))
        .join(' | ')}`,
  )
  expect(found, `axe on ${what}`).toEqual([])
}

let staff: Team
let readers: Team
let owners: Team
const contexts: BrowserContext[] = []

test.beforeEach(async ({ baseURL }) => {
  staff = await createTeam(baseURL, ['Ana'], { Ideas: 'Create', Projects: 'Create', Maps: 'Create' })
  // The readers' and the project owners' groups: no rights, so nothing to create and no History (doc 15 §2.3).
  readers = await createTeam(baseURL, ['Rita'], {})
  owners = await createTeam(baseURL, ['Olga'], {})
})

test.afterEach(async () => {
  for (const context of contexts.splice(0)) await context.close()
  for (const team of [staff, readers, owners]) await team.admin.dispose()
})

async function device(
  browser: Browser,
  user: TestUser,
  home = /\/dashboard$/,
): Promise<{ page: Page; seen: string[] }> {
  const context = await browser.newContext()
  contexts.push(context)
  const page = await context.newPage()
  const seen = problems(page)
  // Everyone lands on the Dashboard (doc 21 decision #1).
  await signInAs(page, user, '/')
  await expect(page).toHaveURL(home)
  await expect(page.getByTestId('sync-indicator')).toContainText('Live', { timeout: 30_000 })
  return { page, seen }
}

/** Each control is there, visible and enabled: the lists find what they name (the owner's pages). */
async function present(page: Page, where: string, ...finds: Find[]) {
  for (const find of finds) await expect(find(page).filter({ visible: true }).first(), where).toBeVisible()
}

/**
 * Ana's work: an idea shared with the readers at read; a project shared with her team at edit, whose project owner is
 * Olga (the seeded role, granting report), with a milestone and its criterion; a canvas map with the idea's card,
 * shared with the readers at read.
 */
async function work(baseURL: string | undefined, ana: TestUser, olga: TestUser, stamp: string) {
  const olgaApi = await Api.create(baseURL)
  await olgaApi.signIn(olga.username, olga.password)
  const olgaPerson = (await olgaApi.call<{ user: { personId: string } }>('GET', '/api/v1/auth/me')).user.personId
  await olgaApi.dispose()
  const api = await Api.create(baseURL)
  await api.signIn(ana.username, ana.password)
  const role = (await pullAll(api)).assignment_roles!.find((r) => r.name === 'Project owner' && !r.deleted)!
  expect(role.grants).toBe('report')
  const [ideaId, projectId, milestoneId, mapId, layerId] = [uuidv7(), uuidv7(), uuidv7(), uuidv7(), uuidv7()]
  const idea = `Shared idea ${stamp}`
  const project = `Owned project ${stamp}`
  const map = `Read board ${stamp}`
  const results = [
    ...(await pushInserts(api, [
      { table: 'items', row: { id: ideaId, type: 'idea', title: idea, tags: [] } },
      { table: 'item_shares', row: { id: uuidv7(), itemId: ideaId, groupId: readers.group.id, access: 'read' } },
    ])),
    ...(await pushInserts(api, [
      { table: 'items', row: { id: projectId, type: 'project', title: project, tags: [] } },
      { table: 'item_shares', row: { id: uuidv7(), itemId: projectId, groupId: staff.group.id, access: 'edit' } },
      {
        table: 'assignments',
        row: {
          id: uuidv7(),
          itemId: projectId,
          personId: olgaPerson,
          role: 'Project owner',
          roleId: role.id,
          sortOrder: 'a0',
        },
      },
      {
        table: 'milestones',
        row: {
          id: milestoneId,
          itemId: projectId,
          kind: 'milestone',
          title: `Prototype built ${stamp}`,
          description: null,
          dueDate: null,
          status: 'planned',
          decision: null,
          decisionNote: null,
          onGoStatusId: null,
          onNoGoStatusId: null,
          color: null,
          sortOrder: 'a0',
        },
      },
      {
        table: 'dod_items',
        row: { id: uuidv7(), milestoneId, text: 'Test data ready', state: 'open', note: null, sortOrder: 'a0' },
      },
    ])),
    ...(await pushInserts(api, [
      { table: 'maps', row: { id: mapId, kind: 'canvas', name: map, settings: { grid: false } } },
      { table: 'map_shares', row: { id: uuidv7(), mapId, groupId: readers.group.id, access: 'read' } },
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
          itemId: ideaId,
          z: 'a0',
          x: 0,
          y: 0,
          width: 220,
          height: 92,
          style: {},
          config: { size: 'compact' },
        },
      },
    ])),
  ]
  expect([...new Set(results)]).toEqual(['accepted'])
  await api.dispose()
  return { ideaId, idea, projectId, project, mapId, map }
}

/** The item's page settled: its title, and the Overview's facts (*Shared with* stays below manage, decision #6). */
async function itemPage(page: Page, path: string, title: string) {
  await page.goto(path)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(page.locator('.p-progressspinner')).toHaveCount(0)
}

/** An item page's tab, by its link. */
async function tab(page: Page, name: string) {
  await page.getByRole('main').getByRole('link', { name, exact: true }).click()
  await expect(page.getByRole('main').getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page')
}

/** The lists that hold nothing for the user (doc 20 §5.1): reachable, and they say so. */
async function nothingShared(page: Page, paths: string[]) {
  for (const path of paths) {
    await page.goto(path)
    await expect(page.getByText('Nothing of this kind is shared with you.'), path).toBeVisible()
    await noDeadControls(page, path, EDIT.list, EDIT.maps)
  }
}

/** The pages everybody reaches: persons (and one's own person), the Trash, the gate decisions, the search. */
async function commonPages(page: Page, user: TestUser, search: string) {
  await page.goto('/persons')
  await expect(page.getByRole('heading', { level: 1, name: 'Persons' })).toBeVisible()
  await noDeadControls(page, '/persons', EDIT.persons)
  await page.getByLabel('Search persons…').fill(user.name)
  await page.getByRole('link', { name: user.name, exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: user.name })).toBeVisible()
  await noDeadControls(page, 'their person', EDIT.persons)

  // Not in their drawer, still reachable (doc 20 §5.1): the Trash is online and holds nothing of theirs.
  await page.goto('/trash')
  await expect(page.getByRole('heading', { level: 1, name: 'Trash' })).toBeVisible()
  await expect(page.getByText('The trash is empty.')).toBeVisible()
  await noDeadControls(page, '/trash', EDIT.trash)
  await page.goto('/gates')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await noDeadControls(page, '/gates', EDIT.list)

  await page.keyboard.press('Control+k')
  await page.keyboard.type(search)
  await expect(page.getByRole('option', { name: new RegExp(search) }).first()).toBeVisible()
  await noDeadControls(page, 'the search')
  await page.keyboard.press('Escape')
}

test('a read-only user sees only what holds something for them, and no control that would be refused', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const [rita] = readers.users as [TestUser]
  const data = await work(baseURL, staff.users[0]!, owners.users[0]!, stamp)
  const { page, seen } = await device(browser, rita)

  // The drawer: the Dashboard and Persons for everyone, the lists with something in them (doc 20 §5.1).
  await expectDrawer(page, ['Dashboard', 'Maps', 'Ideas', 'Reports', 'Persons'])
  await auditDrawer(page, 'the drawer of a read-only user')
  await noDeadControls(page, '/dashboard')

  // The list: no New idea, no selection, no bulk actions (doc 20 §5.2).
  await page.getByRole('complementary', { name: 'Navigation' }).getByRole('link', { name: 'Ideas' }).click()
  await expect(page.getByRole('link', { name: data.idea })).toBeVisible()
  await noDeadControls(page, '/ideas', EDIT.list)

  // The idea's tabs: read only, without Share; who has access stays in the facts.
  await itemPage(page, `/ideas/${data.ideaId}`, data.idea)
  await expect(page.getByText('Read only')).toBeVisible()
  await expect(page.getByRole('main')).toContainText(readers.group.name)
  await noDeadControls(page, 'the idea’s Overview', EDIT.overview)
  await tab(page, 'Reports')
  await expect(page.getByText('No reports yet.')).toBeVisible()
  await noDeadControls(page, 'the idea’s Reports', EDIT.reports)
  await tab(page, 'Links')
  await noDeadControls(page, 'the idea’s Links', EDIT.links)
  await tab(page, 'Maps')
  await expect(page.getByRole('link', { name: data.map })).toBeVisible()
  await noDeadControls(page, 'the idea’s Maps', EDIT.itemMaps)

  // The maps: no templates tab, a row's actions only open.
  await page.goto('/maps')
  await expect(page.getByRole('link', { name: data.map })).toBeVisible()
  await noDeadControls(page, '/maps', EDIT.maps)
  await page.getByRole('button', { name: `Actions for ${data.map}` }).click()
  await expect(page.getByRole('menuitem', { name: 'Open' })).toBeVisible()
  await noDeadControls(page, 'a read map’s actions', EDIT.maps)
  await page.keyboard.press('Escape')

  // The map: no placing tools, no Share; the layers and the library add nothing; the card's panel edits nothing.
  await page.goto(`/maps/${data.mapId}`)
  await expect(page.getByRole('heading', { level: 1, name: data.map })).toBeVisible()
  await expect(page.locator('g.item-card')).toBeVisible()
  await noDeadControls(page, 'the map', EDIT.canvas)
  await page.getByRole('button', { name: 'Layers', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Layers' })).toBeVisible()
  await noDeadControls(page, 'the map’s layers', EDIT.canvas)
  await page.getByRole('button', { name: 'Library', exact: true }).click()
  await expect(page.getByTestId('library')).toBeVisible()
  await noDeadControls(page, 'the map’s library', EDIT.canvas)
  await page.locator('g.item-card').click()
  await expect(page.getByTestId('item-quick-edit')).toBeVisible()
  await noDeadControls(page, 'the card’s side panel', EDIT.canvas, EDIT.card)

  // The reports of what they read: none yet, nothing to write.
  await page.goto('/reports')
  await expect(page.getByText('No reports yet.')).toBeVisible()
  await noDeadControls(page, '/reports', EDIT.list)

  await nothingShared(page, ['/projects', '/leads', '/notes'])
  await commonPages(page, rita, data.idea)
  expect(seen).toEqual([])
})

test('a report-only project owner sees the Dashboard, Projects, Reports and Persons, and no control that would be refused', async ({
  browser,
  baseURL,
}) => {
  const stamp = Date.now().toString(36)
  const [olga] = owners.users as [TestUser]
  const data = await work(baseURL, staff.users[0]!, olga, stamp)
  const { page, seen } = await device(browser, olga)

  // doc 20 §5.1: exactly this for the project owner of doc 15.
  await expectDrawer(page, ['Dashboard', 'Projects', 'Reports', 'Persons'])
  await auditDrawer(page, 'the drawer of a project owner')
  await expect(page.getByTestId('my-items').getByRole('link', { name: data.project })).toBeVisible()
  await noDeadControls(page, '/dashboard')

  await page.getByRole('complementary', { name: 'Navigation' }).getByRole('link', { name: 'Projects' }).click()
  await expect(page.getByRole('link', { name: data.project })).toBeVisible()
  await noDeadControls(page, '/projects', EDIT.list)

  // The project: read and report – reports are hers to write, nothing else is.
  await itemPage(page, `/projects/${data.projectId}`, data.project)
  await expect(page.getByTestId('report-access')).toHaveText('Read and report')
  await expect(page.getByRole('main')).toContainText(staff.group.name)
  await noDeadControls(page, 'the project’s Overview', EDIT.overview)
  await tab(page, 'Reports')
  await expect(page.getByRole('button', { name: 'New report' })).toBeVisible()
  await tab(page, 'Milestones')
  await expect(page.getByText(`Prototype built ${stamp}`)).toBeVisible()
  await expect(page.getByText('Test data ready')).toBeVisible()
  await noDeadControls(page, 'the project’s Milestones', EDIT.milestones)
  // …but she fills them out (doc 20 §4.8): the milestone's status, the criterion with its note.
  await present(page, 'the project’s Milestones', ...EDIT.milestoneProgress, button('Note for Test data ready'))
  await tab(page, 'Links')
  await noDeadControls(page, 'the project’s Links', EDIT.links)
  await tab(page, 'Maps')
  await expect(page.getByText('Matrix maps show it once it is assessed.')).toBeVisible()
  await noDeadControls(page, 'the project’s Maps', EDIT.itemMaps)

  await page.getByRole('complementary', { name: 'Navigation' }).getByRole('link', { name: 'Reports' }).click()
  await expect(page.getByText('No reports yet.')).toBeVisible()
  await noDeadControls(page, '/reports', EDIT.list)

  await nothingShared(page, ['/maps', '/ideas', '/leads', '/notes'])
  await commonPages(page, olga, data.project)
  expect(seen).toEqual([])
})

test('the lists find their controls where they work: the owner’s pages have them', async ({ browser, baseURL }) => {
  // Without this, a list that no longer matches its page (a renamed label) would pass the tests above unnoticed.
  const stamp = Date.now().toString(36)
  const [ana] = staff.users as [TestUser]
  const data = await work(baseURL, ana, owners.users[0]!, stamp)
  const { page, seen } = await device(browser, ana)
  await expectDrawer(page, ['Dashboard', 'Maps', 'Projects', 'Ideas', 'Reports', 'Trash', 'Persons'])

  await page.goto('/ideas')
  await expect(page.getByRole('link', { name: data.idea })).toBeVisible()
  await present(page, '/ideas', button('New idea'), (p) => p.locator('table').getByRole('checkbox').first())
  await itemPage(page, `/ideas/${data.ideaId}`, data.idea)
  await present(
    page,
    'the idea’s Overview',
    button(/^Share · /),
    button('Edit description'),
    button('Change colour'),
    combobox('Status'),
    button('Assign person'),
    button('Add files'),
    button('Add cover image'),
    button('More idea actions'),
  )
  await tab(page, 'Reports')
  await present(page, 'the idea’s Reports', button('New report'))
  await tab(page, 'Links')
  await present(page, 'the idea’s Links', button('Add link…'))
  await tab(page, 'Maps')
  await present(page, 'the idea’s Maps', button('Add to map…'))

  await itemPage(page, `/projects/${data.projectId}/milestones`, data.project)
  await expect(page.getByText('Test data ready')).toBeVisible()
  await present(
    page,
    'the project’s Milestones',
    button('New milestone'),
    combobox(/^Status of /),
    button(/^More actions for /),
    (p) => p.getByRole('checkbox', { disabled: false }),
  )

  await page.goto('/maps')
  await expect(page.getByRole('link', { name: data.map })).toBeVisible()
  await present(page, '/maps', button('New map'), (p) => p.getByRole('link', { name: /^Templates/ }))
  await page.getByRole('button', { name: `Actions for ${data.map}` }).click()
  await present(page, 'a map’s actions', menuItem('Share…'), menuItem('Rename…'), menuItem('Duplicate…'))
  await page.keyboard.press('Escape')
  await page.goto(`/maps/${data.mapId}`)
  await expect(page.locator('g.item-card')).toBeVisible()
  await present(page, 'the map', button(/^Share · /), button('Rectangle'), button('Text'))
  await page.locator('g.item-card').click()
  await expect(page.getByTestId('item-quick-edit')).toBeVisible()
  await present(page, 'the card’s side panel', button('Duplicate', sidePanel), button('Remove from the map', sidePanel))
  expect(seen).toEqual([])
})
