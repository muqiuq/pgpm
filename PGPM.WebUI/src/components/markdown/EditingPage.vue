<script setup lang="ts">
import Button from 'primevue/button'
import { useConfirm } from 'primevue/useconfirm'
import { onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { usePreferences } from '@/stores/preferences'

/**
 * The editing page (PNMTD docs/locations-knowledge-plan.md §5.9): the whole window is the editor's. Never a
 * dialog or a side panel.
 *
 * - The drawer folds to its rail while the page is open, and comes back as it was: a hold on the
 *   preferences store, not a change of the preference.
 * - The header stays at the top: back (which cancels), the title, the status, the editor's switch and
 *   Preview (slot `mode`), who else is editing (slot `others`), Cancel (*Close* with nothing unsaved), *Save* (Ctrl/⌘ S)
 *   that saves and stays, and *Save & close* (doc 21 §6). A page that submits (`submits`: a new report, an initiative)
 *   has *Cancel* and its submit button only, and Ctrl/⌘ S never submits there: it asks the view to keep its draft
 *   (`keepDraft`). `savedNote` (*Saved 10:42*) shows what the last save did.
 * - The details are a row under it, folded to one line (`detailsSummary`), opened with a click.
 * - Under the header the page scrolls as one: the details as long as they are, the notices, then the editor (the
 *   default slot), at least the height of the window under the header (`100cqh` of `.editing-scroll`). An editor
 *   that scrolls inside (Markdown, the plain text area) is that height: scrolled to, it has the window.
 * - Leaving with unsaved changes asks: Cancel and back, the router, and closing the tab.
 *
 * MarkdownEditor puts itself into it; a view uses MarkdownEditor, not this directly.
 */
const props = withDefaults(
  defineProps<{
    /** Back's label: *P-0042*, the map's name. */
    backLabel?: string
    saving?: boolean
    canSave?: boolean
    /** Unsaved changes: leaving asks first. */
    dirty?: boolean
    /** The folded details row's line (*summary · 2 tags · 1 link · note*); no row without it. */
    detailsSummary?: string
    saveLabel?: string
    /** A page that submits (doc 21 §6.2): one submit button, and Ctrl/⌘ S keeps the draft instead. */
    submits?: boolean
    /** What the last save did, beside the buttons: *Saved 10:42*, *Draft saved on this device*. */
    savedNote?: string | null
  }>(),
  {
    backLabel: 'Back',
    saving: false,
    canSave: true,
    dirty: false,
    detailsSummary: undefined,
    saveLabel: 'Save',
    submits: false,
    savedNote: null,
  },
)
const detailsOpen = defineModel<boolean>('detailsOpen', { default: false })
const emit = defineEmits<{
  /** Save (`close`: and go back – *Save & close*, a submit). */
  save: [close: boolean]
  /** Ctrl/⌘ S on a page that submits: keep the draft on this device now. */
  keepDraft: []
  /** Cancel or back, after the person agreed to drop their changes. The view navigates away. */
  cancel: []
  /** The changes are dropped (Cancel, or leaving, confirmed): the editor clears its draft. */
  discard: []
}>()

const preferences = usePreferences()
const confirm = useConfirm()
const detailsId = useId()
let releaseRail: (() => void) | null = null
let leaveAllowed = false

function ask(header: string, message: string, accept: string): Promise<boolean> {
  return new Promise((resolve) =>
    confirm.require({
      header,
      message,
      icon: 'pi pi-exclamation-triangle',
      acceptProps: { label: accept, severity: 'danger' },
      rejectProps: { label: 'Keep editing', severity: 'secondary', text: true },
      accept: () => resolve(true),
      reject: () => resolve(false),
      onHide: () => resolve(false),
    }),
  )
}

async function cancel() {
  if (props.dirty && !(await ask('Discard your changes?', 'What you changed here is not saved.', 'Discard'))) {
    return
  }
  if (props.dirty) {
    emit('discard')
  }
  leaveAllowed = true
  emit('cancel')
}

/** Which button's save is under way, for its spinner. */
const closing = ref(false)

function save(close: boolean) {
  if (props.canSave && !props.saving) {
    closing.value = close
    emit('save', close)
  }
}

onBeforeRouteLeave(async () => {
  if (leaveAllowed || !props.dirty) {
    leaveAllowed = false
    return true
  }
  const leave = await ask('Leave without saving?', 'What you changed here is not saved.', 'Leave')
  if (leave) {
    emit('discard')
  }
  return leave
})

function onKey(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's') {
    event.preventDefault()
    if (props.submits) emit('keepDraft')
    else save(false)
  }
}

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (props.dirty) {
    event.preventDefault()
    event.returnValue = ''
  }
}

onMounted(() => {
  releaseRail = preferences.holdRail()
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('beforeunload', onBeforeUnload)
})

