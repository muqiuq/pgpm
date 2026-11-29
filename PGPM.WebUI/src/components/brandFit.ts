/**
 * The drawer's second line (doc 21 §3.3): one line, the largest font size from 12 px down to 10 px at which it fits the
 * width; still too long at 10 px, an ellipsis. Pure: the measuring comes from the caller (a canvas in the browser).
 */

/** The sizes tried, largest first (px). */
export const brandTextSizes = [12, 11.5, 11, 10.5, 10] as const

export interface BrandFit {
  size: number
  /** Too long even at the smallest size: cut with an ellipsis (the whole text in the tooltip). */
  ellipsis: boolean
}

export function fitBrandText(text: string, width: number, measure: (text: string, px: number) => number): BrandFit {
  for (const size of brandTextSizes) {
    if (measure(text, size) <= width) return { size, ellipsis: false }
  }
  return { size: brandTextSizes[brandTextSizes.length - 1], ellipsis: true }
}

let context: CanvasRenderingContext2D | null | undefined

/**
 * The width of a text in the app's font, by a canvas; where there is none (tests, very old browsers) an estimate of
 * 0.56 em per character.
 */
export function measureBrandText(text: string, px: number): number {
  if (context === undefined) {
    try {
      context = document.createElement('canvas').getContext('2d')
    } catch {
      context = null
    }
  }
  if (!context) return text.length * px * 0.56
  const family = getComputedStyle(document.documentElement).getPropertyValue('--pgpm-font').trim() || 'sans-serif'
  context.font = `500 ${px}px ${family}`
  return context.measureText(text).width
}
