import type { ConfidentialityLevel } from '@/domain/confidentiality'
import { confidentialityLevels } from '@/domain/confidentiality'
import type { PgpmDb } from './db'
import type { Repo } from './repo'
import { allowsAccess, type Access, type CommentRow, type Stored } from './rows'

/**
 * Comments (doc 32 §4): on every item, each with a confidentiality level of its own. The device holds only those its user
 * is cleared for – the server never sends the others –, so whatever is counted or listed here is what the user may know of
 * (§4.2 #2). Read by the `itemId` index, never a whole table (doc 35).
 */

export const MAX_COMMENT = 10_000

/** How many the Overview's panel shows (§4.1), and how many the tab shows before *Show earlier* (doc 35 §8). */
export const PANEL_COMMENTS = 3
export const TAB_COMMENTS = 50

/** An item's live comments, oldest first. */
export async function commentsOf(db: PgpmDb, itemId: string): Promise<Stored<CommentRow>[]> {
  const rows = (await db.synced('comments').where('itemId').equals(itemId).toArray()) as unknown as Stored<CommentRow>[]
  return rows.filter((c) => !c.deleted).sort(byPosting)
}

/** An item's live comments, counted by the index. */
export async function commentCount(db: PgpmDb, itemId: string): Promise<number> {
  let count = 0
  await db
    .synced('comments')
    .where('itemId')
    .equals(itemId)
    .each((c) => {
      if (!(c as unknown as CommentRow).deleted) count++
    })
  return count
}

export function byPosting(a: CommentRow, b: CommentRow): number {
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** The levels a user may give (§4.1): up to their clearance; the default is the highest. */
export function levelChoices(clearance: number): { value: ConfidentialityLevel; label: string }[] {
  return confidentialityLevels.filter((l) => l.value <= clearance)
}

export function defaultLevel(clearance: number): ConfidentialityLevel {
  return levelChoices(clearance).at(-1)?.value ?? 1
}

/** Who may write one (decision #2): *report* access and above. */
export function mayComment(access: Access | null | undefined): boolean {
  return allowsAccess(access, 'report')
}

/** Its text and level: the author (with report access still), an admin. */
export function mayChangeComment(
  comment: Pick<CommentRow, 'createdBy'>,
  who: { userId: string | null; isAdmin: boolean; access: Access | null | undefined },
): boolean {
  return who.isAdmin || (!!who.userId && comment.createdBy === who.userId && mayComment(who.access))
}

/** Deleting it (decision #6): the author, a manager of the item, an admin. */
export function mayDeleteComment(
  comment: Pick<CommentRow, 'createdBy'>,
  who: { userId: string | null; isAdmin: boolean; access: Access | null | undefined },
): boolean {
  return mayChangeComment(comment, who) || allowsAccess(who.access, 'manage')
}

/** What is wrong with a comment's text, or null. */
export function commentError(body: string): string | null {
  if (!body.trim()) return 'Write something first.'
  if (body.length > MAX_COMMENT) return `At most ${MAX_COMMENT.toLocaleString('en')} characters.`
  return null
}

export function postComment(repo: Repo, itemId: string, body: string, level: number): Promise<Stored<CommentRow>> {
  return repo.create<CommentRow>('comments', { itemId, body, level }) as Promise<Stored<CommentRow>>
}

export function editComment(repo: Repo, comment: CommentRow, body: string): Promise<void> {
  return repo.patch('comments', comment.id, { body }, { old: { body: comment.body } })
}

export function setCommentLevel(repo: Repo, comment: CommentRow, level: number): Promise<void> {
  return repo.patch('comments', comment.id, { level }, { old: { level: comment.level } })
}

export function deleteComment(repo: Repo, id: string): Promise<void> {
  return repo.remove('comments', id)
}
