import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { commentPlacement } from '@/domain/fields/fieldWidget'
import { fields, seedConfig, statuses } from '@/test/configFixture'
import { memoryDb } from '@/test/memoryDb'
import { loadCatalogue, type Catalogue } from './catalogue'
import type { PgpmDb } from './db'
import {
  allowsComment,
  commentError,
  commentsByKey,
  fieldValuesOf,
  FieldValueError,
  setFieldComment,
  setFieldValue,
} from './fields'
import { convertToProject } from './items'
import { Repo } from './repo'
import type { FieldDefinitionRow } from './rows'
import { createConfiguredItem } from './templates'

const ANA = '01970000-0000-7000-8000-00000000a001'

/** Statement 1 with comments on, as an admin's switch leaves it (docs/08 §3.1); the rest of the fixture as it is. */
const withComments = (key: string, placeholder?: string): FieldDefinitionRow => {
  const field = fields.find((f) => f.key === key)!
  return {
    ...field,
    config: { ...field.config, allowComment: true, ...(placeholder ? { commentPlaceholder: placeholder } : {}) },
  }
}

describe('field comments on the device (docs/08 §2.2–§2.3)', () => {
  let db: PgpmDb
  let repo: Repo
  let catalogue: Catalogue

  beforeEach(async () => {
    db = memoryDb()
    repo = new Repo({ db: () => db, userId: () => ANA })
    await seedConfig(db)
    await db.synced('field_definitions').bulkPut([
      { ...withComments('feas_data_access', 'Why this rating?'), _local: { serverRev: 1, pending: false } },
      { ...withComments('business_value_chf'), _local: { serverRev: 1, pending: false } },
    ] as never[])
    catalogue = await loadCatalogue(db)
  })
  afterEach(async () => {
    await db.delete()
  })

  const idea = () =>
    repo.transaction((tx) =>
      createConfiguredItem(tx, { type: 'idea', title: 'Invoice bot', statusId: 's-idea-new', shares: [] }),
    )
  const field = (key: string) => catalogue.fieldByKey.get(key)!
  const comment = (itemId: string, fieldId: string, text: string | null) =>
    repo.transaction((tx) => setFieldComment(tx, itemId, catalogue.fieldById.get(fieldId)!, text))
  const rowOf = async (itemId: string, key: string) =>
    (await fieldValuesOf(db, itemId)).find((v) => v.fieldId === field(key).id)

  it('inserts a comment without a value, then patches only the comment; trims, and an empty text removes it', async () => {
    const item = await idea()
    const statement = field('feas_data_access')
    await db.outbox.clear()
    expect(await comment(item.id, statement.id, '  Only via a CSV export, API planned for Q2  ')).toBe('inserted')
    const row = (await rowOf(item.id, 'feas_data_access'))!
    expect([row.value, row.comment]).toEqual([null, 'Only via a CSV export, API planned for Q2'])
    const [insert] = await db.outbox.toArray()
    expect(insert!.op).toBe('insert')
    expect(insert!.row).toMatchObject({ value: null, comment: 'Only via a CSV export, API planned for Q2' })

    // The value is set apart from it; the comment's patch carries the comment only (no conflict with the value).
    await repo.transaction((tx) => setFieldValue(tx, item.id, statement, 4))
    await db.outbox.clear()
    await db.synced('field_values').update(row.id, { _local: { serverRev: 1, pending: false } } as never)
    expect(await comment(item.id, statement.id, 'Source: finance report 2026')).toBe('patched')
    const [patch] = await db.outbox.toArray()
    expect(Object.keys(patch!.changes ?? {})).toEqual(['comment'])
    expect(await comment(item.id, statement.id, 'Source: finance report 2026')).toBe('unchanged')

    // Clearing the value keeps the comment, and the other way round.
    await repo.transaction((tx) => setFieldValue(tx, item.id, statement, null))
    expect((await rowOf(item.id, 'feas_data_access'))!.comment).toBe('Source: finance report 2026')
    await repo.transaction((tx) => setFieldValue(tx, item.id, statement, 3))
    expect(await comment(item.id, statement.id, '   ')).toBe('patched')
    const after = (await rowOf(item.id, 'feas_data_access'))!
    expect([after.value, after.comment]).toEqual([3, null])
    // Nothing to remove where there is no row.
    expect(await comment(item.id, field('business_value_chf').id, '')).toBe('unchanged')
  })

  it('refuses a comment where the field takes none, more than a line or 500 characters, and without edit rights', async () => {
    const item = await idea()
    const infra = field('feas_infra')
    expect(allowsComment(infra)).toBe(false)
    await expect(comment(item.id, infra.id, 'Not here')).rejects.toThrow('Statement 2 takes no comment.')
    await expect(comment(item.id, field('feas_data_access').id, 'two\nlines')).rejects.toBeInstanceOf(FieldValueError)
    await expect(comment(item.id, field('feas_data_access').id, 'x'.repeat(501))).rejects.toThrow('At most 500')
    expect(commentError(`${'x'.repeat(500)}  `)).toBeNull()
    expect(commentError('a\u2028b')).not.toBeNull()
    expect(allowsComment({ type: 'score', config: { allowComment: true } })).toBe(false)

    // The review board's section is read-only for this user; read access to the item changes nothing either.
    const board: FieldDefinitionRow = { ...withComments('rb_decision') }
    await expect(
      repo.transaction((tx) =>
        setFieldComment(tx, item.id, board, 'Mine', { section: catalogue.sectionById.get('sec-rb')! }),
      ),
    ).rejects.toThrow('Only some groups may edit Review board decision')
    await db.synced('items').put({ ...(await db.synced('items').get(item.id))!, access: 'read' })
    await expect(comment(item.id, field('feas_data_access').id, 'Mine')).rejects.toThrow('not change it')
  })

  it('shows comments only while the field takes them: switched off, they are kept but hidden', async () => {
    const item = await idea()
    await comment(item.id, field('feas_data_access').id, 'Kept')
    const values = await fieldValuesOf(db, item.id)
    expect(commentsByKey(catalogue, values)).toEqual({ feas_data_access: 'Kept' })
    await db.synced('field_definitions').put({
      ...fields.find((f) => f.key === 'feas_data_access')!,
      _local: { serverRev: 2, pending: false },
    } as never)
    const off = await loadCatalogue(db)
    expect(commentsByKey(off, values)).toEqual({})
    expect((await rowOf(item.id, 'feas_data_access'))!.comment).toBe('Kept')
  })

  it('places the comment beside compact widgets and below wide ones', () => {
    const placed = (type: FieldDefinitionRow['type'], config = {}) => commentPlacement({ type, config })
    for (const t of ['rating', 'bool', 'select', 'number', 'date', 'datetime', 'url', 'email', 'text'] as const)
      expect(placed(t), t).toBe('beside')
    for (const t of ['textarea', 'markdown', 'multiselect'] as const) expect(placed(t), t).toBe('below')
    expect(placed('person')).toBe('beside')
    expect(placed('person', { multiple: true })).toBe('below')
  })

  it('copies the comments along with the values when an idea becomes a project', async () => {
    const item = await idea()
    await repo.transaction((tx) => setFieldValue(tx, item.id, field('feas_data_access'), 5))
    await comment(item.id, field('feas_data_access').id, 'Seen in the pilot')
    await comment(item.id, field('business_value_chf').id, 'Waiting for finance')
    const { project } = await convertToProject(repo, item.id, statuses)
    const copied = await fieldValuesOf(db, project.id)
    const of = (key: string) => copied.find((v) => v.fieldId === field(key).id)
    expect([of('feas_data_access')?.value, of('feas_data_access')?.comment]).toEqual([5, 'Seen in the pilot'])
    expect([of('business_value_chf')?.value, of('business_value_chf')?.comment]).toEqual([null, 'Waiting for finance'])
  })
})
