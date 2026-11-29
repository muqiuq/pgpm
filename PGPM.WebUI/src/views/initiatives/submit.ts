import { ref } from 'vue'
import { askedFields, type InitiativeForm, type InitiativeFormField } from '@/local/initiatives'
import type { GroupRow, InitiativeFormShareRow, SectionRow } from '@/local/rows'

/**
 * Submitting an initiative (doc 20 §6.3), what the button, the chooser, the page and the initiative's page share: the
 * page's route (`/initiatives/new/<form>`), the first line of a form's intro (the chooser), the groups a form goes to by
 * the names the device knows, the asked fields under their sections, and the banner the new initiative's page shows
 * once (*Submitted. Innovation team will look at it.*).
 */

/** The submission page of a form as a router location. */
export function submitRoute(formId: string) {
  return { name: 'initiative-new', params: { formId } }
}

/** The first line of a form's intro as plain text (the chooser): Markdown's marks and link targets left out. */
export function firstLine(intro: string | null | undefined): string {
  const line = (intro ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[#>]+|[-*+]|\d+[.)])\s+/, '').trim())
    .find(Boolean)
  if (!line) return ''
  return line
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|\*|`|~~)(.+?)\1/g, '$2')
    .replace(/(^|\W)(__?)(.+?)\2(?=\W|$)/g, '$1$3')
    .trim()
}

const accessRank: Record<string, number> = { manage: 0, edit: 1, report: 2, read: 3 }

/**
 * The groups a form's initiatives go to (*Goes to*), by the names the device knows – those who work on them first (by
 * their access), then by name; a group the device doesn't know reads as *a team* (*another team* beside known ones,
 * several as *2 teams*).
 */
export function goesToNames(shares: readonly InitiativeFormShareRow[], groups: readonly GroupRow[]): string[] {
  const byId = new Map(groups.filter((g) => !g.deleted).map((g) => [g.id, g.name]))
  const known: string[] = []
  let unknown = 0
  const ordered = [...shares].sort(
    (a, b) =>
      (accessRank[a.access] ?? 9) - (accessRank[b.access] ?? 9) ||
      (byId.get(a.groupId) ?? '').localeCompare(byId.get(b.groupId) ?? ''),
  )
  for (const share of ordered) {
    const name = byId.get(share.groupId)
    if (name) {
      if (!known.includes(name)) known.push(name)
    } else {
      unknown++
    }
  }
  if (!unknown) return known
  if (!known.length) return [unknown === 1 ? 'a team' : `${unknown} teams`]
  return [...known, unknown === 1 ? 'another team' : `${unknown} other teams`]
}

/**
 * The shares of the groups that will look at a form's initiatives (the banner after submitting): those of its *goes to*
 * that work on them – *edit* or *manage*, a form has one at least (doc 20 §6.4) –, not those that only read them (the AI
 * use case proposal's *Review board*: *Submitted. Innovation team will look at it.*, §6.3). All of them where none does.
 */
export function triageShares<T extends Pick<InitiativeFormShareRow, 'access'>>(shares: readonly T[]): T[] {
  const working = shares.filter((s) => s.access === 'edit' || s.access === 'manage')
  return working.length ? working : [...shares]
}

/** Names as one phrase: *A*, *A and B*, *A, B and C*. */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** *Submitted. Innovation team will look at it.* (the new initiative's page): the names of `triageShares`' groups. */
export function submittedText(names: readonly string[]): string {
  const who = joinNames(names) || 'The team'
  return `Submitted. ${who.charAt(0).toUpperCase()}${who.slice(1)} will look at it.`
}

/** The fields a submitter fills in under a section's name, the sections in the order of their first field in the form. */
export interface FieldGroup {
  section: SectionRow
  fields: InitiativeFormField[]
}

export function fieldGroups(form: InitiativeForm): FieldGroup[] {
  const groups: FieldGroup[] = []
  for (const field of askedFields(form)) {
    const group = groups.find((g) => g.section.id === field.section.id)
    if (group) group.fields.push(field)
    else groups.push({ section: field.section, fields: [field] })
  }
  return groups
}

/** The banner of a just submitted initiative's page: shown once, until dismissed or another is submitted. */
export const submittedBanner = ref<{ itemId: string; text: string } | null>(null)
