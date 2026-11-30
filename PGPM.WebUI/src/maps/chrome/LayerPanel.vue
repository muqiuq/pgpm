<script setup lang="ts">
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Popover from 'primevue/popover'
import { computed, nextTick, ref, watch } from 'vue'
import { lockModeOf, type LayerRow, type LockMode } from '../types'

/**
 * The layer panel (doc 01 §12.6): top layer first; rename (double-click), up/down, show/hide, lock, delete – a layer
 * with elements asks whether they move to the layer below or go with it. Visibility and lock are shared; with read
 * access the eye hides a layer for oneself only. A click makes a layer the one new elements go to. The lock button opens a
 * menu of three (doc 24 §4.2): unlocked, locked – clicks go through its elements –, locked but selectable. `highlightId`
 * marks a row the lock hint points at (doc 24 §5.2).
 */
const props = defineProps<{
  /** Bottom first, as stored. */
  layers: readonly LayerRow[]
  activeId: string | null
  canEdit: boolean
  hiddenLocally: ReadonlySet<string>
  counts: ReadonlyMap<string, number>
  /** A row to point out (the locked layer the user keeps clicking). */
  highlightId?: string | null
}>()
const emit = defineEmits<{
  add: []
  activate: [id: string]
  rename: [id: string, name: string]
  visible: [id: string, visible: boolean]
  hideLocally: [id: string, hidden: boolean]
  lock: [id: string, mode: LockMode]
  move: [id: string, direction: 'up' | 'down']
  delete: [id: string, mode: 'move' | 'delete']
  close: []
}>()

const topFirst = computed(() => [...props.layers].reverse())
const renaming = ref<string | null>(null)
const name = ref('')
const confirming = ref<string | null>(null)
const panel = ref<HTMLElement | null>(null)

async function startRename(layer: LayerRow) {
  if (!props.canEdit) return
  renaming.value = layer.id
  name.value = layer.name
  await nextTick()
  panel.value?.querySelector<HTMLInputElement>('.name-input')?.select()
}

function commitRename() {
  const id = renaming.value
  renaming.value = null
  const next = name.value.trim()
  const layer = props.layers.find((l) => l.id === id)
  if (id && layer && next && next !== layer.name) emit('rename', id, next)
}

function shown(layer: LayerRow) {
  return layer.is_visible && !props.hiddenLocally.has(layer.id)
}

function toggleVisible(layer: LayerRow) {
  if (props.canEdit) emit('visible', layer.id, !layer.is_visible)
  else emit('hideLocally', layer.id, !props.hiddenLocally.has(layer.id))
}

function remove(layer: LayerRow) {
  if ((props.counts.get(layer.id) ?? 0) > 0) confirming.value = layer.id
  else emit('delete', layer.id, 'delete')
}

function decide(mode: 'move' | 'delete') {
  if (confirming.value) emit('delete', confirming.value, mode)
  confirming.value = null
}

// --- the lock menu (doc 24 §4.2) ---
const LOCKS: { mode: LockMode; label: string; text: string; icon: string }[] = [
  { mode: 'unlocked', label: 'Unlocked', text: 'Elements can be selected and changed.', icon: 'pi pi-lock-open' },
  {
    mode: 'locked',
    label: 'Locked',
    text: 'Elements can’t be selected or changed; clicks go through.',
    icon: 'pi pi-lock',
  },
  {
    mode: 'selectable',
    label: 'Locked, selectable',
    text: 'Elements can’t be changed; a click shows them.',
    icon: 'pi pi-lock',
  },
]
const MODE_TEXT: Record<LockMode, string> = {
  unlocked: 'unlocked',
  locked: 'locked, clicks go through',
  selectable: 'locked, selectable',
}
const modeText = (layer: LayerRow) => MODE_TEXT[lockModeOf(layer)]
const lockMenu = ref<InstanceType<typeof Popover> | null>(null)
const lockFor = ref<LayerRow | null>(null)
function openLock(event: Event, layer: LayerRow) {
  lockFor.value = layer
  lockMenu.value?.toggle(event)
}
function chooseLock(mode: LockMode) {
  const layer = lockFor.value
  lockMenu.value?.hide()
  if (layer && mode !== lockModeOf(layer)) emit('lock', layer.id, mode)
}

// The row the hint points at, in view.
watch(
  () => props.highlightId,
  async (id) => {
    if (!id) return
    await nextTick()
    panel.value?.querySelector(`[data-layer="${id}"]`)?.scrollIntoView?.({ block: 'nearest' })
  },
  { immediate: true },
)
</script>

