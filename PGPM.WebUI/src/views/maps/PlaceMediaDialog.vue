<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import { computed, ref, watch } from 'vue'
import { fileSize } from '@/components/markdown/files'
import PersonPicker from '@/components/items/PersonPicker.vue'
import { linkSiteName } from '@/maps/videos'
import type { MapRequests } from './mapRequests'

/**
 * The map page's dialog for the *Person* and *Video* tools (doc 13 §2.1–§2.2, mapRequests.ts): a person picked from the
 * directory (the persons on the device, offline too); a video uploaded – MP4 or WebM, up to `Files:MaxVideoBytes`, stored
 * on the device with its poster and uploaded after the sync – or linked from one of the server's video sites.
 */
const props = defineProps<{ requests: MapRequests; videoSites: readonly string[]; maxVideoBytes: number }>()

const personId = ref<string | null>(null)
const link = ref('')
const linkError = ref<string | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)

const person = computed(() => props.requests.person.value)
const video = computed(() => props.requests.video.value)
const siteNames = computed(() => [...new Set(props.videoSites.map((s) => linkSiteName(s)))].join(', '))

watch(person, (p) => p && (personId.value = null))
watch(video, (v) => {
  if (!v) return
  link.value = ''
  linkError.value = null
})

function addPerson() {
  if (personId.value) props.requests.placePerson(personId.value)
}

function addLink() {
  linkError.value = props.requests.linkVideo(link.value)
}

function pickFile() {
  const input = fileInput.value
  if (!input) return
  input.value = ''
  input.click()
}

function filePicked() {
  const file = fileInput.value?.files?.[0]
  if (file) void props.requests.uploadVideo(file)
}
</script>

<template>
  <Dialog
    :visible="person !== null"
    modal
    header="Add a person"
    :style="{ width: 'min(30rem, 100vw)' }"
    data-testid="place-person-dialog"
    @update:visible="(v: boolean) => !v && requests.cancelPerson()"
  >
    <form class="form" @submit.prevent="addPerson">
      <label for="place-person">Person</label>
      <PersonPicker v-model="personId" input-id="place-person" placeholder="Name or e-mail…" />
      <small class="muted">A person may be on the map any number of times.</small>
      <Button type="submit" label="Add to the map" icon="pi pi-user-plus" size="small" :disabled="!personId" />
    </form>
  </Dialog>
  <Dialog
    :visible="video !== null"
    modal
    header="Add a video"
    :style="{ width: 'min(32rem, 100vw)' }"
    data-testid="place-video-dialog"
    @update:visible="(v: boolean) => !v && requests.cancelVideo()"
  >
    <section class="form">
      <h3>Upload</h3>
      <p class="muted small">MP4 or WebM, up to {{ fileSize(maxVideoBytes) }}. It plays online, streamed from PGPM.</p>
      <Button
        label="Choose a video file…"
        icon="pi pi-upload"
        size="small"
        severity="secondary"
        :loading="requests.uploading.value"
        @click="pickFile"
      />
      <input
        ref="fileInput"
        type="file"
        accept="video/mp4,video/webm,.mp4,.m4v,.webm"
        class="hidden-input"
        aria-label="Video file"
        tabindex="-1"
        data-testid="video-input"
        @change="filePicked"
      />
    </section>
    <form class="form link" novalidate @submit.prevent="addLink">
      <h3>Link</h3>
      <template v-if="videoSites.length">
        <label for="place-video-link">A link from {{ siteNames }}</label>
        <InputText
          id="place-video-link"
          v-model="link"
          type="url"
          placeholder="https://…"
          :invalid="!!linkError"
          @input="linkError = null"
        />
        <small v-if="linkError" class="field-error">{{ linkError }}</small>
        <Button type="submit" label="Add link" icon="pi pi-link" size="small" :disabled="!link.trim()" />
      </template>
      <Message v-else severity="secondary" size="small" :closable="false">
        Video links are turned off on this server.
      </Message>
    </form>
  </Dialog>
</template>

<style scoped>
.form {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.form > :deep(button) {
  align-self: flex-start;
}

.link {
  margin-top: var(--pgpm-space-4);
  padding-top: var(--pgpm-space-3);
  border-top: 1px solid var(--pgpm-border);
}

h3 {
  margin: 0;
  font-size: 0.857rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--pgpm-muted);
}

p {
  margin: 0;
}

.small {
  font-size: 0.857rem;
}

.hidden-input {
  display: none;
}
</style>
