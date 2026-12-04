<script setup lang="ts">
import { computed } from 'vue'
import type { Declaration } from '../elements/registry'
import { rendererOf } from './components'

/** One element of the screen, by its kind's component (components.ts); nothing for a kind that draws nothing. */
const props = defineProps<{ d: Declaration; stopping?: boolean; busy?: boolean }>()
const component = computed(() => rendererOf(props.d.kind))
</script>

<template>
  <component :is="component" v-if="component" v-bind="d.kind === 'button' ? { d, stopping, busy } : { d }" />
</template>