onBeforeUnmount(() => {
  releaseRail?.()
  window.removeEventListener('keydown', onKey, true)
  window.removeEventListener('beforeunload', onBeforeUnload)
})

defineExpose({ cancel })
</script>

<template>
  <div class="editing-page">
    <header class="editing-header">
      <div class="start">
        <Button
          class="back"
          icon="pi pi-angle-left"
          :label="backLabel"
          text
          severity="secondary"
          :aria-label="dirty ? `Back to ${backLabel}, without saving` : `Back to ${backLabel}`"
          @click="cancel"
        />
        <div class="title"><slot name="title" /></div>
        <div v-if="$slots.status" class="status"><slot name="status" /></div>
      </div>
      <div class="end">
        <div v-if="$slots.mode" class="mode"><slot name="mode" /></div>
        <div v-if="$slots.others" class="others"><slot name="others" /></div>
        <slot name="actions" />
        <span v-if="savedNote" class="saved-note" role="status" data-testid="saved-note">{{ savedNote }}</span>
        <Button :label="dirty || submits ? 'Cancel' : 'Close'" severity="secondary" text @click="cancel" />
        <Button
          v-if="submits"
          :label="saveLabel"
          icon="pi pi-check"
          :loading="saving"
          :disabled="!canSave"
          @click="save(true)"
        />
        <template v-else>
          <Button
            v-tooltip.bottom="'Ctrl/⌘ S'"
            :label="saveLabel"
            icon="pi pi-save"
            severity="secondary"
            outlined
            :loading="saving && !closing"
            :disabled="!canSave"
            data-testid="save-stay"
            @click="save(false)"
          />
          <Button
            label="Save & close"
            icon="pi pi-check"
            :loading="saving && closing"
            :disabled="!canSave"
            data-testid="save-close"
            @click="save(true)"
          />
        </template>
      </div>
    </header>
    <div class="editing-scroll">
      <div v-if="detailsSummary !== undefined" class="details" :class="{ open: detailsOpen }">
        <button
          type="button"
          class="details-toggle"
          :aria-expanded="detailsOpen"
          :aria-controls="detailsId"
          @click="detailsOpen = !detailsOpen"
        >
          <i :class="detailsOpen ? 'pi pi-angle-down' : 'pi pi-angle-right'" aria-hidden="true" />
          <span class="label">Details</span>
          <span v-if="!detailsOpen && detailsSummary" class="summary ellipsis">{{ detailsSummary }}</span>
        </button>
        <div v-show="detailsOpen" :id="detailsId" class="details-body"><slot name="details" /></div>
      </div>
      <div v-if="$slots.notices" class="notices"><slot name="notices" /></div>
      <div class="editing-body"><slot /></div>
    </div>
  </div>
</template>

<style scoped>
/* The window under the app bar, and no more: the header stays, what is under it scrolls (§5.9). */
.editing-page {
  display: flex;
  flex-direction: column;
  height: calc(100dvh - var(--pgpm-header-height));
  min-height: 20rem;
  background: var(--pgpm-panel);
}

.editing-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2) var(--pgpm-space-3);
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  border-bottom: 1px solid var(--pgpm-border);
}

.start,
.end {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.start {
  flex: 1 1 24rem;
}

.end {
  flex: 0 1 auto;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.back {
  flex: 0 0 auto;
}

.title {
  flex: 1 1 auto;
  min-width: 0;
}

.status,
.mode,
.others {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.others {
  color: var(--pgpm-muted);
  font-size: 0.9286rem;
}

.saved-note {
  color: var(--pgpm-muted);
  font-size: 0.9286rem;
  white-space: nowrap;
}

.details {
  border-bottom: 1px solid var(--pgpm-border);
}

.details-toggle {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  width: 100%;
  min-width: 0;
  padding: var(--pgpm-space-1) var(--pgpm-space-4);
  border: none;
  background: none;
  color: var(--pgpm-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.details-toggle:hover {
  background: var(--p-content-hover-background);
}

.details-toggle .label {
  font-weight: 500;
}

.details-toggle .summary {
  color: var(--pgpm-muted);
}

.details-body {
  padding: var(--pgpm-space-2) var(--pgpm-space-4) var(--pgpm-space-3);
}

.notices {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  padding: var(--pgpm-space-2) var(--pgpm-space-3) 0;
}

/* One scroll for the details, the notices and the editor; its height is the editor's least (100cqh). */
.editing-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  container-type: size;
}

.editing-body {
  min-height: 100cqh;
  position: relative;
}

@media (max-width: 599px) {
  .editing-header {
    padding: var(--pgpm-space-1) var(--pgpm-space-2);
  }

  .start,
  .end {
    flex-basis: 100%;
  }
}
</style>
