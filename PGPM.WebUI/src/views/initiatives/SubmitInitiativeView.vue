<script setup lang="ts">
import InheritedShares from '@/components/share/InheritedShares.vue'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import ProgressSpinner from 'primevue/progressspinner'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import FieldEditor from '@/components/fields/FieldEditor.vue'
import EditingPage from '@/components/markdown/EditingPage.vue'
import { fileSize } from '@/components/markdown/files'
import MarkdownEditor from '@/components/markdown/MarkdownEditor.vue'
import MarkdownView from '@/components/markdown/MarkdownView.vue'
import { provideMarkdownServices, type FileKind } from '@/components/markdown/services'
import type { MarkdownFile } from '@/components/markdown/types'
import { UploadError } from '@/components/markdown/useUpload'
import PageHeader from '@/components/PageHeader.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { useNotify } from '@/composables/useNotify'
import { fromDraft } from '@/domain/fields/fieldWidget'
import { itemRoute } from '@/domain/itemTypes'
import { appFiles } from '@/local/boot'
import { localDb } from '@/local/db'
import { appDrafts } from '@/local/drafts'
import type { HeldFile } from '@/local/files'
import {
  formLabels,
  initialValues,
  initiativeDraftKey,
  initiativeDrafts,
  submissionErrors,
  SubmissionError,
  submitInitiative,
  useFormsAvailableToMe,
  type InitiativeDraft,
  type InitiativeSubmission,
} from '@/local/initiatives'
import { useGroups, useOnline, usePersons } from '@/local/lookups'
import { repo } from '@/local/repo'
import type { FieldDefinitionRow } from '@/local/rows'
import { uuidv7 } from '@/local/uuid'
import { useSession } from '@/stores/session'
import { fieldGroups, goesToNames, submittedBanner, submittedText, triageShares } from './submit'

/**
 * Submitting an initiative (doc 20 §6.3, `/initiatives/new/<form>`), the whole window like the report editor's: the
 * form's intro, the title and the description with its labels (the description in the Markdown editor, required where
 * the form says so), the fields it asks for under their sections' names in its order – the field editors in their form
 * mode, a Markdown field in the Markdown editor; presets aren't shown, the submission sets them –, attachments where the
 * form takes them (held on this device until submitted, offline too), *Goes to:* the groups it goes to, *Cancel* and
 * *Submit*. A crash-safe draft is kept on this device per form while writing (`new:initiatives:<form>:<id>`, its files
 * held with it) and offered again when the page opens; it goes on submitting, *Discard*, or leaving with the changes
 * dropped. *Submit* names the required ones left empty (`submissionErrors`), then writes the whole initiative in one
 * batch – offline too, confirmed as saved on this device while the changes can't get through – and opens its page with
 * *Submitted. … will look at it.*, naming the groups that work on it (not those that only read it). A submission the
 * server refuses (the daily limit, the form archived meanwhile) comes back here as a draft with the reason
 * (local/initiatives.ts `keepRefusedInitiative`).
 */
const props = defineProps<{ formId: string }>()
const router = useRouter()
const session = useSession()
const notify = useNotify()
const online = useOnline()
const groups = useGroups()
const persons = usePersons()
const { forms, loaded } = useFormsAvailableToMe()
const form = computed(() => forms.value.find((f) => f.form.id === props.formId) ?? null)
const labels = computed(() => formLabels(form.value?.form ?? { titleLabel: null, descriptionLabel: null }))
const sections = computed(() => (form.value ? fieldGroups(form.value) : []))
const goesTo = computed(() => (form.value ? goesToNames(form.value.shares, groups.value) : []))
// Who will look at it (the banner): the groups that work on it, not those that only read it.
const triagers = computed(() => (form.value ? goesToNames(triageShares(form.value.shares), groups.value) : []))
const context = computed(() => ({ personName: (id: string) => persons.byId.value.get(id)?.displayName }))
const unavailable = computed(() =>
  session.isAdmin || session.allows(['Initiatives', 'Create'])
    ? 'This form isn’t offered to you (any more).'
    : 'Your rights don’t include submitting initiatives.',
)

