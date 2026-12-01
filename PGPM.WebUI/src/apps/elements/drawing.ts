/**
 * An app's drawings out here (docs/25-apps.md §5.6; PLM's `js/script/drawing.js`): what a drawing can be told (one table,
 * {@link DRAWING_SPEC}, from which the recorder inside the engine is made too, `sandbox/recorder.js`), the checks of what
 * a run declared, and the playback onto a real canvas in the theme's colours. The canvas element itself is
 * `render/CanvasFigure.vue`. No DOM is touched but by the functions that draw, and only when called.
 */

/** A drawing's limits: its size in its own units, its commands and regions, the drawings a run may make, text lengths. */
export const DRAWING_LIMITS = {
  size: 4000,
  commands: 20000,
  regions: 200,
  drawings: 20,
  text: 1000,
  style: 64,
  dash: 16,
  name: 100,
  label: 200,
} as const

/** Numbers a drawing takes, at the most either way: past that, nothing is on any screen. */
const FAR = 1e7

type ArgKind = 'n' | 'n?' | 't' | 'b?' | 'd'

/**
 * The methods a drawing has: `[name, code, kinds]`, each kind of argument `n` a number, `t` text, `b` true or false, `d` a
 * list of numbers; `?` after one, that it may be left out, and then everything after it. As CanvasRenderingContext2D has
 * them.
 */
const METHODS: readonly (readonly [string, string, readonly ArgKind[]])[] = [
  ['fillRect', 'fr', ['n', 'n', 'n', 'n']],
  ['strokeRect', 'sr', ['n', 'n', 'n', 'n']],
  ['clearRect', 'cr', ['n', 'n', 'n', 'n']],
  ['beginPath', 'bp', []],
  ['closePath', 'cp', []],
  ['moveTo', 'mt', ['n', 'n']],
  ['lineTo', 'lt', ['n', 'n']],
  ['rect', 're', ['n', 'n', 'n', 'n']],
  ['roundRect', 'rr', ['n', 'n', 'n', 'n', 'n?']],
  ['arc', 'ar', ['n', 'n', 'n', 'n', 'n', 'b?']],
  ['arcTo', 'at', ['n', 'n', 'n', 'n', 'n']],
  ['ellipse', 'el', ['n', 'n', 'n', 'n', 'n', 'n', 'n', 'b?']],
  ['quadraticCurveTo', 'qc', ['n', 'n', 'n', 'n']],
  ['bezierCurveTo', 'bc', ['n', 'n', 'n', 'n', 'n', 'n']],
  ['fill', 'fi', []],
  ['stroke', 'sk', []],
  ['clip', 'cl', []],
  ['fillText', 'ft', ['t', 'n', 'n', 'n?']],
  ['strokeText', 'tx', ['t', 'n', 'n', 'n?']],
  ['save', 'sv', []],
  ['restore', 'rs', []],
  ['translate', 'tr', ['n', 'n']],
  ['rotate', 'ro', ['n']],
  ['scale', 'sc', ['n', 'n']],
  ['transform', 'tf', ['n', 'n', 'n', 'n', 'n', 'n']],
  ['setTransform', 'st', ['n', 'n', 'n', 'n', 'n', 'n']],
  ['resetTransform', 'rt', []],
  ['setLineDash', 'ld', ['d']],
]

/** Colours a drawing may name, which follow the theme: the page's own, and the charts' c0 to c9. */
export const THEME_COLOURS = [
  'text',
  'muted',
  'accent',
  'danger',
  'border',
  'background',
  'surface',
  'c0',
  'c1',
  'c2',
  'c3',
  'c4',
  'c5',
  'c6',
  'c7',
  'c8',
  'c9',
] as const

type PropertyKind = 'colour' | 'font' | 'n' | readonly string[]

