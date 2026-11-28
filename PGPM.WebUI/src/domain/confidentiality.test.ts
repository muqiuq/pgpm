import { describe, expect, it } from 'vitest'
import { levelName, levelOf, levelTag } from './confidentiality'

describe('confidentiality levels', () => {
  it('reads a missing or unknown level as Normal', () => {
    expect(levelOf(undefined)).toBe(1)
    expect(levelOf({})).toBe(1)
    expect(levelOf({ level: null })).toBe(1)
    expect(levelOf({ level: 7 })).toBe(1)
    expect(levelOf({ level: 3 })).toBe(3)
  })

  it('names the three levels', () => {
    expect([1, 2, 3].map(levelName)).toEqual(['Normal', 'Confidential', 'Strictly confidential'])
  })

  it('tags only the levels above Normal', () => {
    expect(levelTag(1)).toBeNull()
    expect(levelTag(undefined)).toBeNull()
    expect(levelTag(2)).toEqual({ label: 'Confidential', severity: 'warn' })
    expect(levelTag(3)).toEqual({ label: 'Strictly confidential', severity: 'danger' })
  })
})
