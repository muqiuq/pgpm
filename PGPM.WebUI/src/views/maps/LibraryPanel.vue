<script setup lang="ts">
import Button from 'primevue/button'
import IconField from 'primevue/iconfield'
import InputIcon from 'primevue/inputicon'
import InputText from 'primevue/inputtext'
import MultiSelect from 'primevue/multiselect'
import SelectButton from 'primevue/selectbutton'
import { computed, ref } from 'vue'
import StatusBadge from '@/components/items/StatusBadge.vue'
import { normalise } from '@/composables/useLocalTable'
import { itemTypeList, itemTypes } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { usePersons, useStatuses } from '@/local/lookups'
import { itemKey, type ItemRow, type ItemType, type PersonRow } from '@/local/rows'
import { itemRank } from '@/local/search'
import { useLive } from '@/local/useLive'
import { ITEM_DRAG_TYPE, PERSON_DRAG_TYPE } from './mapList'

/**
 * The map's library panel (doc 01 §12.4): every item on the device, searchable (key, title, description – every word
 * must occur) and filterable by type and status; a row is dragged onto the canvas (`application/x-pgpm-item`, the host
 * drops it with `addItemCard` where it lands) or added in the middle of the view with its *+*. Items already on the map
 * show how often. The *Persons* tab (doc 13 §2.1) does the same with the persons of the directory on the device (name,
 * e-mail, department; `application/x-pgpm-person`). Below 600 px it is a sheet over the bottom of the map (touch can't
 * drag: *+* adds).
 */
const LIMIT = 100

const props = withDefaults(
  defineProps<{ counts: ReadonlyMap<string, number>; canAdd: boolean; personCounts?: ReadonlyMap<string, number> }>(),
  { personCounts: () => new Map() },
)
const emit = defineEmits<{ add: [itemId: string]; addPerson: [personId: string]; close: [] }>()
const statuses = useStatuses()
const persons = usePersons()

const tab = ref<'items' | 'persons'>('items')
const tabs = [
  { value: 'items', label: 'Items' },
  { value: 'persons', label: 'Persons' },
]
const personQuery = ref('')
const matchingPersons = computed(() => {
  const words = normalise(personQuery.value.trim()).split(/\s+/).filter(Boolean)
  return persons.all.value.filter((p) => {
    if (p.isActive === false) return false
    const text = normalise(`${p.displayName} ${p.email ?? ''} ${p.department ?? ''}`)
    return words.every((w) => text.includes(w))
  })
})
const shownPersons = computed(() => matchingPersons.value.slice(0, LIMIT))

function onPersonDragStart(event: DragEvent, person: PersonRow) {
  if (!props.canAdd || !event.dataTransfer) return
  event.dataTransfer.setData(PERSON_DRAG_TYPE, person.id)
  event.dataTransfer.setData('text/plain', person.displayName)
  event.dataTransfer.effectAllowed = 'copy'
}

const query = ref('')
const types = ref<ItemType[]>([])
const statusIds = ref<string[]>([])

// By the `type` index when the types are filtered (docs/35 §5.3); otherwise every item, which useLive's slow rule
// keeps from re-reading on every change.
const items = useLive(
  async () => {
    const store = localDb().synced('items')
    const rows = types.value.length
      ? await store
          .where('type')
          .anyOf([...types.value])
          .toArray()
      : await store.toArray()
    return (rows as unknown as ItemRow[]).filter((i) => !i.deleted)
  },
  [] as ItemRow[],
  () => types.value.join(),
)
const typeOptions = itemTypeList.map((t) => ({ value: t, label: itemTypes[t].plural }))
const statusOptions = computed(() =>
  statuses.all.value
    .filter((s) => !s.isArchived && (!types.value.length || types.value.includes(s.itemType)))
    .map((s) => ({ value: s.id, label: `${s.name} (${itemTypes[s.itemType].label})` })),
)