/** The properties: `[name, code, kind, initial]`. Setting one is a command. */
const PROPERTIES: readonly (readonly [string, string, PropertyKind, string | number])[] = [
  ['fillStyle', 'fs', 'colour', 'text'],
  ['strokeStyle', 'ss', 'colour', 'text'],
  ['lineWidth', 'lw', 'n', 1],
  ['lineCap', 'lc', ['butt', 'round', 'square'], 'butt'],
  ['lineJoin', 'lj', ['miter', 'round', 'bevel'], 'miter'],
  ['globalAlpha', 'ga', 'n', 1],
  ['font', 'fo', 'font', '14px sans-serif'],
  ['textAlign', 'ta', ['start', 'end', 'left', 'right', 'center'], 'start'],
  ['textBaseline', 'tb', ['top', 'hanging', 'middle', 'alphabetic', 'ideographic', 'bottom'], 'alphabetic'],
]

/** What a drawing has not, and why: the call throws at its line, saying so. */
const REFUSED: readonly (readonly [string, string])[] = [
  ['drawImage', 'a drawing has no images, since an app reads none.'],
  ['createPattern', 'a drawing has no images, since an app reads none.'],
  ['getImageData', 'a drawing has no pixels inside the engine: it is drawn after the run, on the screen.'],
  ['putImageData', 'a drawing has no pixels inside the engine: it is drawn after the run, on the screen.'],
  ['createImageData', 'a drawing has no pixels inside the engine: it is drawn after the run, on the screen.'],
  ['isPointInPath', 'a drawing has no pixels inside the engine; a click says its point, and its region.'],
  ['isPointInStroke', 'a drawing has no pixels inside the engine; a click says its point, and its region.'],
  ['measureText', 'the engine knows no font’s widths: leave room, or use textAlign.'],
  ['createLinearGradient', 'a drawing has flat colours only.'],
  ['createRadialGradient', 'a drawing has flat colours only.'],
  ['createConicGradient', 'a drawing has flat colours only.'],
]

/** The whole table, as the engine is handed it (app.ts). */
export const DRAWING_SPEC = { methods: METHODS, properties: PROPERTIES, refused: REFUSED, limits: DRAWING_LIMITS }

// --- checked out here ----------------------------------------------------------------------------------------------

export type DrawingCommand = [string, ...unknown[]]

export interface DrawingRegion {
  name: string
  x: number
  y: number
  width: number
  height: number
  label: string
}

export interface Drawing {
  width: number
  height: number
  commands: DrawingCommand[]
  regions: DrawingRegion[]
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= FAR
const isText = (value: unknown, most: number): value is string => typeof value === 'string' && value.length <= most

const METHOD_BY_CODE = new Map(METHODS.map(([name, code, kinds]) => [code, { name, kinds }]))
const PROPERTY_BY_CODE = new Map(PROPERTIES.map(([name, code, kind]) => [code, { name, kind }]))

/** What is wrong with one argument of a kind, or null. */
function argumentProblem(kind: string, value: unknown): string | null {
  if (kind === 'n') return isNumber(value) ? null : 'a number'
  if (kind === 't') return isText(value, DRAWING_LIMITS.text) ? null : 'text'
  if (kind === 'b') return typeof value === 'boolean' ? null : 'true or false'
  return Array.isArray(value) && value.length <= DRAWING_LIMITS.dash && value.every((one) => isNumber(one) && one >= 0)
    ? null
    : 'a list of lengths'
}

/** What is wrong with one command, as a sentence goes on, or null. */
function commandProblem(command: unknown): string | null {
  if (!Array.isArray(command) || typeof command[0] !== 'string') return 'is no command.'
  const [code, ...args] = command as [string, ...unknown[]]
  const method = METHOD_BY_CODE.get(code)
  if (method) {
    const required = method.kinds.filter((kind) => kind.length === 1).length
    if (args.length < required || args.length > method.kinds.length) {
      return `(${method.name}) has the wrong number of arguments.`
    }
    const index = args.findIndex((value, i) => argumentProblem(method.kinds[i]![0]!, value))
    return index < 0
      ? null
      : `(${method.name}) wants ${argumentProblem(method.kinds[index]![0]!, args[index])} as its argument ${index + 1}.`
  }
  const property = PROPERTY_BY_CODE.get(code)
  if (!property) return `is ${JSON.stringify(code)}, which no drawing knows.`
  if (args.length !== 1) return `(${property.name}) has the wrong number of values.`
  const [value] = args
  const fine =
    property.kind === 'n'
      ? isNumber(value)
      : property.kind === 'colour' || property.kind === 'font'
        ? isText(value, DRAWING_LIMITS.style)
        : (property.kind as readonly string[]).includes(value as string)
  return fine ? null : `(${property.name}) has a value it cannot be.`
}

/** One region as kept, or null for one that is none. */
function regionOf(raw: unknown): DrawingRegion | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!isText(r.name, DRAWING_LIMITS.name) || !r.name) return null
  if (![r.x, r.y, r.width, r.height].every(isNumber) || (r.width as number) <= 0 || (r.height as number) <= 0)
    return null
  const label = isText(r.label, DRAWING_LIMITS.label) && r.label.trim() ? r.label : r.name
  return {
    name: r.name,
    x: r.x as number,
    y: r.y as number,
    width: r.width as number,
    height: r.height as number,
    label,
  }
}