/** Where *Back* and *Cancel* go: the page the form was opened from, else the initiatives. */
const from = typeof window.history.state?.back === 'string' ? (window.history.state.back as string) : null
const backTitle = from ? router.resolve(from).meta.title : undefined
const backLabel = typeof backTitle === 'string' && backTitle ? backTitle : 'Initiatives'
const leave = () => (from ? router.push(from) : router.push({ name: 'initiatives' }))

// --- the form and its draft ------------------------------------------------------------------------------------------

/** The draft's id: chosen when writing starts (or the draft's). */
const draftId = ref('')
const draftKey = computed(() => initiativeDraftKey(props.formId, draftId.value))
const title = ref('')
const description = ref('')
const values = ref<Record<string, unknown>>({})
const held = ref<HeldFile[]>([])
const opened = ref(false)
const restored = ref<{ at: string; refused: string | null } | null>(null)
const errors = ref<Record<string, string>>({})
/** *Missing: …* (or the first value refused) after a submit the checks stopped, until the next one. */
const refusal = ref<string | null>(null)
const saving = ref(false)
const page = ref<InstanceType<typeof EditingPage> | null>(null)
const descriptionEditor = ref<InstanceType<typeof MarkdownEditor> | null>(null)
const fieldEditors = new Map<string, InstanceType<typeof MarkdownEditor>>()

type State = Pick<InitiativeDraft, 'title' | 'description' | 'values' | 'files'>
const snapshot = (s: State) =>
  JSON.stringify({ title: s.title, description: s.description, values: s.values, files: s.files.map((f) => f.id) })
const current = (): State => ({
  title: title.value,
  description: description.value,
  values: values.value,
  files: held.value,
})
const fresh = (): State => ({
  title: '',
  description: '',
  values: form.value ? initialValues(form.value) : {},
  files: [],
})
/** What the page opened with: changes are measured against it (leaving asks). */
const openedWith = ref('')
const dirty = computed(() => opened.value && snapshot(current()) !== openedWith.value)

function open(state: State) {
  title.value = state.title
  description.value = state.description
  values.value = { ...state.values }
  held.value = [...state.files]
  errors.value = {}
  openedWith.value = snapshot(state)
  opened.value = true
}

let opening = false
watch(
  [loaded, form],
  async ([ready, f]) => {
    if (!ready || !f || opened.value || opening) return
    opening = true
    const [found] = await initiativeDrafts(localDb(), f.form.id)
    if (found) {
      draftId.value = found.draft.id
      open(found.draft)
      restored.value = { at: found.savedAt, refused: found.draft.refused ?? null }
    } else {
      draftId.value = uuidv7()
      open(fresh())
    }
    opening = false
  },
  { immediate: true },
)

