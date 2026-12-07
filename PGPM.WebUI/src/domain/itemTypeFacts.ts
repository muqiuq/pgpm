/**
 * The one list of item types on the client (doc 32 §3.2): what each type is and has. It imports nothing, so the row
 * types (`local/rows.ts`), the views' registry (`domain/itemTypes.ts`) and the maps (`maps/cards.ts`) all read it
 * without a cycle. The server's twin is `PGPM/Items/ItemTypeCatalog.cs`; `itemTypeFacts.test.ts` compares the two
 * through the OpenAPI document's enum.
 */
export interface ItemTypeFacts {
  /** The display key's prefix: `P` → `P-42`. */
  prefix: string
  /** "Note" */
  title: string
  /** "Notes" */
  plural: string
  /** PrimeIcons class. */
  icon: string
  /** The note colour of its cards (`--pgpm-note-<color>`). */
  color: 'yellow' | 'green' | 'blue' | 'pink' | 'purple' | 'grey'
  /** Carries a configured status (docs/01 §5). */
  statuses: boolean
  /** Has sections and field values (data model §7.2). */
  sections: boolean
  /** Takes status reports (doc 16; not notes and initiatives, doc 20 decision #11). */
  reports: boolean
  /** Has milestones and gates. */
  milestones: boolean
  /** Has a status line (doc 10). */
  statusLine: boolean
  /** May have a traffic light (doc 32 §5; switched per type in the settings). */
  health: boolean
}

export const itemTypeFacts = {
  note: {
    prefix: 'N',
    title: 'Note',
    plural: 'Notes',
    icon: 'pi pi-file-edit',
    color: 'yellow',
    statuses: false,
    sections: false,
    reports: false,
    milestones: false,
    statusLine: false,
    health: false,
  },
  idea: {
    prefix: 'I',
    title: 'Idea',
    plural: 'Ideas',
    icon: 'pi pi-lightbulb',
    color: 'purple',
    statuses: true,
    sections: true,
    reports: true,
    milestones: false,
    statusLine: false,
    health: true,
  },
  lead: {
    prefix: 'L',
    title: 'Lead',
    plural: 'Leads',
    icon: 'pi pi-flag',
    color: 'green',
    statuses: true,
    sections: false,
    reports: true,
    milestones: false,
    statusLine: false,
    health: true,
  },
  project: {
    prefix: 'P',
    title: 'Project',
    plural: 'Projects',
    icon: 'pi pi-briefcase',
    color: 'blue',
    statuses: true,
    sections: true,
    reports: true,
    milestones: true,
    statusLine: true,
    health: true,
  },
  initiative: {
    prefix: 'IN',
    title: 'Initiative',
    plural: 'Initiatives',
    icon: 'pi pi-send',
    color: 'pink',
    statuses: true,
    sections: true,
    reports: false,
    milestones: false,
    statusLine: false,
    health: true,
  },
  // doc 32 §7: below an item (tasks switched on) or a task; a board's own columns instead of statuses.
  task: {
    prefix: 'T',
    title: 'Task',
    plural: 'Tasks',
    icon: 'pi pi-check-square',
    color: 'grey',
    statuses: false,
    sections: false,
    reports: false,
    milestones: false,
    statusLine: false,
    health: false,
  },
  // doc 32 §9: below an item (not a task or another meeting note) or on its own; its note is the description.
  meeting: {
    prefix: 'M',
    title: 'Meeting note',
    plural: 'Meeting notes',
    icon: 'pi pi-comments',
    color: 'green',
    statuses: false,
    sections: false,
    reports: false,
    milestones: false,
    statusLine: false,
    health: false,
  },
} as const satisfies Record<string, ItemTypeFacts>

/** The types an item may sit below (doc 32 §6.1), by its type; none: top-level only. */
export const parentTypes: Readonly<Partial<Record<ItemType, readonly ItemType[]>>> = {
  task: ['note', 'idea', 'lead', 'project', 'initiative', 'task', 'meeting'],
  meeting: ['note', 'idea', 'lead', 'project', 'initiative'],
}

/** Whether items of a type may have meeting notes below them (doc 32 §9.1: their Meetings tab). */
export function hasMeetings(type: ItemType): boolean {
  return (parentTypes.meeting ?? []).includes(type)
}

/** Whether items of a type may have tasks below them (every type a task may sit below, but tasks: their subtasks). */
export function hasTasks(type: ItemType): boolean {
  return type !== 'task' && (parentTypes.task ?? []).includes(type)
}

/** How deep items sit below their root (doc 32 decision #13). */
export const MAX_DEPTH = 3

export type ItemType = keyof typeof itemTypeFacts

/** Every type, in the menu's order. */
export const allItemTypes = Object.keys(itemTypeFacts) as ItemType[]

/** The types whose facts say `feature`. */
export function itemTypesWith<K extends 'statuses' | 'sections' | 'reports' | 'milestones' | 'statusLine' | 'health'>(
  feature: K,
): ItemType[] {
  return allItemTypes.filter((t) => itemTypeFacts[t][feature])
}
