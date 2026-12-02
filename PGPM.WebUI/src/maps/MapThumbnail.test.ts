import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MapThumbnail from './MapThumbnail.vue'

describe('MapThumbnail (doc 27)', () => {
  const create = vi.fn((_: Blob) => `blob:thumb-${create.mock.calls.length}`)
  const revoke = vi.fn()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }))
  afterEach(() => {
    create.mockClear()
    revoke.mockClear()
  })

  it('shows a stored preview through one object URL per value, revoked when it changes and on unmount', async () => {
    const wrapper = mount(MapThumbnail, { props: { preview: 'UklGRiQA', icon: 'pi pi-map' } })
    expect(wrapper.find('img').attributes('src')).toBe('blob:thumb-1')
    expect(create.mock.calls[0]![0].type).toBe('image/webp')
    await wrapper.setProps({ icon: 'pi pi-th-large' })
    expect(create).toHaveBeenCalledTimes(1)
    await wrapper.setProps({ preview: 'iVBORw0K' })
    expect(revoke).toHaveBeenCalledWith('blob:thumb-1')
    expect(wrapper.find('img').attributes('src')).toBe('blob:thumb-2')
    wrapper.unmount()
    expect(revoke).toHaveBeenLastCalledWith('blob:thumb-2')
  })

  it('shows the kind icon without a preview, for one that is no base64, and when the image fails to load', async () => {
    const wrapper = mount(MapThumbnail, { props: { preview: null, icon: 'pi pi-map' } })
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('i.pi-map').exists()).toBe(true)
    await wrapper.setProps({ preview: 'not base64!' })
    expect(wrapper.find('i.pi-map').exists()).toBe(true)
    expect(create).not.toHaveBeenCalled()
    await wrapper.setProps({ preview: 'UklGRiQA' })
    await wrapper.find('img').trigger('error')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('i.pi-map').exists()).toBe(true)
    await wrapper.setProps({ preview: 'iVBORw0K' })
    expect(wrapper.find('img').exists()).toBe(true)
    wrapper.unmount()
  })
})