<template>
  <section ref="panel" class="layer-panel panel" aria-label="Layers">
    <header>
      <h3>Layers</h3>
      <Button v-if="canEdit" icon="pi pi-plus" size="small" text aria-label="Add layer" @click="emit('add')" />
      <Button icon="pi pi-times" size="small" text severity="secondary" aria-label="Close" @click="emit('close')" />
    </header>
    <ul>
      <li
        v-for="(layer, i) in topFirst"
        :key="layer.id"
        :class="{ active: layer.id === activeId, hidden: !shown(layer), highlight: layer.id === highlightId }"
        :data-layer="layer.id"
      >
        <template v-if="confirming === layer.id">
          <div class="confirm">
            <span>{{ counts.get(layer.id) }} element(s) on “{{ layer.name }}”:</span>
            <Button label="Move them down" size="small" @click="decide('move')" />
            <Button label="Delete them" size="small" severity="danger" text @click="decide('delete')" />
            <Button label="Cancel" size="small" severity="secondary" text @click="confirming = null" />
          </div>
        </template>
        <template v-else>
          <Button
            :icon="shown(layer) ? 'pi pi-eye' : 'pi pi-eye-slash'"
            size="small"
            text
            severity="secondary"
            :aria-label="shown(layer) ? `Hide ${layer.name}` : `Show ${layer.name}`"
            @click="toggleVisible(layer)"
          />
          <InputText
            v-if="renaming === layer.id"
            v-model="name"
            size="small"
            class="name-input"
            aria-label="Layer name"
            @keydown.enter="commitRename"
            @keydown.esc="renaming = null"
            @blur="commitRename"
          />
          <button
            v-else
            type="button"
            class="name"
            :title="canEdit ? 'Click: new elements go here · double-click: rename' : undefined"
            @click="emit('activate', layer.id)"
            @dblclick="startRename(layer)"
          >
            {{ layer.name }} <span class="muted">{{ counts.get(layer.id) ?? 0 }}</span>
          </button>
          <template v-if="canEdit">
            <Button
              :icon="layer.is_locked ? 'pi pi-lock' : 'pi pi-lock-open'"
              size="small"
              text
              :severity="layer.is_locked ? undefined : 'secondary'"
              :aria-label="`Lock of ${layer.name}: ${modeText(layer)}`"
              aria-haspopup="true"
              :title="`${layer.name}: ${modeText(layer)}`"
              @click="(e: Event) => openLock(e, layer)"
            />
            <Button
              icon="pi pi-angle-up"
              size="small"
              text
              severity="secondary"
              :disabled="i === 0"
              :aria-label="`Move ${layer.name} up`"
              @click="emit('move', layer.id, 'up')"
            />
            <Button
              icon="pi pi-angle-down"
              size="small"
              text
              severity="secondary"
              :disabled="i === topFirst.length - 1"
              :aria-label="`Move ${layer.name} down`"
              @click="emit('move', layer.id, 'down')"
            />
            <Button
              icon="pi pi-trash"
              size="small"
              text
              severity="secondary"
              :disabled="layers.length < 2"
              :aria-label="`Delete ${layer.name}`"
              @click="remove(layer)"
            />
          </template>
          <i
            v-else-if="layer.is_locked"
            role="img"
            class="pi pi-lock muted"
            :aria-label="`Locked: ${modeText(layer)}`"
            :title="`${layer.name}: ${modeText(layer)}`"
          />
        </template>
      </li>
    </ul>
    <Popover ref="lockMenu">
      <div class="lock-menu" role="group" :aria-label="lockFor ? `Lock of ${lockFor.name}` : 'Lock'">
        <button
          v-for="choice in LOCKS"
          :key="choice.mode"
          type="button"
          class="lock-choice"
          :aria-pressed="lockFor ? lockModeOf(lockFor) === choice.mode : false"
          :data-lock="choice.mode"
          @click="chooseLock(choice.mode)"
        >
          <i :class="choice.icon" aria-hidden="true" />
          <span class="lock-text">
            <span class="strong">{{ choice.label }}</span>
            <small class="muted">{{ choice.text }}</small>
          </span>
          <i v-if="lockFor && lockModeOf(lockFor) === choice.mode" class="pi pi-check" aria-hidden="true" />
        </button>
        <p class="muted lock-note">Locks apply to everybody.</p>
      </div>
    </Popover>
  </section>
</template>

<style scoped>
.layer-panel {
  width: 18rem;
  max-height: 60vh;
  overflow-y: auto;
  border-radius: var(--p-border-radius-md);
  box-shadow: 0 2px 10px rgb(0 0 0 / 12%);
  padding: var(--pgpm-space-1) var(--pgpm-space-2) var(--pgpm-space-2);
}

header {
  display: flex;
  align-items: center;
  gap: 2px;
}

h3 {
  flex: 1;
  font-size: 0.786rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--pgpm-muted);
}

ul {
  list-style: none;
  margin: 0;
  padding: 0;
}

li {
  display: flex;
  align-items: center;
  gap: 0;
  border-radius: var(--p-border-radius-sm);
}

li.active {
  background: var(--p-highlight-background);
}

li.highlight {
  outline: 2px solid var(--p-primary-color);
  outline-offset: -2px;
}

.lock-menu {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-width: 18rem;
}

.lock-choice {
  display: flex;
  align-items: flex-start;
  gap: var(--pgpm-space-2);
  width: 100%;
  padding: var(--pgpm-space-1) var(--pgpm-space-2);
  border: 0;
  border-radius: var(--p-border-radius-sm);
  background: none;
  color: var(--pgpm-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.lock-choice:hover,
.lock-choice:focus-visible {
  background: var(--p-content-hover-background);
}

.lock-choice[aria-pressed='true'] {
  background: var(--p-highlight-background);
}

.lock-choice > .pi {
  margin-top: 3px;
}

.lock-text {
  display: flex;
  flex: 1;
  flex-direction: column;
}

.lock-note {
  margin: var(--pgpm-space-1) var(--pgpm-space-2) 0;
  font-size: 0.857rem;
}

li.hidden .name {
  opacity: 0.55;
}

.name {
  flex: 1;
  min-width: 0;
  text-align: left;
  border: 0;
  background: none;
  color: var(--pgpm-text);
  font: inherit;
  padding: 4px;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.name-input {
  flex: 1;
  min-width: 0;
}

.confirm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--pgpm-space-1);
  padding: var(--pgpm-space-1);
  font-size: 0.857rem;
}
</style>
