/**
 * Confidentiality levels (docs/14 §2.1): every section has one, every group a clearance; a user sees a section only when
 * they are cleared for its level. Three fixed levels (decision #2, English only). The server decides what reaches the
 * device – a section of a level above the user's clearance never arrives –, so the device only names them: the tag on a
 * section's header that tells a cleared user what they see, and the choices in the administration.
 */

export type ConfidentialityLevel = 1 | 2 | 3

export const NORMAL: ConfidentialityLevel = 1

export const confidentialityLevels: { value: ConfidentialityLevel; label: string }[] = [
  { value: 1, label: 'Normal' },
  { value: 2, label: 'Confidential' },
  { value: 3, label: 'Strictly confidential' },
]

/** A row's level or clearance: Normal when it has none (a row of a server before levels) or an unknown one. */
export function levelOf(row: { level?: number | null } | null | undefined): ConfidentialityLevel {
  const level = row?.level
  return level === 2 || level === 3 ? level : NORMAL
}

export function levelName(level: number | null | undefined): string {
  return confidentialityLevels.find((l) => l.value === level)?.label ?? 'Normal'
}

/** The tag of a section's header (docs/14 §2.1): none for Normal; only cleared users have the section at all. */
export function levelTag(level: number | null | undefined): { label: string; severity: 'warn' | 'danger' } | null {
  if (level === 2) return { label: 'Confidential', severity: 'warn' }
  if (level === 3) return { label: 'Strictly confidential', severity: 'danger' }
  return null
}
