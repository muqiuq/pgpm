<script setup lang="ts">
import IconField from 'primevue/iconfield'
import InputIcon from 'primevue/inputicon'
import InputText from 'primevue/inputtext'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import OfflinePersonsNote from '@/components/items/OfflinePersonsNote.vue'
import { localDb } from '@/local/db'
import { useOnline } from '@/local/lookups'
import { loadCorpus, loadReportCorpus, searchCorpus, type SearchCorpus, type SearchResult } from '@/local/search'
import { useSession } from '@/stores/session'

/**
 * The global search in the app bar (docs/01 §3): Ctrl/⌘ K focuses it; it searches every item type, the status reports
 * (doc 16 §2.6) and the persons in the local data (local/search.ts) – instant, offline; what it searches is read once
 * when it opens (the items first, then the reports) and kept until 30 s after it closed (docs/35 §5.2) – and
 * lists the results grouped *Items* / *Reports* / *Persons* below the field; online a last entry, *Search the directory
 * for "…"*, opens the Persons page with the search (the device holds only the persons one works with, docs/18 §3.2),
 * offline a line says so. Persons and that entry only with *Persons: View*: they open the directory's pages (doc 22). ↑/↓ move, Enter opens, Esc closes; a click opens too. A combobox with its listbox
 * (`aria-activedescendant`), closed on blur and after a navigation. On a phone the app bar opens it on demand
 * (`autofocus`); `done` tells it to fold again (a result chosen, Esc on the empty field, left empty).
 */
const props = defineProps<{ autofocus?: boolean }>()
const emit = defineEmits<{ done: [] }>()
const route = useRoute()
const router = useRouter()
const field = ref<{ $el?: HTMLElement } | null>(null)
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const shortcut = computed(() => (isMac ? '⌘K' : 'Ctrl K'))
const listId = 'global-search-results'

const query = ref('')
const debounced = ref('')
const open = ref(false)
const active = ref(0)
let timer: ReturnType<typeof setTimeout> | undefined

watch(query, (value) => {
  clearTimeout(timer)
  open.value = !!value.trim()
  timer = setTimeout(() => (debounced.value = value), 80)
})

// What the search looks through: read when it opens, not on every keystroke or change (docs/35 §5.2).
const corpus = shallowRef<SearchCorpus | null>(null)
let loading: Promise<void> | null = null
let generation = 0
let dropTimer: ReturnType<typeof setTimeout> | undefined
function ensureCorpus() {
  clearTimeout(dropTimer)
  if (corpus.value || loading) return
  const mine = ++generation
  loading = (async () => {
    const db = localDb()
    const items = await loadCorpus(db)
    if (mine !== generation) return
    corpus.value = items
    const withReports = await loadReportCorpus(db, items)
    if (mine === generation) corpus.value = withReports
  })()
    .catch(() => {
      // Nothing found rather than an error in the app bar.
    })
    .finally(() => (loading = null))
}
watch(open, (isOpen) => {
  if (isOpen) return ensureCorpus()
  clearTimeout(dropTimer)
  dropTimer = setTimeout(() => {
    generation++
    corpus.value = null
  }, 30_000)
})
watch(debounced, (text) => {
  if (text.trim()) ensureCorpus()
})
const found = computed<SearchResult[]>(() =>
  corpus.value && debounced.value.trim() ? searchCorpus(corpus.value, debounced.value) : [],
)
const online = useOnline()
const session = useSession()
/** The persons lead to the directory's pages, which need Persons: View (doc 22). */
const directory = computed(() => session.allows(['Persons', 'View']))
const local = computed(() =>
  debounced.value.trim() ? found.value.filter((r) => directory.value || r.kind !== 'person') : [],
)
/** The local results, and online the directory's entry last (with Persons: View). */
const results = computed<SearchResult[]>(() => {
  const text = debounced.value.trim()
  if (!text || !online.value || !directory.value) return local.value
  return [
    ...local.value,
    {
      kind: 'directory',
      id: 'directory',
      icon: 'pi pi-search',
      title: `Search the directory for “${text}”`,
      subtitle: '',
      to: { name: 'persons', query: { q: text } },
    },
  ]
})
const ready = computed(() => !!corpus.value && debounced.value === query.value)
watch(results, () => (active.value = 0))

const groups = computed(() => {
  const list = results.value.map((result, index) => ({ result, index }))
  return [
    { label: 'Items', entries: list.filter((e) => e.result.kind === 'item') },
    { label: 'Reports', entries: list.filter((e) => e.result.kind === 'report') },
    { label: 'Persons', entries: list.filter((e) => e.result.kind === 'person' || e.result.kind === 'directory') },
  ].filter((g) => g.entries.length)
})

