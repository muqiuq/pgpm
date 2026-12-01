import { itemPath } from '@/domain/itemTypes'
import { buildCatalogue } from '@/local/catalogue'
import type { PgpmDb } from '@/local/db'
import { fieldReadOnly, fieldValue, fieldValuesOf } from '@/local/fields'
import { itemKey, type FieldDefinitionRow, type ItemRow, type SectionRow } from '@/local/rows'

/**
 * What `pgpm.form` draws (docs/25-apps.md §8.4): the item as this device has it, and each field the form names with its
 * definition, its value and why it can't be changed here – the item page's rules (`fieldReadOnly`: *read* on the item, a
 * section restricted to other groups, a score). A key the catalogue doesn't have, or a field of a section the user can't
 * see (its definition isn't on the device), comes back without a field.
 */
export interface FormField {
  key: string
  field: FieldDefinitionRow | null
  value: unknown
  readonly: string | null
}

export interface FormData {
  item: { id: string; key: string; type: ItemRow['type']; title: string; url: string }
  fields: FormField[]
}

const alive = <T extends { deleted?: boolean }>(rows: readonly T[]) => rows.filter((r) => r.deleted !== true)

export async function formDataOf(db: PgpmDb, itemId: string, keys: readonly string[]): Promise<FormData | null> {
  const item = (await db.synced('items').get(itemId)) as unknown as ItemRow | undefined
  if (!item || item.deleted) return null
  const [sections, definitions, stored] = await Promise.all([
    db.synced('sections').toArray() as unknown as Promise<SectionRow[]>,
    db.synced('field_definitions').toArray() as unknown as Promise<FieldDefinitionRow[]>,
    fieldValuesOf(db, itemId),
  ])
  const catalogue = buildCatalogue(alive(sections), alive(definitions))
  const byId = new Map(alive(definitions).map((f) => [f.id, f]))
  const values: Record<string, unknown> = {}
  for (const row of stored) {
    const field = byId.get(row.fieldId)
    if (field) values[field.key] = row.value
  }
  const byKey = new Map(alive(definitions).map((f) => [f.key, f]))
  const sectionOf = new Map(alive(sections).map((s) => [s.id, s]))
  return {
    item: { id: item.id, key: itemKey(item), type: item.type, title: item.title, url: itemPath(item) },
    fields: keys.map((key) => {
      const field = byKey.get(key) ?? null
      if (!field) return { key, field: null, value: null, readonly: 'There is no such field (or you can’t see it).' }
      return {
        key,
        field,
        value: fieldValue(catalogue, field, values),
        readonly: fieldReadOnly(item, sectionOf.get(field.sectionId), field),
      }
    }),
  }
}
