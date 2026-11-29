import { shallowRef } from 'vue'
import type { ShareSpec } from '@/api/sync'
import type { FilePipeline } from '@/local/files'
import { createItem } from '@/local/items'
import { repo as appRepo, type Repo } from '@/local/repo'
import type { ItemType } from '@/local/rows'
import {
  SIZES,
  type ImageRequest,
  type ItemRequest,
  type PersonRequest,
  type FileRequest,
  type PlaceRequest,
  type VideoRequest,
} from '@/maps/tools'
import { DEFAULT_VIDEO_SITES, linkTitle, parseLink, videoSiteOf } from '@/maps/videos'

/**
 * The map page's answers to what the canvas' placing tools ask (docs/03 §13.4, doc 01 §12.4): an item tool's *Create
 * new* (title, status, *Share with* preselected – the item and its shares in one batch, offline) or *Add existing*
 * (the dialog marks the items already on the map, they can be added again); a milestone or gate of a project; a
 * project for a timeline; an image – pasted, or picked – stored through the file pipeline (`map_image`, uploaded
 * after the sync); a person of the directory; a video (doc 13 §2.2) – a file uploaded through the pipeline (`map_video`
 * with its poster), or a link of a video site; a file of any type (doc 21 §5, `map_file`, a PDF with its page preview).
 * The canvas adds the element when `place` is called.
 */
export type PendingRequest =
  | { kind: 'item'; request: ItemRequest }
  | { kind: 'milestone'; request: PlaceRequest }
  | { kind: 'project'; request: PlaceRequest }

export interface MapRequestOptions {
  mapId: () => string
  files: Pick<FilePipeline, 'attachFile' | 'attachVideo' | 'attachMapFile'>
  /** `Maps:VideoSites` (none: the server's default). */
  videoSites?: () => readonly string[]
  repo?: Repo
  /** The browser's file chooser (an image); null: cancelled. */
  pickImage: () => Promise<File | null>
  /** The browser's file chooser (any file, doc 21 §5.2); null: cancelled. */
  pickFile?: () => Promise<File | null>
  onError: (error: unknown, summary: string) => void
}

/** An image's size on the map: its own, at most 480 × 360, the aspect kept. */
export function imageSize(width: number | null | undefined, height: number | null | undefined) {
  if (!width || !height || width <= 0 || height <= 0) return { ...SIZES.image }
  const k = Math.min(1, 480 / width, 360 / height)
  return { width: Math.max(16, Math.round(width * k)), height: Math.max(16, Math.round(height * k)) }
}

