import { describe, expect, it } from 'vitest'
import { itemKey } from '@/local/rows'
import { itemTabs, itemTypeList, itemTypes, typeOfList } from './itemTypes'

describe('an item page’s tabs (docs/01 §4.4)', () => {
  it('has Reports but on notes, Milestones for projects, the History only with its right, and the same tabs for every level (doc 15 §2.3)', () => {
    expect(itemTabs('project')).toEqual([
      'overview',
      'tasks',
      'meetings',
      'comments',
      'reports',
      'milestones',
      'links',
      'maps',
      'history',
    ])
    expect(itemTabs('idea')).toEqual([
      'overview',
      'tasks',
      'meetings',
      'comments',
      'reports',
      'links',
      'maps',
      'history',
    ])
    expect(itemTabs('lead')).toEqual([
      'overview',
      'tasks',
      'meetings',
      'comments',
      'reports',
      'links',
      'maps',
      'history',
    ])
    expect(itemTabs('note')).toEqual(['overview', 'tasks', 'meetings', 'comments', 'links', 'maps', 'history'])
    expect(itemTabs('project', { history: false })).toEqual([
      'overview',
      'tasks',
      'meetings',
      'comments',
      'reports',
      'milestones',
      'links',
      'maps',
    ])
    for (const access of ['read', 'report', 'edit', 'manage'] as const)
      expect(itemTabs('project', { history: false, access }), access).toEqual([
        'overview',
        'tasks',
        'meetings',
        'comments',
        'reports',
        'milestones',
        'links',
        'maps',
      ])
    expect(itemTabs('project', { access: 'report' })).toContain('history')
  })
})

describe('initiatives, the fifth item type (doc 20 §6.2)', () => {
  it('is registered with its names, route, icon, right and what it has – sections and a status, no reports', () => {
    expect(itemTypeList).toEqual(['note', 'idea', 'lead', 'project', 'initiative', 'task', 'meeting'])
    expect(itemTypes.initiative).toMatchObject({
      type: 'initiative',
      label: 'initiative',
      title: 'Initiative',
      plural: 'Initiatives',
      list: 'initiatives',
      page: 'initiative',
      edit: 'initiative-edit',
      icon: 'pi pi-send',
      create: ['Initiatives', 'Create'],
      createDialog: false,
      hasStatus: true,
      statusRight: ['Initiatives', 'Triage'],
      hasSections: true,
      hasReports: false,
      descriptionLabel: 'Description',
      convertsTo: ['idea', 'project', 'note'],
    })
    expect(typeOfList('initiatives')).toBe('initiative')
    // The others: sections on ideas and projects, reports but on notes, a status right of their own on none.
    expect(itemTypeList.filter((t) => itemTypes[t].hasSections)).toEqual(['idea', 'project', 'initiative'])
    expect(itemTypeList.filter((t) => itemTypes[t].hasReports)).toEqual(['idea', 'lead', 'project'])
    expect(itemTypeList.filter((t) => itemTypes[t].createDialog)).toEqual([
      'note',
      'idea',
      'lead',
      'project',
      'task',
      'meeting',
    ])
    expect(itemTypeList.filter((t) => itemTypes[t].statusRight)).toEqual(['initiative'])
    // What each becomes (docs/01 §8, doc 20 §6.7): the server's origin rules.
    expect(Object.fromEntries(itemTypeList.map((t) => [t, itemTypes[t].convertsTo]))).toEqual({
      note: [],
      idea: ['project'],
      lead: ['project'],
      project: [],
      initiative: ['idea', 'project', 'note'],
      task: [],
      meeting: [],
    })
  })

  it('has no Reports and no Milestones tab (decision #11)', () => {
    expect(itemTabs('initiative')).toEqual(['overview', 'tasks', 'meetings', 'comments', 'links', 'maps', 'history'])
    expect(itemTabs('initiative', { history: false, access: 'report' })).toEqual([
      'overview',
      'tasks',
      'meetings',
      'comments',
      'links',
      'maps',
    ])
  })

  it('has the key IN-12: two letters, I stays the ideas’ (decision #12)', () => {
    expect(itemKey({ type: 'initiative', number: 12 })).toBe('IN-12')
    expect(itemKey({ type: 'initiative', number: null })).toBe('IN-…')
    expect(itemKey({ type: 'idea', number: 12 })).toBe('I-12')
  })
})
