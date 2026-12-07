import type { BoardColumn } from '@/components/board/BoardView.vue'
import type { TemplateParts } from '@/local/catalogue'
import { allowsAccess, type ItemRow, type ItemType, type StatusRow } from '@/local/rows'
import { statusesOf } from '@/local/items'
import { allowedStatuses } from '@/local/templates'

/**
 * What a list's board shows and allows (doc 32 §8): the configured statuses for ideas, leads, projects and initiatives – the
 * closed ones folded –, *Open* and *Done* for the tasks of many items. A move is the status select's change, under its rules:
 * edit access, the type's status right (an initiative's *Initiatives: Triage*), a project's template's statuses. A status that
 * suggests something (a gate's decision, a conversion) isn't triggered by a drag, as it isn't by the select.
 */

export interface BoardCard {
  id: string
  column: string
  title: string
  item: ItemRow
}

/** The columns of a type's board: its live statuses in order, an archived one only while items are in it. */
export function statusColumns(all: readonly StatusRow[], type: ItemType, items: readonly ItemRow[]): BoardColumn[] {
  const used = new Set(items.map((i) => i.statusId))
  return statusesOf(all, type)
    .filter((s) => !s.isArchived || used.has(s.id))
    .map((s) => ({ key: s.id, name: s.name, color: s.color, folded: s.category === 'closed' }))
}

/** The *Tasks* page's board across items (decision #17): by the tick. */
export const TASK_PAGE_COLUMNS: readonly BoardColumn[] = [
  { key: 'open', name: 'Open' },
  { key: 'done', name: 'Done', folded: true },
]

export function cardsOf(items: readonly ItemRow[]): BoardCard[] {
  return items.map((item) => ({
    id: item.id,
    column: item.type === 'task' ? (item.taskDone ? 'done' : 'open') : (item.statusId ?? ''),
    title: item.title,
    item,
  }))
}

/** True, or why an item may not move into a status (the select's rules). */
export function canMoveTo(
  item: ItemRow,
  status: string,
  rules: {
    statuses: readonly StatusRow[]
    templates: ReadonlyMap<string, Pick<TemplateParts, 'statusIds'>>
    statusRight: boolean
  },
): true | string {
  if (item.type === 'task') return allowsAccess(item.access, 'report') ? true : 'You may only read this task.'
  if (!allowsAccess(item.access, 'edit')) return 'You may only read this item.'
  if (!rules.statusRight) return 'Its status needs Initiatives: Triage.'
  if (item.type === 'project' && item.projectTemplateId) {
    const allowed = allowedStatuses(rules.statuses, rules.templates.get(item.projectTemplateId), item.statusId)
    if (!allowed.some((s) => s.id === status)) return 'The project’s template doesn’t allow this status.'
  }
  return true
}
