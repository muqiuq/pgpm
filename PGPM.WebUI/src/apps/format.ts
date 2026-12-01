import type { FormatRules } from './sandbox/app'

/**
 * The user's formats for the engine (docs/25-apps.md §5.3): QuickJS has no `Intl`, so the page works out the rules from
 * the browser's and hands them in; `pgpm.format.*` writes numbers, money and dates by them, so that text built in code
 * matches what the elements show. Also the time a run is handed: today and now in the user's time zone.
 */

/** The rules of a language, from Intl. */
export function formatRules(language?: string, currency = 'CHF'): FormatRules {
  const parts = new Intl.NumberFormat(language, { useGrouping: true, minimumFractionDigits: 1 }).formatToParts(12345.6)
  const decimal = parts.find((p) => p.type === 'decimal')?.value ?? '.'
  const group = parts.find((p) => p.type === 'group')?.value ?? ','
  const dateParts = new Intl.DateTimeFormat(language, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date(Date.UTC(2026, 10, 30, 12)))
  const order = dateParts
    .filter((p) => p.type === 'day' || p.type === 'month' || p.type === 'year')
    .map((p) => p.type[0])
    .join('')
  const separator = dateParts.find((p) => p.type === 'literal')?.value ?? '-'
  const months = Array.from({ length: 12 }, (_, m) =>
    new Intl.DateTimeFormat(language, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, m, 15))),
  )
  return {
    decimal,
    group,
    currency,
    dateOrder: order === 'dmy' || order === 'mdy' ? order : 'ymd',
    dateSeparator: separator.trim() || separator,
    months,
  }
}

/** Today (`YYYY-MM-DD`) and now (ISO with the offset) in a time zone. */
export function timeOf(timeZone: string, at = new Date()): { today: string; now: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  )
  const today = `${parts.year}-${parts.month}-${parts.day}`
  const local = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!)
  const offset = Math.round((local - Math.floor(at.getTime() / 1000) * 1000) / 60000)
  const sign = offset < 0 ? '-' : '+'
  const pad = (n: number) => String(Math.abs(n)).padStart(2, '0')
  const now = `${today}T${parts.hour}:${parts.minute}:${parts.second}${sign}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`
  return { today, now }
}

/** The browser's time zone and language. */
export function deviceLocale(): { timeZone: string; language: string } {
  const options = Intl.DateTimeFormat().resolvedOptions()
  return {
    timeZone: options.timeZone || 'UTC',
    language: (typeof navigator !== 'undefined' && navigator.language) || options.locale || 'en',
  }
}

/** A number as a chart or a value shows it: grouped, at most two decimals, with a unit. */
export function chartNumber(value: number, unit?: string | null): string {
  const text = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)
  return unit ? `${text} ${unit}` : text
}
