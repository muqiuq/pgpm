import { describe, expect, it } from 'vitest'
import {
  canStop,
  checkedSeverity,
  duration,
  isOpen,
  outcomeLabel,
  outcomeSeverity,
  percent,
  pretty,
  roleLabel,
  stateLabel,
  stateSeverity,
  tokens,
  usd,
} from './aiFormat'

describe('Administration → AI: what its tabs show (docs/25 §4.7)', () => {
  it('prints bodies as indented JSON, and other text as it is', () => {
    expect(pretty('{"a":1}')).toBe('{\n  "a": 1\n}')
    expect(pretty('data: [DONE]')).toBe('data: [DONE]')
    expect(pretty(null)).toBe('')
  })

  it('prints money as PNMTD does: six decimals below a cent', () => {
    expect(usd(0.0012)).toBe('$0.001200')
    expect(usd(1.5)).toBe('$1.50')
    expect(usd(0)).toBe('$0.00')
    expect(usd(null)).toBe('–')
    expect(percent(0.734)).toBe('73 %')
    expect(percent(null)).toBe('–')
    expect(tokens(1234)).toBe('1.2k')
    expect(tokens(250_000)).toBe('250k')
    expect(tokens(87)).toBe('87')
    expect(tokens(null)).toBe('–')
  })

  it('tags the outcomes with PNMTD’s severities, a Stop as the user’s and thinking out of tokens as a warning', () => {
    expect(outcomeSeverity('ok')).toBe('success')
    expect(outcomeSeverity('invalid_output')).toBe('warn')
    expect(outcomeSeverity('blocked_by_guard')).toBe('warn')
    expect(outcomeSeverity('length')).toBe('warn')
    expect(outcomeSeverity('stopped')).toBe('secondary')
    expect(outcomeSeverity('http_error')).toBe('danger')
    expect(outcomeSeverity('timeout')).toBe('danger')
    expect(outcomeLabel('http_error')).toBe('HTTP error')
    expect(outcomeLabel('length')).toBe('Out of tokens')
    expect(roleLabel('guard')).toBe('Guard (Jev)')
  })

  it('names a run’s state and offers Stop only for an open run, with AI: Manage', () => {
    expect(stateLabel('WaitingClient')).toBe('Waiting for the browser')
    expect(stateSeverity('Done')).toBe('success')
    expect(stateSeverity('Failed')).toBe('danger')
    expect(isOpen('Running')).toBe(true)
    expect(isOpen('WaitingUser')).toBe(false)
    expect(canStop({ state: 'Running' }, true)).toBe(true)
    expect(canStop({ state: 'Queued' }, true)).toBe(true)
    expect(canStop({ state: 'WaitingClient' }, true)).toBe(true)
    expect(canStop({ state: 'Running' }, false)).toBe(false)
    expect(canStop({ state: 'Done' }, true)).toBe(false)
    expect(canStop({ state: 'WaitingUser' }, true)).toBe(false)
    expect(checkedSeverity('clean')).toBe('success')
    expect(checkedSeverity('errors')).toBe('danger')
    expect(checkedSeverity(null)).toBe('secondary')
  })

  it('says how long a run took, or takes so far', () => {
    expect(duration('2026-11-30T10:00:00Z', '2026-11-30T10:00:12Z')).toBe('12 s')
    expect(duration('2026-11-30T10:00:00Z', '2026-11-30T10:01:03Z')).toBe('1 min 3 s')
    expect(duration('2026-11-30T10:00:00Z', '2026-11-30T10:02:00Z')).toBe('2 min')
    expect(duration('2026-11-30T10:00:00Z', null, Date.parse('2026-11-30T10:00:05Z'))).toBe('5 s')
    expect(duration(null, null)).toBe('–')
  })
})
