import { niceStep } from './chartScale'

/**
 * The geometry of the apps' charts (docs/25-apps.md §6.2): scales, stacks, bins, box statistics, the squarified treemap, the
 * sankey's columns and bands, a seeded force layout, the calendar's weeks and a trend line. Pure, so that geometry.test.ts
 * checks it without a browser.
 */

export interface Extent {
  min: number
  max: number
  ticks: number[]
}

const round = (value: number) => Math.round(value * 1e9) / 1e9

/** A round extent that holds `min` and `max` (0 included when `zero`), with about `target` ticks. */
export function niceExtent(min: number, max: number, { target = 4, zero = true } = {}): Extent {
  let low = Number.isFinite(min) ? min : 0
  let high = Number.isFinite(max) ? max : 0
  if (zero) {
    low = Math.min(0, low)
    high = Math.max(0, high)
  }
  if (low === high) {
    if (low === 0) high = 1
    else if (low > 0) low = zero ? 0 : low - Math.abs(low) * 0.1 || low - 1
    else high = zero ? 0 : high + Math.abs(high) * 0.1 || high + 1
  }
  const step = niceStep((high - low) / Math.max(1, target))
  const from = round(Math.floor(round(low / step)) * step)
  const to = round(Math.ceil(round(high / step)) * step)
  const ticks: number[] = []
  for (let v = from; v <= to + step / 1000; v = round(v + step)) ticks.push(v)
  return { min: from, max: to, ticks }
}

/** A linear map from a domain to a range. */
export function linear(domain: readonly [number, number], range: readonly [number, number]) {
  const [d0, d1] = domain
  const [r0, r1] = range
  const span = d1 - d0 || 1
  return (value: number) => r0 + ((value - d0) / span) * (r1 - r0)
}

/** Bands for `count` categories across `size`: each one's start and width, with `padding` (0–1) of each slot between them. */
export function bands(
  count: number,
  size: number,
  padding = 0.25,
): { start: (i: number) => number; width: number; slot: number } {
  const slot = count > 0 ? size / count : size
  const width = Math.max(1, slot * (1 - padding))
  return { start: (i) => i * slot + (slot - width) / 2, width, slot }
}

/**
 * Stacked values per category: for each category and series, where its segment begins and ends. Negative values stack down
 * from 0, positive up; `percent` makes each category's positive total 1.
 */
export function stack(
  rows: readonly (readonly (number | null)[])[],
  percent = false,
): { segments: [number, number][][]; min: number; max: number } {
  let min = 0
  let max = 0
  const segments = rows.map((values) => {
    const total = percent ? values.reduce<number>((sum, v) => sum + Math.abs(v ?? 0), 0) || 1 : 1
    let up = 0
    let down = 0
    return values.map((raw) => {
      const v = (raw ?? 0) / total
      if (v >= 0) {
        const segment: [number, number] = [up, up + v]
        up += v
        max = Math.max(max, up)
        return segment
      }
      const segment: [number, number] = [down + v, down]
      down += v
      min = Math.min(min, down)
      return segment
    })
  })
  return { segments, min, max }
}

/** Bins of a histogram: `count` (or about √n, 5 to 20) bins of one width over the values' range. */
export function histogram(values: readonly number[], count?: number): { from: number; to: number; count: number }[] {
  const finite = values.filter(Number.isFinite)
  if (!finite.length) return []
  const low = Math.min(...finite)
  const high = Math.max(...finite)
  const n = Math.max(1, Math.min(50, count ?? Math.max(5, Math.min(20, Math.round(Math.sqrt(finite.length))))))
  if (low === high) return [{ from: low, to: high, count: finite.length }]
  const width = niceStep((high - low) / n)
  const start = Math.floor(low / width) * width
  const bins: { from: number; to: number; count: number }[] = []
  for (let from = start; from <= high; from = round(from + width))
    bins.push({ from, to: round(from + width), count: 0 })
  for (const v of finite) {
    const i = Math.min(bins.length - 1, Math.floor(round((v - start) / width)))
    bins[i]!.count += 1
  }
  return bins
}

export interface BoxStats {
  min: number
  q1: number
  median: number
  q3: number
  max: number
  outliers: number[]
  count: number
}

