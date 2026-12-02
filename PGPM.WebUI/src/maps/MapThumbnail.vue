<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { previewBlob } from './preview'

/**
 * A map's stored preview (maps.preview) in the map list, from IndexedDB, offline too: one object URL per preview value,
 * revoked when the value changes and on unmount (the CSP allows `blob:`, no `data:`: doc 27). Without a preview, with
 * one that is no base64 or doesn't load, the map kind's icon.
 */
const props = defineProps<{ preview: string | null | undefined; icon: string }>()

const url = ref<string | null>(null)
const failed = ref(false)

function release() {
  if (url.value) URL.revokeObjectURL(url.value)
  url.value = null
}

watch(
  () => props.preview,
  (preview) => {
    release()
    failed.value = false
    const blob = previewBlob(preview)
    if (blob) url.value = URL.createObjectURL(blob)
  },
  { immediate: true },
)
onBeforeUnmount(release)
</script>

<template>
  <img v-if="url && !failed" :src="url" alt="" @error="failed = true" />
  <i v-else :class="icon" aria-hidden="true" />
</template>
