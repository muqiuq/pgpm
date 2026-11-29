import { toBase64 } from '@/local/images'
import { settingsLimits } from '@/local/settings'

/**
 * The own logo, prepared in the browser (doc 21 §3.2) as every image is: scaled down to fit 464 × 96 px – twice the room
 * the drawer gives it –, never up; WebP (PNG where the browser can't encode WebP), transparency kept, at most 64 KB.
 */

/** The size the logo is drawn at: within the box, its proportions kept, never larger than it is. */
export function logoSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, settingsLimits.logoWidth / width, settingsLimits.logoHeight / height)
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export class LogoError extends Error {}

const accepted = ['image/png', 'image/jpeg', 'image/webp']

function encode(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/** The logo's bytes as base64, ready for `PUT /api/v1/config/settings/logo`. */
export async function prepareLogo(file: File): Promise<string> {
  if (!accepted.includes(file.type)) throw new LogoError('A logo is a PNG, JPEG or WebP image.')
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new LogoError('The image can’t be read.')
  }
  const size = logoSize(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new LogoError('This browser can’t prepare images.')
  context.drawImage(bitmap, 0, 0, size.width, size.height)
  bitmap.close()
  for (const quality of [0.92, 0.85, 0.75, 0.6]) {
    const blob = await encode(canvas, 'image/webp', quality)
    if (blob?.type === 'image/webp' && blob.size <= settingsLimits.logoBytes) {
      return toBase64(new Uint8Array(await blob.arrayBuffer()))
    }
    if (blob && blob.type !== 'image/webp') break
  }
  const png = await encode(canvas, 'image/png')
  if (png && png.size <= settingsLimits.logoBytes) return toBase64(new Uint8Array(await png.arrayBuffer()))
  throw new LogoError(
    `The logo is more than ${settingsLimits.logoBytes / 1024} KB even made smaller: try a simpler image.`,
  )
}
