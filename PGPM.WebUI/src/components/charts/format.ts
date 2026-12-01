/**
 * How the charts and the apps' figures write a value (docs/25-apps.md §6): an element's `format`, worked out on the page with
 * Intl in the user's language. The same meanings as `pgpm.format.*` in the engine: a percent is a fraction (0.42 is 42 %),
 * money has no decimals and the instance's currency, a date is `YYYY-MM-DD`.
 */

export const FORMATS = [
  'number',
  'integer',
  'decimal',
  'percent',
  'money',
  'compact',
  'date',
  'datetime',
  'month',
  'days',
  'hours',
] as const

export type FormatName = (typeof FORMATS)[number]

/** `money` or `money:EUR`: the currency after the colon. */
export const isFormat = (value: unknown): boolean =>
  typeof value === 'string' && ((FORMATS as readonly string[]).includes(value) || /^money:[A-Z]{3}$/.test(value))

/** The currency money is written in when the format names none. */
export const DEFAULT_CURRENCY = 'CHF'

function language(): string | undefined {
  return typeof navigator !== 'undefined' ? navigator.language : undefined
}

const day = (text: string) => {
  const at = new Date(`${text.slice(0, 10)}T12:00:00Z`)
  return Number.isNaN(at.getTime()) ? null : at
}

/** A value as the format writes it; an empty string for nothing. Text is shown as it is. */
export function formatValue(value: unknown, format?: unknown, unit?: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  const lang = language()
  const name = typeof format === 'string' ? format : 'number'
  const suffix = typeof unit === 'string' && unit ? ` ${unit}` : ''
  if (name === 'date' || name === 'datetime' || name === 'month') {
    if (typeof value !== 'string') return String(value)
    if (name === 'month') {
      const at = day(`${value.slice(0, 7)}-15`)
      return at ? new Intl.DateTimeFormat(lang, { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(at) : value
    }
    if (name === 'datetime') {
      const at = new Date(value)
      return Number.isNaN(at.getTime())
        ? value
        : new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(at)
    }
    const at = day(value)
    return at ? new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(at) : value
  }
  if (typeof value !== 'number') return String(value)
  if (!Number.isFinite(value)) return String(value)
  if (name === 'percent') {
    return new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 1 }).format(value)
  }
  if (name.startsWith('money')) {
    const currency = name.split(':')[1] ?? DEFAULT_CURRENCY
    try {
      return new Intl.NumberFormat(lang, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value)
    } catch {
      return `${currency} ${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(value)}`
    }
  }
  if (name === 'compact') {
    return new Intl.NumberFormat(lang, { notation: 'compact', maximumFractionDigits: 1 }).format(value) + suffix
  }
  if (name === 'integer') return new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(value) + suffix
  if (name === 'decimal') {
    return new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(value) + suffix
  }
  if (name === 'days') return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(value)} d`
  if (name === 'hours') return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(value)} h`
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(value) + suffix
}

/** A formatter for one element's numbers. */
export const formatterOf =
  (format?: unknown, unit?: unknown) =>
  (value: unknown): string =>
    formatValue(value, format, unit)

/**
 * The class that gives a mark its colour (docs/25 §6): a series colour `c0`…`c9` (`chart-c3`), or a tone `neutral`, `info`,
 * `success`, `warn`, `danger` (`chart-tone-warn`); otherwise the series' place in the cycle.
 */
export function colourClass(name: unknown, index = 0): string {
  if (typeof name === 'string' && /^c\d$/.test(name)) return `chart-${name}`
  if (typeof name === 'string' && (TONES as readonly string[]).includes(name)) return `chart-tone-${name}`
  return `chart-c${((index % 10) + 10) % 10}`
}

export const TONES = ['neutral', 'info', 'success', 'warn', 'danger'] as const
export type Tone = (typeof TONES)[number]

export const isTone = (value: unknown): value is Tone =>
  typeof value === 'string' && (TONES as readonly string[]).includes(value)

/** A colour name an app may give: a tone or a series colour. */
export const isColourName = (value: unknown): boolean =>
  isTone(value) || (typeof value === 'string' && /^c\d$/.test(value))
