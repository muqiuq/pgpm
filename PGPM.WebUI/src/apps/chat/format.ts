/** "14:02": a message's time of day, in the user's own way. */
export function clock(at: string): string {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

/** "$0.04"; below a cent with its digits ("$0.0021", PNMTD's `usd`); nothing for nothing. */
export function usd(cost: number): string {
  if (!cost) return ''
  if (cost < 0.01) return `$${cost.toFixed(4).replace(/0+$/, '')}`
  return `$${cost.toFixed(2)}`
}

/** The thinking levels as the select names them. */
export const EFFORT_LABELS: Record<string, string> = {
  none: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
}

/** "1:05" for 65 s. */
export function elapsed(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
