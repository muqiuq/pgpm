import type { PDFDocumentProxy } from 'pdfjs-dist'

/**
 * PDFs in the browser (doc 21 §5.3, option B): pdf.js – loaded only when a PDF is added to a map, its page changes, or the
 * viewer opens, never when a map opens – draws a page once into a canvas, kept as a WebP picture (the map shows that,
 * like an image). Within the app's content security policy: its worker is an asset of the app (`worker-src 'self'`),
 * pdf.js 6 evaluates no code from a PDF, `useWasm: false` keeps WebAssembly out (its decoders' JavaScript instead), no
 * scripting, no XFA.
 */

type PdfJs = typeof import('pdfjs-dist')

let library: Promise<PdfJs> | null = null

/** pdf.js and its worker, once per page load. */
export function loadPdfJs(): Promise<PdfJs> {
  library ??= (async () => {
    const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  })().catch((e) => {
    library = null
    throw e
  })
  return library
}

/** Whether the bytes are a PDF: `%PDF-` at their start (never by the name). */
export function isPdfBytes(head: Uint8Array): boolean {
  return head.length >= 5 && String.fromCharCode(...head.subarray(0, 5)) === '%PDF-'
}

/** Whether a file is a PDF, by its first bytes. */
export async function isPdf(file: Blob): Promise<boolean> {
  return isPdfBytes(new Uint8Array(await file.slice(0, 5).arrayBuffer()))
}

/** A PDF opened from its bytes, and how to close it (its worker's resources) when done. */
export interface OpenPdf {
  doc: PDFDocumentProxy
  close: () => Promise<void>
}

export async function openPdf(bytes: ArrayBuffer): Promise<OpenPdf> {
  const pdfjs = await loadPdfJs()
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes.slice(0)),
    useWasm: false,
    enableXfa: false,
    stopAtErrors: false,
  })
  try {
    return { doc: await task.promise, close: () => task.destroy() }
  } catch (e) {
    void task.destroy()
    throw e
  }
}

/** The most a preview has: 1024 px wide, at most 4 megapixels. */
export const previewWidth = 1024
export const previewMaxPixels = 4_000_000

/** A page drawn to a canvas of about `width` px (its proportions kept, at most 4 MP). */
export async function drawPage(
  doc: PDFDocumentProxy,
  pageNumber: number,
  width: number,
  canvas: HTMLCanvasElement = document.createElement('canvas'),
): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(Math.min(Math.max(1, pageNumber), doc.numPages))
  const natural = page.getViewport({ scale: 1 })
  let scale = width / natural.width
  if (natural.width * natural.height * scale * scale > previewMaxPixels)
    scale = Math.sqrt(previewMaxPixels / (natural.width * natural.height))
  const viewport = page.getViewport({ scale })
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser can’t draw a PDF page.')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas, canvasContext: context, viewport }).promise
  page.cleanup()
  return canvas
}

/** A drawn page as a picture: WebP, PNG where the browser can't encode WebP. */
export function canvasPicture(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The page couldn’t be kept as a picture.'))),
      'image/webp',
      0.82,
    ),
  )
}

/** What a PDF's preview is: the picture of the page, its size, and how many pages the PDF has. */
export interface PdfPreview {
  picture: Blob
  width: number
  height: number
  page: number
  pageCount: number
}

/**
 * The preview of a PDF's page (doc 21 §5.3): drawn once, 1024 px wide; null when it can't be drawn (encrypted, broken,
 * too large) – the file is added anyway, with its plain tile.
 */
export async function pdfPreview(bytes: ArrayBuffer, page = 1): Promise<PdfPreview | null> {
  let opened: OpenPdf | null = null
  try {
    opened = await openPdf(bytes)
    const { doc } = opened
    const shown = Math.min(Math.max(1, page), doc.numPages)
    const canvas = await drawPage(doc, shown, previewWidth)
    const picture = await canvasPicture(canvas)
    return { picture, width: canvas.width, height: canvas.height, page: shown, pageCount: doc.numPages }
  } catch (e) {
    console.warn('PGPM: no preview for a PDF', e)
    return null
  } finally {
    void opened?.close()
  }
}
