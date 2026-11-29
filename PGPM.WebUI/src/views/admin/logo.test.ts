import { describe, expect, it } from 'vitest'
import { logoSize } from './logo'

describe('the own logo’s size (doc 21 §3.2)', () => {
  it('fits 464 × 96, keeps its proportions, never grows', () => {
    expect(logoSize(928, 96)).toEqual({ width: 464, height: 48 })
    expect(logoSize(400, 400)).toEqual({ width: 96, height: 96 })
    expect(logoSize(200, 40)).toEqual({ width: 200, height: 40 })
    expect(logoSize(3000, 100)).toEqual({ width: 464, height: 15 })
  })
})
