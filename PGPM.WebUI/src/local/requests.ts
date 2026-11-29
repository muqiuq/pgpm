import { isEmptyValue } from '@/domain/fields/fieldWidget'
import type { Catalogue } from './catalogue'
import type { PgpmDb } from './db'
import { inTransaction, metaOf, type RepoTransaction } from './repo'
import {
  allowsAccess,
  hasSections,
  type AssignmentRoleRow,
  type AssignmentRow,
  type FieldDefinitionRow,
  type FormRequestRow,
  type ItemRow,
  type PersonRow,
  type SectionRow,
  type Stored,
} from './rows'

/**
 * Form requests (doc 17) on the local data: an editor asks a person on an idea, project or initiative (doc 20 §6.2) to
 * fill out one of its sections; while the request is open, that person may write the section's values (local/fields.ts,
 * the server's field-value rule) and *Submit* it once its required fields have values. Everything goes through the
 * outbox, so it works offline; the server checks what the device can't – whether the person's account has *report*
 * access and sees the section – at the push, and a refused request is rolled back with the usual notice.
 */

/** A message's longest text (the server's `FormRequestsTable.MaxMessage`). */
export const MAX_MESSAGE = 1000

/** How long a submitted request shows in the section's header and in *Requests I sent* (doc 17 §2.3). */
export const RECENT_DAYS = 14

/** A request the device refuses before anything is written (shown in the dialog or as a toast). */
export class RequestError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RequestError'
  }
}

/** An item's requests (not deleted), oldest first. */
export function requestsOf(db: PgpmDb, itemId: string): Promise<Stored<FormRequestRow>[]> {
  return inTransaction(readRequests(db, itemId))
}

