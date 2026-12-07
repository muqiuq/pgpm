/** A new meeting note's times (doc 32 §9.1): now, rounded down to the half hour, for an hour. */
export function defaultTimes(now = new Date()): { start: string; end: string } {
  const start = new Date(now)
  start.setSeconds(0, 0)
  start.setMinutes(start.getMinutes() < 30 ? 0 : 30)
  return { start: start.toISOString(), end: new Date(start.getTime() + 3_600_000).toISOString() }
}
