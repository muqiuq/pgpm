import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mountWithUi } from '@/test/mount'
import { SETTLE_MS } from './culling'
import MapCanvas from './MapCanvas.vue'
import { createMemorySource, type MemorySeed } from './memorySource'
import type { View } from './panZoom'
import { C1, C2, IDEA, PROJECT, element, fire, seed, uid } from './testFixtures'
import type { PersonRequest, VideoRequest } from './tools'
import type { MapViewSettings } from './types'

/**
 * Persons and videos on a canvas (doc 13 §2.1–§2.3): person cards with their level of detail, *Show assignments*, the
 * assigned-person filter's highlight; videos drawn like images in every state, nothing of them requested when the map
 * opens, the side panel's player made only on *Play*, offline *Plays when online*.
 */

vi.stubGlobal('matchMedia', (query: string) => ({
  matches: false,
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
}))
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)

const ANNA = uid('p1')
const GUEST = uid('p2')
const PERSON = uid('pc1')
const COMPACT = uid('pc2')
const UPLOADED = uid('v1')
const QUEUED = uid('v2')
const LINK = uid('v3')
const NO_POSTER = uid('v4')
const [VIDEO_FILE, QUEUED_FILE, POSTER, NO_POSTER_FILE] = [uid('f1'), uid('f2'), uid('f3'), uid('f4')]

function extra(): Partial<MemorySeed> {
  return {
    elements: [
      ...seed().elements!,
      element(PERSON, {
        kind: 'person',
        person_id: ANNA,
        x: 300,
        y: 150,
        width: 240,
        height: 76,
        z: 'b0',
        config: { size: 'expanded' },
      }),
      element(COMPACT, {
        kind: 'person',
        person_id: GUEST,
        x: 600,
        y: 150,
        width: 200,
        height: 44,
        z: 'b1',
        config: { size: 'compact' },
      }),
      element(UPLOADED, {
        kind: 'video',
        file_id: VIDEO_FILE,
        x: 0,
        y: 700,
        width: 320,
        height: 180,
        z: 'b2',
        config: { source: 'file', posterFileId: POSTER, durationS: 222, title: 'Customer pitch' },
      }),
      element(QUEUED, {
        kind: 'video',
        file_id: QUEUED_FILE,
        x: 400,
        y: 700,
        width: 320,
        height: 180,
        z: 'b3',
        config: { source: 'file', posterFileId: null, durationS: 5, title: 'Fresh' },
      }),
      element(LINK, {
        kind: 'video',
        x: 800,
        y: 700,
        width: 320,
        height: 180,
        z: 'b4',
        config: { source: 'link', url: 'https://youtu.be/dQw4w9WgXcQ', posterFileId: null, title: 'Keynote' },
      }),
      element(NO_POSTER, {
        kind: 'video',
        file_id: NO_POSTER_FILE,
        x: 1200,
        y: 700,
        width: 320,
        height: 180,
        z: 'b5',
        config: { source: 'file', posterFileId: uid('f9'), title: 'Evicted poster' },
      }),
    ],
    persons: [
      {
        id: ANNA,
        display_name: 'Anna Muster',
        job_title: 'Head of Finance Ops',
        department: 'Finance',
        company_name: 'Contoso AG',
        email: 'anna@contoso.example',
        user_type: 'Member',
        is_active: true,
      },
      { id: GUEST, display_name: 'Gil Gast', user_type: 'Guest', is_active: false },
    ],
    assignments: [
      { id: uid('a1'), item_id: IDEA, person_id: ANNA, role: 'Owner' },
      { id: uid('a2'), item_id: PROJECT, person_id: ANNA, role: null },
    ],
    files: { [POSTER]: 'blob:poster', [VIDEO_FILE]: '/api/v1/files/video', [QUEUED_FILE]: 'blob:local-video' },
    videos: {
      [VIDEO_FILE]: { kind: 'ready' },
      [QUEUED_FILE]: { kind: 'uploading', progress: 0.45 },
      [NO_POSTER_FILE]: { kind: 'ready' },
    },
  }
}

let wrapper: VueWrapper | null = null
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

const settled = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 20))

async function mountCanvas(more: Partial<MemorySeed> = {}, view: View = { x: 0, y: 0, k: 1 }) {
  const source = createMemorySource(seed({ ...extra(), ...more }))
  wrapper = mountWithUi(MapCanvas, { props: { source }, attachTo: document.body })
  await flushPromises()
  const api = wrapper.vm as unknown as { setView: (v: View) => void; select: (ids: string[]) => void }
  api.setView(view)
  await settled()
  await nextTick()
  return { source, api, wrapper }
}

