import type { Right } from '@/api/rights'
import { itemTabs, itemTypeList, itemTypes } from '@/domain/itemTypes'
import type { ItemType } from '@/local/rows'
import { createRights } from '@/router/guard'

/**
 * What the device holds for the user, as far as the entries shown by it ask (doc 20 §5.1): from the local data, live and
 * offline (useNavPresence, local/lookups.ts). Empty during the very first sync until the rows arrive: the rights decide
 * alone then.
 */
export interface NavPresence {
  /** The item types with at least one item on the device (not deleted) – every item there is one the user may read. */
  items: ReadonlySet<ItemType>
  /** At least one map the user may read that is not a template. */
  maps: boolean
  /** *manage* on at least one item or map. */
  manages: boolean
  /** At least one app the user may use (docs/25 §7.2). */
  apps: boolean
}

/** Nothing on the device (yet). */
export const noPresence: NavPresence = { items: new Set(), maps: false, manages: false, apps: false }

export interface NavItem {
  label: string
  icon: string
  to: string
  /** The route's name (router/index.ts has one per entry). */
  name: string
  /** What its page needs (docs/03 §6.2); without, every signed-in user's. */
  right?: Right
  /**
   * An item type's list (doc 20 §5.1): shown with the type's *Create* right (domain/itemTypes.ts), or when at least one
   * item of the type is on the device – a new type only declares its entry with it.
   */
  itemType?: ItemType
  /** Shown only when it holds something for the user or they may create there (doc 20 §5.1); without, always. */
  shows?: (presence: NavPresence, allows: (right: Right) => boolean) => boolean
}

export interface NavGroup {
  label: string
  /** Starts folded (Administration). Each browser remembers what was folded or opened. */
  folded?: boolean
  items: NavItem[]
}

/**
 * Configuration: Manage – the settings, statuses, sections and fields, templates, initiative forms, configuration packages
 * (docs/03 §6.2).
 */
const configuration: Right = ['Configuration', 'Manage']

/** The item types with status reports (their pages' *Reports* tab, doc 16 §2.1): the *Reports* list's. */
const reportedTypes = itemTypeList.filter((t) => itemTabs(t).includes('reports'))

/**
 * The drawer (docs/01 §3): the work first – the *Dashboard* at its top, everyone's (doc 15 §2.4, doc 21 §2), then *Initiatives* for those
 * who may submit them or see one (doc 20 §6.2) –, then the people directory, then the administration, folded. Entries
 * the user lacks the right for go, and a group without entries with them; a work entry shows when the user may create
 * there or when it holds something for them (doc 20 §5.1) – the routes stay reachable. Every icon is used once.
 */
