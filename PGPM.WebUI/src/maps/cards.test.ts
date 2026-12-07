import { describe, expect, it } from 'vitest'
import {
  avatarColor,
  cssColor,
  dodProgress,
  initials,
  itemColor,
  itemKey,
  milestoneOverdue,
  milestoneTone,
  personCardModel,
} from './cards'
import { commandFor, isControl, isControlKey } from './keyboard'
import { C1, IDEA, ITEMS, NOTE, PROJECT, setup, uid } from './testFixtures'

describe('card models', () => {
  it('shows key, status, colour, persons and the configured badges', () => {
    const s = setup({
      map: {
        id: 'm',
        kind: 'canvas',
        name: 'M',
        settings: { cardBadges: ['feasibility', 'impact', 'feas_a', 'missing'] },
      },
      assignments: [{ id: uid('a1'), item_id: IDEA, person_id: 'anna' }],
    })
    const card = s.model.cards.value.get(IDEA)!
    expect(card).toMatchObject({
      key: 'I-7',
      title: 'Chatbot',
      color: 'var(--pgpm-note-purple)',
      status: { name: 'Assessed', category: 'open' },
      overdue: false,
      persons: 1,
      progress: null,
    })
    expect(card.badges).toEqual([
      { key: 'feasibility', label: 'Feasibility', text: '7 / 10' },
      { key: 'impact', label: 'Impact', text: '80' },
      { key: 'feas_a', label: 'A', text: '4 / 5' },
    ])
  })

  it('shows the traffic light where the type has one, unless the item or the map switched it off (doc 32 §5.1)', () => {
    const items = ITEMS.map((i) =>
      i.id === IDEA ? { ...i, health: 'red' as const } : i.id === PROJECT ? { ...i, health_off: true } : i,
    )
    const s = setup({ items })
    expect(s.model.cards.value.get(IDEA)!.health).toBe('red')
    expect(s.model.cards.value.get(PROJECT)!.health).toBeNull()
    expect(s.model.cards.value.get(NOTE)!.health).toBeNull()
    const hidden = setup({ items, map: { id: 'm', kind: 'canvas', name: 'M', settings: { cardHealth: false } } })
    expect(hidden.model.cards.value.get(IDEA)!.health).toBeNull()
    const unset = setup()
    expect(unset.model.cards.value.get(IDEA)!.health).toBe('unset')
  })

  it('marks an item overdue past its status’ max. days', () => {
    const s = setup()
    // In Prototype / PoC (84 days) since 1 January; today is 27 November.
    expect(s.model.cards.value.get(PROJECT)!.overdue).toBe(true)
    expect(s.model.cards.value.get(PROJECT)!.color).toBe('var(--pgpm-note-blue)')
  })

  it('counts a project’s milestones, done of those not cancelled', () => {
    const m = (id: string, status: 'done' | 'planned' | 'cancelled') => ({
      id,
      item_id: PROJECT,
      kind: 'milestone' as const,
      title: id,
      status,
      sort_order: id,
    })
    const s = setup({ milestones: [m('a', 'done'), m('b', 'planned'), m('c', 'cancelled')] })
    expect(s.model.cards.value.get(PROJECT)!.progress).toEqual({ done: 1, total: 2 })
  })

  it('keeps a card model while nothing it shows changes', () => {
    const s = setup()
    const before = s.model.cards.value.get(IDEA)
    s.editor.move(new Map([[C1, { x: 10, y: 10 }]]))
    s.source.put('items', { ...s.source.items.value.find((i) => i.id === PROJECT)!, title: 'Renamed' })
    expect(s.model.cards.value.get(IDEA)).toBe(before)
    expect(s.model.cards.value.get(PROJECT)!.title).toBe('Renamed')
  })

  it('direct helpers', () => {
    expect(itemKey({ type: 'lead', number: null })).toBe('L-…')
    expect(cssColor('#ABCDEF')).toBe('#ABCDEF')
    expect(cssColor('red')).toBeNull()
    expect(itemColor({ type: 'note', color: null })).toBe('var(--pgpm-note-yellow)')
    expect(
      dodProgress([
        { id: '1', milestone_id: 'm', text: 'a', state: 'done', sort_order: 'a' },
        { id: '2', milestone_id: 'm', text: 'b', state: 'na', sort_order: 'b' },
        { id: '3', milestone_id: 'm', text: 'c', state: 'open', sort_order: 'c' },
      ]),
    ).toEqual({ done: 1, total: 2 })
    expect(milestoneTone({ kind: 'gate', status: 'planned', decision: 'no_go' })).toBe('no_go')
    expect(milestoneTone({ kind: 'milestone', status: 'in_progress', decision: null })).toBe('active')
    const now = Date.parse('2026-11-27T12:00:00')
    expect(milestoneOverdue({ due_date: '2026-11-26', status: 'planned' }, now)).toBe(true)
    expect(milestoneOverdue({ due_date: '2026-11-26', status: 'done' }, now)).toBe(false)
    expect(milestoneOverdue({ due_date: '2026-11-27', status: 'planned' }, now)).toBe(false)
  })
})

