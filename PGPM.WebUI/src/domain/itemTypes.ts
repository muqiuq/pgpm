import type { Area, Level } from '@/api/rights'
import { allowsAccess, hasReports, hasSections, type Access, type ItemType } from '@/local/rows'

/**
 * What the views need to know of each item type (docs/01 §7–§10, doc 20 §6.2): names, routes, icons, the right that
 * creates one and whether it has a status, sections and reports. The routes are named `<plural>` (list), `<type>` (page
 * with tabs) and `<type>-edit` (the description's editing page): `notes`, `note`, `note-edit`, …
 */
export interface ItemTypeInfo {
  type: ItemType
  /** "note" */
  label: string
  /** "Note" */
  title: string
  /** "Notes" */
  plural: string
  /** The list's route name and path segment: `notes` → `/notes`. */
  list: string
  /** The page's route name. */
  page: string
  /** The editing page's route name. */
  edit: string
  icon: string
  /** The right that creates one (docs/03 §6.2). */
  create: readonly [Area, Level]
  /**
   * Created with the list's *New …* dialog (ItemCreateDialog). Initiatives are submitted with a form instead (doc 20
   * §6.3): their list has *Submit an initiative*.
   */
  createDialog: boolean
  /** Ideas, leads, projects and initiatives have statuses (docs/01 §5). */
  hasStatus: boolean
  /** What changes the status beyond *edit* on the item: an initiative's takes *Initiatives: Manage* (doc 20 §6.5). */
  statusRight?: readonly [Area, Level]
  /** Ideas, projects and initiatives have sections and field values (data model §7.2). */
  hasSections: boolean
  /** Ideas, leads and projects have status reports (doc 16; not initiatives, doc 20 decision #11). */
  hasReports: boolean
  /** What the description is called: *Content* for notes. */
  descriptionLabel: string
  /**
   * What it is converted into (docs/01 §8, §9; doc 20 §6.7): ideas and leads into projects, initiatives into ideas,
   * projects and notes – the server's origin rules. Empty: never converted.
   */
  convertsTo: readonly ConversionTarget[]
}

/** What a conversion makes: a project of an idea or a lead; an idea, a project or a note of an initiative. */
export type ConversionTarget = Extract<ItemType, 'idea' | 'project' | 'note'>

function info(
  type: ItemType,
  title: string,
  plural: string,
  icon: string,
  area: Area,
  extra: Partial<ItemTypeInfo> = {},
): ItemTypeInfo {
  const list = plural.toLowerCase()
  return {
    type,
    label: title.toLowerCase(),
    title,
    plural,
    list,
    page: type,
    edit: `${type}-edit`,
    icon,
    create: [area, 'Create'],
    createDialog: true,
    hasStatus: type !== 'note',
    hasSections: hasSections(type),
    hasReports: hasReports(type),
    descriptionLabel: 'Description',
    convertsTo: [],
    ...extra,
  }
}

export const itemTypes: Record<ItemType, ItemTypeInfo> = {
  note: info('note', 'Note', 'Notes', 'pi pi-file-edit', 'Notes', { descriptionLabel: 'Content' }),
  idea: info('idea', 'Idea', 'Ideas', 'pi pi-lightbulb', 'Ideas', { convertsTo: ['project'] }),
  lead: info('lead', 'Lead', 'Leads', 'pi pi-flag', 'Leads', { convertsTo: ['project'] }),
  project: info('project', 'Project', 'Projects', 'pi pi-briefcase', 'Projects'),
  // doc 20 §6.2: submitted with a form (§6.3), triaged with Initiatives: Manage (§6.5) – its status and its conversion
  // into an idea, a project or a note (§6.7).
  initiative: info('initiative', 'Initiative', 'Initiatives', 'pi pi-send', 'Initiatives', {
    createDialog: false,
    statusRight: ['Initiatives', 'Manage'],
    convertsTo: ['idea', 'project', 'note'],
  }),
}

export const itemTypeList: readonly ItemType[] = ['note', 'idea', 'lead', 'project', 'initiative']

export type ItemTab = 'overview' | 'reports' | 'milestones' | 'links' | 'maps' | 'history'

/**
 * Which tab an item page has, in their order: for some types only, only with *History: View*, only from an access level
 * up. *Reports* (doc 16 §2.1) on ideas, leads and projects, for every reader: those who may report write them there –
 * not on notes and initiatives (doc 20 decision #11).
 */
const tabRules: readonly { tab: ItemTab; types?: readonly ItemType[]; history?: true; access?: Access }[] = [
  { tab: 'overview' },
  { tab: 'reports', types: ['idea', 'lead', 'project'] },
  { tab: 'milestones', types: ['project'] },
  { tab: 'links' },
  { tab: 'maps' },
  { tab: 'history', history: true },
]

/**
 * An item page's tabs (docs/01 §4.4), linkable as `/<list>/:id/<tab>`: milestones for projects only; the History only
 * with *History: View* (docs/11 §2.5) – `history: false` leaves it out; a tab with a level only for the user's `access`
 * from it up (doc 15 §2.3: a report-only user has the reader's tabs). Left out, the access is every tab's (the routes).
 */
export function itemTabs(
  type: ItemType,
  { history = true, access = 'manage' }: { history?: boolean; access?: Access | null } = {},
): ItemTab[] {
  return tabRules
    .filter((r) => (!r.types || r.types.includes(type)) && (!r.history || history))
    .filter((r) => !r.access || allowsAccess(access, r.access))
    .map((r) => r.tab)
}

/** The type a route path segment names (`ideas` → idea); undefined for any other. */
export function typeOfList(segment: string): ItemType | undefined {
  return itemTypeList.find((t) => itemTypes[t].list === segment)
}

/** A report on an item (doc 16 §2.1: `…/reports/<id>`, the tab with the report open) as a router location. */
export function reportRoute(item: { type: ItemType; id: string }, reportId: string) {
  return { name: `${itemTypes[item.type].page}-report`, params: { id: item.id, rid: reportId } }
}

/** An item's page as a router location. */
export function itemRoute(item: { type: ItemType; id: string }, tab?: string) {
  return { name: itemTypes[item.type].page, params: tab ? { id: item.id, tab } : { id: item.id } }
}

/** An item's page as a path (`/ideas/<id>`): for Markdown links (docs/03 §18.3). */
export function itemPath(item: { type: ItemType; id: string }): string {
  return `/${itemTypes[item.type].list}/${item.id}`
}

/** The 12 preset colours of the item palette (docs/01 §4.1), on the note colours of PNMTD's design. */
export const presetColors: readonly { name: string; value: string }[] = [
  { name: 'Slate', value: '#64748b' },
  { name: 'Red', value: '#dc2626' },
  { name: 'Orange', value: '#ea580c' },
  { name: 'Amber', value: '#d97706' },
  { name: 'Yellow', value: '#eab308' },
  { name: 'Lime', value: '#65a30d' },
  { name: 'Green', value: '#16a34a' },
  { name: 'Teal', value: '#0d9488' },
  { name: 'Sky', value: '#0284c7' },
  { name: 'Indigo', value: '#4f46e5' },
  { name: 'Purple', value: '#9333ea' },
  { name: 'Pink', value: '#db2777' },
]
