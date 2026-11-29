import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { PgpmDb } from '@/local/db'
import type { FilePipeline } from '@/local/files'
import { Repo } from '@/local/repo'
import type { FileRow, Stored } from '@/local/rows'
import type { ImageRequest, ItemRequest, PersonRequest, PlaceRequest, VideoRequest } from '@/maps/tools'
import { memoryDb } from '@/test/memoryDb'
import { imageSize, useMapRequests } from './mapRequests'

function request<E>(extra: E) {
  return {
    at: { x: 10, y: 20 },
    place: vi.fn(),
    cancel: vi.fn(),
    onMap: new Set<string>(['already']),
    extra,
  }
}

describe('the map page’s answers to the placing tools (doc 01 §12.4)', () => {
  let db: PgpmDb
  let repo: Repo

  beforeEach(() => {
    db = memoryDb()
    repo = new Repo({ db: () => db, userId: () => 'u-ana' })
  })
  afterEach(async () => {
    await db.delete()
  })

  function setup(given: Record<string, Mock> = {}, picked: File | null = null, videoSites?: string[]) {
    const errors: string[] = []
    const files = { attachFile: vi.fn(), attachVideo: vi.fn(), attachMapFile: vi.fn(), ...given }
    const requests = useMapRequests({
      mapId: () => 'map-1',
      files: files as unknown as Pick<FilePipeline, 'attachFile' | 'attachVideo' | 'attachMapFile'>,
      repo,
      videoSites: videoSites ? () => videoSites : undefined,
      pickImage: async () => picked,
      pickFile: async () => picked,
      onError: (_e, summary) => errors.push(summary),
    })
    return { requests, files, errors }
  }

  it('creates a new item with its shares in one batch, then places its card', async () => {
    const { requests } = setup()
    const r = request({ type: 'idea' as const }) as unknown as ItemRequest
    requests.onRequestItem(r)
    expect(requests.pending.value?.kind).toBe('item')
    const item = await requests.createAndPlace({
      title: ' Chatbot ',
      statusId: 's-new',
      shares: [{ groupId: 'g1', access: 'edit' }],
    })
    expect(r.place).toHaveBeenCalledWith(item!.id)
    expect(requests.pending.value).toBeNull()
    const outbox = await db.outbox.orderBy('seq').toArray()
    expect(outbox.map((e) => [e.table, e.op])).toEqual([
      ['items', 'insert'],
      ['item_shares', 'insert'],
    ])
    expect(new Set(outbox.map((e) => e.batch)).size).toBe(1)
    expect(outbox[0]!.row).toMatchObject({ type: 'idea', title: 'Chatbot', statusId: 's-new' })
  })

  it('places an existing item (one already on the map too), a milestone, a project; cancels', () => {
    const { requests } = setup()
    const item = request({ type: 'note' as const }) as unknown as ItemRequest
    requests.onRequestItem(item)
    requests.place('already')
    expect(item.place).toHaveBeenCalledWith('already')
    const milestone = request({}) as unknown as PlaceRequest
    requests.onRequestMilestone(milestone)
    expect(requests.pending.value?.kind).toBe('milestone')
    requests.place('m1')
    expect(milestone.place).toHaveBeenCalledWith('m1')
    const project = request({}) as unknown as PlaceRequest
    requests.onRequestProject(project)
    requests.cancel()
    expect(project.cancel).toHaveBeenCalled()
    expect(project.place).not.toHaveBeenCalled()
    expect(requests.pending.value).toBeNull()
  })

  it('stores a pasted image as the map’s file and places it at its size', async () => {
    const row = { id: 'f1', width: 960, height: 400 } as Stored<FileRow>
    const files = { attachFile: vi.fn(async () => row) }
    const { requests } = setup(files)
    const file = new File([new Uint8Array([1])], 'shot.png', { type: 'image/png' })
    const r = request({ file }) as unknown as ImageRequest
    await requests.onRequestImage(r)
    expect(files.attachFile).toHaveBeenCalledWith({ mapId: 'map-1' }, file, 'map_image')
    expect(r.place).toHaveBeenCalledWith('f1', { width: 480, height: 200 })
  })

  it('asks for an image when none was pasted; nothing picked or a refusal cancels', async () => {
    const files = { attachFile: vi.fn(async () => Promise.reject(new Error('too large'))) }
    const picked = new File([new Uint8Array([1])], 'a.png', { type: 'image/png' })
    const { requests, errors } = setup(files, picked)
    const refused = request({ file: null }) as unknown as ImageRequest
    await requests.onRequestImage(refused)
    expect(files.attachFile).toHaveBeenCalledWith({ mapId: 'map-1' }, picked, 'map_image')
    expect(refused.cancel).toHaveBeenCalled()
    expect(errors).toEqual(['Image not added'])
    const none = setup({ attachFile: vi.fn() }, null)
    const nothing = request({ file: null }) as unknown as ImageRequest
    await none.requests.onRequestImage(nothing)
    expect(nothing.cancel).toHaveBeenCalled()
    expect(none.files.attachFile).not.toHaveBeenCalled()
  })

  it('sizes images within 480 × 360, the aspect kept', () => {
    expect(imageSize(100, 50)).toEqual({ width: 100, height: 50 })
    expect(imageSize(4000, 3000)).toEqual({ width: 480, height: 360 })
    expect(imageSize(300, 3000)).toEqual({ width: 36, height: 360 })
    expect(imageSize(null, null)).toEqual({ width: 240, height: 160 })
  })

  it('places a person picked in the dialog; closing it cancels', () => {
    const { requests } = setup()
    const r = request({}) as unknown as PersonRequest
    requests.onRequestPerson(r)
    expect(requests.person.value).toBe(r)
    expect(requests.pending.value).toBeNull()
    requests.placePerson('p-anna')
    expect(r.place).toHaveBeenCalledWith('p-anna')
    expect(requests.person.value).toBeNull()
    const other = request({}) as unknown as PersonRequest
    requests.onRequestPerson(other)
    requests.cancelPerson()
    expect(other.cancel).toHaveBeenCalled()
  })

  it('uploads a dropped video with its poster, and places it with its duration and size', async () => {
    const attached = {
      video: { id: 'v1' },
      poster: { id: 'p1' },
      durationS: 222,
      width: 1280,
      height: 720,
      title: 'Customer pitch',
    }
    const { requests, files } = setup({ attachVideo: vi.fn(async () => attached) })
    const file = new File([new Uint8Array([1])], 'Customer pitch.mp4', { type: 'video/mp4' })
    const r = request({ file, url: null }) as unknown as VideoRequest
    await requests.onRequestVideo(r)
    expect(files.attachVideo).toHaveBeenCalledWith('map-1', file)
    expect(r.place).toHaveBeenCalledWith({
      fileId: 'v1',
      url: null,
      posterFileId: 'p1',
      durationS: 222,
      title: 'Customer pitch',
      width: 1280,
      height: 720,
    })
  })

  it('places a link of an allowed site with its host as the title, refuses others; a refused upload cancels', async () => {
    const { requests, errors } = setup({ attachVideo: vi.fn(async () => Promise.reject(new Error('too large'))) })
    const youtube = request({
      file: null,
      url: ' https://www.youtube.com/watch?v=dQw4w9WgXcQ ',
    }) as unknown as VideoRequest
    await requests.onRequestVideo(youtube)
    expect(youtube.place).toHaveBeenCalledWith({
      fileId: null,
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      posterFileId: null,
      durationS: null,
      title: 'youtube.com',
    })
    const elsewhere = request({ file: null, url: 'https://videos.example.com/x' }) as unknown as VideoRequest
    await requests.onRequestVideo(elsewhere)
    expect(elsewhere.cancel).toHaveBeenCalled()
    const big = request({ file: new File([new Uint8Array([1])], 'big.mp4'), url: null }) as unknown as VideoRequest
    await requests.onRequestVideo(big)
    expect(big.cancel).toHaveBeenCalled()
    expect(errors).toEqual(['Video not added', 'Video not added'])
  })

  it('asks for a file or a link in the dialog; the link is checked there; no sites: no links', async () => {
    const { requests } = setup({}, null, ['https://contoso.sharepoint.com'])
    const r = request({ file: null, url: null }) as unknown as VideoRequest
    await requests.onRequestVideo(r)
    expect(requests.video.value).toBe(r)
    expect(requests.linkVideo('http://contoso.sharepoint.com/x')).toBe('An https link, at most 2,000 characters.')
    expect(requests.linkVideo('https://youtu.be/dQw4w9WgXcQ')).toBe('Not a video of a site PGPM plays.')
    expect(requests.video.value).toBe(r)
    expect(requests.linkVideo('https://contoso.sharepoint.com/:v:/s/team/Eabc')).toBeNull()
    expect(r.place).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://contoso.sharepoint.com/:v:/s/team/Eabc' }),
    )
    expect(requests.video.value).toBeNull()
    const off = setup({}, null, [])
    expect(off.requests.linkProblem('https://youtu.be/dQw4w9WgXcQ')).toBe('Video links are turned off on this server.')
  })

  it('stores a file for the map with its PDF preview and places it; a cancelled pick places nothing (doc 21 §5.2)', async () => {
    const pdf = new File(['%PDF-1.7'], 'Business case.pdf', { type: 'application/pdf' })
    const attached = {
      file: { id: 'f1', fileName: 'Business case.pdf', sizeBytes: 1400 },
      preview: { id: 'p1' },
      page: 1,
      pageCount: 12,
      width: 1024,
      height: 1448,
      title: 'Business case',
    }
    const { requests, files } = setup({ attachMapFile: vi.fn(async () => attached) }, pdf)
    const place = vi.fn()
    const cancel = vi.fn()
    await requests.onRequestFile({ at: { x: 0, y: 0 }, extra: { file: null }, onMap: new Set(), place, cancel })
    expect(files.attachMapFile).toHaveBeenCalledWith('map-1', pdf)
    expect(place).toHaveBeenCalledWith({
      fileId: 'f1',
      previewFileId: 'p1',
      page: 1,
      pageCount: 12,
      width: 1024,
      height: 1448,
      title: 'Business case',
      fileName: 'Business case.pdf',
      sizeBytes: 1400,
    })
    expect(cancel).not.toHaveBeenCalled()

    const none = setup({}, null)
    const cancelled = vi.fn()
    await none.requests.onRequestFile({
      at: { x: 0, y: 0 },
      extra: { file: null },
      onMap: new Set(),
      place,
      cancel: cancelled,
    })
    expect(cancelled).toHaveBeenCalled()
  })
})
