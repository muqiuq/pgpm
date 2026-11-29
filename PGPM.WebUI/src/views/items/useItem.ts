import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { itemTypes } from '@/domain/itemTypes'
import type { ConflictEntry } from '@/local/conflicts'
import { localDb } from '@/local/db'
import { convertedItem, originChain } from '@/local/items'
import { allowsAccess, type ItemRow, type ItemShareRow, type ItemType, type Stored } from '@/local/rows'
import { useLive } from '@/local/useLive'

/**
 * An item of a type from the local data, live: the row, its shares, its conflicts, what it was converted into (ideas,
 * leads, initiatives), where it came from – its origin and theirs (doc 20 §6.7) – and what the user may do with it. A
 * row of another type is not this page's (undefined).
 */
export function useItem(type: MaybeRefOrGetter<ItemType>, id: MaybeRefOrGetter<string>) {
  const key = () => `${toValue(type)}:${toValue(id)}`
  const item = useLive(
    async () => {
      const row = (await localDb().synced('items').get(toValue(id))) as Stored<ItemRow> | undefined
      return row?.type === toValue(type) ? row : undefined
    },
    undefined as Stored<ItemRow> | undefined,
    key,
  )
  const shares = useLive(
    async () =>
      (
        (await localDb()
          .synced('item_shares')
          .where('itemId')
          .equals(toValue(id))
          .toArray()) as unknown as ItemShareRow[]
      ).filter((s) => !s.deleted),
    [] as ItemShareRow[],
    key,
  )
  const conflicts = useLive(
    () =>
      localDb()
        .conflicts.where('[table+rowId]')
        .equals(['items', toValue(id)])
        .toArray(),
    [] as ConflictEntry[],
    key,
  )
  const converted = useLive(
    async () => {
      const row = (await localDb().synced('items').get(toValue(id))) as Stored<ItemRow> | undefined
      return row && itemTypes[row.type].convertsTo.length ? await convertedItem(localDb(), row) : undefined
    },
    undefined as Stored<ItemRow> | undefined,
    key,
  )
  // Nearest first; null: not on this device (the chain ends there).
  const origins = useLive(
    async () => {
      const row = (await localDb().synced('items').get(toValue(id))) as Stored<ItemRow> | undefined
      return row ? await originChain(localDb(), row) : []
    },
    [] as (Stored<ItemRow> | null)[],
    key,
  )
  const canEdit = computed(
    () => !!item.value.value && !item.value.value.deleted && allowsAccess(item.value.value.access, 'edit'),
  )
  const canManage = computed(() => !!item.value.value && allowsAccess(item.value.value.access, 'manage'))
  return {
    item: item.value,
    loaded: item.loaded,
    shares: shares.value,
    conflicts: conflicts.value,
    converted: converted.value,
    origins: origins.value,
    canEdit,
    canManage,
  }
}
