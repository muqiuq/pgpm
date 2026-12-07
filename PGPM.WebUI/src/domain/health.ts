import type { Health } from '@/local/rows'
import { daysBetween } from './milestones'

/**
 * The traffic light (doc 32 §5): its states, how they read, and what a project's milestones suggest. The evaluation is
 * `PGPM/Items/HealthRule.cs` to the letter; both pass `spec/health-vectors.json`.
 */

export const healthStates: readonly { value: Health; label: string; meaning: string; symbol: string }[] = [
  { value: 'green', label: 'Green', meaning: 'On track', symbol: '✓' },
  { value: 'yellow', label: 'Yellow', meaning: 'Needs attention', symbol: '!' },
  { value: 'red', label: 'Red', meaning: 'At risk', symbol: '✕' },
]

/** *Red – At risk*, *Not set*: the tooltip and accessible name; never colour alone (§5.1). */
export function healthText(health: Health | null | undefined): string {
  const state = healthStates.find((s) => s.value === health)
  return state ? `${state.label} – ${state.meaning}` : 'Not set'
}

/** The CSS colour of a state (checked for 3:1 in both themes and High Contrast). */
export function healthColor(health: Health | null | undefined): string {
  return health ? `var(--pgpm-health-${health})` : 'transparent'
}

export interface HealthMilestone {
  title: string
  kind: 'milestone' | 'gate'
  status: 'planned' | 'in_progress' | 'done' | 'cancelled'
  dueDate: string | null
  decision: string | null
  decidedAt: string | null
  /** The Definition of Done: done of counted (the n/a ones left out). */
  dodDone: number
  dodCounted: number
}

export const RED_AFTER_DAYS = 14
export const GATE_SOON_DAYS = 7

const daysText = (days: number) => (days === 1 ? '1 day' : `${days} days`)
const ratio = (m: HealthMilestone) => (m.dodCounted > 0 ? m.dodDone / m.dodCounted : 1)
const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * The suggestion (§5.1), with its reason. Red: the latest gate decision a no-go, two or more milestones overdue, or one
 * more than 14 days; yellow: one overdue, or a gate due within 7 days with less than half its Definition of Done; green
 * otherwise. Cancelled ones don't count; none left: `null`, nothing to evaluate. `today` as `yyyy-mm-dd`.
 */
export function evaluateHealth(
  milestones: readonly HealthMilestone[],
  today: string,
): { health: Health | null; reason: string } {
  const live = milestones.filter((m) => m.status !== 'cancelled')
  if (!live.length) return { health: null, reason: 'No milestones to evaluate' }
  const decided = live
    .filter((m) => m.kind === 'gate' && m.decision && m.decision !== 'pending' && m.decidedAt)
    .sort((a, b) => Date.parse(b.decidedAt!) - Date.parse(a.decidedAt!))
  if (decided[0]?.decision === 'no_go') return { health: 'red', reason: `Gate "${decided[0].title}" was decided no-go` }
  const overdue = live
    .filter((m) => m.status !== 'done' && !!m.dueDate && m.dueDate < today)
    .map((m) => ({ title: m.title, days: daysBetween(m.dueDate!, today) }))
    .sort((a, b) => b.days - a.days || ordinal(a.title, b.title))
  if (overdue.length >= 2)
    return {
      health: 'red',
      reason: `${overdue.length} milestones overdue: ${overdue.map((o) => `"${o.title}" (${daysText(o.days)})`).join(', ')}`,
    }
  if (overdue.length === 1) {
    const { title, days } = overdue[0]!
    return { health: days > RED_AFTER_DAYS ? 'red' : 'yellow', reason: `"${title}" is ${daysText(days)} overdue` }
  }
  const soon = live
    .filter((m) => {
      if (m.kind !== 'gate' || m.status === 'done' || !m.dueDate || m.dueDate < today) return false
      return daysBetween(today, m.dueDate) <= GATE_SOON_DAYS && ratio(m) < 0.5
    })
    .sort((a, b) => ordinal(a.dueDate!, b.dueDate!) || ordinal(a.title, b.title))[0]
  if (soon) {
    const days = daysBetween(today, soon.dueDate!)
    const when = days === 0 ? 'today' : `in ${daysText(days)}`
    return {
      health: 'yellow',
      reason: `Gate "${soon.title}" is due ${when} with its Definition of Done at ${Math.round(ratio(soon) * 100)} %`,
    }
  }
  return { health: 'green', reason: 'No milestone is overdue' }
}
