<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import ProgressSpinner from 'primevue/progressspinner'
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { fileSize } from '@/components/markdown/files'
import { useFilePipeline } from '@/composables/useFileUrl'
import { localDb } from '@/local/db'
import { NotDownloaded } from '@/local/files'
import { drawPage, isPdf, openPdf, type OpenPdf } from '@/local/pdf'
import type { FileRow } from '@/local/rows'

/**
 * A file's viewer (doc 21 §5.4, option V2): a PDF drawn by pdf.js – loaded with this component, never with a map –, one
 * page at a time from the bytes on this device (downloaded first when online, then kept within the cache budget), with
 * the pages, zoom, *Open in new tab* (the browser's own viewer, V1) and *Download*; `canShowPage`: *Show this page on the
 * map* (`showPage`). Another file: its name, size and *Download*. Offline without the bytes: *Opens when online*.
 */
const props = withDefaults(defineProps<{ fileId: string; canShowPage?: boolean; shownPage?: number | null }>(), {
  canShowPage: false,
  shownPage: null,
})
const visible = defineModel<boolean>('visible', { default: false })
const emit = defineEmits<{ showPage: [page: number] }>()
const files = useFilePipeline()

const row = shallowRef<FileRow | null>(null)
const blob = shallowRef<Blob | null>(null)
const opened = shallowRef<OpenPdf | null>(null)
const doc = computed(() => opened.value?.doc ?? null)
const pdf = ref(false)
const page = ref(1)
const zoom = ref(1)
const loading = ref(true)
const problem = ref<string | null>(null)
const showing = ref(false)
const canvas = ref<HTMLCanvasElement | null>(null)
const stage = ref<HTMLElement | null>(null)
const pages = computed(() => doc.value?.numPages ?? 0)

async function load() {
  loading.value = true
  problem.value = null
  try {
    row.value = ((await localDb().synced('files').get(props.fileId)) as FileRow | undefined) ?? null
    blob.value = await files.fileBlob(props.fileId)
    pdf.value = await isPdf(blob.value)
    if (pdf.value) {
      opened.value = await openPdf(await blob.value.arrayBuffer())
      page.value = Math.min(Math.max(1, props.shownPage ?? 1), opened.value.doc.numPages)
    }
  } catch (e) {
    problem.value =
      e instanceof NotDownloaded ? 'Opens when online.' : e instanceof Error ? e.message : 'The file can’t be opened.'
  } finally {
    loading.value = false
  }
  await draw()
}

let drawing: Promise<void> | null = null
async function draw() {
  await nextTick()
  if (!doc.value || !canvas.value) return
  const width = Math.max(320, (stage.value?.clientWidth ?? 800) - 32) * zoom.value * (window.devicePixelRatio || 1)
  const run = (drawing ?? Promise.resolve()).then(async () => {
    try {
      await drawPage(doc.value!, page.value, width, canvas.value!)
      canvas.value!.style.width = `${width / (window.devicePixelRatio || 1)}px`
    } catch (e) {
      problem.value = e instanceof Error ? e.message : 'The page can’t be drawn.'
    }
  })
  drawing = run
  await run
}

watch([page, zoom], () => void draw())
watch(
  visible,
  (open) => {
    if (open) void load()
  },
  { immediate: true },
)
onBeforeUnmount(() => void opened.value?.close())

function openInTab() {
  if (!blob.value) return
  const url = URL.createObjectURL(blob.value.type ? blob.value : new Blob([blob.value], { type: 'application/pdf' }))
  window.open(url, '_blank', 'noopener')
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000)
}

function download() {
  if (!blob.value) return
  const url = URL.createObjectURL(blob.value)
  const link = document.createElement('a')
  link.href = url
  link.download = row.value?.fileName ?? 'file'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

async function showThisPage() {
  showing.value = true
  try {
    emit('showPage', page.value)
  } finally {
    showing.value = false
  }
}
</script>

<template>
  <Dialog
    v-model:visible="visible"
    modal
    maximizable
    dismissable-mask
    :header="row?.fileName ?? 'File'"
    :style="{ width: 'min(64rem, 100vw)' }"
    data-testid="file-viewer"
  >
    <div v-if="loading" class="center"><ProgressSpinner style="width: 32px; height: 32px" /></div>
    <Message v-else-if="problem" severity="secondary" :closable="false" data-testid="file-viewer-problem">
      {{ problem }}
    </Message>
    <template v-else-if="pdf">
      <div class="controls" role="toolbar" aria-label="Pages">
        <Button
          icon="pi pi-angle-left"
          text
          size="small"
          aria-label="Previous page"
          :disabled="page <= 1"
          @click="page--"
        />
        <span class="muted" data-testid="file-viewer-page" aria-live="polite">Page {{ page }} of {{ pages }}</span>
        <Button
          icon="pi pi-angle-right"
          text
          size="small"
          aria-label="Next page"
          :disabled="page >= pages"
          @click="page++"
        />
        <span class="spacer" />
        <Button
          icon="pi pi-search-minus"
          text
          size="small"
          aria-label="Zoom out"
          :disabled="zoom <= 0.5"
          @click="zoom /= 1.25"
        />
        <Button
          icon="pi pi-search-plus"
          text
          size="small"
          aria-label="Zoom in"
          :disabled="zoom >= 3"
          @click="zoom *= 1.25"
        />
      </div>
      <div ref="stage" class="stage">
        <canvas ref="canvas" :aria-label="`Page ${page} of ${row?.fileName ?? 'the PDF'}`" role="img" />
      </div>
    </template>
    <p v-else class="muted">{{ row?.fileName }} · {{ fileSize(row?.sizeBytes ?? 0) }} – no preview for this type.</p>
    <template #footer>
      <Button
        v-if="pdf && canShowPage && !problem"
        label="Show this page on the map"
        icon="pi pi-image"
        size="small"
        outlined
        :loading="showing"
        data-testid="file-viewer-show-page"
        @click="showThisPage"
      />
      <span class="spacer" />
      <Button
        v-if="pdf && blob"
        label="Open in new tab"
        icon="pi pi-external-link"
        size="small"
        severity="secondary"
        outlined
        data-testid="file-viewer-tab"
        @click="openInTab"
      />
      <Button
        v-if="blob"
        label="Download"
        icon="pi pi-download"
        size="small"
        severity="secondary"
        outlined
        @click="download"
      />
      <Button label="Close" size="small" text @click="visible = false" />
    </template>
  </Dialog>
</template>

<style scoped>
.center {
  display: grid;
  place-items: center;
  min-height: 12rem;
}

.controls {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  margin-bottom: var(--pgpm-space-2);
}

.spacer {
  flex: 1;
}

.stage {
  max-height: 72vh;
  overflow: auto;
  display: flex;
  justify-content: center;
  background: var(--pgpm-bg);
  padding: var(--pgpm-space-3);
}

.stage canvas {
  box-shadow: 0 1px 6px rgb(0 0 0 / 18%);
  background: #fff;
  height: auto;
}
</style>
