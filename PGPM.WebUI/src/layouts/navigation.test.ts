import { beforeAll, describe, expect, it } from 'vitest'
import { holds, meets, setCatalogue, type Area, type Level, type Right } from '@/api/rights'
import { itemTypeList, itemTypes } from '@/domain/itemTypes'
import type { ItemType } from '@/local/rows'
import { routes } from '@/router'
import { catalogue } from '@/test/catalogue'
import { navigation, nothingShared, visibleNavigation, type NavPresence } from './navigation'

describe('the menu (docs/01 §3)', () => {
  beforeAll(() => setCatalogue(catalogue))

  const names = (groups: ReturnType<typeof visibleNavigation>) => groups.flatMap((g) => g.items.map((i) => i.name))
  /** A user without the admin flag holding exactly these levels. */
  const holding = (rights: Partial<Record<Area, Level>>) => (r: Right) =>
    meets(r, false, (a, l) => holds(false, rights, a, l))

  it('has Work, Directory and a folded Administration, in this order, and every icon once', () => {
    expect(navigation.map((g) => [g.label, !!g.folded])).toEqual([
      ['Work', false],
      ['Directory', false],
      ['Administration', true],
    ])
    expect(navigation[0]!.items.map((i) => i.label)).toEqual([
      'Dashboard',
      'Initiatives',
      'Maps',
      'Apps',
      'Projects',
      'Leads',
      'Ideas',
      'Notes',
      'Tasks',
      'Meeting notes',
      'Reports',
      'Trash',
    ])
    expect(navigation[1]!.items.map((i) => i.label)).toEqual(['Persons'])
    expect(navigation[2]!.items.map((i) => i.label)).toEqual([
      'Users',
      'Groups & Rights',
      'MCP',
      'AI',
      'Settings',
      'Statuses',
      'Sections & Fields',
      'Project Templates',
      'Initiative forms',
      'Configuration packages',
      'Microsoft integration',
      'Audit log',
      'System',
    ])
    const icons = navigation.flatMap((g) => g.items.map((i) => i.icon))
    expect(new Set(icons).size).toBe(icons.length)
    expect(icons.every((i) => /^pi pi-[a-z-]+$/.test(i))).toBe(true)
  })

  /** What the device holds: items of these types, a map, manage somewhere. */
  const holdingData = (types: ItemType[] = [], extra: Partial<Omit<NavPresence, 'items'>> = {}): NavPresence => ({
    items: new Set(types),
    maps: false,
    apps: false,
    manages: false,
    ...extra,
  })
  const work = ['maps', 'projects', 'leads', 'ideas', 'notes', 'reports', 'trash']

  const member = holding({ Notes: 'Create', Ideas: 'Create', Leads: 'Create', Projects: 'Create', Maps: 'Create' })

  it('shows a member who creates everything every work entry – Reports once an item with reports is there', () => {
    const groups = visibleNavigation(member, holdingData(['idea']))
    expect(groups.map((g) => g.label)).toEqual(['Work'])
    expect(names(groups)).toEqual(['dashboard', ...work])
    // With an initiative on the device the member also sees Initiatives, which they may not submit.
    expect(names(visibleNavigation(member, holdingData([...itemTypeList], { maps: true, manages: true })))).toEqual([
      'dashboard',
      'initiatives',
      ...work.slice(0, 5),
      // doc 32 §7.1, §9: tasks and meeting notes on the device, without the right to create one – before Reports.
      'tasks',
      'meetings',
      ...work.slice(5),
    ])
    // Nothing on the device yet: Reports is the only entry shown by data alone.
    expect(names(visibleNavigation(member, holdingData()))).toEqual([
      'dashboard',
      ...work.filter((n) => n !== 'reports'),
    ])
  })

  it('shows a user without rights and without data only the Dashboard – and so during the first sync', () => {
    // doc 20 §5.1: the rights decide alone until rows arrive; doc 22: Persons only with Persons: View.
    expect(names(visibleNavigation(holding({}), holdingData()))).toEqual(['dashboard'])
    expect(names(visibleNavigation(holding({})))).toEqual(['dashboard'])
  })

  it('shows the report-only project owner the Dashboard, Projects and Reports (doc 20 §5.1)', () => {
    expect(names(visibleNavigation(holding({}), holdingData(['project'])))).toEqual([
      'dashboard',
      'projects',
      'reports',
    ])
  })

  it('shows the Directory with Persons: View, which Persons: Edit includes, whatever the data (doc 22)', () => {
    const data = holdingData([...itemTypeList], { maps: true, manages: true })
    expect(visibleNavigation(holding({}), data).map((g) => g.label)).not.toContain('Directory')
    for (const level of ['View', 'Edit'] as const) {
      const groups = visibleNavigation(holding({ Persons: level }), holdingData())
      expect(
        groups.map((g) => g.label),
        level,
      ).toEqual(['Work', 'Directory'])
      expect(names(groups), level).toEqual(['dashboard', 'persons'])
    }
    const route = routes.find((r) => r.name === 'person')
    expect(route?.path).toBe('/persons/:id')
    expect(route?.meta?.right, 'a person’s page is the directory’s too').toEqual(['Persons', 'View'])
  })

  it('shows an item list with the type’s Create right or one of its items, the matrix of rights × data', () => {
    for (const type of itemTypeList) {
      const list = itemTypes[type].list
      const [area, level] = itemTypes[type].create
      const others = itemTypeList.filter((t) => t !== type)
      // Neither: hidden, whatever else is there.
      expect(names(visibleNavigation(holding({}), holdingData(others, { maps: true, manages: true })))).not.toContain(
        list,
      )
      // The right alone, the data alone, both.
      expect(names(visibleNavigation(holding({ [area]: level }), holdingData()))).toContain(list)
      expect(names(visibleNavigation(holding({}), holdingData([type])))).toContain(list)
      expect(names(visibleNavigation(holding({ [area]: level }), holdingData([type])))).toContain(list)
      // Another type's right doesn't show it.
      const other = itemTypes[others[0]!].create
      expect(names(visibleNavigation(holding({ [other[0]]: other[1] }), holdingData()))).not.toContain(list)
    }
  })

  it('shows Maps with Maps: Create or a map that is not a template', () => {
    expect(names(visibleNavigation(holding({}), holdingData(['project'])))).not.toContain('maps')
    expect(names(visibleNavigation(holding({}), holdingData([], { maps: true })))).toContain('maps')
    expect(names(visibleNavigation(holding({ Maps: 'Create' }), holdingData()))).toContain('maps')
    // An item type's right is no map right.
    expect(names(visibleNavigation(holding({ Ideas: 'Create' }), holdingData()))).not.toContain('maps')
  })

  it('shows Reports with a readable idea, lead or project – not with notes, maps or rights alone', () => {
    for (const type of ['idea', 'lead', 'project'] as const)
      expect(names(visibleNavigation(holding({}), holdingData([type])))).toContain('reports')
    expect(names(visibleNavigation(holding({}), holdingData(['note'], { maps: true, manages: true })))).not.toContain(
      'reports',
    )
    // Reports are written on items, never created there: rights alone don't show the list.
    expect(names(visibleNavigation(member, holdingData()))).not.toContain('reports')
    expect(names(visibleNavigation(member, holdingData(['lead'])))).toContain('reports')
  })

  it('shows the Trash with any Create right, or manage on an item or map', () => {
    expect(names(visibleNavigation(holding({}), holdingData(['project'], { maps: true })))).not.toContain('trash')
    expect(names(visibleNavigation(holding({}), holdingData([], { manages: true })))).toContain('trash')
    for (const area of ['Notes', 'Ideas', 'Leads', 'Projects', 'Maps', 'Apps'] as const)
      expect(names(visibleNavigation(holding({ [area]: 'Create' }), holdingData())), area).toContain('trash')
  })

  it('keeps the Dashboard for everyone, and the Administration by rights alone', () => {
    const none = names(visibleNavigation(holding({}), holdingData()))
    expect(none).toEqual(['dashboard'])
    const data = holdingData([...itemTypeList], { maps: true, manages: true })
    expect(names(visibleNavigation(holding({}), data))).not.toContain('statuses')
    expect(names(visibleNavigation(holding({ Configuration: 'Manage' }), holdingData()))).toContain('statuses')
  })

  it('says which lists hold nothing for the user: exactly those the drawer hides', () => {
    const allows = holding({ Ideas: 'Create' })
    const presence = holdingData(['project'])
    const shown = names(visibleNavigation(allows, presence))
    for (const name of [...work, 'dashboard', 'persons'])
      expect(nothingShared(name, allows, presence), name).toBe(!shown.includes(name))
    expect(nothingShared('ideas', allows, presence)).toBe(false)
    expect(nothingShared('notes', allows, presence)).toBe(true)
    expect(nothingShared('no-such-page', allows, presence)).toBe(false)
  })

  it('shows Initiatives right after the Dashboard to those who may submit them or see one (doc 20 §5.1, §6.2), and opens its list to all', () => {
    const entry = navigation[0]!.items.find((i) => i.name === 'initiatives')
    expect(entry).toEqual({
      label: 'Initiatives',
      icon: 'pi pi-send',
      to: '/initiatives',
      name: 'initiatives',
      itemType: 'initiative',
    })
    expect(itemTypes.initiative.create).toEqual(['Initiatives', 'Create'])
    expect(names(visibleNavigation(holding({}), holdingData(['initiative'])))).toContain('initiatives')
    // A submitter who may create nothing else and holds nothing else: no Maps, no Trash (doc 20 §5.1).
    expect(names(visibleNavigation(holding({ Initiatives: 'Create' })))).toEqual(['dashboard', 'initiatives'])
    expect(names(visibleNavigation(holding({ Initiatives: 'Triage' })))).toContain('initiatives')
    expect(names(visibleNavigation(holding({ Ideas: 'Create' })))).not.toContain('initiatives')
    // The list is every reader's, as the other item lists (doc 20 §5.1: the routes stay reachable).
    const route = routes.find((r) => r.name === 'initiatives')
    expect(route?.path).toBe('/initiatives')
    expect(route?.meta?.right).toBeUndefined()
    expect(route?.props).toEqual({ type: 'initiative' })
  })

  it('opens the configuration pages with Configuration: Manage, and users and groups to admins only', () => {
    const configurator = names(visibleNavigation(holding({ Configuration: 'Manage' })))
    expect(configurator).toEqual(
      expect.arrayContaining(['settings', 'statuses', 'sections', 'templates', 'initiative-forms', 'packages']),
    )
    expect(configurator).not.toContain('users')
    expect(configurator).not.toContain('microsoft')
    expect(names(visibleNavigation((r) => meets(r, true, () => true)))).toContain('users')
  })

  it('shows the MCP admin page from Mcp: View, not with Use alone', () => {
    expect(names(visibleNavigation(holding({ Mcp: 'Use' })))).not.toContain('admin-mcp')
    expect(names(visibleNavigation(holding({ Mcp: 'View' })))).toContain('admin-mcp')
    expect(names(visibleNavigation(holding({ Mcp: 'Manage' })))).toContain('admin-mcp')
  })

  it('has a route for every entry, with its name, path and right – a page, or the placeholder of its phase', () => {
    const built = [
      'dashboard',
      'initiatives',
      'users',
      'groups',
      'audit-log',
      'projects',
      'leads',
      'ideas',
      'notes',
      'tasks',
      'meetings',
      'reports',
      'trash',
      'persons',
      'statuses',
      'sections',
      'templates',
      'initiative-forms',
      'packages',
      'admin-mcp',
      'settings',
      'microsoft',
      'maps',
      'system',
      'apps',
      'admin-ai',
    ]
    for (const item of navigation.flatMap((g) => g.items)) {
      const route = routes.find((r) => r.name === item.name)
      expect(route?.path, item.name).toBe(item.to)
      // An item list is every reader's, whatever its entry needs.
      expect(route?.meta?.right, item.name).toEqual(item.name === 'initiatives' ? undefined : item.right)
      if (built.includes(item.name)) expect(route?.meta?.phase, item.name).toBeUndefined()
      else expect(route?.meta?.phase, item.name).toBeGreaterThan(1)
    }
  })
})
