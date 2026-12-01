<script setup lang="ts">
import Dialog from 'primevue/dialog'
import { defineAsyncComponent, ref, watch } from 'vue'
import { appVersion } from './api'

/**
 * *Diff* on a code change in the chat (docs/25-apps.md §9.1): the version before and the version the change made, side by
 * side in PGPM's Monaco diff (loaded when first opened).
 */
const MonacoDiff = defineAsyncComponent(() => import('@/components/markdown/MonacoDiff.vue'))

const props = defineProps<{ appId: string; previous: number; version: number }>()
const visible = defineModel<boolean>('visible', { default: false })

const before = ref<string | null>(null)
const after = ref<string | null>(null)
const failed = ref<string | null>(null)

watch(
  () => [visible.value, props.previous, props.version] as const,
  async ([open, previous, version]) => {
    if (!open) return
    before.value = after.value = failed.value = null
    try {
      const [a, b] = await Promise.all([appVersion(props.appId, previous), appVersion(props.appId, version)])
      before.value = a.code
      after.value = b.code
    } catch (e) {
      failed.value = e instanceof Error ? e.message : 'The versions could not be loaded.'
    }
  },
  { immediate: true },
)
</script>

<template>
  <Dialog
    v-model:visible="visible"
    :header="`v${previous} → v${version}`"
    modal
    maximizable
    :style="{ width: 'min(72rem, 100vw)' }"
  >
    <p v-if="failed" class="failed" role="alert">{{ failed }}</p>
    <p v-else-if="before === null || after === null" class="muted">Loading the versions…</p>
    <MonacoDiff
      v-else
      :original="before"
      :modified="after"
      :original-label="`Version ${previous}`"
      :modified-label="`Version ${version}`"
      height="min(70vh, 40rem)"
    />
  </Dialog>
</template>

<style scoped>
.failed {
  color: var(--pgpm-fail);
}
.muted {
  color: var(--pgpm-muted);
}
</style>