function quantile(sorted: readonly number[], q: number): number {
  const at = (sorted.length - 1) * q
  const lo = Math.floor(at)
  const hi = Math.ceil(at)
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo)
}

/** A box plot's figures: quartiles, whiskers at 1.5 × IQR, the values beyond as outliers. Null without values. */
export function boxStats(values: readonly number[]): BoxStats | null {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (!sorted.length) return null
  const q1 = quantile(sorted, 0.25)
  const q3 = quantile(sorted, 0.75)
  const reach = (q3 - q1) * 1.5
  const inside = sorted.filter((v) => v >= q1 - reach && v <= q3 + reach)
  return {
    min: inside[0] ?? sorted[0]!,
    q1,
    median: quantile(sorted, 0.5),
    q3,
    max: inside[inside.length - 1] ?? sorted[sorted.length - 1]!,
    outliers: sorted.filter((v) => v < q1 - reach || v > q3 + reach),
    count: sorted.length,
  }
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * The squarified treemap (Bruls, Huizing, van Wijk): each value's rectangle in `box`, in the order given (sort them largest
 * first for the best ratios). Zero and negative values get none.
 */
export function squarify(values: readonly number[], box: Rect): (Rect | null)[] {
  const out: (Rect | null)[] = values.map(() => null)
  const items = values.map((value, index) => ({ value, index })).filter((i) => i.value > 0)
  const total = items.reduce((sum, i) => sum + i.value, 0)
  if (!total || box.width <= 0 || box.height <= 0) return out
  const scale = (box.width * box.height) / total
  let rest: Rect = { ...box }
  let row: { value: number; index: number }[] = []
  const worst = (list: { value: number }[], side: number) => {
    const areas = list.map((i) => i.value * scale)
    const sum = areas.reduce((a, b) => a + b, 0)
    const hi = Math.max(...areas)
    const lo = Math.min(...areas)
    return Math.max((side * side * hi) / (sum * sum), (sum * sum) / (side * side * lo))
  }
  const lay = (list: { value: number; index: number }[]) => {
    const sum = list.reduce((a, b) => a + b.value * scale, 0)
    const wide = rest.width >= rest.height
    const thickness = wide ? sum / rest.height : sum / rest.width
    let offset = 0
    for (const item of list) {
      const length = (item.value * scale) / thickness
      out[item.index] = wide
        ? { x: rest.x, y: rest.y + offset, width: thickness, height: length }
        : { x: rest.x + offset, y: rest.y, width: length, height: thickness }
      offset += length
    }
    rest = wide
      ? { x: rest.x + thickness, y: rest.y, width: rest.width - thickness, height: rest.height }
      : { x: rest.x, y: rest.y + thickness, width: rest.width, height: rest.height - thickness }
  }
  for (const item of items) {
    const side = Math.min(rest.width, rest.height)
    if (!row.length || worst([...row, item], side) <= worst(row, side)) {
      row.push(item)
    } else {
      lay(row)
      row = [item]
    }
  }
  if (row.length) lay(row)
  return out
}

export interface SankeyNode {
  name: string
  column: number
  value: number
  x: number
  y: number
  height: number
}

export interface SankeyBand {
  from: string
  to: string
  value: number
  path: string
  /** The band's thickness. */
  width: number
}

/**
 * A sankey's layout: each node in the column of its longest path from a source, stacked in its column by value, and each
 * link a band from its source's right side to its target's left. Links in a cycle are dropped (they have no direction to
 * flow in).
 */
