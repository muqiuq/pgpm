<script setup lang="ts">
import AutoComplete from 'primevue/autocomplete'
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { personsApi, SEARCH_MIN_LENGTH } from '@/api/persons'
import { normalise } from '@/composables/useLocalTable'
import { useOnline, usePersons } from '@/local/lookups'
import { storeDirectoryPerson } from '@/local/persons'
import type { PersonRow } from '@/local/rows'
import OfflinePersonsNote from './OfflinePersonsNote.vue'

/**
 * A person, by type-ahead over name and e-mail (docs/01 §4.6, docs/18 §3.2): the persons on this device first; online a
 * second block *From the directory* – the server's search over the whole directory (name, e-mail, department), a moment
 * after typing –, whose pick is stored on the device at once, so the name shows right away and offline too. Offline only
 * the device's persons can be picked: an orange line says so as soon as the picker opens (and to screen readers with the
 * field), a search without results *Not on this device…* (§3.6). Inactive persons are not offered (docs/01 §16). v-model
 * is the person's id; `exclude`: ids not to offer (assigned already).
 */
const props = withDefaults(
  defineProps<{ exclude?: readonly string[]; placeholder?: string; inputId?: string; disabled?: boolean }>(),
  { exclude: () => [], placeholder: 'Name or e-mail…', inputId: undefined, disabled: false },
)
const personId = defineModel<string | null>({ default: null })
const persons = usePersons()
const online = useOnline()
const warningId = `person-picker-offline-${useId()}`

/** The directory's search: after this pause, from this many characters, this many persons. */
const SEARCH_DELAY = 250
const SEARCH_MIN = SEARCH_MIN_LENGTH
const SEARCH_LIMIT = 10
const LOCAL_LIMIT = 20

interface Block {
  label: string
  items: PersonRow[]
}

const picked = ref<PersonRow | string | null>(null)
const local = ref<PersonRow[]>([])
const directory = ref<PersonRow[]>([])
const searching = ref(false)
const failed = ref(false)
/** Persons picked from the directory, until the device's list has them. */
const fetched = new Map<string, PersonRow>()
let timer: ReturnType<typeof setTimeout> | undefined
let request = 0

const byId = (id: string) => persons.byId.value.get(id) ?? fetched.get(id) ?? null

watch(
  [personId, () => persons.byId.value],
  ([id]) => {
    const current = typeof picked.value === 'object' && picked.value ? picked.value.id : null
    if (id !== current) picked.value = id ? byId(id) : null
  },
  { immediate: true },
)

const candidates = computed(() =>
  persons.all.value.filter((p) => p.isActive !== false && !props.exclude.includes(p.id)),
)

/** Online two blocks (empty ones left out); offline the device's persons alone. */
const suggestions = computed<Block[] | PersonRow[]>(() => {
  if (!online.value) return local.value
  const blocks: Block[] = [
    { label: 'On this device', items: local.value },
    { label: 'From the directory', items: directory.value },
  ]
  return blocks.filter((b) => b.items.length)
})

const emptyMessage = computed(() =>
  !online.value
    ? 'Not on this device. Connect to search the whole directory.'
    : searching.value
      ? 'Searching the directory…'
      : failed.value
        ? 'The directory could not be searched. Only people on this device are offered.'
        : 'No person found.',
)

function search(event: { query: string }) {
  const query = event.query.trim()
  const words = normalise(query).split(/\s+/).filter(Boolean)
  local.value = candidates.value
    .filter((p) => {
      const text = normalise(`${p.displayName} ${p.email ?? ''}`)
      return words.every((w) => text.includes(w))
    })
    .slice(0, LOCAL_LIMIT)
  directory.value = []
  failed.value = false
  clearTimeout(timer)
  const mine = ++request
  searching.value = online.value && query.length >= SEARCH_MIN
  if (!searching.value) return
  timer = setTimeout(async () => {
    try {
      // Every user's search (doc 22): active persons only, at most SEARCH_MAX (30, as many as LOCAL_LIMIT + SEARCH_LIMIT).
      const found = await personsApi.search(query)
      if (mine !== request) return
      const shown = new Set([...local.value.map((p) => p.id), ...props.exclude, ...persons.byId.value.keys()])
      directory.value = found.filter((p) => !shown.has(p.id)).slice(0, SEARCH_LIMIT)
    } catch {
      if (mine === request) failed.value = true
    } finally {
      if (mine === request) searching.value = false
    }
  }, SEARCH_DELAY)
}

async function select(value: unknown) {
  if (!value || typeof value !== 'object') {
    picked.value = (value as string | null) ?? null
    personId.value = null
    return
  }
  const person = value as PersonRow
  picked.value = person
  if (!persons.byId.value.has(person.id)) {
    // From the directory: on the device before anything names it.
    fetched.set(person.id, person)
    await storeDirectoryPerson(person)
  }
  personId.value = person.id
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <span class="person-picker">
    <span v-if="!online" :id="warningId" class="sr-only">
      Offline: only people already on this device can be picked. The whole directory is searchable when you're online.
    </span>
    <AutoComplete
      :model-value="picked"
      :suggestions="suggestions"
      option-label="displayName"
      :option-group-label="online ? 'label' : undefined"
      :option-group-children="online ? 'items' : undefined"
      :input-id="inputId"
      :placeholder="placeholder"
      :disabled="disabled"
      :empty-search-message="emptyMessage"
      :pt="{ pcInputText: { root: { 'aria-describedby': online ? undefined : warningId } } }"
      force-selection
      complete-on-focus
      size="small"
      fluid
      @complete="search"
      @update:model-value="select"
    >
      <template #header>
        <OfflinePersonsNote v-if="!online" class="picker-note" />
      </template>
      <template #optiongroup="{ option }">
        <span class="group-label">{{ option.label }}</span>
      </template>
      <template #option="{ option }">
        <div class="person-option">
          <span>{{ option.displayName }}</span>
          <small v-if="option.email || option.department || option.jobTitle" class="muted">
            {{ [option.email, option.department, option.jobTitle].filter(Boolean).join(' · ') }}
          </small>
        </div>
      </template>
      <template #footer>
        <small v-if="online && searching && suggestions.length" class="more muted">Searching the directory…</small>
      </template>
    </AutoComplete>
  </span>
</template>

<style scoped>
/* The field's root is the AutoComplete's, laid out by the form around it. */
.person-picker {
  display: contents;
}

.person-option {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}

.picker-note {
  margin: var(--pgpm-space-1);
}

.group-label {
  font-size: 0.786rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--pgpm-muted);
}

.more {
  display: block;
  padding: var(--pgpm-space-1) var(--pgpm-space-3);
}
</style>
