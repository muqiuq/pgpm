<script setup lang="ts">
import { useFileUrl } from '@/composables/useFileUrl'

/**
 * `pgpm.image(file, { height, alt })` (docs/25-apps.md §6.1): a picture from the device's files – an item's cover, an
 * attachment – by its file id, as its thumbnail; a placeholder while it is looked up and where it isn't on the device.
 */
const props = defineProps<{ file: string; height: number; alt: string }>()
const url = useFileUrl(() => props.file, { thumbnail: true })
</script>

<template>
  <figure class="app-image" data-test="app-image">
    <img v-if="url" :src="url" :alt="alt" :style="{ height: `${height}px` }" />
    <span v-else class="placeholder muted" :style="{ height: `${height}px` }">
      <i class="pi pi-image" aria-hidden="true" />
      {{ url === undefined ? 'Loading…' : 'This picture is not on this device.' }}
    </span>
  </figure>
</template>

<style scoped>
.app-image {
  margin: 0;
}

.app-image img {
  max-width: 100%;
  object-fit: cover;
  border-radius: var(--p-border-radius-md);
  display: block;
}

.placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--pgpm-space-2);
  border: 1px dashed var(--pgpm-border);
  border-radius: var(--p-border-radius-md);
  max-width: 24rem;
}
</style>
