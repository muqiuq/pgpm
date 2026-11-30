<script setup lang="ts">
import Button from 'primevue/button'
import { computed, onBeforeUnmount, onMounted } from 'vue'

/**
 * The lock hint (doc 24 §5.2): a callout beside the toolbar's *Layers* button, pointing at it, for someone who keeps pressing
 * an element of a locked layer – or presses with a drawing tool while every layer is locked or hidden. *Show layers* opens
 * the layer panel at the layer; *Unlock* unlocks it for everyone. Announced politely; Escape, × or 15 s close it.
 */
const props = defineProps<{
  kind: 'layer' | 'map'
  /** The layer's name (kind `layer`). */
  layerName?: string | null
  /** Its elements are selectable, only not to be changed. */
  selectable?: boolean
  /** Kind `map`: every layer is locked (else some are hidden). */
  allLocked?: boolean
  /** Its distance from the top of the toolbar's box: level with the *Layers* button. */
  top: number
}>()
const emit = defineEmits<{ showLayers: []; unlock: []; close: [] }>()

const LIFETIME_MS = 15_000
let timer: ReturnType<typeof setTimeout> | null = null
onMounted(() => (timer = setTimeout(() => emit('close'), LIFETIME_MS)))
onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
})

const title = computed(() => (props.kind === 'map' ? 'The map is locked' : 'This layer is locked'))
</script>

<template>
  <div
    class="lock-hint panel"
    role="status"
    data-testid="lock-hint"
    :style="{ marginTop: `${top}px` }"
    @keydown.esc.stop.prevent="emit('close')"
  >
    <span class="pointer" aria-hidden="true" />
    <div class="head">
      <strong>{{ title }}</strong>
      <Button
        icon="pi pi-times"
        size="small"
        text
        rounded
        severity="secondary"
        aria-label="Close the hint"
        @click="emit('close')"
      />
    </div>
    <p v-if="kind === 'map'">
      {{
        allLocked
          ? 'Every layer is locked, so nothing can be selected, moved or added.'
          : 'Every layer is locked or hidden, so nothing can be added.'
      }}
    </p>
    <p v-else>
      <em>{{ layerName }}</em> is locked: its elements can’t be
      {{ selectable ? 'moved or changed' : 'selected or moved' }}.
    </p>
    <div class="actions">
      <Button label="Show layers" size="small" severity="secondary" outlined @click="emit('showLayers')" />
      <Button
        v-if="kind === 'layer'"
        v-tooltip.bottom="'Unlocks it for everyone'"
        :label="`Unlock ${layerName}`"
        icon="pi pi-lock-open"
        size="small"
        @click="emit('unlock')"
      />
    </div>
  </div>
</template>

<style scoped>
.lock-hint {
  position: relative;
  width: 17rem;
  max-width: calc(100vw - 80px);
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  border-radius: var(--p-border-radius-md);
  box-shadow: 0 2px 10px rgb(0 0 0 / 14%);
  border-left: 3px solid var(--p-primary-color);
}

/* The callout's point, at the Layers button. */
.pointer {
  position: absolute;
  top: 12px;
  left: -9px;
  width: 0;
  height: 0;
  border-top: 6px solid transparent;
  border-bottom: 6px solid transparent;
  border-right: 6px solid var(--p-primary-color);
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--pgpm-space-1);
}

p {
  margin: var(--pgpm-space-1) 0 var(--pgpm-space-2);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-1);
}
</style>
