import type { ScreenContext } from './context'

/**
 * Where an app's link goes (docs/25-apps.md §6.1): a PGPM path opens in place, an https URL in a new tab without the
 * opener. Anything else (checked away already) goes nowhere.
 */
export function openTarget(ctx: ScreenContext, target: string): void {
  if (/^\/(?!\/)/.test(target)) ctx.navigate(target)
  else if (/^https:\/\//i.test(target)) window.open(target, '_blank', 'noopener,noreferrer')
}

/** What an https link shows: its host; a PGPM path shows itself. */
export function targetText(target: string): string {
  if (!/^https:\/\//i.test(target)) return target
  try {
    return new URL(target).host
  } catch {
    return target
  }
}
