import { describe, expect, it } from 'vitest'
import { brandTextSizes, fitBrandText } from './brandFit'

describe('the second line’s fitting (doc 21 §3.3)', () => {
  // 0.5 em per character: at 12 px 6 px a character, at 10 px 5.
  const measure = (text: string, px: number) => text.length * px * 0.5

  it('takes 12 px when it fits, steps down to 10 px, then cuts with an ellipsis', () => {
    expect(fitBrandText('Innovation Hub', 200, measure)).toEqual({ size: 12, ellipsis: false })
    // 36 characters: 216 px at 12, 207 at 11.5, 198 at 11.
    expect(fitBrandText('x'.repeat(36), 200, measure)).toEqual({ size: 11, ellipsis: false })
    expect(fitBrandText('x'.repeat(40), 200, measure)).toEqual({ size: 10, ellipsis: false })
    expect(fitBrandText('x'.repeat(41), 200, measure)).toEqual({ size: 10, ellipsis: true })
    expect(brandTextSizes[0]).toBe(12)
  })
})
