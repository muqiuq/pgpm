import { describe, expect, it } from 'vitest'
import { FLAG_CODES, flagName, isFlagCode, loadFlags, searchFlags } from './flags'

/** Country flags (doc 32 §10.4): every one there, safe markup only, found by name or code. */
describe('flags on maps (doc 32 §10)', () => {
  it('has every ISO 3166-1 alpha-2 country and the EU and UN', async () => {
    expect(FLAG_CODES.length).toBeGreaterThanOrEqual(249)
    for (const code of ['ch', 'de', 'fr', 'us', 'jp', 'eu', 'un']) expect(isFlagCode(code)).toBe(true)
    expect(isFlagCode('xx')).toBe(false)
    expect(isFlagCode('gb-eng')).toBe(false)
    const flags = await loadFlags()
    expect(Object.keys(flags).sort()).toEqual([...FLAG_CODES].sort())
  })

  it('is build-time markup only: no scripts, no handlers, every id its own (S-g)', async () => {
    const flags = await loadFlags()
    for (const [code, flag] of Object.entries(flags)) {
      expect(flag.body, code).not.toMatch(/<script|<foreignObject|\son\w+=|javascript:/i)
      for (const [, id] of flag.body.matchAll(/\bid="([^"]+)"/g)) expect(id, code).toMatch(new RegExp(`^f-${code}-`))
      for (const [, ref] of flag.body.matchAll(/url\(#([^)]+)\)|href="#([^"]+)"/g)) {
        if (ref) expect(ref, code).toMatch(new RegExp(`^f-${code}-`))
      }
      expect(flag.color, code).toMatch(/^(#[0-9a-f]{3,6}|[a-z]+)$/i)
    }
  })

  it('finds a flag by its code or its name', () => {
    expect(searchFlags('CH')).toContain('ch')
    expect(searchFlags('switzerland')).toEqual(['ch'])
    expect(searchFlags('united')).toEqual(expect.arrayContaining(['us', 'gb', 'ae', 'un']))
    expect(flagName('eu')).toMatch(/European Union|EU/)
  })
})
