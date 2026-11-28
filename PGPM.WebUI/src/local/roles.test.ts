import { describe, expect, it } from 'vitest'
import { assignmentGrants, grantsLabel, grantsOf, mayAssign, neededToAssign, roleNamed } from './roles'
import { accessRank, allowsAccess, type Access, type AssignmentRoleRow } from './rows'

const synced = {
  seq: 1,
  rev: 1,
  deleted: false,
  deleteBatchId: null,
  createdAt: '',
  createdBy: null,
  updatedAt: '',
  updatedBy: null,
}
const role = (id: string, name: string, extra: Partial<AssignmentRoleRow> = {}): AssignmentRoleRow => ({
  ...synced,
  id,
  name,
  sortOrder: 10,
  isArchived: false,
  ...extra,
})

describe('access levels and the roles that grant them (doc 15 §2.1, §2.2)', () => {
  it('orders read < report < edit < manage, and every check compares by the order', () => {
    const levels: Access[] = ['read', 'report', 'edit', 'manage']
    expect([...levels].sort((a, b) => accessRank[a] - accessRank[b])).toEqual(levels)
    expect(allowsAccess('report', 'read')).toBe(true)
    expect(allowsAccess('report', 'report')).toBe(true)
    expect(allowsAccess('report', 'edit')).toBe(false)
    expect(allowsAccess('read', 'report')).toBe(false)
    expect(allowsAccess('edit', 'report')).toBe(true)
    expect(allowsAccess(null, 'read')).toBe(false)
  })

  it('reads what a role grants: none without one, for a deleted one and for rows synced before grants', () => {
    expect(grantsOf(role('r', 'Project owner', { grants: 'report' }))).toBe('report')
    expect(grantsOf(role('r', 'Old'))).toBe('none')
    expect(grantsOf(role('r', 'Gone', { grants: 'edit', deleted: true }))).toBe('none')
    expect(grantsOf(null)).toBe('none')
    const roles = new Map([['r', role('r', 'Project owner', { grants: 'report' })]])
    expect(assignmentGrants({ itemId: 'i', roleId: 'r' }, roles)).toBe('report')
    // On a milestone a role grants nothing (decision #8); free text neither.
    expect(assignmentGrants({ itemId: null, roleId: 'r' }, roles)).toBe('none')
    expect(assignmentGrants({ itemId: 'i', roleId: null }, roles)).toBe('none')
    expect(grantsLabel('report')).toBe('report access')
    expect(grantsLabel('none')).toBeNull()
  })

  it('assigns read and report roles with edit, edit and manage roles with manage only (decision #2)', () => {
    expect((['none', 'read', 'report', 'edit', 'manage'] as const).map(neededToAssign)).toEqual([
      'edit',
      'edit',
      'edit',
      'manage',
      'manage',
    ])
    expect(mayAssign('edit', 'report')).toBe(true)
    expect(mayAssign('edit', 'manage')).toBe(false)
    expect(mayAssign('manage', 'edit')).toBe(true)
    expect(mayAssign('report', 'none')).toBe(false)
    expect(mayAssign('read', 'read')).toBe(false)
  })

  it('finds the configured role a typed name means, ignoring case and spaces, never an archived or deleted one', () => {
    const roles = [
      role('a', 'Project owner'),
      role('b', 'Sponsor', { isArchived: true }),
      role('c', 'Contact', { deleted: true }),
    ]
    expect(roleNamed(roles, ' project OWNER ')?.id).toBe('a')
    expect(roleNamed(roles, 'Sponsor')).toBeNull()
    expect(roleNamed(roles, 'Contact')).toBeNull()
    expect(roleNamed(roles, '')).toBeNull()
  })
})