/**
 * A drawing as a run declared it, checked: `{ drawing, problem }`, the drawing with only what a drawing has, or null with
 * what is wrong with it, as a sentence goes on.
 */
export function checkDrawing(raw: unknown): { drawing: Drawing | null; problem: string | null } {
  const refused = (problem: string) => ({ drawing: null, problem })
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return refused('its drawing must be one pgpm.drawing() made.')
  const r = raw as Record<string, unknown>
  const sized = (value: unknown) => isNumber(value) && value >= 1 && value <= DRAWING_LIMITS.size
  if (!sized(r.width) || !sized(r.height)) {
    return refused(`its drawing must be from 1 to ${DRAWING_LIMITS.size} units each way.`)
  }
  const commands = Array.isArray(r.commands) ? (r.commands as unknown[]) : null
  if (!commands) return refused('its drawing has no commands.')
  if (commands.length > DRAWING_LIMITS.commands) {
    return refused(`its drawing has more than ${DRAWING_LIMITS.commands} commands.`)
  }
  for (let i = 0; i < commands.length; i++) {
    const problem = commandProblem(commands[i])
    if (problem) return refused(`its drawing’s command ${i + 1} ${problem}`)
  }
  const listed = r.regions === undefined ? [] : r.regions
  if (!Array.isArray(listed) || listed.length > DRAWING_LIMITS.regions) {
    return refused('its drawing’s regions are not a list of at most 200.')
  }
  const regions = listed.map(regionOf)
  const broken = regions.indexOf(null)
  if (broken >= 0) return refused(`its drawing’s region ${broken + 1} is not a named rectangle.`)
  return {
    drawing: {
      width: r.width as number,
      height: r.height as number,
      commands: commands as DrawingCommand[],
      regions: regions as DrawingRegion[],
    },
    problem: null,
  }
}

/** A canvas click's point (PLM's): the canvas, where in it, and the named region hit. */
export interface CanvasPoint {
  canvas: string
  x: number
  y: number
  region: string | null
}

/** A chart click's point (P32, docs/25-apps.md §6.2): the chart's title, the series' key, the mark's label, value and id. */
export interface ChartPoint {
  chart: string
  series: string | null
  label: string | number | null
  value: number | null
  id: string | null
}

/** What `pgpm.point` holds in a press: a canvas's click or a chart's. */
export type Point = CanvasPoint | ChartPoint

/**
 * A click's point, as a run is handed it: `{ canvas, x, y, region }` (a canvas) or `{ chart, series, label, value, id }`
 * (a chart), its texts bounded; null for none or anything else.
 */
