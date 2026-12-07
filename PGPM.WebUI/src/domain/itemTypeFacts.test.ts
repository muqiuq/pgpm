import { describe, expect, expectTypeOf, it } from 'vitest'
import openapi from '@/api/openapi.json'
import type { components } from '@/api/schema'
import { reportItemTypes, sectionItemTypes } from '@/local/rows'
import { TYPE_ICONS, TYPE_LABELS, itemKey as cardKey } from '@/maps/cards'
import { allItemTypes, itemTypeFacts, itemTypesWith, type ItemType } from './itemTypeFacts'
import { itemTypes } from './itemTypes'

describe('the one list of item types (doc 32 §3.2)', () => {
  it('names the server’s types, in its order (PGPM/Items/ItemTypeCatalog.cs, through the OpenAPI enum)', () => {
    expect(allItemTypes).toEqual(openapi.components.schemas.ItemType.enum)
    expectTypeOf<ItemType>().toEqualTypeOf<components['schemas']['ItemType']>()
  })

  it('gives every other list its facts', () => {
    expect(new Set(allItemTypes.map((t) => itemTypeFacts[t].prefix)).size).toBe(allItemTypes.length)
    expect(sectionItemTypes).toEqual(itemTypesWith('sections'))
    expect(sectionItemTypes).toEqual(['idea', 'project', 'initiative'])
    expect(reportItemTypes).toEqual(['idea', 'lead', 'project'])
    expect(itemTypesWith('statuses')).toEqual(['idea', 'lead', 'project', 'initiative'])
    for (const t of allItemTypes) {
      expect(TYPE_ICONS[t]).toBe(itemTypes[t].icon)
      expect(TYPE_LABELS[t]).toBe(itemTypes[t].title)
      expect(cardKey({ type: t, number: 7 })).toBe(`${itemTypeFacts[t].prefix}-7`)
      expect(itemTypes[t].hasStatus).toBe(itemTypeFacts[t].statuses)
    }
  })
})
