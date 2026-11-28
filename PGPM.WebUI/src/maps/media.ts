import type { AppInfo } from '@/api/app'
import { DEFAULT_VIDEO_SITES } from './videos'

/**
 * What map videos may be on this server (doc 13 §2.2, `/api/v1/info` `maps`): the players' origins of `Maps:VideoSites`
 * and `Files:MaxVideoBytes`. The last answer is kept, so that an offline start knows them too; before any answer, the
 * server's defaults. The server checks both again.
 */

export interface MapMedia {
  videoSites: readonly string[]
  maxVideoBytes: number
}

const key = 'pgpm.mapMedia'

export const DEFAULT_MAP_MEDIA: MapMedia = { videoSites: DEFAULT_VIDEO_SITES, maxVideoBytes: 500 * 1024 * 1024 }

let remembered: MapMedia | null = null

function stored(): MapMedia | null {
  if (remembered) return remembered
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
    const value = raw ? (JSON.parse(raw) as Partial<MapMedia>) : null
    if (value && Array.isArray(value.videoSites) && typeof value.maxVideoBytes === 'number') {
      remembered = { videoSites: value.videoSites, maxVideoBytes: value.maxVideoBytes }
    }
  } catch {
    // Storage off or damaged: the defaults.
  }
  return remembered
}

/** The server's (and remembered), else the last known, else the defaults. */
export function mapMedia(info: Pick<AppInfo, 'maps'> | null | undefined): MapMedia {
  const maps = info?.maps
  if (maps && Array.isArray(maps.videoSites)) {
    const next: MapMedia = { videoSites: maps.videoSites, maxVideoBytes: maps.maxVideoBytes }
    const known = stored()
    if (!known || JSON.stringify(known) !== JSON.stringify(next)) {
      remembered = next
      try {
        localStorage.setItem(key, JSON.stringify(next))
      } catch {
        // Not kept: the next start asks again.
      }
    }
    return next
  }
  return stored() ?? DEFAULT_MAP_MEDIA
}