export const navigation: NavGroup[] = [
  {
    label: 'Work',
    items: [
      { label: 'Dashboard', icon: 'pi pi-home', to: '/dashboard', name: 'dashboard' },
      {
        label: 'Initiatives',
        icon: 'pi pi-send',
        to: '/initiatives',
        name: 'initiatives',
        itemType: 'initiative',
      },
      {
        label: 'Maps',
        icon: 'pi pi-map',
        to: '/maps',
        name: 'maps',
        shows: (presence, allows) => presence.maps || allows(['Maps', 'Create']),
      },
      // docs/25 §7.2: one's apps and those shared with one.
      {
        label: 'Apps',
        icon: 'pi pi-objects-column',
        to: '/apps',
        name: 'apps',
        shows: (presence, allows) => presence.apps || allows(['Apps', 'Create']),
      },
      { label: 'Projects', icon: 'pi pi-briefcase', to: '/projects', name: 'projects', itemType: 'project' },
      { label: 'Leads', icon: 'pi pi-flag', to: '/leads', name: 'leads', itemType: 'lead' },
      { label: 'Ideas', icon: 'pi pi-lightbulb', to: '/ideas', name: 'ideas', itemType: 'idea' },
      { label: 'Notes', icon: 'pi pi-file-edit', to: '/notes', name: 'notes', itemType: 'note' },
      // doc 32 §7.1: tasks of every item one reads, and one's own.
      { label: 'Tasks', icon: 'pi pi-check-square', to: '/tasks', name: 'tasks', itemType: 'task' },
      // doc 32 §9: meeting notes of every item one reads, and one's own.
      { label: 'Meeting notes', icon: 'pi pi-comments', to: '/meetings', name: 'meetings', itemType: 'meeting' },
      // doc 16 §2.6: the status reports on every item one reads – shown with one such item on the device.
      {
        label: 'Reports',
        icon: 'pi pi-megaphone',
        to: '/reports',
        name: 'reports',
        shows: (presence) => reportedTypes.some((t) => presence.items.has(t)),
      },
      // What the user deleted, or could: with a *Create* right, or *manage* on an item or map.
      {
        label: 'Trash',
        icon: 'pi pi-trash',
        to: '/trash',
        name: 'trash',
        shows: (presence, allows) => presence.manages || createRights.some((r) => allows(r)),
      },
    ],
  },
  {
    label: 'Directory',
    // Browsing the directory needs Persons: View (doc 22); everybody still searches it when picking a person.
    items: [
      { label: 'Persons', icon: 'pi pi-address-book', to: '/persons', name: 'persons', right: ['Persons', 'View'] },
    ],
  },
  {
    label: 'Administration',
    folded: true,
    items: [
      // Users, groups and rights: admin only (docs/03 §6.2).
      { label: 'Users', icon: 'pi pi-users', to: '/admin/users', name: 'users', right: 'admin' },
      { label: 'Groups & Rights', icon: 'pi pi-sitemap', to: '/admin/groups', name: 'groups', right: 'admin' },
      { label: 'MCP', icon: 'pi pi-microchip-ai', to: '/admin/mcp', name: 'admin-mcp', right: ['Mcp', 'View'] },
      // docs/25 §4.7: PNMTD's Admin → AI – requests, runs, settings, models.
      { label: 'AI', icon: 'pi pi-sparkles', to: '/admin/ai', name: 'admin-ai', right: ['Ai', 'View'] },
      // doc 21 §2.7: the Dashboard's boxes, the logo.
      { label: 'Settings', icon: 'pi pi-cog', to: '/admin/settings', name: 'settings', right: configuration },
      { label: 'Statuses', icon: 'pi pi-tag', to: '/admin/statuses', name: 'statuses', right: configuration },
      {
        label: 'Sections & Fields',
        icon: 'pi pi-list-check',
        to: '/admin/sections',
        name: 'sections',
        right: configuration,
      },
      {
        label: 'Project Templates',
        icon: 'pi pi-clone',
        to: '/admin/templates',
        name: 'templates',
        right: configuration,
      },
      // doc 20 §6.4: what a submitter fills in.
      {
        label: 'Initiative forms',
        icon: 'pi pi-clipboard',
        to: '/admin/initiative-forms',
        name: 'initiative-forms',
        right: configuration,
      },
      {
        label: 'Configuration packages',
        icon: 'pi pi-box',
        to: '/admin/packages',
        name: 'packages',
        right: configuration,
      },
      {
        label: 'Microsoft integration',
        icon: 'pi pi-microsoft',
        to: '/admin/microsoft',
        name: 'microsoft',
        right: ['Directory', 'Manage'],
      },
      {
        label: 'Audit log',
        icon: 'pi pi-history',
        to: '/admin/audit-log',
        name: 'audit-log',
        right: ['AuditLog', 'View'],
      },
      { label: 'System', icon: 'pi pi-server', to: '/admin/system', name: 'system', right: ['System', 'View'] },
    ],
  },
]

/**
 * Whether an entry shows (doc 20 §5.1): its right, then – for an item type's list – the type's *Create* right or one of
 * its items, or its own condition.
 */
export function entryShown(item: NavItem, allows: (right: Right) => boolean, presence: NavPresence): boolean {
  if (item.right && !allows(item.right)) return false
  if (item.itemType) return presence.items.has(item.itemType) || allows(itemTypes[item.itemType].create)
  return !item.shows || item.shows(presence, allows)
}

/**
 * Whether a list holds nothing for the user and offers nothing to create – its entry is hidden (doc 20 §5.1): the list
 * then says *Nothing of this kind is shared with you.* An unknown name: false.
 */
export function nothingShared(name: string, allows: (right: Right) => boolean, presence: NavPresence): boolean {
  const item = navigation.flatMap((g) => g.items).find((i) => i.name === name)
  return !!item && !entryShown(item, allows, presence)
}

/**
 * The drawer for a user: the entries they have the right for and that hold something for them or let them create
 * there (`presence`: what the device holds; left out, nothing yet), and only the groups that keep one.
 */
export function visibleNavigation(allows: (right: Right) => boolean, presence: NavPresence = noPresence): NavGroup[] {
  return navigation
    .map((g) => ({ ...g, items: g.items.filter((i) => entryShown(i, allows, presence)) }))
    .filter((g) => g.items.length > 0)
}
