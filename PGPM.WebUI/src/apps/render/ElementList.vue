<script setup lang="ts">
import { computed } from 'vue'
import type { Declaration } from '../elements/registry'
import ElementView from './ElementView.vue'

/**
 * A container's children (docs/25-apps.md §6.1), drawn like the screen's: one below the other, buttons declared one after
 * another in a row.
 */
const props = defineProps<{ children: readonly Declaration[] }>()

type Block = { buttons: false; d: Declaration } | { buttons: true; items: Declaration[] }

const blocks = computed<Block[]>(() => {
  const out: Block[] = []
  for (const d of props.children) {
    const last = out.at(-1)
    if (d.kind === 'button' && last?.buttons) last.items.push(d)
    else if (d.kind === 'button') out.push({ buttons: true, items: [d] })
    else out.push({ buttons: false, d })
  }
  return out
})
</script>

<template>
  <div class="app-children">
    <template v-for="(block, i) in blocks" :key="i">
      <div v-if="block.buttons" class="buttons">
        <ElementView v-for="d in block.items" :key="String(d.name)" :d="d" />
      </div>
      <ElementView v-else :d="block.d" />
    </template>
  </div>
</template>

<style scoped>
.app-children {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
  min-width: 0;
}

.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2);
}
</style>