export function normalisePoint(value: unknown): Point | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  if (typeof v.chart === 'string' && !('canvas' in v)) {
    if (!isText(v.chart, DRAWING_LIMITS.label)) return null
    const text = (t: unknown) => (isText(t, DRAWING_LIMITS.label) ? t : null)
    return {
      chart: v.chart,
      series: text(v.series),
      label: isNumber(v.label) ? v.label : text(v.label),
      value: isNumber(v.value) ? v.value : null,
      id: isNumber(v.id) ? String(v.id) : text(v.id),
    }
  }
  if (!isText(v.canvas, DRAWING_LIMITS.name) || !v.canvas) return null
  if (!isNumber(v.x) || !isNumber(v.y)) return null
  return {
    canvas: v.canvas,
    x: v.x,
    y: v.y,
    region: isText(v.region, DRAWING_LIMITS.name) && v.region ? v.region : null,
  }
}

// --- played back -----------------------------------------------------------------------------------------------------

/** The charts' colours, c0 to c9, as charts.css has them (light); the dark ones come from the page. */
export const CHART_COLOURS = [
  '#3b59a5',
  '#e07b39',
  '#2f9e8f',
  '#c2415d',
  '#7a5cc2',
  '#c99a1f',
  '#3d8fd1',
  '#8a6a4d',
  '#5c9e3f',
  '#8c8c8c',
] as const

export type Colours = Record<string, string>

const charts = Object.fromEntries(CHART_COLOURS.map((colour, index) => [`c${index}`, colour]))

/** The light theme's colours: what a drawing is played in for a picture on white. */
export const LIGHT_COLOURS: Colours = {
  text: '#0f172a',
  muted: '#334155',
  accent: '#3b59a5',
  danger: '#b91c1c',
  border: '#cbd5e1',
  background: '#f1f5f9',
  surface: '#ffffff',
  ...charts,
}

/** The theme's colours as the page has them now, light or dark: PGPM's tokens and the chart tokens (charts.css). */
export function themeColours(root: Element = document.documentElement): Colours {
  const style = getComputedStyle(root)
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  const out: Colours = {
    text: read('--pgpm-text', LIGHT_COLOURS.text!),
    muted: read('--pgpm-muted', LIGHT_COLOURS.muted!),
    accent: read('--p-primary-color', LIGHT_COLOURS.accent!),
    danger: read('--pgpm-fail', LIGHT_COLOURS.danger!),
    border: read('--pgpm-border', LIGHT_COLOURS.border!),
    background: read('--pgpm-bg', LIGHT_COLOURS.background!),
    surface: read('--pgpm-panel', LIGHT_COLOURS.surface!),
  }
  CHART_COLOURS.forEach((colour, index) => {
    out[`c${index}`] = read(`--pgpm-chart-c${index}`, colour)
  })
  return out
}

const FAMILIES = ['sans-serif', 'serif', 'monospace']

/**
 * A font as a drawing gets it: a size in px, bold and italic, and sans-serif, serif or monospace; any other family is
 * sans-serif, so a drawing never asks the browser for a font by name.
 */
