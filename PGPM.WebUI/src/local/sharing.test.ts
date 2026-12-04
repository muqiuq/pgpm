import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { memoryDb } from '@/test/memoryDb'
import { useDatabase } from './db'
import { setRepoContext } from './repo'
import type { GroupRow, UserSettingRow } from './rows'
import {
  DEFAULT_SHARING_KEY,
  RECENT_GROUPS_KEY,
  RECENT_GROUPS_MAX,
  preselectedShares,
  rememberRecentGroups,
  saveDefaultSharing,
  sharesOf,
  unexplainedAccess,
} from './sharing'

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
const group = (id: string, name: string, preselectForNewItems = false, deleted = false): GroupRow => ({
  ...synced,
  id,
  name,
  description: null,
  preselectForNewItems,
  deleted,
})
const groups = [
  group('g-team', 'Team', true),
  group('g-all', 'All staff', true),
  group('g-board', 'Board'),
  group('g-gone', 'Gone', true, true),
]

describe('where an item’s access comes from when the device can’t show it (docs/28 M11)', () => {
  const finance = { ...group('g-fin', 'Finance'), defaultShares: { Projects: 'read' as const } }
  const base = {
    area: 'Projects' as const,
    owner: false,
    admin: false,
    manageAll: false,
    groupIds: ['g-team', 'g-fin'],
    groups: [...groups, finance],
    shares: [{ groupId: 'g-team', access: 'edit' as const }],
  }

  it('is explained by ownership, the admin flag, the user’s group shares, Default Shares and roles', () => {
    expect(unexplainedAccess({ ...base, access: 'edit' })).toBeNull()
    expect(unexplainedAccess({ ...base, access: 'read', shares: [] })).toBeNull()
    expect(unexplainedAccess({ ...base, access: 'manage', owner: true })).toBeNull()
    expect(unexplainedAccess({ ...base, access: 'manage', admin: true })).toBeNull()
    expect(unexplainedAccess({ ...base, access: 'report', shares: [], roleLevel: 'report' })).toBeNull()
    expect(unexplainedAccess({ ...base, access: null })).toBeNull()
  })

  it('names Manage All, or else a direct share, for access beyond those', () => {
    expect(unexplainedAccess({ ...base, access: 'manage', manageAll: true })).toBe('manageAll')
    expect(unexplainedAccess({ ...base, access: 'manage' })).toBe('direct')
    // A share with a group the user isn't in explains nothing; nor does another type's Default Share.
    expect(
      unexplainedAccess({ ...base, access: 'edit', groupIds: [], shares: [{ groupId: 'g-board', access: 'edit' }] }),
    ).toBe('direct')
    expect(unexplainedAccess({ ...base, access: 'report', shares: [], area: 'Ideas' })).toBe('direct')
  })
})

describe('the default sharing of new items (docs/12 §3.3)', () => {
  it('1. a template’s default shares come first', () => {
    const result = preselectedShares({
      template: [{ groupId: 'g-board', access: 'read' }],
      personal: [{ groupId: 'g-team', access: 'manage' }],
      groups,
      myGroupIds: ['g-team'],
    })
    expect(result).toEqual({ shares: [{ groupId: 'g-board', access: 'read' }], source: 'template' })
  })

  it('2. else the personal default, with the groups the device knows', () => {
    const result = preselectedShares({
      template: [],
      personal: [
        { groupId: 'g-board', access: 'manage' },
        { groupId: 'g-gone', access: 'edit' },
        { groupId: 'g-unknown', access: 'edit' },
      ],
      groups,
      myGroupIds: ['g-team'],
    })
    expect(result).toEqual({ shares: [{ groupId: 'g-board', access: 'manage' }], source: 'personal' })
  })

  it('3. else the creator’s groups an admin preselects, at edit, by name', () => {
    const result = preselectedShares({ personal: [], groups, myGroupIds: ['g-team', 'g-all', 'g-board', 'g-gone'] })
    expect(result).toEqual({
      shares: [
        { groupId: 'g-all', access: 'edit' },
        { groupId: 'g-team', access: 'edit' },
      ],
      source: 'preselected',
    })
  })

  it('4. else nobody: private', () => {
    expect(preselectedShares({ personal: [], groups, myGroupIds: ['g-board'] })).toEqual({
      shares: [],
      source: 'private',
    })
    // A personal default of only deleted groups counts as none.
    expect(
      preselectedShares({ personal: [{ groupId: 'g-gone', access: 'edit' }], groups, myGroupIds: [] }).source,
    ).toBe('private')
  })

  it('reads a setting leniently', () => {
    expect(
      sharesOf({ shares: [{ groupId: 'g', access: 'edit' }, { groupId: 3 }, { groupId: 'h', access: 'x' }] }),
    ).toEqual([{ groupId: 'g', access: 'edit' }])
    expect(sharesOf(null)).toEqual([])
  })
})

describe('the sharing settings on the device (offline, through the outbox)', () => {
  let db: ReturnType<typeof memoryDb>

  beforeEach(() => {
    db = memoryDb()
    useDatabase(db)
    setRepoContext({ userId: 'u-ana', changed: null })
  })
  afterEach(async () => {
    setRepoContext({ userId: null })
    useDatabase(null)
    await db.delete()
  })

  const setting = async (key: string) =>
    ((await db.synced('user_settings').where('key').equals(key).toArray()) as unknown as UserSettingRow[])[0]

  it('saves the personal default once and patches it after', async () => {
    await saveDefaultSharing([{ groupId: 'g-team', access: 'edit' }])
    await saveDefaultSharing([{ groupId: 'g-team', access: 'edit' }])
    await saveDefaultSharing([{ groupId: 'g-board', access: 'read' }])
    expect((await setting(DEFAULT_SHARING_KEY))!.value).toEqual({ shares: [{ groupId: 'g-board', access: 'read' }] })
    // One insert, then one patch: the unchanged save wrote nothing.
    expect((await db.outbox.toArray()).map((e) => e.op)).toEqual(['insert'])
  })

  it('keeps the last groups shared with, the most recent first', async () => {
    await rememberRecentGroups(['g-1', 'g-2'])
    await rememberRecentGroups(['g-3', 'g-1'])
    expect((await setting(RECENT_GROUPS_KEY))!.value).toEqual({ groupIds: ['g-3', 'g-1', 'g-2'] })
    await rememberRecentGroups(Array.from({ length: 12 }, (_, i) => `g-x${i}`))
    expect(((await setting(RECENT_GROUPS_KEY))!.value as { groupIds: string[] }).groupIds).toHaveLength(
      RECENT_GROUPS_MAX,
    )
  })
})