async function readRequests(db: PgpmDb, itemId: string): Promise<Stored<FormRequestRow>[]> {
  const rows = (await db.synced('form_requests').where('itemId').equals(itemId).toArray()) as unknown as Stored<
    FormRequestRow[]
  >
  return rows
    .filter((r) => !r.deleted)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

/** A person's requests (not deleted), on any item. */
export function requestsFor(db: PgpmDb, personId: string): Promise<Stored<FormRequestRow>[]> {
  return inTransaction(readFor(db, personId))
}

async function readFor(db: PgpmDb, personId: string): Promise<Stored<FormRequestRow>[]> {
  const rows = (await db.synced('form_requests').where('personId').equals(personId).toArray()) as unknown as Stored<
    FormRequestRow[]
  >
  return rows.filter((r) => !r.deleted)
}

/** The open request of a section for a person, if any. */
export function openRequest(
  requests: readonly FormRequestRow[],
  sectionId: string,
  personId: string | null | undefined,
): FormRequestRow | undefined {
  return personId
    ? requests.find((r) => r.state === 'open' && r.sectionId === sectionId && r.personId === personId)
    : undefined
}

/**
 * Whether an open request names the user's person for the section of the item: the persons whose `userId` is the user's
 * (local/fields.ts asks this before a write – the session isn't needed).
 */
export function requestedOf(
  db: PgpmDb,
  itemId: string,
  sectionId: string,
  userId: string | null | undefined,
): Promise<boolean> {
  return inTransaction(requested(db, itemId, sectionId, userId))
}

async function requested(
  db: PgpmDb,
  itemId: string,
  sectionId: string,
  userId: string | null | undefined,
): Promise<boolean> {
  if (!userId) return false
  const persons = (await db.synced('persons').where('userId').equals(userId).toArray()) as unknown as PersonRow[]
  const mine = new Set(persons.filter((p) => !p.deleted).map((p) => p.id))
  return (await requestsOf(db, itemId)).some(
    (r) => r.state === 'open' && r.sectionId === sectionId && mine.has(r.personId),
  )
}

/** Due before today (an open request only). */
export function isOverdue(request: Pick<FormRequestRow, 'state' | 'dueOn'>, today: string): boolean {
  return request.state === 'open' && !!request.dueOn && request.dueOn < today
}

/** Submitted within {@link RECENT_DAYS} days. */
export function recentlySubmitted(request: Pick<FormRequestRow, 'state' | 'submittedAt'>, now = Date.now()): boolean {
  return (
    request.state === 'submitted' &&
    !!request.submittedAt &&
    now - Date.parse(request.submittedAt) <= RECENT_DAYS * 24 * 3_600_000
  )
}

/** The requester (with edit) or anyone who manages the item: may edit and cancel the request (doc 17 §4). */
export function mayChange(
  request: Pick<FormRequestRow, 'createdBy'>,
  item: Pick<ItemRow, 'access'>,
  userId: string | null | undefined,
): boolean {
  return (
    allowsAccess(item.access, 'manage') ||
    (allowsAccess(item.access, 'edit') && !!userId && request.createdBy === userId)
  )
}

/** The section's required fields a submission checks: not computed, not archived, in order. */
export function requiredFields(catalogue: Catalogue, sectionId: string): FieldDefinitionRow[] {
  return (catalogue.fieldsBySection.get(sectionId) ?? []).filter(
    (f) => f.required && !f.isArchived && f.type !== 'score',
  )
}

/** The banner's progress: how many of the section's required fields have a value. */
export function progress(
  catalogue: Catalogue,
  sectionId: string,
  values: Readonly<Record<string, unknown>>,
): { filled: number; total: number; missing: string[] } {
  const required = requiredFields(catalogue, sectionId)
  const missing = required.filter((f) => isEmptyValue(values[f.key])).map((f) => f.label)
  return { filled: required.length - missing.length, total: required.length, missing }
}

/** The persons of the item's assignments (not those of its milestones), in order, each once, with their role. */
export function itemPersons(
  assignments: readonly AssignmentRow[],
  persons: ReadonlyMap<string, PersonRow>,
  roles: ReadonlyMap<string, AssignmentRoleRow>,
): { person: PersonRow; role: string | null; receives: boolean }[] {
  const seen = new Set<string>()
  return [...assignments]
    .filter((a) => !a.deleted && !!a.itemId)
    .sort((a, b) => (a.sortOrder < b.sortOrder ? -1 : a.sortOrder > b.sortOrder ? 1 : a.id.localeCompare(b.id)))
    .flatMap((a) => {
      const person = persons.get(a.personId)
      if (!person || seen.has(person.id)) return []
      seen.add(person.id)
      const role = a.roleId ? roles.get(a.roleId) : undefined
      return [
        {
          person,
          role: a.role?.trim() || role?.name || null,
          receives: role?.receivesRequests === true && !role.deleted,
        },
      ]
    })
}

/** The words of the server's reasons (`RequestablePerson.reason`), and the device's own one. */
export const reasonLabels: Record<string, string> = {
  no_account: 'no account',
  no_access: 'no report access',
  hidden: 'can’t see this section',
  not_on_item: 'not on the item',
}

/**
 * Who the dialog offers (doc 17 §2.1): every person on the item, greyed out with the reason they can't be asked. Offline
 * (`online` null) the device knows only who has no account; online the server's answer says the rest.
 */
export function eligibility(
  persons: readonly { person: PersonRow; role: string | null; receives: boolean }[],
  online: ReadonlyMap<string, string | null> | null,
): { person: PersonRow; role: string | null; receives: boolean; reason: string | null }[] {
  return persons.map((p) => {
    const reason = !p.person.userId
      ? 'no_account'
      : online
        ? online.has(p.person.id)
          ? online.get(p.person.id)!
          : 'not_on_item'
        : null
    return { ...p, reason: reason ? (reasonLabels[reason] ?? reason) : null }
  })
}

function requireRequester(item: ItemRow | undefined, section: SectionRow): asserts item is ItemRow {
  if (!item || item.deleted) throw new RequestError('The item is not on this device (any more).')
  if (!hasSections(item.type)) throw new RequestError('Only ideas, projects and initiatives have sections.')
  if (!allowsAccess(item.access, 'edit')) throw new RequestError('You need edit access to ask for a section.')
  if (!section.canEdit)
    throw new RequestError(`You may not edit ${section.name}: you can only ask for what you could fill out.`)
}

function cleanMessage(message: string | null | undefined): string | null {
  const text = message?.trim() || null
  if (text && text.length > MAX_MESSAGE) throw new RequestError(`At most ${MAX_MESSAGE.toLocaleString()} characters.`)
  return text
}

/**
 * Asks a person to fill out a section (inside the caller's transaction): a new open request, or – one is open for them
 * already – that one edited (doc 17 §2.1). Answers the request's id.
 */
export function createRequest(
  tx: RepoTransaction,
  input: { itemId: string; section: SectionRow; personId: string; message?: string | null; dueOn?: string | null },
): Promise<string> {
  return inTransaction(create(tx, input))
}

async function create(
  tx: RepoTransaction,
  input: { itemId: string; section: SectionRow; personId: string; message?: string | null; dueOn?: string | null },
): Promise<string> {
  const item = (await tx.db.synced('items').get(input.itemId)) as Stored<ItemRow> | undefined
  requireRequester(item, input.section)
  const present = (await tx.db.synced('item_sections').where('itemId').equals(input.itemId).toArray()).some(
    (s) => !s.deleted && s.sectionId === input.section.id,
  )
  if (!present) throw new RequestError(`The item doesn’t show ${input.section.name}.`)
  const message = cleanMessage(input.message)
  const dueOn = input.dueOn || null
  const open = openRequest(await requestsOf(tx.db, input.itemId), input.section.id, input.personId)
  if (open) {
    if (!mayChange(open, item, tx.userId))
      throw new RequestError('A request of someone else’s is open for this person already.')
    await tx.patch('form_requests', open.id, { message, dueOn })
    return open.id
  }
  const row = await tx.create<FormRequestRow>('form_requests', {
    itemId: input.itemId,
    sectionId: input.section.id,
    personId: input.personId,
    message,
    dueOn,
  })
  return row.id
}

function openRow(tx: RepoTransaction, id: string): Promise<{ request: Stored<FormRequestRow>; item: Stored<ItemRow> }> {
  return inTransaction(readOpen(tx, id))
}

async function readOpen(
  tx: RepoTransaction,
  id: string,
): Promise<{ request: Stored<FormRequestRow>; item: Stored<ItemRow> }> {
  const request = (await tx.db.synced('form_requests').get(id)) as Stored<FormRequestRow> | undefined
  if (!request || request.deleted) throw new RequestError('The request is not on this device (any more).')
  if (request.state !== 'open') throw new RequestError(`The request is ${request.state} already.`)
  const item = (await tx.db.synced('items').get(request.itemId)) as Stored<ItemRow> | undefined
  if (!item || item.deleted) throw new RequestError('The item is not on this device (any more).')
  return { request, item }
}

/** The message and due date of an open request: by the requester or a manager. */
export function editRequest(
  tx: RepoTransaction,
  id: string,
  values: { message?: string | null; dueOn?: string | null },
): Promise<void> {
  return inTransaction(edit(tx, id, values))
}

async function edit(tx: RepoTransaction, id: string, values: { message?: string | null; dueOn?: string | null }) {
  const { request, item } = await openRow(tx, id)
  if (!mayChange(request, item, tx.userId))
    throw new RequestError('Only the requester or a manager changes the request.')
  await tx.patch('form_requests', id, { message: cleanMessage(values.message), dueOn: values.dueOn || null })
}

/**
 * Cancels an open request (by the requester or a manager). One the server hasn't seen yet simply goes: its insert leaves
 * the outbox with it.
 */
export function cancelRequest(tx: RepoTransaction, id: string): Promise<void> {
  return inTransaction(cancel(tx, id))
}

async function cancel(tx: RepoTransaction, id: string) {
  const { request, item } = await openRow(tx, id)
  if (!mayChange(request, item, tx.userId))
    throw new RequestError('Only the requester or a manager cancels the request.')
  if (metaOf(request).serverRev === null) await tx.remove('form_requests', id)
  else await tx.patch('form_requests', id, { state: 'cancelled' })
}

/**
 * Submits an open request for the user's person (doc 17 §2.2): refused naming the required fields without a value. The
 * values are the device's – offline ones too, pushed before the submission.
 */
export function submitRequest(
  tx: RepoTransaction,
  id: string,
  check: { personId: string | null; catalogue: Catalogue; values: Readonly<Record<string, unknown>> },
): Promise<void> {
  return inTransaction(submit(tx, id, check))
}

async function submit(
  tx: RepoTransaction,
  id: string,
  check: { personId: string | null; catalogue: Catalogue; values: Readonly<Record<string, unknown>> },
) {
  const { request } = await openRow(tx, id)
  if (!check.personId || request.personId !== check.personId)
    throw new RequestError('Only the person asked submits it.')
  if (metaOf(request).serverRev === null)
    throw new RequestError('The request isn’t on the server yet: submit it once it is synced.')
  const { missing } = progress(check.catalogue, request.sectionId, check.values)
  if (missing.length)
    throw new RequestError(
      `${missing.length === 1 ? 'This required field has' : 'These required fields have'} no value yet: ${missing.join(', ')}.`,
    )
  await tx.patch('form_requests', id, { state: 'submitted' })
}
