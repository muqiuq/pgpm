import { describe, expect, it } from 'vitest'
import { itemTabs } from './itemTypes'

describe('an item page’s tabs (docs/01 §4.4)', () => {
  it('has Reports but on notes, Milestones for projects, the History only with its right, and the same tabs for every level (doc 15 §2.3)', () => {
    expect(itemTabs('project')).toEqual(['overview', 'reports', 'milestones', 'links', 'maps', 'history'])
    expect(itemTabs('idea')).toEqual(['overview', 'reports', 'links', 'maps', 'history'])
    expect(itemTabs('lead')).toEqual(['overview', 'reports', 'links', 'maps', 'history'])
    expect(itemTabs('note')).toEqual(['overview', 'links', 'maps', 'history'])
    expect(itemTabs('project', { history: false })).toEqual(['overview', 'reports', 'milestones', 'links', 'maps'])
    for (const access of ['read', 'report', 'edit', 'manage'] as const)
      expect(itemTabs('project', { history: false, access }), access).toEqual([
        'overview',
        'reports',
        'milestones',
        'links',
        'maps',
      ])
    expect(itemTabs('project', { access: 'report' })).toContain('history')
  })
})
