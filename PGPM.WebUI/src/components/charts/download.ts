import type { InjectionKey } from 'vue'

/**
 * A chart's downloads (docs/25-apps.md §6.2): its SVG with the colours its classes give it written into it (so that the file
 * looks the same outside PGPM), a PNG drawn from that SVG at twice the size on the theme's panel colour, and its table as
 * CSV. Nothing leaves the device: each is a file the browser saves.
 */

const STYLED = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'opacity',
  'fill-opacity',
  'font-size',
  'font-weight',
  'font-family',
]

/** The SVG as a standalone file: each element's computed paint written as attributes. */
export function standaloneSvg(svg: SVGSVGElement): string {
  const copy = svg.cloneNode(true) as SVGSVGElement
  const from = [svg, ...Array.from(svg.querySelectorAll('*'))]
  const to = [copy, ...Array.from(copy.querySelectorAll('*'))]
  from.forEach((element, i) => {
    const style = getComputedStyle(element)
    const target = to[i] as Element
    for (const key of STYLED) {
      const value = style.getPropertyValue(key)
      if (value) target.setAttribute(key, value)
    }
    target.removeAttribute('class')
  })
  const box = svg.getBoundingClientRect()
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  if (!copy.getAttribute('width')) copy.setAttribute('width', String(Math.round(box.width) || 640))
  if (!copy.getAttribute('height')) copy.setAttribute('height', String(Math.round(box.height) || 320))
  return new XMLSerializer().serializeToString(copy)
}

/** Saves a file under a name. */
export function save(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** A PNG of an SVG, at `scale`, on `background`. */
export async function pngOf(
  svgText: string,
  width: number,
  height: number,
  background: string,
  scale = 2,
): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('The chart could not be drawn as a picture.'))
      image.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const g = canvas.getContext('2d')!
    g.fillStyle = background
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture.'))), 'image/png'),
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A file name from a chart's title: `projects-by-phase`. */
export const fileName = (title: string, fallback = 'chart') =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || fallback

/** The chart's tooltip, which its marks show on hover and on focus. */
export interface ChartTip {
  show(event: Event, text: string): void
  hide(): void
}

export const chartTipKey: InjectionKey<ChartTip> = Symbol('chartTip')