describe('keyboard', () => {
  const key = (k: string, mods: Partial<KeyboardEvent> = {}) => commandFor({ key: k, ...mods })

  it('maps the shortcuts of doc 01 §12.2 and §12.6', () => {
    expect(key('Delete')).toBe('delete')
    expect(key('Backspace')).toBe('delete')
    expect(key('z', { ctrlKey: true })).toBe('undo')
    expect(key('Z', { metaKey: true, shiftKey: true })).toBe('redo')
    expect(key('y', { ctrlKey: true })).toBe('redo')
    expect(key('c', { metaKey: true })).toBe('copy')
    expect(key('v', { ctrlKey: true })).toBe('paste')
    expect(key('d', { ctrlKey: true })).toBe('duplicate')
    expect(key(']', { ctrlKey: true })).toBe('forward')
    expect(key('}', { ctrlKey: true, shiftKey: true })).toBe('toFront')
    expect(commandFor({ key: '8', code: 'BracketLeft', metaKey: true })).toBe('backward')
    expect(key('[', { ctrlKey: true, shiftKey: true })).toBe('toBack')
    expect(key('f')).toBe('fit')
    expect(key('Escape')).toBe('escape')
    expect(key('Enter')).toBe('enter')
    expect(key('F6')).toBe('panel')
    expect(key('x')).toBeNull()
  })

  it('leaves keys typed into a field alone, and a focused control its own keys', () => {
    const input = document.createElement('input')
    expect(commandFor({ key: 'Delete', target: input })).toBeNull()
    const button = document.createElement('button')
    expect(commandFor({ key: 'Enter', target: button })).toBeNull()
    expect(commandFor({ key: ' ', target: button })).toBeNull()
    expect(isControl(button) && isControlKey({ key: 'ArrowDown' })).toBe(true)
    // The map's own shortcuts still work from a toolbar button.
    expect(commandFor({ key: 'z', ctrlKey: true, target: button })).toBe('undo')
  })
})

describe('person cards (doc 13 §2.1)', () => {
  it('shows initials and a colour from the name, the job title, department and company, guests and inactive ones', () => {
    expect(initials('Anna Muster')).toBe('AM')
    expect(initials('anna maria von muster')).toBe('AM')
    expect(initials('Cher')).toBe('C')
    expect(initials('Müller, Jörg (extern)')).toBe('MJ')
    expect(initials('  ')).toBe('?')
    expect(avatarColor('Anna Muster')).toBe(avatarColor(' anna muster '))
    expect(avatarColor('Anna Muster')).toMatch(/^var\(--pgpm-note-(yellow|green|blue|pink|purple)\)$/)
    expect(
      personCardModel({
        id: 'p1',
        display_name: 'Anna Muster',
        job_title: 'Head of Finance Ops',
        department: 'Finance',
        company_name: 'Contoso AG',
        user_type: 'Member',
        is_active: true,
      }),
    ).toMatchObject({
      initials: 'AM',
      jobTitle: 'Head of Finance Ops',
      organisation: 'Finance · Contoso AG',
      guest: false,
      inactive: false,
    })
    expect(
      personCardModel({ id: 'p2', display_name: 'Gast', user_type: 'Guest', is_active: false, department: ' ' }),
    ).toMatchObject({ guest: true, inactive: true, organisation: null, jobTitle: null })
  })

  it('keeps a person’s model while it shows the same, and lists each person’s cards', () => {
    const anna = { id: uid('p1'), display_name: 'Anna Muster', job_title: 'CFO' }
    const s = setup({
      persons: [anna],
      elements: [
        { ...setup().row(C1)!, id: uid('pc1'), kind: 'person', item_id: null, person_id: anna.id },
        { ...setup().row(C1)!, id: uid('pc2'), kind: 'person', item_id: null, person_id: anna.id, z: 'b0' },
      ],
    })
    const before = s.model.personCards.value.get(anna.id)
    expect(before?.name).toBe('Anna Muster')
    expect(s.model.cardsOfPerson.value.get(anna.id)).toEqual([uid('pc1'), uid('pc2')])
    s.source.put('persons', { ...anna })
    expect(s.model.personCards.value.get(anna.id)).toBe(before)
    s.source.put('persons', { ...anna, job_title: 'CEO' })
    expect(s.model.personCards.value.get(anna.id)?.jobTitle).toBe('CEO')
  })
})
