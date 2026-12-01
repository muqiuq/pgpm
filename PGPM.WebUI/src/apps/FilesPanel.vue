<script setup lang="ts">
import Button from 'primevue/button'
import type { OfferedFile } from './sandbox/app'

/**
 * Files from this run (PLM docs/34 "O"; docs/25-apps.md §5.4): what the press offered with `pgpm.download()`. Nothing is
 * written to the device until *Download*; *Share* where the device can. The next press, or leaving, drops them.
 */
defineProps<{ files: readonly OfferedFile[]; taken: ReadonlySet<string> }>()
const emit = defineEmits<{ took: [name: string]; dismiss: [] }>()

function bytesOf(base64: string): Uint8Array {
  const text = atob(base64)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}

const fileOf = (offered: OfferedFile) =>
  new File(
    [typeof offered.text === 'string' ? offered.text : (bytesOf(offered.base64 ?? '') as BlobPart)],
    offered.name,
    { type: offered.mime },
  )

const sizeOf = (offered: OfferedFile) => {
  const bytes = fileOf(offered).size
  return bytes < 1024
    ? `${bytes} B`
    : bytes < 1048576
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1048576).toFixed(1)} MB`
}

function download(offered: OfferedFile) {
  const url = URL.createObjectURL(fileOf(offered))
  const link = document.createElement('a')
  link.href = url
  link.download = offered.name
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
  emit('took', offered.name)
}

const canShare = (offered: OfferedFile) =>
  typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [fileOf(offered)] })

async function share(offered: OfferedFile) {
  try {
    await navigator.share({ files: [fileOf(offered)] })
    emit('took', offered.name)
  } catch {
    // Cancelled.
  }
}
</script>

<template>
  <section v-if="files.length" class="app-files" aria-label="Files from this run">
    <h4>Files from this run</h4>
    <p class="muted hint">
      Nothing is written to this device until you press Download. The next press, or leaving, drops them.
    </p>
    <ul>
      <li v-for="file in files" :key="file.name">
        <bdi class="name">{{ file.name }}</bdi>
        <span class="muted"> · {{ sizeOf(file) }}<template v-if="taken.has(file.name)"> · downloaded</template></span>
        <Button label="Download" icon="pi pi-download" size="small" text @click="download(file)" />
        <Button v-if="canShare(file)" label="Share" icon="pi pi-share-alt" size="small" text @click="share(file)" />
      </li>
    </ul>
    <Button label="Dismiss" size="small" text @click="emit('dismiss')" />
  </section>
</template>

<style scoped>
.app-files h4 {
  margin: 0;
  font-size: 1rem;
}

.hint {
  margin: 2px 0 var(--pgpm-space-1);
  font-size: 0.857rem;
}

ul {
  list-style: none;
  margin: 0;
  padding: 0;
}

li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--pgpm-space-1);
}

.name {
  font-weight: 500;
}
</style>
