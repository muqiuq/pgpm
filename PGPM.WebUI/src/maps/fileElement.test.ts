import { describe, expect, it } from 'vitest'
import { isPdfBytes } from '@/local/pdf'
import { mountWithUi } from '@/test/mount'
import FileElement from './elements/FileElement.vue'
import { CANVAS_TOOLS, MATRIX_TOOLS } from './tools'
import type { ElementRow } from './types'

/** Files on maps (doc 21 §5): drawn like an image – the page's picture, or a tile –, nothing of the file read. */
describe('files on maps', () => {
  const element = (config: ElementRow['config']) =>
    ({
      id: 'f',
      map_id: 'm',
      layer_id: 'l',
      kind: 'file',
      z: 'a0',
      x: 0,
      y: 0,
      width: 240,
      height: 340,
      file_id: 'file-1',
      config,
    }) as ElementRow
  const frame = { x: 0, y: 0, width: 240, height: 340 }

  it('shows a PDF as its page’s picture, with its pages, and another file as a tile of its type', async () => {
    const pdf = mountWithUi(FileElement, {
      props: {
        element: element({
          title: 'Business case',
          fileName: 'Business case.pdf',
          sizeBytes: 1_400_000,
          page: 2,
          pageCount: 12,
        }),
        frame,
        detail: 'full',
        previewUrl: 'blob:preview',
      },
    })
    expect(pdf.find('image').attributes('href')).toBe('blob:preview')
    expect(pdf.text()).toContain('PDF')
    expect(pdf.text()).toContain('12 pages')
    expect(pdf.text()).toContain('p. 2')
    expect(pdf.attributes('aria-label')).toContain('File: Business case, PDF, 12 pages')
    await pdf.setProps({ detail: 'far' })
    expect(pdf.find('image').exists()).toBe(false)

    const docx = mountWithUi(FileElement, {
      props: {
        element: element({ title: 'Minutes', fileName: 'Minutes.docx', sizeBytes: 2048 }),
        frame,
        detail: 'full',
      },
    })
    expect(docx.find('image').exists()).toBe(false)
    expect(docx.find('.kind').text()).toBe('DOCX')
    expect(docx.text()).toContain('2 KB')
  })

  it('knows a PDF by its first bytes, and offers the File tool on both kinds of maps', () => {
    expect(isPdfBytes(new TextEncoder().encode('%PDF-1.7'))).toBe(true)
    expect(isPdfBytes(new TextEncoder().encode('PK\u0003\u0004'))).toBe(false)
    expect(isPdfBytes(new Uint8Array())).toBe(false)
    expect(CANVAS_TOOLS).toContain('file')
    expect(MATRIX_TOOLS).toContain('file')
  })
})