export function sankey(
  links: readonly { from: string; to: string; value: number }[],
  size: { width: number; height: number; nodeWidth?: number; gap?: number },
): { nodes: SankeyNode[]; bands: SankeyBand[]; dropped: number } {
  const nodeWidth = size.nodeWidth ?? 12
  const gap = size.gap ?? 10
  const valid = links.filter((l) => l.value > 0 && l.from !== l.to)
  const names = [...new Set(valid.flatMap((l) => [l.from, l.to]))]
  // Columns: longest path from a source, without following a link twice (cycles stop).
  const column = new Map<string, number>(names.map((n) => [n, 0]))
  const kept: typeof valid = []
  let dropped = links.length - valid.length
  for (let pass = 0; pass < names.length; pass++) {
    let changed = false
    for (const l of valid) {
      const next = column.get(l.from)! + 1
      if (next > column.get(l.to)! && next < names.length) {
        column.set(l.to, next)
        changed = true
      }
    }
    if (!changed) break
  }
  for (const l of valid) {
    if (column.get(l.to)! > column.get(l.from)!) kept.push(l)
    else dropped += 1
  }
  const columns = Math.max(...[...column.values()], 0) + 1
  const value = new Map<string, number>()
  for (const n of names) {
    const out = kept.filter((l) => l.from === n).reduce((s, l) => s + l.value, 0)
    const into = kept.filter((l) => l.to === n).reduce((s, l) => s + l.value, 0)
    value.set(n, Math.max(out, into))
  }
  const byColumn = Array.from({ length: columns }, (_, c) => names.filter((n) => column.get(n) === c))
  const scale = Math.min(
    ...byColumn.map((list) => {
      const total = list.reduce((s, n) => s + value.get(n)!, 0)
      return total ? (size.height - gap * Math.max(0, list.length - 1)) / total : Infinity
    }),
  )
  const k = Number.isFinite(scale) ? scale : 1
  const step = columns > 1 ? (size.width - nodeWidth) / (columns - 1) : 0
  const nodes: SankeyNode[] = []
  byColumn.forEach((list, c) => {
    let y = 0
    for (const n of list) {
      const height = Math.max(1, value.get(n)! * k)
      nodes.push({ name: n, column: c, value: value.get(n)!, x: c * step, y, height })
      y += height + gap
    }
  })
  const node = new Map(nodes.map((n) => [n.name, n]))
  const outAt = new Map(nodes.map((n) => [n.name, n.y]))
  const inAt = new Map(nodes.map((n) => [n.name, n.y]))
  const bands: SankeyBand[] = kept.map((l) => {
    const a = node.get(l.from)!
    const b = node.get(l.to)!
    const width = Math.max(1, l.value * k)
    const y0 = outAt.get(a.name)! + width / 2
    const y1 = inAt.get(b.name)! + width / 2
    outAt.set(a.name, outAt.get(a.name)! + width)
    inAt.set(b.name, inAt.get(b.name)! + width)
    const x0 = a.x + nodeWidth
    const x1 = b.x
    const mid = (x0 + x1) / 2
    const f = (n: number) => Math.round(n * 100) / 100
    return {
      from: l.from,
      to: l.to,
      value: l.value,
      width,
      path: `M${f(x0)},${f(y0)}C${f(mid)},${f(y0)} ${f(mid)},${f(y1)} ${f(x1)},${f(y1)}`,
    }
  })
  return { nodes, bands, dropped }
}

/** A small, seeded random generator (mulberry32): the same seed, the same layout. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface Placed {
  id: string
  x: number
  y: number
}

/**
 * A force layout (Fruchterman–Reingold, a fixed number of cooling steps): nodes repel, edges pull, all within the box.
 * Seeded by the node ids, so the same graph always lands the same way.
 */
