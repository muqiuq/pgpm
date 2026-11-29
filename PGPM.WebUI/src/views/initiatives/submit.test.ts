import { describe, expect, it } from 'vitest'
import { buildCatalogue } from '@/local/catalogue'
import { buildInitiativeForms } from '@/local/initiatives'
import type { GroupRow, InitiativeFormShareRow } from '@/local/rows'
import {
  fields,
  G_BOARD,
  G_TEAM,
  initiativeFormFields,
  initiativeFormGroups,
  initiativeForms,
  initiativeFormShares,
  initiativeFields,
  initiativeSections,
  sections,
} from '@/test/configFixture'
import { fieldGroups, firstLine, goesToNames, joinNames, submitRoute, submittedText, triageShares } from './submit'

const group = (id: string, name: string, deleted = false) => ({ id, name, description: null, deleted }) as GroupRow
const share = (groupId: string) =>
  ({ id: `s-${groupId}`, formId: 'f', groupId, access: 'edit' }) as InitiativeFormShareRow

describe('submitting an initiative: what the button, the chooser and the page share (doc 20 §6.3)', () => {
  it('opens a form’s page by its id', () => {
    expect(submitRoute('form-ai')).toEqual({ name: 'initiative-new', params: { formId: 'form-ai' } })
  })

  it('takes the first line of an intro as plain text for the chooser', () => {
    expect(firstLine('Describe a task where AI could help.\n\nThe team answers within two weeks.')).toBe(
      'Describe a task where AI could help.',
    )
    expect(firstLine('\n## **Your** idea, [in short](https://example.org)\n- one\n')).toBe('Your idea, in short')
    expect(firstLine('- `Problem` first')).toBe('Problem first')
    expect(firstLine('_Keep_ the field_key as it is')).toBe('Keep the field_key as it is')
    expect(firstLine(null)).toBe('')
    expect(firstLine('   \n  ')).toBe('')
  })

  it('names the groups a form goes to as the device knows them; one it doesn’t know reads as a team', () => {
    const groups = [group(G_TEAM, 'Innovation team'), group(G_BOARD, 'Review board'), group('g-gone', 'Gone', true)]
    expect(goesToNames([share(G_TEAM), share(G_BOARD)], groups)).toEqual(['Innovation team', 'Review board'])
    expect(goesToNames([share('g-unknown')], groups)).toEqual(['a team'])
    expect(goesToNames([share('g-gone'), share('g-unknown')], groups)).toEqual(['2 teams'])
    expect(goesToNames([share(G_TEAM), share('g-unknown')], groups)).toEqual(['Innovation team', 'another team'])
    expect(goesToNames([share(G_TEAM), share('g-x'), share('g-y')], groups)).toEqual([
      'Innovation team',
      '2 other teams',
    ])
  })

  it('says who will look at a submitted initiative', () => {
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C')
    expect(submittedText(['Innovation team'])).toBe('Submitted. Innovation team will look at it.')
    expect(submittedText(['Innovation team', 'Review board'])).toBe(
      'Submitted. Innovation team and Review board will look at it.',
    )
    expect(submittedText(['a team'])).toBe('Submitted. A team will look at it.')
  })

  it('names in the banner the groups that work on the initiatives, not those that only read them (doc 20 §6.3)', () => {
    const groups = [group(G_TEAM, 'Innovation team'), group(G_BOARD, 'Review board')]
    const shares = initiativeFormShares.filter((s) => s.formId === 'form-ai')
    expect(shares.map((s) => s.access)).toEqual(['edit', 'read'])
    expect(goesToNames(shares, groups)).toEqual(['Innovation team', 'Review board'])
    expect(submittedText(goesToNames(triageShares(shares), groups))).toBe('Submitted. Innovation team will look at it.')
    type Access = InitiativeFormShareRow['access']
    const access = (a: Access, b: Access) =>
      triageShares([
        { ...share('a'), access: a },
        { ...share('b'), access: b },
      ]).map((s) => s.groupId)
    expect(access('manage', 'report')).toEqual(['a'])
    expect(access('edit', 'manage')).toEqual(['a', 'b'])
    // Only readers (a form needs one with edit; an old one may lack it): all of them rather than nobody.
    expect(access('read', 'report')).toEqual(['a', 'b'])
    expect(triageShares([])).toEqual([])
  })

  it('groups the asked fields under their sections in the form’s order, presets left out', () => {
    const catalogue = buildCatalogue([...sections, ...initiativeSections], [...fields, ...initiativeFields])
    const { byId } = buildInitiativeForms(
      {
        forms: initiativeForms,
        fields: initiativeFormFields,
        shares: initiativeFormShares,
        groups: initiativeFormGroups,
      },
      catalogue,
    )
    expect(fieldGroups(byId.get('form-ai')!).map((g) => [g.section.name, g.fields.map((f) => f.field.key)])).toEqual([
      ['Proposal', ['problem', 'expected_output', 'proposal_notes', 'business_unit']],
    ])
    expect(fieldGroups(byId.get('form-general')!)).toEqual([])
  })
})