const optionId = (index: number) => `global-search-option-${index}`
const activeId = computed(() => (open.value && results.value.length ? optionId(active.value) : undefined))

function input(): HTMLInputElement | null {
  const el = field.value?.$el
  return el instanceof HTMLInputElement ? el : (el?.querySelector('input') ?? null)
}

function choose(result: SearchResult | undefined) {
  if (!result) return
  open.value = false
  query.value = ''
  debounced.value = ''
  input()?.blur()
  emit('done')
  void router.push(result.to)
}

function onInputKey(event: KeyboardEvent) {
  const count = results.value.length
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!open.value) {
      open.value = !!query.value.trim()
      return
    }
    if (!count) return
    active.value = (active.value + (event.key === 'ArrowDown' ? 1 : count - 1)) % count
    document.getElementById(optionId(active.value))?.scrollIntoView?.({ block: 'nearest' })
  } else if (event.key === 'Enter') {
    if (!open.value || !count) return
    event.preventDefault()
    choose(results.value[active.value])
  } else if (event.key === 'Escape') {
    if (open.value) {
      event.preventDefault()
      open.value = false
    } else {
      query.value = ''
      input()?.blur()
      emit('done')
    }
  }
}

function onFocus() {
  open.value = !!query.value.trim()
}

function onBlur() {
  open.value = false
  if (!query.value.trim()) emit('done')
}

// Another page closes the results – not a change of the page's query (a list writes its search and filters there, a
// moment after typing: that closed the results while one typed here).
watch(
  () => route.path,
  () => (open.value = false),
)

function onKey(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    const el = input()
    el?.focus()
    el?.select()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  if (props.autofocus) input()?.focus()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  clearTimeout(timer)
  clearTimeout(dropTimer)
})
</script>

<template>
  <div class="global-search">
    <IconField ref="field" class="field">
      <InputIcon class="pi pi-search" />
      <InputText
        v-model="query"
        size="small"
        :placeholder="`Search (${shortcut})`"
        aria-label="Search"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="open"
        :aria-controls="listId"
        :aria-activedescendant="activeId"
        autocomplete="off"
        spellcheck="false"
        fluid
        data-testid="global-search"
        @keydown="onInputKey"
        @focus="onFocus"
        @blur="onBlur"
      />
    </IconField>
    <div v-show="open" :id="listId" class="results" role="listbox" aria-label="Search results">
      <div v-if="ready && !local.length" class="empty muted" role="presentation">
        {{ online ? 'Nothing found on this device' : 'Nothing found' }}
      </div>
      <div v-for="group in groups" :key="group.label" role="group" :aria-label="group.label">
        <div class="group-label" aria-hidden="true">{{ group.label }}</div>
        <div
          v-for="{ result, index } in group.entries"
          :id="optionId(index)"
          :key="`${result.kind}-${result.id}`"
          role="option"
          class="option"
          :class="{ active: index === active }"
          :aria-selected="index === active"
          @mousedown.prevent="choose(result)"
          @mousemove="active = index"
        >
          <i :class="result.icon" aria-hidden="true" />
          <span v-if="result.key" class="key mono muted">{{ result.key }}</span>
          <span class="title ellipsis">{{ result.title }}</span>
          <span v-if="result.subtitle" class="subtitle muted ellipsis">{{ result.subtitle }}</span>
        </div>
      </div>
      <OfflinePersonsNote v-if="!online && directory" class="offline-note" role="presentation" />
    </div>
  </div>
</template>

<style scoped>
.global-search {
  position: relative;
  width: min(28rem, 100%);
}

.results {
  position: absolute;
  top: calc(100% + var(--pgpm-space-1));
  left: 0;
  right: 0;
  z-index: 1100;
  max-height: min(28rem, 70vh);
  overflow-y: auto;
  padding: var(--pgpm-space-1) 0;
  background: var(--pgpm-panel);
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-md);
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
}

.group-label {
  padding: var(--pgpm-space-1) var(--pgpm-space-3);
  font-size: 0.786rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--pgpm-muted);
}

.option {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-height: 32px;
  padding: 0 var(--pgpm-space-3);
  cursor: pointer;
  min-width: 0;
}

.option.active {
  background: var(--p-highlight-background);
}

.option .key {
  flex: none;
  font-size: 0.857rem;
}

.option .title {
  flex: 0 1 auto;
}

.option .subtitle {
  flex: 1 1 0;
  font-size: 0.857rem;
}

.empty {
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
}

.offline-note {
  margin: var(--pgpm-space-1) var(--pgpm-space-2);
}
</style>
