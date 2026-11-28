import type { RouteLocationRaw } from 'vue-router'
import { normalise } from '@/composables/useLocalTable'
import { itemRoute, itemTypes, reportRoute } from '@/domain/itemTypes'
import type { PgpmDb } from './db'
import { newestFirst } from './reports'
import { itemKey, type ItemRow, type PersonRow, type ReportTypeRow, type StatusReportRow } from './rows'

/**
 * The global search (docs/01 §3): every item type, the status reports and the persons, in the local data only – instant
 * and offline. The query is normalised (lower case, no diacritics) and every word must occur; items rank by where it is
 * found: the key exactly, then a title that starts with it, a title that contains it, the description or a project's
 * status line last (the status line is the subtitle then). Reports (doc 16 §2.6, decision #8) are found by their title
 * and short description – not the long one –, on the items on this device, with the item as context. Persons are found
 * by name and e-mail, active ones only (inactive persons are hidden in pickers, docs/01 §16).
 */
export interface SearchResult {
  /** `directory`: the global search's *Search the directory for "…"* (online). */
  kind: 'item' | 'report' | 'person' | 'directory'
  id: string
  icon: string
  /** The item's key (`I-42`), a report's item's too. */
  key?: string
  title: string
  subtitle: string
  to: RouteLocationRaw
}

export interface SearchOptions {
  /** At most this many results per kind (default 8). */
  limit?: number
}

/** How well an item matches (lower is better), or null when not every word occurs. */
export function itemRank(
  item: Pick<ItemRow, 'type' | 'number' | 'title' | 'description'> & Partial<Pick<ItemRow, 'statusLine'>>,
  query: string,
): number | null {
  const words = normalise(query.trim()).split(/\s+/).filter(Boolean)
  if (!words.length) return null
  const key = normalise(itemKey(item))
  const title = normalise(item.title ?? '')
  const all = `${key} ${title} ${normalise(item.description ?? '')} ${normalise(item.statusLine ?? '')}`
  if (!words.every((w) => all.includes(w))) return null
  const phrase = words.join(' ')
  if (key === phrase || (item.number !== null && words.length === 1 && String(item.number) === phrase)) return 0
  if (title.startsWith(phrase)) return 1
  if (title.includes(phrase)) return 2
  if (words.every((w) => title.includes(w) || key.includes(w))) return 3
  return 4
}

/**
 * How well a status report matches (lower is better), or null: a title that starts with the query, a title that
 * contains it, all its words in the title, the short description last.
 */
export function reportRank(report: Pick<StatusReportRow, 'title' | 'summary'>, query: string): number | null {
  const words = normalise(query.trim()).split(/\s+/).filter(Boolean)
  if (!words.length) return null
  const title = normalise(report.title ?? '')
  const all = `${title} ${normalise(report.summary ?? '')}`
  if (!words.every((w) => all.includes(w))) return null
  const phrase = words.join(' ')
  if (title.startsWith(phrase)) return 1
  if (title.includes(phrase)) return 2
  if (words.every((w) => title.includes(w))) return 3
  return 4
}

/** How well a person matches (lower is better), or null. */
export function personRank(person: Pick<PersonRow, 'displayName' | 'email'>, query: string): number | null {
  const words = normalise(query.trim()).split(/\s+/).filter(Boolean)
  if (!words.length) return null
  const name = normalise(person.displayName ?? '')
  const email = normalise(person.email ?? '')
  if (!words.every((w) => name.includes(w) || email.includes(w))) return null
  const phrase = words.join(' ')
  if (name.startsWith(phrase) || email.startsWith(phrase)) return 1
  return 2
}

/** Whether every word of the query occurs in the text. */
function hasWords(text: string | null | undefined, query: string): boolean {
  const words = normalise(query.trim()).split(/\s+/).filter(Boolean)
  const normalised = normalise(text ?? '')
  return !!text && words.every((w) => normalised.includes(w))
}

function snippet(text: string | null | undefined): string {
  const line = (text ?? '')
    .split('\n')
    .map((l) => l.replace(/^[#>*\-\s]+/, '').trim())
    .find(Boolean)
  return line ? (line.length > 80 ? `${line.slice(0, 80)}…` : line) : ''
}

/** The items, reports and persons the query finds, best first: items, then reports, then persons. */
export async function searchLocal(db: PgpmDb, query: string, options: SearchOptions = {}): Promise<SearchResult[]> {
  const limit = options.limit ?? 8
  if (!query.trim()) return []
  const [items, reports, types, persons] = await Promise.all([
    db.synced('items').toArray() as unknown as Promise<ItemRow[]>,
    db.synced('status_reports').toArray() as unknown as Promise<StatusReportRow[]>,
    db.synced('report_types').toArray() as unknown as Promise<ReportTypeRow[]>,
    db.synced('persons').toArray() as unknown as Promise<PersonRow[]>,
  ])
  const foundItems = items
    .filter((i) => !i.deleted && itemTypes[i.type])
    .map((i) => ({ i, rank: itemRank(i, query) }))
    .filter((r): r is { i: ItemRow; rank: number } => r.rank !== null)
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        String(b.i.updatedAt ?? '').localeCompare(String(a.i.updatedAt ?? '')) ||
        a.i.title.localeCompare(b.i.title),
    )
    .slice(0, limit)
    .map(({ i }): SearchResult => ({
      kind: 'item',
      id: i.id,
      icon: itemTypes[i.type].icon,
      key: itemKey(i),
      title: i.title,
      subtitle: (hasWords(i.statusLine, query) ? i.statusLine : snippet(i.description)) || itemTypes[i.type].title,
      to: itemRoute(i),
    }))
  const itemsById = new Map(items.filter((i) => !i.deleted && itemTypes[i.type]).map((i) => [i.id, i]))
  const typesById = new Map(types.map((t) => [t.id, t]))
  const foundReports = reports
    .filter((r) => !r.deleted && itemsById.has(r.itemId))
    .map((r) => ({ r, rank: reportRank(r, query) }))
    .filter((x): x is { r: StatusReportRow; rank: number } => x.rank !== null)
    .sort((a, b) => a.rank - b.rank || newestFirst(a.r, b.r))
    .slice(0, limit)
    .map(({ r }): SearchResult => {
      const item = itemsById.get(r.itemId)!
      const type = typesById.get(r.typeId)
      return {
        kind: 'report',
        id: r.id,
        icon: `pi ${type?.icon || 'pi-megaphone'}`,
        key: itemKey(item),
        title: r.title,
        // The item, and the short description when the query is found there.
        subtitle: [item.title, hasWords(r.title, query) ? '' : snippet(r.summary)].filter(Boolean).join(' · '),
        to: reportRoute(item, r.id),
      }
    })
  const foundPersons = persons
    .filter((p) => !p.deleted && p.isActive !== false)
    .map((p) => ({ p, rank: personRank(p, query) }))
    .filter((r): r is { p: PersonRow; rank: number } => r.rank !== null)
    .sort((a, b) => a.rank - b.rank || a.p.displayName.localeCompare(b.p.displayName))
    .slice(0, limit)
    .map(({ p }): SearchResult => ({
      kind: 'person',
      id: p.id,
      icon: 'pi pi-user',
      title: p.displayName,
      subtitle: [p.email, p.jobTitle, p.department].filter(Boolean).join(' · '),
      to: { name: 'person', params: { id: p.id } },
    }))
  return [...foundItems, ...foundReports, ...foundPersons]
}
