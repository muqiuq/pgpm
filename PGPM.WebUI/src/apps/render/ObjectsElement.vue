<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { itemTypes } from '@/domain/itemTypes'
import type { ItemType } from '@/local/rows'
import { initials } from '@/maps/cards'
import type { Declaration } from '../elements/registry'
import AppImage from './AppImage.vue'
import { screenContextKey } from './context'

/**
 * PGPM's own objects on an app's screen (docs/25-apps.md §6.1): an item's card (its type, key, status, title, owner and
 * status line, opening the item) alone or in a grid, a person's chip, people as overlapping initials, a picture from the
 * device's files (AppImage). A row of pgpm.data is drawn as it is; an id is looked up on the device.
 */
const props = defineProps<{ d: Declaration }>()
const ctx = inject(screenContextKey)!

type Row = Record<string, unknown>
const isRow = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const nameOf = (v: unknown) => (isRow(v) ? String(v.name ?? v.title ?? '') : '')

/** The titles of the items and persons given by id, looked up on the device. */
const looked = ref(new Map<string, string>())
async function lookUp(type: 'item' | 'person', ids: string[]) {
  const next = new Map(looked.value)
  for (const id of ids) {
    if (next.has(id)) continue
    const one = await ctx.choice(type, id).catch(() => null)
    next.set(id, one ? one.title + (one.subtitle && type === 'item' ? `\u0000${one.subtitle}` : '') : '')
  }
  looked.value = next
}

// --- item cards ---

interface Card {
  id: string
  key: string
  type: ItemType | null
  title: string
  url: string | null
  status: string | null
  category: string | null
  owner: string
  statusLine: string
  fields: [string, unknown][]
}

function cardOf(item: unknown): Card {
  if (!isRow(item)) {
    const id = String(item)
    const [title, key] = (looked.value.get(id) ?? '').split('\u0000')
    return {
      id,
      key: key ?? '',
      type: null,
      title: title || 'Not on this device',
      url: null,
      status: null,
      category: null,
      owner: '',
      statusLine: '',
      fields: [],
    }
  }
  const type = typeof item.type === 'string' && item.type in itemTypes ? (item.type as ItemType) : null
  const status = isRow(item.status) ? item.status : null
  return {
    id: String(item.id ?? ''),
    key: String(item.key ?? ''),
    type,
    title: String(item.title ?? 'Untitled'),
    url: typeof item.url === 'string' && item.url.startsWith('/') ? item.url : null,
    status: status ? String(status.name ?? '') : null,
    category: status ? String(status.category ?? '') : null,
    owner: nameOf(item.owner),
    statusLine: typeof item.statusLine === 'string' ? item.statusLine : '',
    fields: isRow(item.fields)
      ? Object.entries(item.fields).filter(([, v]) => v !== null && v !== undefined && v !== '')
      : [],
  }
}

const itemList = computed(() =>
  props.d.kind === 'itemCard' ? [props.d.item] : Array.isArray(props.d.items) ? (props.d.items as unknown[]) : [],
)
const itemMax = computed(() =>
  props.d.kind === 'itemCards' && typeof props.d.max === 'number' ? Math.max(1, Math.round(props.d.max)) : 24,
)
const cards = computed(() => itemList.value.slice(0, itemMax.value).map(cardOf))

// --- persons ---

interface Person {
  name: string
  initials: string
}
function personOf(p: unknown): Person {
  let name = nameOf(p)
  if (!isRow(p)) {
    const text = String(p)
    name = UUID.test(text) ? (looked.value.get(text) ?? '') || 'Unknown person' : text
  }
  return { name, initials: initials(name) }
}
const person = computed(() => personOf(props.d.person))
const peopleMax = computed(() => (typeof props.d.max === 'number' ? Math.max(1, Math.round(props.d.max)) : 8))
const people = computed(() => (Array.isArray(props.d.people) ? (props.d.people as unknown[]).map(personOf) : []))

watch(
  () => [props.d.item, props.d.items, props.d.person, props.d.people],
  () => {
    const items = itemList.value.filter((i): i is string => typeof i === 'string' && !!i)
    if (items.length) void lookUp('item', items)
    const persons = [props.d.person, ...(Array.isArray(props.d.people) ? (props.d.people as unknown[]) : [])].filter(
      (p): p is string => typeof p === 'string' && UUID.test(p),
    )
    if (persons.length) void lookUp('person', persons)
  },
  { immediate: true },
)

