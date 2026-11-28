/**
 * Video elements (doc 13 §2.2): the sites a link may come from and how their players are framed, the defaults of a new
 * element's title, durations for display. The sites are `Maps:VideoSites` (the server's `/api/v1/info`, the same origins
 * its content security policy frames): YouTube's privacy-enhanced player (`https://www.youtube-nocookie.com`) takes links
 * of youtube.com and youtu.be, Vimeo's (`https://player.vimeo.com`) those of vimeo.com, any other origin (Stream on
 * SharePoint) links of its own host, framed as they are. PGPM/Maps/VideoSites.cs checks the same. Pure functions.
 */

/** The server's default `Maps:VideoSites`. */
export const DEFAULT_VIDEO_SITES: readonly string[] = ['https://www.youtube-nocookie.com', 'https://player.vimeo.com']

/** A link at most (the server's limit). */
export const MAX_VIDEO_URL = 2000

/** The upload types (doc 13 §2.2): what browsers play. */
export const VIDEO_TYPES: readonly string[] = ['video/mp4', 'video/webm']

interface KnownSite {
  name: string
  hosts: readonly string[]
  /** The player of a link; null: not a video page of the site. */
  embed: (url: URL) => string | null
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,20}$/

function youtubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase()
  let id: string | null = null
  if (host === 'youtu.be') id = url.pathname.split('/')[1] ?? null
  else if (url.pathname === '/watch') id = url.searchParams.get('v')
  else {
    const match = /^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(url.pathname)
    id = match?.[1] ?? null
  }
  return id && YOUTUBE_ID.test(id) ? id : null
}

/** A start time (`t=90`, `t=1m30s`, `start=90`) in seconds; null without one. */
function startOf(url: URL): number | null {
  const raw = url.searchParams.get('t') ?? url.searchParams.get('start')
  if (!raw) return null
  if (/^\d+$/.test(raw)) return Number(raw)
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw)
  if (!match || !match[0]) return null
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0)
}

const KNOWN: Readonly<Record<string, KnownSite>> = {
  'www.youtube-nocookie.com': {
    name: 'YouTube',
    hosts: [
      'www.youtube-nocookie.com',
      'youtube-nocookie.com',
      'www.youtube.com',
      'youtube.com',
      'm.youtube.com',
      'youtu.be',
    ],
    embed: (url) => {
      const id = youtubeId(url)
      if (!id) return null
      const start = startOf(url)
      return `https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ''}`
    },
  },
  'player.vimeo.com': {
    name: 'Vimeo',
    hosts: ['player.vimeo.com', 'vimeo.com', 'www.vimeo.com'],
    embed: (url) => {
      const match = /^\/(?:video\/)?(\d+)(?:\/([0-9a-f]+))?/.exec(url.pathname)
      if (!match) return null
      const hash = match[2] ?? url.searchParams.get('h')
      return `https://player.vimeo.com/video/${match[1]}${hash ? `?h=${hash}` : ''}`
    },
  },
}

/** A link's site: its name, the player's origin and the player's URL. */
export interface VideoSite {
  name: string
  origin: string
  /** What the side panel frames. */
  embedUrl: string
}

/** A host's name for people: `contoso.sharepoint.com` → `SharePoint`, else the host itself. */
function siteName(host: string): string {
  if (/(^|\.)sharepoint\.com$/i.test(host)) return 'SharePoint'
  if (/(^|\.)microsoftstream\.com$/i.test(host)) return 'Stream'
  return host.replace(/^www\./i, '')
}

/** The link parsed: https, not too long, no credentials; null otherwise. */
export function parseLink(text: string | null | undefined): URL | null {
  const value = text?.trim() ?? ''
  if (!value || value.length > MAX_VIDEO_URL) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}

/**
 * The site of a video link among `sites` (origins); null when the link isn't https, isn't from one of them, or isn't a
 * video page a known site's player plays.
 */
export function videoSiteOf(link: string | null | undefined, sites: readonly string[]): VideoSite | null {
  const url = parseLink(link)
  if (!url) return null
  const host = url.hostname.toLowerCase()
  for (const origin of sites) {
    let site: URL
    try {
      site = new URL(origin)
    } catch {
      continue
    }
    const known = KNOWN[site.hostname.toLowerCase()]
    if (known) {
      if (!known.hosts.includes(host)) continue
      const embedUrl = known.embed(url)
      return embedUrl ? { name: known.name, origin: site.origin, embedUrl } : null
    }
    if (site.hostname.toLowerCase() === host) return { name: siteName(host), origin: site.origin, embedUrl: url.href }
  }
  return null
}

/** A link's tile name without knowing the sites (offline, a site no longer configured): the host's. */
export function linkSiteName(link: string | null | undefined): string {
  const url = parseLink(link)
  if (!url) return 'Video link'
  const host = url.hostname.toLowerCase()
  for (const known of Object.values(KNOWN)) if (known.hosts.includes(host)) return known.name
  return siteName(host)
}

/** A new link's default title: its host (doc 13 §2.2). */
export function linkTitle(link: string): string {
  return parseLink(link)?.hostname.replace(/^www\./i, '') ?? 'Video'
}

/** A new upload's default title: the file's name without its extension. */
export function fileTitle(name: string): string {
  const trimmed = name.trim()
  const dot = trimmed.lastIndexOf('.')
  return (dot > 0 ? trimmed.slice(0, dot) : trimmed) || 'Video'
}

/** `3:42`, `1:02:05`; empty without a duration. */
export function formatDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return ''
  const total = Math.round(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** Whether a file is a video PGPM uploads (by its type, else its extension); the server checks its first bytes. */
export function isVideoFile(file: { name?: string; type?: string }): boolean {
  if (file.type) return VIDEO_TYPES.includes(file.type)
  return /\.(mp4|m4v|webm)$/i.test(file.name ?? '')
}

const VIDEO_BRANDS = new Set([
  'isom',
  'iso2',
  'iso3',
  'iso4',
  'iso5',
  'iso6',
  'iso8',
  'iso9',
  'mp41',
  'mp42',
  'avc1',
  'av01',
])
for (const brand of ['M4V ', 'M4VH', 'M4VP', 'dash', 'mmp4', 'MSNV']) VIDEO_BRANDS.add(brand)
const IMAGE_BRANDS = new Set(['avif', 'avis', 'heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'])

/**
 * The container by the first bytes, as the server checks them (PGPM/Files/VideoCheck.cs): `video/mp4` (an `ftyp` box
 * with a video brand, not HEIC or AVIF), `video/webm` (an EBML header of a WebM); else null.
 */
export function sniffVideo(head: Uint8Array): 'video/mp4' | 'video/webm' | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...head.slice(from, to))
  if (head.length >= 16 && ascii(4, 8) === 'ftyp') {
    const size = ((head[0]! << 24) | (head[1]! << 16) | (head[2]! << 8) | head[3]!) >>> 0
    const brands = [ascii(8, 12)]
    for (let at = 16; at + 4 <= Math.min(head.length, size); at += 4) brands.push(ascii(at, at + 4))
    if (IMAGE_BRANDS.has(brands[0]!)) return null
    return brands.some((b) => VIDEO_BRANDS.has(b)) ? 'video/mp4' : null
  }
  if (head.length >= 8 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    // The DocType element (42 82), its one-byte size, `webm`.
    for (let at = 4; at + 7 <= head.length; at++) {
      if (head[at] === 0x42 && head[at + 1] === 0x82)
        return head[at + 2] === 0x84 && ascii(at + 3, at + 7) === 'webm' ? 'video/webm' : null
    }
  }
  return null
}