const matching = computed(() => {
  const q = query.value.trim()
  const list = items.value.value.filter(
    (i) =>
      (!types.value.length || types.value.includes(i.type)) &&
      (!statusIds.value.length || (!!i.statusId && statusIds.value.includes(i.statusId))),
  )
  if (!q) return [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return list
    .map((item) => ({ item, rank: itemRank(item, q) }))
    .filter((r): r is { item: ItemRow; rank: number } => r.rank !== null)
    .sort((a, b) => a.rank - b.rank || b.item.updatedAt.localeCompare(a.item.updatedAt))
    .map((r) => r.item)
})
const shown = computed(() => matching.value.slice(0, LIMIT))

function onDragStart(event: DragEvent, item: ItemRow) {
  if (!props.canAdd || !event.dataTransfer) return
  event.dataTransfer.setData(ITEM_DRAG_TYPE, item.id)
  event.dataTransfer.setData('text/plain', `${itemKey(item)} ${item.title}`)
  event.dataTransfer.effectAllowed = 'copy'
}
</script>

<template>
  <aside class="library panel" aria-label="Library" data-testid="library">
    <header>
      <h2>Library</h2>
      <Button
        icon="pi pi-times"
        text
        rounded
        size="small"
        severity="secondary"
        aria-label="Close the library"
        @click="emit('close')"
      />
    </header>
    <SelectButton
      v-model="tab"
      :options="tabs"
      option-label="label"
      option-value="value"
      :allow-empty="false"
      size="small"
      aria-label="Library contents"
      class="tabs"
    />
    <template v-if="tab === 'persons'">
      <IconField>
        <InputIcon class="pi pi-search" />
        <InputText v-model="personQuery" placeholder="Search persons…" size="small" aria-label="Search persons" />
      </IconField>
      <p v-if="canAdd" class="muted hint">Drag a person onto the map, or add them in the middle with +.</p>
      <ul class="rows" aria-label="Persons" :tabindex="canAdd ? undefined : 0">
        <li
          v-for="p in shownPersons"
          :key="p.id"
          :draggable="canAdd"
          :data-person="p.id"
          class="row"
          @dragstart="(e: DragEvent) => onPersonDragStart(e, p)"
        >
          <i class="pi pi-user muted" aria-hidden="true" />
          <span class="text">
            <span class="title">{{ p.displayName }}</span>
            <span class="meta">
              <span v-if="p.email || p.department" class="ellipsis">{{
                [p.email, p.department].filter(Boolean).join(' · ')
              }}</span>
              <span v-if="personCounts.get(p.id)" class="on-map">{{ personCounts.get(p.id) }}× on the map</span>
            </span>
          </span>
          <Button
            v-if="canAdd"
            icon="pi pi-plus"
            text
            rounded
            size="small"
            :aria-label="`Add ${p.displayName} to the map`"
            @click="emit('addPerson', p.id)"
          />
        </li>
        <li v-if="!shownPersons.length" class="muted">Nobody found.</li>
        <li v-if="matchingPersons.length > shownPersons.length" class="muted small">
          {{ matchingPersons.length - shownPersons.length }} more – narrow the search.
        </li>
      </ul>
    </template>
    <template v-else>
      <IconField>
        <InputIcon class="pi pi-search" />
        <InputText v-model="query" placeholder="Search items…" size="small" aria-label="Search items" />
      </IconField>
      <div class="filters">
        <MultiSelect
          v-model="types"
          :options="typeOptions"
          option-label="label"
          option-value="value"
          placeholder="Any type"
          :max-selected-labels="1"
          size="small"
          aria-label="Types"
        />
        <MultiSelect
          v-model="statusIds"
          :options="statusOptions"
          option-label="label"
          option-value="value"
          placeholder="Any status"
          :max-selected-labels="1"
          filter
          size="small"
          aria-label="Statuses"
        />
      </div>
      <p v-if="canAdd" class="muted hint">Drag an item onto the map, or add it in the middle with +.</p>
      <!-- Read only, the rows have no buttons: the list itself takes the focus, so the keyboard can scroll it. -->
      <ul class="rows" aria-label="Items" :tabindex="canAdd ? undefined : 0">
        <li
          v-for="item in shown"
          :key="item.id"
          :draggable="canAdd"
          :data-item="item.id"
          class="row"
          @dragstart="(e: DragEvent) => onDragStart(e, item)"
        >
          <i :class="itemTypes[item.type].icon" class="muted" aria-hidden="true" />
          <span class="text">
            <span class="title">{{ item.title }}</span>
            <span class="meta">
              <span class="mono">{{ itemKey(item) }}</span>
              <StatusBadge v-if="item.statusId" :status="statuses.byId.value.get(item.statusId)" />
              <span v-if="counts.get(item.id)" class="on-map">{{ counts.get(item.id) }}× on the map</span>
            </span>
          </span>
          <Button
            v-if="canAdd"
            icon="pi pi-plus"
            text
            rounded
            size="small"
            :aria-label="`Add ${item.title} to the map`"
            @click="emit('add', item.id)"
          />
        </li>
        <li v-if="!shown.length" class="muted">Nothing found.</li>
        <li v-if="matching.length > shown.length" class="muted small">
          {{ matching.length - shown.length }} more – narrow the search.
        </li>
      </ul>
    </template>
  </aside>
</template>

<style scoped>
.library {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
  width: 18rem;
  min-width: 18rem;
  padding: var(--pgpm-space-2);
  border-right: 1px solid var(--pgpm-border);
  overflow: hidden;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

h2 {
  margin: 0;
  font-size: 0.857rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--pgpm-muted);
}

.library :deep(.p-iconfield),
.library :deep(.p-iconfield input) {
  width: 100%;
}

.filters {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--pgpm-space-1);
}

.filters :deep(.p-multiselect) {
  min-width: 0;
}

.hint {
  margin: 0;
  font-size: 0.786rem;
}

.rows {
  flex: 1;
  list-style: none;
  margin: 0;
  padding: 0;
  overflow-y: auto;
}

.row {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  padding: 4px;
  border-radius: var(--p-border-radius-sm);
}

.row[draggable='true'] {
  cursor: grab;
}

.row:hover {
  background: var(--p-content-hover-background);
}

.text {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-1);
  font-size: 0.786rem;
  color: var(--pgpm-muted);
}

.on-map {
  color: var(--p-primary-color);
  white-space: nowrap;
}

.tabs {
  display: flex;
}

.tabs :deep(.p-togglebutton) {
  flex: 1;
}

.ellipsis {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.small {
  font-size: 0.857rem;
}

@media (max-width: 599px) {
  .library {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 5;
    width: auto;
    min-width: 0;
    max-height: 55%;
    border-right: 0;
    border-radius: var(--p-border-radius-lg) var(--p-border-radius-lg) 0 0;
    box-shadow: 0 -4px 16px rgb(0 0 0 / 15%);
    padding-bottom: calc(var(--pgpm-space-2) + env(safe-area-inset-bottom, 0px));
  }
}
</style>