function open(event: MouseEvent, to: string | null) {
  if (!to || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
  event.preventDefault()
  ctx.navigate(to)
}
const shown = (v: unknown) => (Array.isArray(v) ? v.join(', ') : isRow(v) ? String(v.name ?? v.title ?? '') : String(v))
</script>

<template>
  <div
    v-if="d.kind === 'itemCard' || d.kind === 'itemCards'"
    :class="d.kind === 'itemCards' ? 'app-item-grid' : 'app-item-one'"
    :data-test="`app-${d.kind}`"
  >
    <component
      :is="card.url ? 'a' : 'div'"
      v-for="card in cards"
      :key="card.id"
      :href="card.url ?? undefined"
      class="app-item-card panel"
      :class="{ link: !!card.url }"
      @click="open($event, card.url)"
    >
      <span class="top">
        <i v-if="card.type" :class="itemTypes[card.type].icon" :title="itemTypes[card.type].label" aria-hidden="true" />
        <span v-if="card.key" class="key mono muted">{{ card.key }}</span>
        <span v-if="card.status" class="status" :class="card.category">{{ card.status }}</span>
      </span>
      <span class="title">{{ card.title }}</span>
      <span v-if="card.statusLine" class="line muted ellipsis" :title="card.statusLine">{{ card.statusLine }}</span>
      <dl v-if="card.fields.length" class="fields">
        <template v-for="[key, value] in card.fields" :key="key">
          <dt class="muted">{{ key }}</dt>
          <dd>{{ shown(value) }}</dd>
        </template>
      </dl>
      <span v-if="card.owner" class="owner muted">
        <span class="avatar small" aria-hidden="true">{{ initials(card.owner) }}</span>
        {{ card.owner }}
      </span>
    </component>
    <p v-if="itemList.length > cards.length" class="muted more">and {{ itemList.length - cards.length }} more</p>
  </div>

  <span v-else-if="d.kind === 'personChip'" class="app-person" data-test="app-person">
    <span class="avatar" aria-hidden="true">{{ person.initials }}</span>
    <span class="name">{{ person.name }}</span>
    <span v-if="d.role" class="muted role">· {{ String(d.role) }}</span>
  </span>

  <span
    v-else-if="d.kind === 'avatars'"
    class="app-avatars"
    role="img"
    :aria-label="people.map((p) => p.name).join(', ')"
    data-test="app-avatars"
  >
    <span v-for="(p, i) in people.slice(0, peopleMax)" :key="i" class="avatar" :title="p.name">{{ p.initials }}</span>
    <span
      v-if="people.length > peopleMax"
      class="avatar more"
      :title="
        people
          .slice(peopleMax)
          .map((p) => p.name)
          .join(', ')
      "
    >
      +{{ people.length - peopleMax }}
    </span>
  </span>

  <AppImage
    v-else-if="d.kind === 'image'"
    :file="String(d.file)"
    :height="typeof d.height === 'number' ? d.height : 160"
    :alt="typeof d.alt === 'string' ? d.alt : ''"
  />
</template>

<style scoped>
.app-item-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: var(--pgpm-space-3);
}

.app-item-one {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.app-item-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  color: var(--pgpm-text);
  min-width: 0;
}

.app-item-card.link {
  text-decoration: none;
  cursor: pointer;
}

.app-item-card.link:hover {
  border-color: var(--p-primary-color);
}

.app-item-card.link:focus-visible {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 2px;
}

.top {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  font-size: 0.857rem;
}

.status {
  margin-left: auto;
  padding: 0 6px;
  border-radius: 999px;
  border: 1px solid var(--pgpm-border);
  white-space: nowrap;
}

.status.closed {
  color: var(--pgpm-muted);
}

.title {
  font-weight: 600;
  overflow-wrap: anywhere;
}

.line,
.owner {
  font-size: 0.857rem;
}

.owner {
  display: flex;
  align-items: center;
  gap: 4px;
}

.fields {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 0 var(--pgpm-space-2);
  margin: 0;
  font-size: 0.857rem;
}

.fields dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.more {
  margin: 0;
  align-self: center;
}

.avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 50%;
  background: color-mix(in srgb, var(--p-primary-color) 16%, var(--pgpm-panel));
  border: 2px solid var(--pgpm-panel);
  color: var(--pgpm-text);
  font-size: 0.75rem;
  font-weight: 600;
}

.avatar.small {
  width: 20px;
  height: 20px;
  border-width: 1px;
  font-size: 0.643rem;
}

.app-person {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  align-self: flex-start;
  max-width: 100%;
}

.app-avatars {
  display: inline-flex;
  align-self: flex-start;
}

.app-avatars .avatar + .avatar {
  margin-left: -8px;
}

.avatar.more {
  background: var(--pgpm-border);
}
</style>
