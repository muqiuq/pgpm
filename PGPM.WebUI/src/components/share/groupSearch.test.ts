import { describe, expect, it } from 'vitest'
import type { GroupRow } from '@/local/rows'
import { EMPTY_LIMIT, searchGroups } from './groupSearch'

const synced = { seq: 1, rev: 1, deleted: false, deleteBatchId: null }
const group = (id: string, name: string, description: string | null = null, extra: Partial<GroupRow> = {}) =>
  ({ ...synced, id, name, description, ...extra }) as GroupRow

const groups = [
  group('g-zurich', 'Zürich office', 'The team in the city'),
  group('g-board', 'Review board', 'Decides at the gates'),
  group('g-alpha', 'Alpha team'),
  group('g-compliance', 'Compliance', 'Approves use cases'),
  group('g-old', 'Old team', null, { deleted: true }),
  group('g-beta', 'Beta team'),
]
const names = (r: ReturnType<typeof searchGroups>) => r.matches.map((m) => m.group.name)

describe('the group picker’s search (docs/12 §3.1)', () => {
  it('ranks the own groups first, then the recent ones (most recent first), then by name', () => {
    const result = searchGroups(groups, '', { mine: ['g-compliance'], recent: ['g-beta', 'g-board', 'g-compliance'] })
    expect(names(result)).toEqual(['Compliance', 'Beta team', 'Review board', 'Alpha team', 'Zürich office'])
    expect(result.matches.map((m) => m.reason)).toEqual(['mine', 'recent', 'recent', null, null])
  })

  it('finds by name and description, every word, accents and case ignored', () => {
    expect(names(searchGroups(groups, 'zurich', { mine: [] }))).toEqual(['Zürich office'])
    expect(names(searchGroups(groups, 'CITY team', { mine: [] }))).toEqual(['Zürich office'])
    expect(names(searchGroups(groups, 'gates', { mine: [] }))).toEqual(['Review board'])
    expect(names(searchGroups(groups, 'team', { mine: ['g-beta'] }))).toEqual([
      'Beta team',
      'Alpha team',
      'Zürich office',
    ])
    expect(names(searchGroups(groups, 'nothing like it', { mine: [] }))).toEqual([])
  })

  it('never offers deleted or excluded groups', () => {
    const result = searchGroups(groups, 'team', { mine: [], exclude: ['g-alpha'] })
    expect(names(result)).toEqual(['Beta team', 'Zürich office'])
  })

  it('offers at most the limit, and says how many match', () => {
    const many = Array.from({ length: 2000 }, (_, i) => group(`g-${i}`, `Team ${String(i).padStart(4, '0')}`))
    const searched = searchGroups(many, 'team 15', { mine: ['g-1500'], recent: ['g-1515'] })
    expect(searched.total).toBe(many.filter((g) => g.name.includes('15')).length)
    expect(searched.matches).toHaveLength(50)
    expect(names(searched).slice(0, 3)).toEqual(['Team 1500', 'Team 1515', 'Team 0015'])
    // Without a search text: the own and recent groups, filled up by name.
    const empty = searchGroups(many, ' ', { mine: ['g-1999'], recent: ['g-1500'] })
    expect(empty.matches).toHaveLength(EMPTY_LIMIT)
    expect(names(empty).slice(0, 3)).toEqual(['Team 1999', 'Team 1500', 'Team 0000'])
  })
})
