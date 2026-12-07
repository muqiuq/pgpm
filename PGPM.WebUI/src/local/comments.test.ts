import { describe, expect, it } from 'vitest'
import {
  byPosting,
  commentError,
  defaultLevel,
  levelChoices,
  mayChangeComment,
  mayComment,
  mayDeleteComment,
  MAX_COMMENT,
} from './comments'
import type { CommentRow } from './rows'

describe('comments (doc 32 §4)', () => {
  it('default to the highest level the user is cleared for, and offer the levels up to it (§4.1)', () => {
    expect(defaultLevel(1)).toBe(1)
    expect(defaultLevel(2)).toBe(2)
    expect(defaultLevel(3)).toBe(3)
    expect(levelChoices(1).map((l) => l.label)).toEqual(['Normal'])
    expect(levelChoices(3).map((l) => l.value)).toEqual([1, 2, 3])
  })

  it('are written with report access, changed by their author, deleted by the author or a manager (decisions #2, #6)', () => {
    expect(mayComment('read')).toBe(false)
    expect(mayComment('report')).toBe(true)
    const mine = { createdBy: 'u1' }
    const as = (userId: string, access: 'read' | 'report' | 'edit' | 'manage', isAdmin = false) => ({
      userId,
      access,
      isAdmin,
    })
    expect(mayChangeComment(mine, as('u1', 'report'))).toBe(true)
    expect(mayChangeComment(mine, as('u1', 'read'))).toBe(false)
    expect(mayChangeComment(mine, as('u2', 'manage'))).toBe(false)
    expect(mayChangeComment(mine, as('u2', 'read', true))).toBe(true)
    expect(mayDeleteComment(mine, as('u2', 'manage'))).toBe(true)
    expect(mayDeleteComment(mine, as('u2', 'edit'))).toBe(false)
  })

  it('need some text, at most 10,000 characters', () => {
    expect(commentError('  ')).toBe('Write something first.')
    expect(commentError('x'.repeat(MAX_COMMENT))).toBeNull()
    expect(commentError('x'.repeat(MAX_COMMENT + 1))).toMatch('10,000')
  })

  it('come in the order they were posted', () => {
    const c = (id: string, createdAt: string) => ({ id, createdAt }) as CommentRow
    expect([c('b', '2026-12-02'), c('a', '2026-12-01'), c('c', '2026-12-02')].sort(byPosting).map((x) => x.id)).toEqual(
      ['a', 'b', 'c'],
    )
  })
})