let timer: ReturnType<typeof setTimeout> | undefined
/** Submitted: no draft is written any more. */
let done = false
function stopTimer() {
  clearTimeout(timer)
  timer = undefined
}
/** Worth keeping: anything the submitter put in (the fields' own defaults don't count). */
const worthKeeping = () => snapshot(current()) !== snapshot(fresh())
function writeDraft() {
  stopTimer()
  if (!opened.value || done || !form.value) return
  if (!worthKeeping()) {
    void appDrafts.remove(draftKey.value)
    return
  }
  const draft: InitiativeDraft = { id: draftId.value, formId: props.formId, ...current() }
  void appDrafts.write(draftKey.value, {
    revision: null,
    text: JSON.stringify(draft),
    savedAt: new Date().toISOString(),
  })
}
/** Ctrl/⌘ S never submits here (doc 21 §6.2): it writes the draft now and says so. */
const draftNote = ref<string | null>(null)
function keepDraft() {
  writeDraft()
  if (worthKeeping())
    draftNote.value = `Draft saved on this device ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
}
watch(
  [title, description, values, held],
  () => {
    if (!opened.value) return
    stopTimer()
    timer = setTimeout(writeDraft, 800)
  },
  { deep: true },
)
// Leaving within the pause: the draft is written now.
onBeforeUnmount(() => {
  if (timer !== undefined) writeDraft()
})

async function dropDraft() {
  stopTimer()
  await appDrafts.remove(draftKey.value)
  await appFiles.dropHeld(draftKey.value)
}

/** *Discard*: the draft goes, the form starts empty. */
async function startOver() {
  await dropDraft()
  restored.value = null
  draftId.value = uuidv7()
  open(fresh())
}

function setValue(fieldId: string, value: unknown) {
  values.value = { ...values.value, [fieldId]: value }
  if (errors.value[fieldId]) errors.value = { ...errors.value, [fieldId]: '' }
}
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const inputId = (field: FieldDefinitionRow) => `initiative-field-${field.key}`
const required = (mode: string) => mode === 'require'

// --- files -----------------------------------------------------------------------------------------------------------

/** The page's files are held for its draft until submitted; attachments only where the form takes them. */
const sink = () => appFiles.heldSink(draftKey.value, (f) => (held.value = [...held.value, f]))
provideMarkdownServices({
  fileSink: {
    store: (file, kind: FileKind, progress) => {
      if (kind !== 'image' && !form.value?.form.allowFiles)
        return Promise.reject(
          new UploadError('failed', `${form.value?.form.name ?? 'This form'} takes no attachments.`),
        )
      return sink().store(file, kind, progress)
    },
  },
})
const files = computed<MarkdownFile[]>(() =>
  held.value.map((f) => ({
    id: f.id,
    name: f.fileName,
    size: f.sizeBytes,
    contentType: f.contentType,
    kind: f.purpose === 'attachment' ? ('attachment' as const) : ('image' as const),
    status: 'pending' as const,
  })),
)
const attachments = computed(() => held.value.filter((f) => f.purpose !== 'embedded'))
const fileInput = ref<HTMLInputElement | null>(null)

async function onFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const picked = Array.from(input.files ?? [])
  input.value = ''
  for (const file of picked) {
    try {
      await sink().store(file, 'attachment')
    } catch (e) {
      notify.error(e, 'Not attached')
    }
  }
  if (errors.value.files) errors.value = { ...errors.value, files: '' }
}

async function removeFile(file: HeldFile) {
  held.value = held.value.filter((f) => f.id !== file.id)
  await appFiles.dropHeld(draftKey.value, new Set(held.value.map((f) => f.id)))
}

// --- submitting ------------------------------------------------------------------------------------------------------

const texts = new Set<string>(['text', 'url', 'email', 'textarea'])

/** What goes out: the texts as their fields keep them (trimmed), the editors' last keystrokes included. */
function submission(): InitiativeSubmission {
  if (descriptionEditor.value) description.value = descriptionEditor.value.current()
  for (const [fieldId, editor] of fieldEditors) setValue(fieldId, editor.current() || null)
  const fields = new Map((form.value?.fields ?? []).map((f) => [f.field.id, f.field]))
  const out: Record<string, unknown> = {}
  for (const [id, value] of Object.entries(values.value)) {
    const field = fields.get(id)
    out[id] = field && texts.has(field.type) && typeof value === 'string' ? fromDraft(field, value) : value
  }
  return {
    title: title.value,
    description: description.value,
    values: out,
    files: held.value,
    personId: session.personId,
  }
}

async function submit() {
  const f = form.value
  if (!f || saving.value) return
  const input = submission()
  const found = submissionErrors(f, input)
  errors.value = found.errors
  refusal.value = null
  if (Object.keys(found.errors).length) {
    const error = new SubmissionError(found.errors, found.missing)
    refusal.value = error.message
    notify.error(error, 'Not submitted')
    return
  }
  saving.value = true
  stopTimer()
  try {
    const item = await submitInitiative({ repo, files: appFiles }, f, input)
    done = true
    await appDrafts.remove(draftKey.value)
    await appFiles.dropHeld(draftKey.value)
    // Nothing unsaved any more: leaving doesn't ask.
    openedWith.value = snapshot(current())
    submittedBanner.value = { itemId: item.id, text: submittedText(triagers.value) }
    notify.saved('Initiative submitted', online.value ? undefined : 'It is sent when the connection is back.')
    await router.replace(itemRoute(item))
  } catch (e) {
    if (e instanceof SubmissionError) errors.value = { ...e.errors }
    refusal.value = e instanceof Error ? e.message : String(e)
    notify.error(e, 'Not submitted')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div v-if="!loaded" class="center"><ProgressSpinner style="width: 32px; height: 32px" /></div>
  <div v-else-if="!form" class="page">
    <PageHeader title="Submit an initiative" />
    <Message severity="secondary" :closable="false">
      {{ unavailable }} <RouterLink :to="{ name: 'initiatives' }">All initiatives</RouterLink>
    </Message>
  </div>
  <div v-else-if="!opened" class="center"><ProgressSpinner style="width: 32px; height: 32px" /></div>
  <EditingPage
    v-else
    ref="page"
    :back-label="backLabel"
    :saving="saving"
    :dirty="dirty"
    save-label="Submit"
    submits
    :saved-note="draftNote"
    @save="submit"
    @keep-draft="keepDraft"
    @cancel="leave"
    @discard="dropDraft"
  >
    <template #title>
      <h1 class="heading ellipsis">
        Submit an initiative <span class="muted">· {{ form.form.name }}</span>
      </h1>
    </template>
    <form class="submit-form" novalidate data-testid="initiative-submit" @submit.prevent>
      <Message v-if="restored" :severity="restored.refused ? 'warn' : 'info'" :closable="false" class="restored">
        <span v-if="restored.refused">Not submitted: {{ restored.refused }} It was kept as a draft.</span>
        <span v-else>Your draft from <RelativeTime :value="restored.at" /> is back.</span>
        <Button label="Discard" size="small" text @click="startOver" />
      </Message>
      <MarkdownView v-if="form.form.intro" :source="form.form.intro" class="intro" data-testid="initiative-intro" />
      <p class="muted legend">Fields marked <span aria-hidden="true">*</span> are required.</p>

      <div class="field">
        <label for="initiative-title"
          >{{ labels.title }} <span class="required" aria-hidden="true">*</span
          ><span class="sr-only"> (required)</span></label
        >
        <InputText id="initiative-title" v-model="title" :maxlength="300" :invalid="!!errors.title" fluid />
        <small v-if="errors.title" class="field-error">{{ errors.title }}</small>
      </div>
      <div class="field" role="group" aria-labelledby="initiative-description-label">
        <span id="initiative-description-label" class="label"
          >{{ labels.description }}
          <template v-if="form.form.descriptionRequired"
            ><span class="required" aria-hidden="true">*</span><span class="sr-only"> (required)</span></template
          ></span
        >
        <MarkdownEditor
          :key="draftId"
          ref="descriptionEditor"
          v-model="description"
          mode="page"
          layout="inline"
          height="14rem"
          :files="files"
          :class="{ invalid: !!errors.description }"
        />
        <small v-if="errors.description" class="field-error">{{ errors.description }}</small>
      </div>

      <section
        v-for="group in sections"
        :key="group.section.id"
        class="section"
        :aria-labelledby="`initiative-section-${group.section.id}`"
        :data-testid="`initiative-section-${group.section.id}`"
      >
        <h2 :id="`initiative-section-${group.section.id}`" class="section-name">{{ group.section.name }}</h2>
        <div
          v-for="{ field, row } in group.fields"
          :key="field.id"
          class="field"
          :role="field.type === 'markdown' ? 'group' : undefined"
          :aria-labelledby="field.type === 'markdown' ? `${inputId(field)}-label` : undefined"
          :data-testid="`initiative-field-${field.key}`"
        >
          <component
            :is="field.type === 'markdown' ? 'span' : 'label'"
            :id="`${inputId(field)}-label`"
            :for="field.type === 'markdown' ? undefined : inputId(field)"
            class="label"
            >{{ field.label }}
            <template v-if="required(row.mode)"
              ><span class="required" aria-hidden="true">*</span><span class="sr-only"> (required)</span></template
            ></component
          >
          <MarkdownEditor
            v-if="field.type === 'markdown'"
            :key="`${draftId}:${field.id}`"
            :ref="
              (el) =>
                el
                  ? fieldEditors.set(field.id, el as InstanceType<typeof MarkdownEditor>)
                  : fieldEditors.delete(field.id)
            "
            :model-value="text(values[field.id])"
            mode="field"
            layout="inline"
            height="10rem"
            :files="files"
            @update:model-value="(v: string) => setValue(field.id, v || null)"
          />
          <FieldEditor
            v-else
            :field="field"
            :value="values[field.id] ?? null"
            :save="async (v: unknown) => setValue(field.id, v)"
            :context="context"
            :input-id="inputId(field)"
            :invalid="!!errors[field.id]"
            form
          />
          <small v-if="errors[field.id]" class="field-error">{{ errors[field.id] }}</small>
          <small v-else-if="field.helpText" class="field-hint">{{ field.helpText }}</small>
        </div>
      </section>

      <div
        v-if="form.form.allowFiles"
        class="field attachments"
        role="group"
        aria-labelledby="initiative-attachments-label"
      >
        <span id="initiative-attachments-label" class="label">Attachments</span>
        <ul v-if="attachments.length" class="files" data-testid="initiative-attachments">
          <li v-for="file in attachments" :key="file.id">
            <i class="pi pi-paperclip muted" aria-hidden="true" />
            <span class="ellipsis">{{ file.fileName }}</span>
            <small class="muted">{{ fileSize(file.sizeBytes) }}</small>
            <Button
              icon="pi pi-times"
              size="small"
              text
              rounded
              severity="secondary"
              :aria-label="`Remove ${file.fileName}`"
              @click="removeFile(file)"
            />
          </li>
        </ul>
        <div>
          <Button
            label="Attach a file"
            icon="pi pi-paperclip"
            size="small"
            severity="secondary"
            outlined
            @click="fileInput?.click()"
          />
        </div>
        <input ref="fileInput" type="file" multiple hidden data-testid="initiative-file-input" @change="onFiles" />
        <small v-if="errors.files" class="field-error">{{ errors.files }}</small>
        <small v-else class="field-hint">Kept on this device until the initiative is submitted.</small>
      </div>

      <Message v-if="refusal" severity="error" :closable="false" role="alert" data-testid="initiative-refusal">
        Not submitted. {{ refusal }}
      </Message>
      <InheritedShares area="Initiatives" :groups="groups" />
      <footer class="footer">
        <p class="goes-to" data-testid="initiative-goes-to">
          <span class="muted">Goes to:</span> {{ goesTo.join(', ') }}
        </p>
        <div class="actions">
          <Button label="Cancel" severity="secondary" text @click="page?.cancel()" />
          <Button
            label="Submit"
            icon="pi pi-check"
            :loading="saving"
            data-testid="initiative-submit-button"
            @click="submit"
          />
        </div>
      </footer>
    </form>
  </EditingPage>
</template>

<style scoped>
.center {
  display: flex;
  justify-content: center;
  padding: var(--pgpm-space-6);
}

.heading {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
}

.submit-form {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-4);
  max-width: 52rem;
  margin: 0 auto;
  padding: var(--pgpm-space-4);
}

.restored {
  margin: 0;
}

.intro {
  padding-bottom: var(--pgpm-space-2);
  border-bottom: 1px solid var(--pgpm-border);
}

.legend {
  margin: 0;
  font-size: 0.857rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  min-width: 0;
}

.field > .label,
.field > label {
  font-weight: 500;
}

.required {
  color: var(--pgpm-fail);
}

.section {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
}

.section-name {
  margin: var(--pgpm-space-2) 0 0;
  font-size: 0.857rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--pgpm-muted);
}

.invalid {
  border-color: var(--p-inputtext-invalid-border-color);
}

.files {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}

.files li {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--pgpm-space-3);
  padding-top: var(--pgpm-space-3);
  border-top: 1px solid var(--pgpm-border);
}

.goes-to {
  margin: 0;
}

.actions {
  display: flex;
  gap: var(--pgpm-space-2);
}
</style>
