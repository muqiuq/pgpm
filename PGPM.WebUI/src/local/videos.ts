/**
 * What the file pipeline learns of a map video before it is stored (doc 13 §2.2–§2.3): its duration, its size in pixels,
 * and a poster – a frame at most 640 px wide as WebP (about 50 KB), drawn through a canvas from a `<video>` of the local
 * file (a `blob:` URL, `media-src blob:`). The server transcodes nothing and makes no thumbnails. Where the browser can't
 * decode the file (a codec it doesn't play) the video goes without them: the element shows the neutral tile.
 */

export interface VideoInfo {
  durationS: number | null
  width: number | null
  height: number | null
  /** A WebP (a PNG where the browser writes no WebP); null when no frame could be drawn. */
  poster: Blob | null
}

/** The videos' part of the pipeline, replaceable in the tests (jsdom plays no video). */
export interface VideoTools {
  describe(video: Blob): Promise<VideoInfo>
}

/** The poster's width at most. */
export const POSTER_MAX_WIDTH = 640

/** How long the browser gets to read the file's header and a frame. */
const TIMEOUT_MS = 15_000

const none: VideoInfo = { durationS: null, width: null, height: null, poster: null }

/** The parts of a `<video>` the description uses (a fake in the tests). */
export interface VideoLike {
  src: string
  muted: boolean
  preload: string
  playsInline?: boolean
  currentTime: number
  readonly duration: number
  readonly videoWidth: number
  readonly videoHeight: number
  addEventListener(type: string, listener: () => void, options?: { once?: boolean }): void
  removeAttribute(name: string): void
  load(): void
}

export interface DescribeEnvironment {
  createVideo(): VideoLike
  /** Draws the video's current frame at this size and encodes it; null where the browser can't. */
  drawFrame(video: VideoLike, width: number, height: number): Promise<Blob | null>
  createUrl(blob: Blob): string
  revokeUrl(url: string): void
  timeout?: number
}

/** The next of these events, or null on `error` or after the timeout. */
function next(video: VideoLike, events: readonly string[], timeout: number): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (value: string | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), timeout)
    for (const type of events) video.addEventListener(type, () => finish(type), { once: true })
    video.addEventListener('error', () => finish(null), { once: true })
  })
}

/** Where the poster's frame is taken: a second in (past a black start), within the first tenth of a short clip. */
export function posterTime(durationS: number | null): number {
  if (!durationS || !Number.isFinite(durationS)) return 0
  return Math.min(1, durationS / 10)
}

/** The poster's size: the video's, at most 640 wide (the aspect kept). */
export function posterSize(width: number, height: number): { width: number; height: number } {
  const k = Math.min(1, POSTER_MAX_WIDTH / width)
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

/** The description through the given environment (the browser's in {@link browserVideos}). */
export async function describeVideo(blob: Blob, env: DescribeEnvironment): Promise<VideoInfo> {
  const timeout = env.timeout ?? TIMEOUT_MS
  const url = env.createUrl(blob)
  const video = env.createVideo()
  try {
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    const loaded = next(video, ['loadedmetadata'], timeout)
    video.src = url
    if (!(await loaded)) return none
    let duration = Number.isFinite(video.duration) ? video.duration : null
    if (duration === null) {
      // A recording without its duration in the header (MediaRecorder's WebM): seeking far makes the browser find it.
      const known = next(video, ['durationchange', 'seeked'], timeout)
      video.currentTime = 1e9
      await known
      duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null
    }
    const width = video.videoWidth || null
    const height = video.videoHeight || null
    let poster: Blob | null = null
    if (width && height) {
      const seeked = next(video, ['seeked'], timeout)
      video.currentTime = posterTime(duration)
      if (await seeked) {
        const size = posterSize(width, height)
        poster = await env.drawFrame(video, size.width, size.height).catch(() => null)
      }
    }
    return { durationS: duration === null ? null : Math.round(duration * 10) / 10, width, height, poster }
  } finally {
    video.removeAttribute('src')
    try {
      video.load()
    } catch {
      // A fake, or nothing loaded.
    }
    env.revokeUrl(url)
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/** The browser's: a detached `<video>`, a canvas, WebP at 0.75 (PNG where the browser writes no WebP). */
export const browserVideos: VideoTools = {
  describe: (video) => {
    if (typeof document === 'undefined') return Promise.resolve(none)
    return describeVideo(video, {
      createVideo: () => document.createElement('video') as unknown as VideoLike,
      createUrl: (blob) => URL.createObjectURL(blob),
      revokeUrl: (url) => URL.revokeObjectURL(url),
      async drawFrame(source, width, height) {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) return null
        context.drawImage(source as unknown as HTMLVideoElement, 0, 0, width, height)
        const webp = await toBlob(canvas, 'image/webp', 0.75)
        if (webp?.type === 'image/webp') return webp
        return toBlob(canvas, 'image/png', 1)
      },
    })
  },
}
