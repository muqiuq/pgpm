import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { describeVideo, posterSize, posterTime, type DescribeEnvironment, type VideoLike } from './videos'

/** A `<video>` that answers as a browser does for a file of this duration and size (jsdom plays nothing). */
class FakeVideo implements VideoLike {
  muted = false
  preload = 'none'
  playsInline = false
  videoWidth = 0
  videoHeight = 0
  duration = Number.NaN
  seeks: number[] = []
  removed = false
  private listeners = new Map<string, (() => void)[]>()
  private time = 0

  constructor(
    private readonly file: { duration: number; width: number; height: number; headerDuration?: boolean } | null,
  ) {}

  get src() {
    return ''
  }

  set src(_url: string) {
    queueMicrotask(() => {
      if (!this.file) return this.emit('error')
      this.videoWidth = this.file.width
      this.videoHeight = this.file.height
      this.duration = this.file.headerDuration === false ? Number.POSITIVE_INFINITY : this.file.duration
      this.emit('loadedmetadata')
    })
  }

  get currentTime() {
    return this.time
  }

  set currentTime(t: number) {
    this.seeks.push(t)
    this.time = Math.min(t, this.file?.duration ?? 0)
    queueMicrotask(() => {
      if (this.file && !Number.isFinite(this.duration)) {
        this.duration = this.file.duration
        this.emit('durationchange')
      }
      this.emit('seeked')
    })
  }

  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  removeAttribute() {
    this.removed = true
  }

  load() {}

  private emit(type: string) {
    const list = this.listeners.get(type) ?? []
    this.listeners.set(type, [])
    for (const l of list) l()
  }
}

function environment(video: FakeVideo, drawn: { width: number; height: number; at: number }[] = []) {
  const urls: string[] = []
  const env: DescribeEnvironment = {
    createVideo: () => video,
    createUrl: () => {
      urls.push('blob:video')
      return 'blob:video'
    },
    revokeUrl: (url) => urls.splice(urls.indexOf(url), 1),
    drawFrame: async (v, width, height) => {
      drawn.push({ width, height, at: v.currentTime })
      return new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' })
    },
    timeout: 200,
  }
  return { env, urls, drawn }
}

describe('a video’s poster and duration, made by the browser (doc 13 §2.2)', () => {
  const clip = new Blob([readFileSync(join(__dirname, '..', '..', 'e2e', 'fixtures', 'clip.mp4'))], {
    type: 'video/mp4',
  })

  it('takes the duration and size from the file and a frame a second in, at most 640 px wide', async () => {
    const video = new FakeVideo({ duration: 222.04, width: 1920, height: 1080 })
    const { env, urls, drawn } = environment(video)
    const info = await describeVideo(clip, env)
    expect(info).toMatchObject({ durationS: 222, width: 1920, height: 1080 })
    expect(info.poster?.type).toBe('image/webp')
    expect(drawn).toEqual([{ width: 640, height: 360, at: 1 }])
    expect(video.muted).toBe(true)
    expect(video.removed).toBe(true)
    expect(urls).toEqual([])
  })

  it('finds the duration of a recording whose header has none, and takes a short clip’s frame early', async () => {
    const video = new FakeVideo({ duration: 2.6, width: 320, height: 180, headerDuration: false })
    const { env, drawn } = environment(video)
    const info = await describeVideo(clip, env)
    expect(info.durationS).toBe(2.6)
    expect(video.seeks[0]).toBe(1e9)
    expect(drawn).toEqual([{ width: 320, height: 180, at: 0.26 }])
  })

  it('goes without where the browser can’t read the file', async () => {
    const { env, urls } = environment(new FakeVideo(null))
    expect(await describeVideo(clip, env)).toEqual({ durationS: null, width: null, height: null, poster: null })
    expect(urls).toEqual([])
  })

  it('puts the frame past a black start and keeps the aspect', () => {
    expect(posterTime(null)).toBe(0)
    expect(posterTime(5)).toBe(0.5)
    expect(posterTime(600)).toBe(1)
    expect(posterSize(320, 180)).toEqual({ width: 320, height: 180 })
    expect(posterSize(3840, 2160)).toEqual({ width: 640, height: 360 })
    expect(posterSize(1080, 1920)).toEqual({ width: 640, height: 1138 })
  })
})
