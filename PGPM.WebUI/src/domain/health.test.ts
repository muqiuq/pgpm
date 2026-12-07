// @vitest-environment node
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { evaluateHealth, healthText, type HealthMilestone } from './health'

/** spec/health-vectors.json (doc 32 §5.4), shared with the C# tests; run-tests.sh and tools/npm.sh provide ../spec. */
const vectors = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../spec/health-vectors.json', import.meta.url).href), 'utf8'),
) as { cases: { name: string; today: string; milestones: HealthMilestone[]; health: string | null; reason: string }[] }

describe('the traffic light (doc 32 §5)', () => {
  it.each(vectors.cases.map((c) => [c.name, c] as const))('evaluates: %s', (_, c) => {
    expect(evaluateHealth(c.milestones, c.today)).toEqual({ health: c.health, reason: c.reason })
  })

  it('reads with words, never colour alone', () => {
    expect(healthText('red')).toBe('Red – At risk')
    expect(healthText(null)).toBe('Not set')
  })
})
