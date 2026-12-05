import { afterEach, describe, expect, it } from 'vitest'
import type { RecentChange } from '@/api/recentChanges'
import {
  expanded,
  expandedKey,
  isNew,
  markSeen,
  newCount,
  objectOf,
  refetchDelay,
  seenAt,
  seenKey,
  sentence,
  setExpanded,
  verbOf,
  whoOf,
} from './recentChanges'

const ben = { id: 'u-ben', name: 'Ben Keller' }
const carla = { id: 'u-carla', name: 'Carla Rossi' }
const dario = { id: 'u-dario', name: 'Dario Weber' }

function change(extra: Partial<RecentChange> = {}): RecentChange {
  return {
    at: '2026-12-04T12:00:00Z',
    kind: 'updated',
    object: { kind: 'item', id: 'p42', type: 'project', number: 42, title: 'Invoice capture', mapKind: null },
    users: [ben],
    userCount: 1,
    operation: 'op-1',
    ...extra,
  }
}

describe('Recent changes, the pure parts (doc 31 §3.1)', () => {
  afterEach(() => {
    localStorage.clear()
    seenAt.value = null
    expanded.value = false
  })

  it('says one sentence per object: who, the verb, the type, the key and the title', () => {
    expect(sentence(change())).toBe('Ben Keller updated project P-0042 Invoice capture')
    expect(sentence(change({ kind: 'created' }))).toBe('Ben Keller created project P-0042 Invoice capture')
    expect(sentence(change({ kind: 'reported' }))).toBe('Ben Keller reported on project P-0042 Invoice capture')
    expect(
      sentence(
        change({ object: { kind: 'item', id: 'n7', type: 'note', number: 7, title: 'Minutes', mapKind: null } }),
      ),
    ).toBe('Ben Keller updated note N-7 Minutes')
    expect(
      sentence(
        change({ object: { kind: 'map', id: 'm1', type: null, number: null, title: 'Journey', mapKind: 'canvas' } }),
      ),
    ).toBe('Ben Keller updated map Journey')
    expect(objectOf(change({ object: { ...change().object, type: 'initiative', number: 12 } }))).toEqual({
      type: 'initiative',
      key: 'IN-12',
    })
    expect(verbOf('anything else')).toBe('updated')
  })

  it('names one, two, or the first and how many others – the others in the tooltip', () => {
    expect(whoOf(change())).toEqual({ first: 'Ben Keller', rest: null, others: [] })
    expect(whoOf(change({ users: [carla, ben], userCount: 2 }))).toEqual({
      first: 'Carla Rossi',
      rest: 'Ben Keller',
      others: [],
    })
    expect(whoOf(change({ users: [carla, ben, dario], userCount: 3 }))).toEqual({
      first: 'Carla Rossi',
      rest: '2 others',
      others: ['Ben Keller', 'Dario Weber'],
    })
    expect(whoOf(change({ users: [carla, ben, dario], userCount: 5 })).others).toEqual([
      'Ben Keller',
      'Dario Weber',
      '2 more',
    ])
    expect(sentence(change({ users: [carla, ben, dario], userCount: 3 }))).toBe(
      'Carla Rossi and 2 others updated project P-0042 Invoice capture',
    )
    expect(whoOf(change({ users: [], userCount: 1 })).first).toBe('A former user')
  })

  it('marks what changed after the newest change seen here – nothing on the first visit – and never moves back', () => {
    const older = change({ at: '2026-12-04T10:00:00Z' })
    const newer = change({ at: '2026-12-04T12:00:00Z' })
    expect(isNew(newer, null)).toBe(false)
    expect(newCount([older, newer], null)).toBe(0)
    markSeen(older.at)
    expect(localStorage.getItem(seenKey)).toBe(older.at)
    expect(isNew(newer, seenAt.value)).toBe(true)
    expect(isNew(older, seenAt.value)).toBe(false)
    expect(newCount([older, newer], seenAt.value)).toBe(1)
    markSeen(newer.at)
    markSeen(older.at)
    expect(seenAt.value).toBe(newer.at)
    expect(newCount([older, newer], seenAt.value)).toBe(0)
  })

  it('remembers whether the block is expanded', () => {
    setExpanded(true)
    expect(expanded.value).toBe(true)
    expect(localStorage.getItem(expandedKey)).toBe('true')
    setExpanded(false)
    expect(localStorage.getItem(expandedKey)).toBeNull()
  })

  it('reads again after a pull at most once a minute (docs/35 §7.1)', () => {
    expect(refetchDelay(0, 60_000)).toBe(0)
    expect(refetchDelay(45_000, 50_000)).toBe(55_000)
    expect(refetchDelay(50_000, 50_000)).toBe(60_000)
  })
})
