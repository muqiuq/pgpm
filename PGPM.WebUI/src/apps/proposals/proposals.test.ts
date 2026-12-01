import { describe, expect, it } from 'vitest'
import type { FieldDefinitionRow } from '@/local/rows'
import { fieldValueOf } from './proposals'

/** Apps read a choice by its label (the datasets give labels); PGPM stores the option's id (docs/25 §8.3). */
describe('a field value an app proposes', () => {
  const field = (type: string) =>
    ({
      key: 'unit',
      type,
      config: {
        options: [
          { id: 'ops', label: 'Operations' },
          { id: 'fin', label: 'Finance' },
        ],
      },
    }) as unknown as FieldDefinitionRow

  it('takes a select’s label as its option’s id, and an id as it is', () => {
    expect(fieldValueOf(field('select'), 'Operations')).toBe('ops')
    expect(fieldValueOf(field('select'), 'fin')).toBe('fin')
    expect(fieldValueOf(field('select'), 'Sales')).toBe('Sales')
    expect(fieldValueOf(field('multiselect'), ['Finance', 'ops'])).toEqual(['fin', 'ops'])
    expect(fieldValueOf(field('text'), 'Operations')).toBe('Operations')
  })
})
