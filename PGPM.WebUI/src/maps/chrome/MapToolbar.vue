<script setup lang="ts">
import Button from 'primevue/button'
import Popover from 'primevue/popover'
import { computed, ref } from 'vue'
import { chosenIcon, ICONS, iconOf, type IconKey } from '../icons'
import { TOOL_INFO, type Tool } from '../tools'
import { chosenFlag, flagName } from '../flags'
import FlagPicker from './FlagPicker.vue'
import IconSymbol from './IconSymbol.vue'

/**
 * The tools on the left (doc 01 §12.4), with undo and redo, the layer panel and the map's properties below. A toolbar
 * for the keyboard too: ↑/↓ (and ←/→) move between its buttons, Home/End go to the first/last; Tab leaves it.
 */
const props = defineProps<{
  tools: readonly Tool[]
  canEdit: boolean
  canUndo: boolean
  canRedo: boolean
  undoLabel: string | null
  redoLabel: string | null
  layersOpen: boolean
}>()
const tool = defineModel<Tool>('tool', { required: true })
const emit = defineEmits<{ undo: []; redo: []; layers: []; properties: [] }>()

const shown = computed(() =>
  TOOL_INFO.filter((t) => props.tools.includes(t.tool) && (props.canEdit || t.tool === 'select' || t.tool === 'hand')),
)
const bar = ref<HTMLElement | null>(null)
function onKey(e: KeyboardEvent) {
  const buttons = [...(bar.value?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [])]
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (at < 0) return
  const next =
    e.key === 'ArrowDown' || e.key === 'ArrowRight'
      ? (at + 1) % buttons.length
      : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
        ? (at - 1 + buttons.length) % buttons.length
        : e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? buttons.length - 1
            : -1
  if (next < 0) return
  e.preventDefault()
  buttons[next]!.focus()
}
const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'

// doc 21 §7.2: the *Icon* tool opens a palette of the eleven; the one picked is placed with the next click.
const palette = ref<InstanceType<typeof Popover> | null>(null)
// doc 32 §10.1: the *Flag* tool opens the flag picker; the one picked is placed with the next click.
const flags = ref<InstanceType<typeof Popover> | null>(null)
function pick(event: Event, t: Tool) {
  if (t === 'icon') palette.value?.toggle(event)
  else if (t === 'flag') flags.value?.toggle(event)
  else tool.value = t
}
function chooseFlag(code: string) {
  chosenFlag.value = code
  tool.value = 'flag'
  flags.value?.hide()
}
function choose(key: IconKey) {
  chosenIcon.value = key
  tool.value = 'icon'
  palette.value?.hide()
}
</script>

<template>
  <div
    ref="bar"
    class="map-toolbar panel"
    role="toolbar"
    aria-label="Map tools"
    aria-orientation="vertical"
    @keydown="onKey"
  >
    <Button
      v-for="t in shown"
      :key="t.tool"
      v-tooltip.right="
        t.tool === 'icon'
          ? `Icon: ${iconOf(chosenIcon).label}`
          : t.tool === 'flag'
            ? `Flag: ${flagName(chosenFlag)}`
            : t.label
      "
      :icon="t.icon"
      size="small"
      :text="tool !== t.tool"
      :severity="tool === t.tool ? undefined : 'secondary'"
      :aria-label="t.tool === 'icon' ? 'Icon…' : t.tool === 'flag' ? 'Flag…' : t.label"
      :aria-pressed="tool === t.tool"
      :aria-haspopup="t.tool === 'icon' || t.tool === 'flag' ? 'true' : undefined"
      :data-tool="t.tool"
      @click="(e: Event) => pick(e, t.tool)"
    />
    <Popover ref="palette">
      <div class="palette" role="group" aria-label="Icons" data-testid="icon-palette">
        <button
          v-for="i in ICONS"
          :key="i.key"
          v-tooltip.bottom="i.label"
          type="button"
          class="choice"
          :class="{ chosen: i.key === chosenIcon }"
          :aria-label="i.label"
          :aria-pressed="i.key === chosenIcon"
          :data-icon="i.key"
          @click="choose(i.key)"
        >
          <IconSymbol :icon="i.key" :size="28" />
        </button>
      </div>
    </Popover>
    <Popover ref="flags">
      <FlagPicker :chosen="chosenFlag" @choose="chooseFlag" />
    </Popover>
    <span class="separator" />
    <template v-if="canEdit">
      <Button
        v-tooltip.right="undoLabel ? `Undo ${undoLabel.toLowerCase()} (${mod}Z)` : 'Undo'"
        icon="pi pi-undo"
        size="small"
        text
        severity="secondary"
        aria-label="Undo"
        :disabled="!canUndo"
        @click="emit('undo')"
      />
      <Button
        v-tooltip.right="redoLabel ? `Redo ${redoLabel.toLowerCase()} (${mod}⇧Z)` : 'Redo'"
        icon="pi pi-refresh"
        size="small"
        text
        severity="secondary"
        aria-label="Redo"
        :disabled="!canRedo"
        @click="emit('redo')"
      />
    </template>
    <Button
      v-tooltip.right="'Layers'"
      icon="pi pi-clone"
      size="small"
      :text="!layersOpen"
      severity="secondary"
      aria-label="Layers"
      :aria-pressed="layersOpen"
      data-layers-button
      @click="emit('layers')"
    />
    <Button
      v-tooltip.right="'Map properties'"
      icon="pi pi-cog"
      size="small"
      text
      severity="secondary"
      aria-label="Map properties"
      @click="emit('properties')"
    />
  </div>
</template>

<style scoped>
.map-toolbar {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--pgpm-space-1);
  border-radius: var(--p-border-radius-md);
  box-shadow: 0 2px 10px rgb(0 0 0 / 10%);
  max-height: 100%;
  overflow-y: auto;
}

.palette {
  display: grid;
  grid-template-columns: repeat(4, 40px);
  gap: var(--pgpm-space-1);
}

.choice {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: 1px solid transparent;
  border-radius: var(--p-border-radius-md);
  background: none;
  cursor: pointer;
}

.choice:hover,
.choice:focus-visible {
  background: var(--p-content-hover-background);
}

.choice.chosen {
  border-color: var(--p-primary-color);
}

.separator {
  height: 1px;
  margin: var(--pgpm-space-1) 2px;
  background: var(--pgpm-border);
}
</style>
