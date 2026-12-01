/**
 * What the simple charts take (PLM's pie, bar and line charts, docs/25-apps.md §5.4): points of a label and a value, a
 * unit; and the words a screen reader hears of them.
 */

export interface ChartPoint {
  label: string | number
  value: number
}

/** The colours a chart cycles through: chart-c0 … chart-c9 (charts.css). */
export const CHART_COLOURS = 10

/** A number as a chart shows it: grouped, at most two decimals, with the unit. */
export function chartNumber(value: number, unit?: string | null): string {
  const text = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)
  return unit ? `${text} ${unit}` : text
}

/** "Pie chart, Spending: Food 120 CHF, Rent 900 CHF and 3 more": what a chart shows, for a screen reader. */
export function chartSummary(
  kind: string,
  title: string | null | undefined,
  data: readonly ChartPoint[],
  unit?: string | null,
) {
  const told = data
    .slice(0, 20)
    .map((one) => `${String(one.label)} ${chartNumber(one.value, unit)}`)
    .join(', ')
  const more = data.length > 20 ? ` and ${data.length - 20} more` : ''
  return `${kind} chart${title ? `, ${title}` : ''}: ${told}${more}`
}

/** A share of a total, as the pie's legend writes it. */
export function shareText(value: number, total: number): string {
  if (!(total > 0)) return ''
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format((value / total) * 100)} %`
}

/** The pie's slices as SVG paths on a circle of radius 1 around 0, from the top, clockwise. */
export function pieSlices(data: readonly ChartPoint[]): { index: number; path: string | null; whole: boolean }[] {
  const total = data.reduce((sum, one) => sum + Math.max(0, one.value), 0)
  const slices: { index: number; path: string | null; whole: boolean }[] = []
  let angle = -Math.PI / 2
  data.forEach((one, index) => {
    if (one.value <= 0 || !(total > 0)) return
    if (one.value >= total) {
      slices.push({ index, path: null, whole: true })
      return
    }
    const sweep = (one.value / total) * 2 * Math.PI
    const from = [Math.cos(angle), Math.sin(angle)]
    angle += sweep
    const to = [Math.cos(angle), Math.sin(angle)]
    const path =
      `M0 0L${from[0]!.toFixed(4)} ${from[1]!.toFixed(4)}` +
      `A1 1 0 ${sweep > Math.PI ? 1 : 0} 1 ${to[0]!.toFixed(4)} ${to[1]!.toFixed(4)}Z`
    slices.push({ index, path, whole: false })
  })
  return slices
}

/** The line chart's geometry in its box: points, the three grid values, and which labels fit beneath. */
export function lineLayout(
  data: readonly ChartPoint[],
  box = { width: 320, height: 170, left: 48, right: 10, top: 10, bottom: 24 },
) {
  const values = data.map((one) => one.value)
  let low = Math.min(...values)
  let high = Math.max(...values)
  if (low === high) {
    low -= 1
    high += 1
  }
  const x = (index: number) =>
    box.left +
    (data.length === 1
      ? (box.width - box.left - box.right) / 2
      : (index / (data.length - 1)) * (box.width - box.left - box.right))
  const y = (value: number) => box.top + ((high - value) / (high - low)) * (box.height - box.top - box.bottom)
  const last = data.length - 1
  const step = Math.max(1, Math.ceil(last / 5))
  const labelled: number[] = []
  for (let index = 0; index <= last; index += step) labelled.push(index)
  if (labelled.at(-1) !== last) {
    if (last - labelled.at(-1)! <= step / 2 && labelled.length > 1) labelled.pop()
    labelled.push(last)
  }
  return {
    box,
    grid: [high, (high + low) / 2, low],
    points: data.map((one, index) => ({ x: x(index), y: y(one.value) })),
    labelled,
    x,
    y,
  }
}

/** The bars across: each bar's start and width in percent, the zero line where 0 falls. */
export function barLayout(data: readonly ChartPoint[]) {
  const values = data.map((one) => one.value)
  const least = Math.min(0, ...values)
  const span = Math.max(0, ...values) - least || 1
  const zero = (-least / span) * 100
  return {
    zero,
    negative: least < 0,
    bars: data.map((one) => {
      const width = (Math.abs(one.value) / span) * 100
      return { left: one.value < 0 ? zero - width : zero, width, negative: one.value < 0 }
    }),
  }
}
