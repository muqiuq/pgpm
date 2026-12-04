<script setup lang="ts">
import Button from 'primevue/button'
import { computed, inject } from 'vue'
import type { Declaration } from '../elements/registry'
import { screenContextKey } from './context'
import { pressWith } from './selection'

/**
 * `pgpm.button(name, label, { style })` (PLM's, docs/25-apps.md §5.4): a press runs the handler of its name. While its own
 * run is under way it is **Stop** (AppScreen draws that); every other control is disabled. A press carries the rows
 * picked in the screen's tables (`pgpm.selection`, selection.ts). In a live app (docs/30-live-apps.md §6.8) it is `busy`
 * while its handler runs – the rest of the screen stays usable.
 */
const props = defineProps<{ d: Declaration; stopping?: boolean; busy?: boolean }>()
const context = inject(screenContextKey)!
const severity = computed(() =>
  props.d.style === 'danger' ? 'danger' : props.d.style === 'primary' ? undefined : 'secondary',
)
</script>

<template>
  <Button
    v-if="stopping"
    label="Stop"
    icon="pi pi-stop"
    severity="danger"
    size="small"
    :data-button="String(d.name)"
    @click="context.press(String(d.name))"
  />
  <Button
    v-else
    :label="String(d.label)"
    :severity="severity"
    size="small"
    :data-button="String(d.name)"
    :disabled="context.disabled.value || busy"
    :loading="busy"
    @click="pressWith(context, String(d.name))"
  />
</template>