export function useMapRequests(options: MapRequestOptions) {
  const repo = options.repo ?? appRepo
  const pending = shallowRef<PendingRequest | null>(null)
  /** The person tool's request and the video tool's, each with its own dialog (PlaceMediaDialog.vue). */
  const person = shallowRef<PersonRequest | null>(null)
  const video = shallowRef<VideoRequest | null>(null)
  const uploading = shallowRef(false)
  const sites = () => options.videoSites?.() ?? DEFAULT_VIDEO_SITES

  function settle() {
    pending.value = null
  }

  /** The dialog closed without a choice. */
  function cancel() {
    pending.value?.request.cancel()
    settle()
  }

  /** *Add existing*, a milestone, a project: the chosen id. */
  function place(id: string) {
    const p = pending.value
    if (!p) return
    settle()
    p.request.place(id)
  }

  /** *Create new*: the item (with its shares) on the device, then its card where the user clicked. */
  async function createAndPlace(input: { title: string; statusId: string | null; shares: ShareSpec[] }) {
    const p = pending.value
    if (p?.kind !== 'item') return
    const type: ItemType = p.request.extra.type
    const item = await repo.transaction((tx) => createItem(tx, { type, ...input }))
    settle()
    p.request.place(item.id)
    return item
  }

  async function onRequestImage(request: ImageRequest) {
    let file: File | null = request.extra.file
    try {
      file ??= await options.pickImage()
    } catch {
      file = null
    }
    if (!file) {
      request.cancel()
      return
    }
    uploading.value = true
    try {
      const row = await options.files.attachFile({ mapId: options.mapId() }, file, 'map_image')
      request.place(row.id, imageSize(row.width, row.height))
    } catch (e) {
      request.cancel()
      options.onError(e, 'Image not added')
    } finally {
      uploading.value = false
    }
  }

  /**
   * A file for the map (doc 21 §5.2): picked (the *File* tool), dropped or pasted; stored through the pipeline with a
   * PDF's page preview, offline too, and placed where the user clicked.
   */
  async function onRequestFile(request: FileRequest) {
    let file: File | null = request.extra.file
    try {
      file ??= (await options.pickFile?.()) ?? null
    } catch {
      file = null
    }
    if (!file) {
      request.cancel()
      return
    }
    uploading.value = true
    try {
      const attached = await options.files.attachMapFile(options.mapId(), file)
      request.place({
        fileId: attached.file.id,
        previewFileId: attached.preview?.id ?? null,
        page: attached.page,
        pageCount: attached.pageCount,
        width: attached.width,
        height: attached.height,
        title: attached.title,
        fileName: attached.file.fileName,
        sizeBytes: attached.file.sizeBytes,
      })
    } catch (e) {
      request.cancel()
      options.onError(e, 'File not added')
    } finally {
      uploading.value = false
    }
  }

  function placePerson(personId: string) {
    const r = person.value
    person.value = null
    r?.place(personId)
  }

  function cancelPerson() {
    person.value?.cancel()
    person.value = null
  }

  /** Why a link isn't one PGPM plays; null: it is. */
  function linkProblem(url: string): string | null {
    if (!parseLink(url)) return 'An https link, at most 2,000 characters.'
    if (!sites().length) return 'Video links are turned off on this server.'
    return videoSiteOf(url, sites()) ? null : 'Not a video of a site PGPM plays.'
  }

  /** A link's video, where the user clicked: its host is the title. Answers why not, or null. */
  function placeLink(request: VideoRequest, url: string): string | null {
    const problem = linkProblem(url)
    if (problem) return problem
    const link = url.trim()
    request.place({ fileId: null, url: link, posterFileId: null, durationS: null, title: linkTitle(link) })
    return null
  }

  /** An uploaded video: stored with its poster on the device (offline too), uploaded after the sync. */
  async function placeUpload(request: VideoRequest, file: File) {
    uploading.value = true
    try {
      const attached = await options.files.attachVideo(options.mapId(), file)
      request.place({
        fileId: attached.video.id,
        url: null,
        posterFileId: attached.poster?.id ?? null,
        durationS: attached.durationS,
        title: attached.title,
        width: attached.width,
        height: attached.height,
      })
      return true
    } catch (e) {
      options.onError(e, 'Video not added')
      return false
    } finally {
      uploading.value = false
    }
  }

  /** The video tool, a dropped or pasted file or link: a file or a link goes at once, else the dialog asks. */
  async function onRequestVideo(request: VideoRequest) {
    if (request.extra.file) {
      if (!(await placeUpload(request, request.extra.file))) request.cancel()
      return
    }
    if (request.extra.url) {
      const problem = placeLink(request, request.extra.url)
      if (problem) {
        request.cancel()
        options.onError(new Error(problem), 'Video not added')
      }
      return
    }
    video.value = request
  }

  /** The dialog's file. */
  async function uploadVideo(file: File) {
    const r = video.value
    if (!r) return
    if (await placeUpload(r, file)) video.value = null
  }

  /** The dialog's link: why not, or null (placed). */
  function linkVideo(url: string): string | null {
    const r = video.value
    if (!r) return null
    const problem = placeLink(r, url)
    if (!problem) video.value = null
    return problem
  }

  function cancelVideo() {
    video.value?.cancel()
    video.value = null
  }

  return {
    pending,
    person,
    video,
    uploading,
    cancel,
    place,
    createAndPlace,
    placePerson,
    cancelPerson,
    uploadVideo,
    linkVideo,
    linkProblem,
    cancelVideo,
    onRequestPerson: (request: PersonRequest) => (person.value = request),
    onRequestVideo,
    onRequestItem: (request: ItemRequest) => (pending.value = { kind: 'item', request }),
    onRequestMilestone: (request: PlaceRequest) => (pending.value = { kind: 'milestone', request }),
    onRequestProject: (request: PlaceRequest) => (pending.value = { kind: 'project', request }),
    onRequestImage,
    onRequestFile,
  }
}

export type MapRequests = ReturnType<typeof useMapRequests>
