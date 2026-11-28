import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_VIDEO_SITES,
  fileTitle,
  formatDuration,
  isVideoFile,
  linkSiteName,
  linkTitle,
  sniffVideo,
  videoSiteOf,
} from './videos'

const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '..', '..', 'e2e', 'fixtures', name)))

describe('video links (doc 13 §2.2)', () => {
  it('plays YouTube through youtube-nocookie.com and Vimeo in its player', () => {
    for (const link of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    ]) {
      expect(videoSiteOf(link, DEFAULT_VIDEO_SITES), link).toEqual({
        name: 'YouTube',
        origin: 'https://www.youtube-nocookie.com',
        embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      })
    }
    expect(videoSiteOf('https://youtu.be/dQw4w9WgXcQ?t=1m30s', DEFAULT_VIDEO_SITES)?.embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90',
    )
    expect(videoSiteOf('https://vimeo.com/76979871', DEFAULT_VIDEO_SITES)?.embedUrl).toBe(
      'https://player.vimeo.com/video/76979871',
    )
    expect(videoSiteOf('https://vimeo.com/76979871/abc123', DEFAULT_VIDEO_SITES)?.embedUrl).toBe(
      'https://player.vimeo.com/video/76979871?h=abc123',
    )
  })

  it('takes another site’s links of its own host as they are; refuses http, other hosts and non-videos', () => {
    const sites = ['https://contoso.sharepoint.com']
    const stream = 'https://contoso.sharepoint.com/sites/team/_layouts/15/embed.aspx?UniqueId=abc'
    expect(videoSiteOf(stream, sites)).toEqual({ name: 'SharePoint', origin: sites[0], embedUrl: stream })
    expect(videoSiteOf('https://youtu.be/dQw4w9WgXcQ', sites)).toBeNull()
    expect(videoSiteOf('http://youtu.be/dQw4w9WgXcQ', DEFAULT_VIDEO_SITES)).toBeNull()
    expect(videoSiteOf('https://user:pw@youtu.be/dQw4w9WgXcQ', DEFAULT_VIDEO_SITES)).toBeNull()
    expect(videoSiteOf('https://www.youtube.com/channel/xyz', DEFAULT_VIDEO_SITES)).toBeNull()
    expect(videoSiteOf('https://evil.example.com/youtu.be', DEFAULT_VIDEO_SITES)).toBeNull()
    expect(videoSiteOf(`https://youtu.be/${'x'.repeat(2000)}`, DEFAULT_VIDEO_SITES)).toBeNull()
    expect(videoSiteOf('https://youtu.be/dQw4w9WgXcQ', [])).toBeNull()
  })

  it('names a link’s site and titles a new element by the host or the file name', () => {
    expect(linkSiteName('https://youtu.be/x')).toBe('YouTube')
    expect(linkSiteName('https://contoso.sharepoint.com/x')).toBe('SharePoint')
    expect(linkSiteName('nonsense')).toBe('Video link')
    expect(linkTitle('https://www.youtube.com/watch?v=x')).toBe('youtube.com')
    expect(fileTitle('Customer pitch – v2.mp4')).toBe('Customer pitch – v2')
    expect(fileTitle('.mp4')).toBe('.mp4')
  })

  it('formats durations', () => {
    expect(formatDuration(222)).toBe('3:42')
    expect(formatDuration(3725.4)).toBe('1:02:05')
    expect(formatDuration(null)).toBe('')
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('')
  })
})

describe('video files (doc 13 §3)', () => {
  it('knows them by type or extension, and by their first bytes as the server does', () => {
    expect(isVideoFile({ name: 'a.mp4', type: 'video/mp4' })).toBe(true)
    expect(isVideoFile({ name: 'a.mov', type: 'video/quicktime' })).toBe(false)
    expect(isVideoFile({ name: 'clip.webm' })).toBe(true)
    expect(sniffVideo(fixture('clip.mp4').slice(0, 256))).toBe('video/mp4')
    const webm = new Uint8Array([
      0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62,
      0x6d,
    ])
    expect(sniffVideo(webm)).toBe('video/webm')
    const heic = new Uint8Array([0, 0, 0, 24, ...'ftypheic'].map((c) => (typeof c === 'string' ? c.charCodeAt(0) : c)))
    expect(sniffVideo(new Uint8Array([...heic, 0, 0, 0, 0, ...[...'mif1heic'].map((c) => c.charCodeAt(0))]))).toBeNull()
    expect(sniffVideo(new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff, 0, 0]))).toBeNull()
  })
})