const at = (w: VueWrapper, id: string) => w.find(`[data-element-id="${id}"]`)

describe('person cards (doc 13 §2.1)', () => {
  it('show the avatar, the name, the job title and organisation; compact the name only, a guest tagged, inactive faded', async () => {
    const { wrapper: w } = await mountCanvas()
    const card = at(w, PERSON)
    expect(card.find('.avatar').text()).toBe('AM')
    expect(card.text()).toContain('Anna Muster')
    expect(card.text()).toContain('Head of Finance Ops')
    expect(card.text()).toContain('Finance · Contoso AG')
    expect(card.attributes('aria-label')).toBe('Person: Anna Muster, Head of Finance Ops')
    const compact = at(w, COMPACT)
    expect(compact.text()).toContain('Gil Gast')
    expect(compact.text()).toContain('Guest')
    expect(compact.text()).toContain('Inactive')
    expect(compact.classes()).toContain('inactive')
  })

  it('are a coloured bar and the name in SVG below the level-of-detail zoom, nothing far out', async () => {
    const { api, wrapper: w } = await mountCanvas()
    api.setView({ x: 0, y: 0, k: 0.3 })
    await nextTick()
    expect(at(w, PERSON).find('foreignObject').exists()).toBe(false)
    expect(at(w, PERSON).find('text.lod-name').text()).toBe('Anna Muster')
    api.setView({ x: 0, y: 0, k: 0.2 })
    await nextTick()
    expect(at(w, PERSON).find('text.lod-name').exists()).toBe(false)
  })

  it('*Show assignments* draws a dashed connector to each item the person is assigned to, with the role', async () => {
    const { wrapper: w } = await mountCanvas()
    expect(w.find('[data-testid="assignment-links"]').exists()).toBe(false)
    await w.find('#map-show-assignments').trigger('click')
    await nextTick()
    const links = w.findAll('[data-testid="assignment-links"] path')
    expect(links.map((p) => p.attributes('data-assignment-id')).sort()).toEqual([uid('a1'), uid('a2')].sort())
    expect(w.find('[data-testid="assignment-links"] text').text()).toBe('Owner')
  })

  it('are highlighted by the assigned-person filter; *Persons* is a type of its own', async () => {
    const settings: MapViewSettings = { personIds: [ANNA] }
    const { wrapper: w } = await mountCanvas({ viewSettings: settings })
    expect(at(w, PERSON).classes()).toContain('highlighted')
    expect(at(w, COMPACT).classes()).not.toContain('highlighted')
    // The item cards Anna isn't assigned to are hidden as before; her cards stay.
    expect(at(w, C1).exists()).toBe(true)
    wrapper!.unmount()
    const persons = await mountCanvas({ viewSettings: { types: ['person'] } })
    expect(at(persons.wrapper, PERSON).exists()).toBe(true)
    expect(at(persons.wrapper, C2).exists()).toBe(false)
    expect(at(persons.wrapper, UPLOADED).exists()).toBe(false)
  })

  it('asks the host for a person and places an expanded card where the user clicked', async () => {
    const { source, wrapper: w } = await mountCanvas()
    await w.find('[data-tool="person"]').trigger('click')
    const svg = w.find('svg.surface').element
    await fire(svg, 'pointerdown', 700, 500)
    await fire(svg, 'pointerup', 700, 500)
    const [request] = w.emitted('requestPerson')![0] as [PersonRequest]
    request.place(GUEST)
    expect(source.elements.value.at(-1)).toMatchObject({
      kind: 'person',
      person_id: GUEST,
      x: 580,
      y: 462,
      width: 240,
      height: 76,
      config: { size: 'expanded' },
    })
  })
})