export function fontOf(spec: unknown): string {
  let size = 14
  let bold = false
  let italic = false
  let family = 'sans-serif'
  for (const word of String(spec ?? '')
    .toLowerCase()
    .split(/[\s,]+/)) {
    const px = /^(\d+(?:\.\d+)?)px$/.exec(word)
    const bare = word.replace(/["']/g, '')
    if (px) size = Math.min(400, Math.max(1, Number(px[1])))
    else if (word === 'bold' || /^[6-9]00$/.test(word)) bold = true
    else if (word === 'italic') italic = true
    else if (FAMILIES.includes(bare)) family = bare
  }
  return `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${family}`
}

/** The part of a 2D context a drawing uses: a canvas's own, or a stand-in in the tests. */
export type DrawingContext = Pick<CanvasRenderingContext2D, 'setTransform' | 'beginPath' | 'rect'> & {
  setLineDash?: (segments: number[]) => void
  roundRect?: unknown
  [key: string]: unknown
}

/**
 * A drawing played onto a 2D context: from a clean state, at `scale` device pixels a unit, the theme's colours by name
 * from `colours`. Only the context is touched.
 */
export function playDrawing(
  ctx: DrawingContext,
  drawing: Drawing,
  { colours = LIGHT_COLOURS, scale = 1 }: { colours?: Colours; scale?: number } = {},
): void {
  const colour = (value: unknown) =>
    typeof value === 'string' && Object.hasOwn(colours, value) ? colours[value] : value
  const base = (a: number, b: number, c: number, d: number, e: number, f: number) =>
    ctx.setTransform(a * scale, b * scale, c * scale, d * scale, e * scale, f * scale)
  base(1, 0, 0, 1, 0, 0)
  for (const [name, , kind, initial] of PROPERTIES) {
    ctx[name] = kind === 'colour' ? colour(initial) : kind === 'font' ? fontOf(initial) : initial
  }
  ctx.setLineDash?.([])
  ctx.beginPath()
  for (const [code, ...args] of drawing.commands) {
    const property = PROPERTY_BY_CODE.get(code)
    if (property) {
      ctx[property.name] =
        property.kind === 'colour' ? colour(args[0]) : property.kind === 'font' ? fontOf(args[0]) : args[0]
      continue
    }
    const method = METHOD_BY_CODE.get(code)
    if (!method) continue
    const numbers = args as number[]
    if (method.name === 'setTransform') base(...(numbers as [number, number, number, number, number, number]))
    else if (method.name === 'resetTransform') base(1, 0, 0, 1, 0, 0)
    else if (method.name === 'roundRect' && typeof ctx.roundRect !== 'function') {
      ctx.rect(...(numbers.slice(0, 4) as [number, number, number, number]))
    } else (ctx[method.name] as (...a: unknown[]) => void)(...args)
  }
}

/** Where a click fell, in the drawing's own units: `{ x, y }`, to hundredths, inside it. */
export function pointFrom(
  drawing: Pick<Drawing, 'width' | 'height'>,
  rect: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  const at = (offset: number, size: number, units: number) => {
    const value = size > 0 ? (offset / size) * units : 0
    return Math.round(Math.min(units, Math.max(0, value)) * 100) / 100
  }
  return {
    x: at(clientX - rect.left, rect.width, drawing.width),
    y: at(clientY - rect.top, rect.height, drawing.height),
  }
}

/** The region a point is in: the one declared last, which is drawn on top; or null. */
export function regionAt(drawing: Pick<Drawing, 'regions'>, x: number, y: number): DrawingRegion | null {
  for (let i = drawing.regions.length - 1; i >= 0; i--) {
    const one = drawing.regions[i]!
    if (x >= one.x && x <= one.x + one.width && y >= one.y && y <= one.y + one.height) return one
  }
  return null
}

/**
 * A drawing on a canvas of its own, off the screen, on `background`: for a PNG to download. At most `most` pixels either
 * way, and at most `scale` a unit.
 */
export function drawingCanvas(
  drawing: Drawing,
  {
    colours = LIGHT_COLOURS,
    background = '#ffffff',
    scale = 2,
    most = 2048,
  }: { colours?: Colours; background?: string; scale?: number; most?: number } = {},
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const factor = Math.min(scale, most / Math.max(drawing.width, drawing.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(drawing.width * factor))
  canvas.height = Math.max(1, Math.round(drawing.height * factor))
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  playDrawing(ctx as unknown as DrawingContext, drawing, { colours, scale: factor })
  return canvas
}

/** The drawing's methods and properties in a few lines, for the API reference. */
export function drawingReference(): string {
  return [
    `Methods: ${METHODS.map(([name]) => name).join(', ')}.`,
    `Properties: ${PROPERTIES.map(([name]) => name).join(', ')}.`,
    `Not offered: ${REFUSED.map(([name]) => name).join(', ')}.`,
  ].join('\n')
}
