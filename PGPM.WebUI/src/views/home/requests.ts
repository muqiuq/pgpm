import type { PgpmDb } from '@/local/db'
import { isOverdue, recentlySubmitted, requestsFor } from '@/local/requests'
import { itemKey, type FormRequestRow, type ItemRow, type PersonRow, type SectionRow, type Stored } from '@/local/rows'

/**
 * the *Dashboard*'s requests (doc 17 §2.2, §2.3): *Requests for me* – the open ones naming my person – and *Requests I sent* –
 * open and recently submitted ones –, from the local data (offline too), and the sidebar badge's count.
 */

/** One request as the blocks list it. */
export interface RequestEntry {
  request: FormRequestRow
  item: ItemRow
  key: string
  section: SectionRow
  /** The person asked. */
  person: string
  /** Who asked. */
  requester: string
  overdue: boolean
}

/** What the entries name: the device's items, sections and persons. */
export interface RequestLookups {
  items: ReadonlyMap<string, ItemRow>
  sections: ReadonlyMap<string, SectionRow>
  persons: ReadonlyMap<string, PersonRow>
  /** A user's name (the requester). */
  userName: (id: string | null) => string
}

/**
 * The entries of these requests whose item and section are on the device (pure): overdue first, then by due date (none
 * last), then the newest; submitted ones after the open ones, the latest first.
 */
export function requestEntries(
  requests: readonly FormRequestRow[],
  lookups: RequestLookups,
  today: string,
): RequestEntry[] {
  const entries = requests.flatMap((request) => {
    const item = lookups.items.get(request.itemId)
    const section = lookups.sections.get(request.sectionId)
    if (request.deleted || !item || item.deleted || !section) return []
    return [
      {
        request,
        item,
        key: itemKey(item),
        section,
        person: lookups.persons.get(request.personId)?.displayName ?? 'a person',
        requester: lookups.userName(request.createdBy),
        overdue: isOverdue(request, today),
      },
    ]
  })
  const rank = (e: RequestEntry) => (e.request.state === 'open' ? (e.overdue ? 0 : 1) : 2)
  return entries.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.request.state === 'open'
        ? (a.request.dueOn ?? '9999').localeCompare(b.request.dueOn ?? '9999') ||
          b.request.createdAt.localeCompare(a.request.createdAt)
        : (b.request.submittedAt ?? '').localeCompare(a.request.submittedAt ?? '')),
  )
}

/** The open requests for me, and those I sent (open, or submitted within 14 days), as stored. */
export function forMe(requests: readonly FormRequestRow[], personId: string | null): FormRequestRow[] {
  return personId ? requests.filter((r) => r.personId === personId && r.state === 'open' && !r.deleted) : []
}

export function sentBy(requests: readonly FormRequestRow[], userId: string | null, now = Date.now()): FormRequestRow[] {
  return userId
    ? requests.filter((r) => !r.deleted && r.createdBy === userId && (r.state === 'open' || recentlySubmitted(r, now)))
    : []
}

/** What the blocks read: the requests, and the items, sections and persons they name. */
export async function loadRequestLookups(
  db: PgpmDb,
  requests: readonly FormRequestRow[],
  userName: (id: string | null) => string,
): Promise<RequestLookups> {
  const itemIds = [...new Set(requests.map((r) => r.itemId))]
  const sectionIds = [...new Set(requests.map((r) => r.sectionId))]
  const personIds = [...new Set(requests.map((r) => r.personId))]
  const items = ((await db.synced('items').bulkGet(itemIds)) as (Stored<ItemRow> | undefined)[]).filter(
    (i): i is Stored<ItemRow> => !!i && !i.deleted,
  )
  const sections = ((await db.synced('sections').bulkGet(sectionIds)) as (SectionRow | undefined)[]).filter(
    (s): s is SectionRow => !!s && !s.deleted,
  )
  const persons = ((await db.synced('persons').bulkGet(personIds)) as (PersonRow | undefined)[]).filter(
    (p): p is PersonRow => !!p,
  )
  return {
    items: new Map(items.map((i) => [i.id, i])),
    sections: new Map(sections.map((s) => [s.id, s])),
    persons: new Map(persons.map((p) => [p.id, p])),
    userName,
  }
}

/** The badge's count (doc 17 §5): the open requests for my person on items and sections the device has. */
export async function openForMeCount(db: PgpmDb, personId: string | null): Promise<number> {
  if (!personId) return 0
  const open = forMe(await requestsFor(db, personId), personId)
  if (!open.length) return 0
  const lookups = await loadRequestLookups(db, open, () => '')
  return requestEntries(open, lookups, '').length
}