export function forceLayout(
  nodes: readonly { id: string }[],
  edges: readonly { from: string; to: string }[],
  size: { width: number; height: number },
  iterations = 200,
): Placed[] {
  const n = nodes.length
  if (!n) return []
  const seed = [...nodes.map((x) => x.id).join('|')].reduce(
    (h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619),
    2166136261,
  )
  const random = seeded(seed)
  const { width, height } = size
  const area = width * height
  const k = Math.sqrt(area / n) * 0.75
  const pos = nodes.map(() => ({ x: width * (0.2 + random() * 0.6), y: height * (0.2 + random() * 0.6) }))
  const index = new Map(nodes.map((x, i) => [x.id, i]))
  const links = edges
    .map((e) => [index.get(e.from), index.get(e.to)] as const)
    .filter(
      (pair): pair is readonly [number, number] =>
        pair[0] !== undefined && pair[1] !== undefined && pair[0] !== pair[1],
    )
  let temperature = width / 10
  for (let step = 0; step < iterations; step++) {
    const move = pos.map(() => ({ x: 0, y: 0 }))
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i]!.x - pos[j]!.x
        let dy = pos[i]!.y - pos[j]!.y
        let distance = Math.hypot(dx, dy)
        if (distance < 0.01) {
          dx = random() - 0.5
          dy = random() - 0.5
          distance = 0.01
        }
        const force = (k * k) / distance
        move[i]!.x += (dx / distance) * force
        move[i]!.y += (dy / distance) * force
        move[j]!.x -= (dx / distance) * force
        move[j]!.y -= (dy / distance) * force
      }
    }
    for (const [a, b] of links) {
      const dx = pos[a]!.x - pos[b]!.x
      const dy = pos[a]!.y - pos[b]!.y
      const distance = Math.max(0.01, Math.hypot(dx, dy))
      const force = (distance * distance) / k
      move[a]!.x -= (dx / distance) * force
      move[a]!.y -= (dy / distance) * force
      move[b]!.x += (dx / distance) * force
      move[b]!.y += (dy / distance) * force
    }
    for (let i = 0; i < n; i++) {
      const length = Math.max(0.01, Math.hypot(move[i]!.x, move[i]!.y))
      const limited = Math.min(length, temperature)
      pos[i]!.x = Math.min(width - 12, Math.max(12, pos[i]!.x + (move[i]!.x / length) * limited))
      pos[i]!.y = Math.min(height - 12, Math.max(12, pos[i]!.y + (move[i]!.y / length) * limited))
    }
    temperature *= 0.97
  }
  return nodes.map((x, i) => ({ id: x.id, x: Math.round(pos[i]!.x * 10) / 10, y: Math.round(pos[i]!.y * 10) / 10 }))
}

/** The days from `from` to `to` (`YYYY-MM-DD`) as weeks of seven, Monday first; a day outside the range is null. */
export function calendarWeeks(from: string, to: string): (string | null)[][] {
  const start = new Date(`${from}T12:00:00Z`)
  const end = new Date(`${to}T12:00:00Z`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return []
  const monday = new Date(start)
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7))
  const weeks: (string | null)[][] = []
  for (let at = monday; at <= end && weeks.length < 60;) {
    const week: (string | null)[] = []
    for (let d = 0; d < 7; d++) {
      const text = at.toISOString().slice(0, 10)
      week.push(at < start || at > end ? null : text)
      at = new Date(at)
      at.setUTCDate(at.getUTCDate() + 1)
    }
    weeks.push(week)
  }
  return weeks
}

/** The least-squares line through points: its slope and intercept; null for fewer than two distinct x. */
export function trend(points: readonly { x: number; y: number }[]): { slope: number; intercept: number } | null {
  const n = points.length
  if (n < 2) return null
  const mx = points.reduce((s, p) => s + p.x, 0) / n
  const my = points.reduce((s, p) => s + p.y, 0) / n
  const sxx = points.reduce((s, p) => s + (p.x - mx) ** 2, 0)
  if (!sxx) return null
  const sxy = points.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0)
  const slope = sxy / sxx
  return { slope, intercept: my - slope * mx }
}

/** Days between two `YYYY-MM-DD` (or ISO) dates. */
export function dayNumber(text: string): number {
  const at = Date.parse(text.length === 10 ? `${text}T00:00:00Z` : text)
  return Number.isNaN(at) ? NaN : Math.floor(at / 86400000)
}

/** A day number as `YYYY-MM-DD`. */
export const dayText = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10)

/** Points on a circle for the radar's axes: angle 0 at the top, clockwise. */
export function polar(cx: number, cy: number, radius: number, index: number, count: number) {
  const angle = -Math.PI / 2 + (2 * Math.PI * index) / Math.max(1, count)
  return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) }
}

/** An arc of a ring (gauge, donut): from `a0` to `a1` radians, 0 at the top, clockwise. */
export function arc(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string {
  const p = (r: number, a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)]
  const large = a1 - a0 > Math.PI ? 1 : 0
  const [x0, y0] = p(r1, a0)
  const [x1, y1] = p(r1, a1)
  const [x2, y2] = p(r0, a1)
  const [x3, y3] = p(r0, a0)
  const f = (n: number) => Math.round(n * 100) / 100
  return (
    `M${f(x0!)},${f(y0!)}A${r1},${r1} 0 ${large} 1 ${f(x1!)},${f(y1!)}` +
    `L${f(x2!)},${f(y2!)}A${r0},${r0} 0 ${large} 0 ${f(x3!)},${f(y3!)}Z`
  )
}