describe('videos on the map (doc 13 §2.2–§2.3)', () => {
  it('are drawn like images: the poster or the tile at once, title, duration, the upload, never a player', async () => {
    const { wrapper: w } = await mountCanvas()
    const uploaded = at(w, UPLOADED)
    expect(uploaded.find('image').attributes('href')).toBe('blob:poster')
    expect(uploaded.find('.title').text()).toBe('Customer pitch')
    expect(uploaded.find('.duration').text()).toBe('3:42')
    expect(uploaded.find('.note').exists()).toBe(false)
    expect(at(w, QUEUED).find('.note').text()).toBe('Uploading 45 %')
    expect(at(w, QUEUED).find('.progress').attributes('width')).toBe(String(320 * 0.45))
    // A link: the tile with its site; a poster not on the device: the tile, no waiting.
    expect(at(w, LINK).find('image').exists()).toBe(false)
    expect(at(w, LINK).find('.site').text()).toBe('YouTube')
    expect(at(w, NO_POSTER).find('image').exists()).toBe(false)
    expect(at(w, NO_POSTER).find('rect.tile').exists()).toBe(true)
    expect(w.find('video').exists()).toBe(false)
    expect(w.find('iframe').exists()).toBe(false)
  })

  it('ask for nothing but their posters when the map opens', async () => {
    const { source } = await mountCanvas()
    expect(source.asked.value).toContain(POSTER)
    expect(source.asked.value.filter((a) => a.startsWith('video:') || [VIDEO_FILE, QUEUED_FILE].includes(a))).toEqual(
      [],
    )
  })

  it('say why they don’t play offline: *Plays when online*, *Uploads when online*', async () => {
    const { wrapper: w } = await mountCanvas({ online: false, videos: { [QUEUED_FILE]: { kind: 'queued' } } })
    expect(at(w, UPLOADED).find('.note').text()).toBe('Plays when online')
    expect(at(w, LINK).find('.note').text()).toBe('Plays when online')
    expect(at(w, QUEUED).find('.note').text()).toBe('Uploads when online')
  })

  it('play in the side panel only on *Play*: the upload from PGPM, a link in its site’s frame', async () => {
    const { source, api } = await mountCanvas()
    api.select([UPLOADED])
    await flushPromises()
    const panel = () => document.querySelector('[data-testid="video-player"]')!
    expect(panel()).not.toBeNull()
    expect(panel().querySelector('video')).toBeNull()
    expect(panel().querySelector('img.poster')?.getAttribute('src')).toBe('blob:poster')
    expect(source.asked.value.some((a) => a.startsWith('video:'))).toBe(false)
    ;(panel().querySelector('button.start') as HTMLButtonElement).click()
    await flushPromises()
    expect(source.asked.value).toContain(`video:${VIDEO_FILE}`)
    expect(panel().querySelector('video')?.getAttribute('src')).toBe('/api/v1/files/video')
    expect(panel().querySelector('video')?.hasAttribute('controls')).toBe(true)

    api.select([LINK])
    await flushPromises()
    expect(panel().querySelector('iframe')).toBeNull()
    ;(panel().querySelector('button.start') as HTMLButtonElement).click()
    await flushPromises()
    const frame = panel().querySelector('iframe')!
    expect(frame.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1')
    expect(frame.getAttribute('title')).toBe('Video player: Keynote')
    expect(frame.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin')
  })

  it('offline, the panel says *Plays when online* and doesn’t even try', async () => {
    const { source, api } = await mountCanvas({ online: false })
    api.select([UPLOADED])
    await flushPromises()
    const panel = document.querySelector('[data-testid="video-player"]')!
    expect(panel.querySelector('[data-testid="video-blocked"]')?.textContent).toContain('Plays when online.')
    expect(panel.querySelector('button.start')).toBeNull()
    expect(source.asked.value.some((a) => a.startsWith('video:'))).toBe(false)
  })

  it('a double-click plays a video full screen', async () => {
    const fullscreen = vi.fn(async () => undefined)
    HTMLElement.prototype.requestFullscreen = fullscreen
    const { wrapper: w } = await mountCanvas()
    at(w, UPLOADED).element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await flushPromises()
    await flushPromises()
    expect(fullscreen).toHaveBeenCalled()
    expect(document.querySelector('[data-testid="video-player"] video')).not.toBeNull()
  })

  it('asks the host for a video and places it with its source, poster, duration and title', async () => {
    const { source, wrapper: w } = await mountCanvas()
    await w.find('[data-tool="video"]').trigger('click')
    const svg = w.find('svg.surface').element
    await fire(svg, 'pointerdown', 700, 500)
    await fire(svg, 'pointerup', 700, 500)
    const [request] = w.emitted('requestVideo')![0] as [VideoRequest]
    expect(request.extra).toEqual({ file: null, url: null })
    request.place({
      fileId: uid('f7'),
      url: null,
      posterFileId: uid('f8'),
      durationS: 12,
      title: 'Demo',
      width: 640,
      height: 480,
    })
    expect(source.elements.value.at(-1)).toMatchObject({
      kind: 'video',
      file_id: uid('f7'),
      width: 320,
      height: 240,
      config: { source: 'file', posterFileId: uid('f8'), durationS: 12, title: 'Demo' },
    })
  })
})
