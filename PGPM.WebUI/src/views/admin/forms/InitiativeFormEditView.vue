<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import ProgressSpinner from 'primevue/progressspinner'
import Select from 'primevue/select'
import Textarea from 'primevue/textarea'
import ToggleSwitch from 'primevue/toggleswitch'
import { useConfirm } from 'primevue/useconfirm'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ApiError } from '@/api/client'
import { initiativeFormsApi, sectionsApi, type InitiativeFormItem } from '@/api/config'
import EmptyState from '@/components/EmptyState.vue'
import MarkdownView from '@/components/markdown/MarkdownView.vue'
import PageHeader from '@/components/PageHeader.vue'
import GroupAccessList from '@/components/share/GroupAccessList.vue'
import GroupPicker from '@/components/share/GroupPicker.vue'
import { useNotify } from '@/composables/useNotify'
import { engine } from '@/local/boot'
import { useCatalogue } from '@/local/catalogue'
import { useGroups, useOnline, useStatuses } from '@/local/lookups'
import type { FieldDefinitionRow, InitiativeFieldMode } from '@/local/rows'
import FieldValueInput from '../sections/FieldValueInput.vue'
import {
  emptyInitiativeForm,
  fieldChoices,
  formFromItem,
  initiativeFormErrors,
  initiativeFormInput,
  MAX_INTRO,
  modes,
  shareLevels,
  startingPreset,
  unfitReason,
  type InitiativeFormForm,
} from './initiativeForm'

/**
 * An initiative form (doc 20 §6.4, data model §6.9, *Configuration: Manage*): its name and intro (short Markdown, with a
 * preview), the labels of title and description and whether the description is required, attachments, the status its
 * initiatives start with, who may use it (*Available to*, the group picker; none: everyone with *Initiatives: Create*), where
 * its initiatives go (*Goes to*: groups at read, report, edit or manage, at least one with edit) and its fields in order, each
 * asked, required or preset to a value. Only fields every submitter may fill in are offered – of sections that apply to
 * initiatives, at level Normal, without groups (read from `GET /api/v1/config/sections`), no scores –; the server checks the
 * same and names what it refuses. *Offered for new initiatives* is the enabled switch (doc 23 §5), saved with the rest;
 * *Duplicate* has the server copy the saved form – after saving the changes, if asked – and opens the copy. Read and saved
 * through the forms' endpoints, online only.
 */
const props = defineProps<{ id?: string }>()
const router = useRouter()
const notify = useNotify()
const confirm = useConfirm()
const online = useOnline()
const groups = useGroups()
const statuses = useStatuses()
const { catalogue } = useCatalogue()

const form = ref<InitiativeFormForm>(emptyInitiativeForm(null))
const item = ref<InitiativeFormItem | null>(null)
const ready = ref(!props.id)
const loadError = ref<string | null>(null)
const errors = ref<Record<string, string>>({})
const serverError = ref<string | null>(null)
const saving = ref(false)

/** The sections groups restrict (`section_groups` is the server's); null until read, or when it couldn't be. */
const restricted = ref<ReadonlySet<string> | null>(null)
const restrictedUnknown = ref(false)

async function load() {
  if (!online.value) return
  try {
    restricted.value = new Set((await sectionsApi.list()).filter((s) => s.access.length > 0).map((s) => s.id))
    restrictedUnknown.value = false
  } catch {
    restrictedUnknown.value = true
  }
  if (!props.id || ready.value) return
  try {
    item.value = await initiativeFormsApi.get(props.id)
    form.value = formFromItem(item.value)
    savedState.value = snapshot()
    ready.value = true
    loadError.value = null
  } catch (e) {
    loadError.value = e instanceof ApiError && e.status === 404 ? 'missing' : e instanceof Error ? e.message : String(e)
  }
}
watch(
  online,
  (on) => {
    if (on) void load()
  },
  { immediate: true },
)
// Another form on the same page (a copy opened from here): loaded afresh. A new one saved keeps what it shows.
watch(
  () => props.id,
  (now, before) => {
    if (!before || now === before) return
    ready.value = !now
    item.value = null
    errors.value = {}
    serverError.value = null
    savedState.value = null
    void load()
  },
)

const initiativeStatuses = computed(() =>
  statuses.all.value.filter(
    (s) => s.itemType === 'initiative' && (!s.isArchived || s.id === form.value.defaultStatusId),
  ),
)
// A new form starts with the initiatives' default status.
watch(
  initiativeStatuses,
  (list) => {
    if (props.id || form.value.defaultStatusId) return
    form.value.defaultStatusId = (list.find((s) => s.isDefault && !s.isArchived) ?? list[0])?.id ?? null
  },
  { immediate: true },
)

const title = computed(() => (props.id ? (item.value?.name ?? 'Initiative form') : 'New initiative form'))

const fieldOf = (id: string) => catalogue.value.fieldById.get(id)
const sectionOf = (field: FieldDefinitionRow) => catalogue.value.sectionById.get(field.sectionId)
const choices = computed(() =>
  fieldChoices(
    catalogue.value,
    restricted.value,
    form.value.fields.map((f) => f.fieldId),
  ),
)
/** Why a chosen field no longer fits (its section changed since), as the server would refuse it. */
function unfit(fieldId: string): string | null {
  const field = fieldOf(fieldId)
  const section = field ? sectionOf(field) : undefined
  if (!field || !section) return null
  return unfitReason(field, section, restricted.value ? restricted.value.has(section.id) : null)
}
const modeOptions = (field: FieldDefinitionRow | undefined) =>
  field?.type === 'person' ? modes.filter((m) => m.value !== 'preset') : modes

function addField(fieldId: string | null) {
  if (!fieldId || form.value.fields.some((f) => f.fieldId === fieldId)) return
  form.value.fields = [...form.value.fields, { fieldId, mode: 'ask', presetValue: null }]
}

function moveField(i: number, step: -1 | 1) {
  const list = [...form.value.fields]
  const j = i + step
  if (j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j]!, list[i]!]
  form.value.fields = list
}

const removeField = (fieldId: string) => (form.value.fields = form.value.fields.filter((f) => f.fieldId !== fieldId))

function setMode(fieldId: string, mode: InitiativeFieldMode) {
  const field = fieldOf(fieldId)
  form.value.fields = form.value.fields.map((f) =>
    f.fieldId !== fieldId
      ? f
      : {
          ...f,
          mode,
          presetValue:
            mode === 'preset' && (f.presetValue === null || f.presetValue === undefined) && field
              ? startingPreset(field)
              : f.presetValue,
        },
  )
}

const setPreset = (fieldId: string, value: unknown) =>
  (form.value.fields = form.value.fields.map((f) => (f.fieldId === fieldId ? { ...f, presetValue: value } : f)))

function validate(): boolean {
  errors.value = initiativeFormErrors(form.value, { fieldById: catalogue.value.fieldById })
  return !Object.keys(errors.value).length
}

/** The request as last loaded or saved: what tells unsaved changes. */
const savedState = ref<string | null>(null)
const snapshot = () => JSON.stringify(initiativeFormInput(form.value))
const dirty = computed(() => savedState.value !== null && snapshot() !== savedState.value)

/** The members the page shows under their inputs; the others go to the message below the fields. */
const shownMembers = ['name', 'intro', 'titleLabel', 'descriptionLabel', 'defaultStatusId', 'goesTo', 'availableTo']

/** Whether it was saved. */
async function save(): Promise<boolean> {
  serverError.value = null
  if (!online.value || !validate()) return false
  saving.value = true
  try {
    const body = initiativeFormInput(form.value)
    const saved = props.id ? await initiativeFormsApi.update(props.id, body) : await initiativeFormsApi.create(body)
    notify.success(props.id ? 'Form saved' : 'Form created')
    void engine.syncNow()
    // The page stays (the same view): it holds the saved form, a new one under its address.
    const created = !props.id
    item.value = saved
    savedState.value = JSON.stringify(body)
    if (created) await router.replace({ name: 'initiative-form', params: { id: saved.id } })
    return true
  } catch (e) {
    if (e instanceof ApiError && e.code === 'duplicate_name') {
      errors.value = { name: e.message }
    } else if (e instanceof ApiError && Object.keys(e.errors).length) {
      const next: Record<string, string> = {}
      for (const [key, messages] of Object.entries(e.errors)) if (messages.length) next[key] = messages.join(' ')
      errors.value = next
      serverError.value =
        Object.entries(next)
          .filter(([k]) => !shownMembers.includes(k))
          .map(([, m]) => m)
          .join(' ') || null
    } else {
      notify.error(e, 'Not saved')
    }
    return false
  } finally {
    saving.value = false
  }
}

const saveFirst = () =>
  new Promise<boolean>((resolve) =>
    confirm.require({
      header: 'Save your changes first?',
      message: 'The copy is made of the saved form. Save your changes, then duplicate it?',
      icon: 'pi pi-copy',
      acceptProps: { label: 'Save and duplicate' },
      rejectProps: { label: 'Cancel', severity: 'secondary', text: true },
      accept: () => resolve(true),
      reject: () => resolve(false),
      onHide: () => resolve(false),
    }),
  )

const duplicating = ref(false)
async function duplicate() {
  if (!props.id || !online.value) return
  if (dirty.value && !((await saveFirst()) && (await save()))) return
  duplicating.value = true
  try {
    const copy = await initiativeFormsApi.duplicate(props.id)
    notify.success(`${copy.name} created`, 'Disabled until you enable it.')
    void engine.syncNow()
    await router.push({ name: 'initiative-form', params: { id: copy.id } })
  } catch (e) {
    notify.error(e, 'Not duplicated')
  } finally {
    duplicating.value = false
  }
}
</script>

<template>
  <div class="page">
    <PageHeader
      :title="title"
      :crumbs="[{ label: 'Administration' }, { label: 'Initiative forms', to: { name: 'initiative-forms' } }]"
    >
      <template #actions>
        <Button
          label="Back"
          severity="secondary"
          text
          size="small"
          @click="router.push({ name: 'initiative-forms' })"
        />
        <Button
          v-if="id"
          label="Duplicate"
          icon="pi pi-copy"
          severity="secondary"
          size="small"
          :loading="duplicating"
          :disabled="!online || !ready || saving"
          @click="duplicate"
        />
        <Button
          :label="id ? 'Save' : 'Create form'"
          icon="pi pi-check"
          size="small"
          :loading="saving"
          :disabled="!online || !ready"
          @click="save"
        />
      </template>
    </PageHeader>
    <Message v-if="!online" severity="secondary" :closable="false" data-testid="offline-hint">
      Available online only: initiative forms can be changed with a connection.
    </Message>
    <EmptyState
      v-if="loadError === 'missing'"
      icon="pi pi-eye-slash"
      title="This form doesn’t exist."
      text="It was deleted meanwhile."
    />
    <Message v-else-if="loadError" severity="error" :closable="false">{{ loadError }}</Message>
    <div v-else-if="!ready" class="center">
      <ProgressSpinner v-if="online" style="width: 32px; height: 32px" />
    </div>
    <form v-else id="initiative-form" class="two-columns" novalidate @submit.prevent="save">
      <div class="column">
        <section class="panel" aria-labelledby="if-general">
          <div id="if-general" class="panel-header">Form</div>
          <div class="panel-body form">
            <div class="field">
              <label for="if-name">Name</label>
              <InputText id="if-name" v-model="form.name" maxlength="100" :invalid="!!errors.name" />
              <small v-if="errors.name" class="field-error">{{ errors.name }}</small>
            </div>
            <div class="field">
              <label for="if-intro">Intro</label>
              <Textarea
                id="if-intro"
                v-model="form.intro"
                rows="5"
                auto-resize
                aria-describedby="if-intro-hint"
                :invalid="!!errors.intro"
              />
              <small v-if="errors.intro" class="field-error">{{ errors.intro }}</small>
              <small id="if-intro-hint" class="field-hint">
                Markdown, shown at the top of the form: {{ form.intro.length.toLocaleString('en') }} /
                {{ MAX_INTRO.toLocaleString('en') }} characters.
              </small>
              <div v-if="form.intro.trim()" class="preview" data-testid="intro-preview">
                <span class="label muted">Preview</span>
                <MarkdownView :source="form.intro" />
              </div>
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="if-title-label">Title label</label>
                <InputText
                  id="if-title-label"
                  v-model="form.titleLabel"
                  maxlength="100"
                  placeholder="Title"
                  :invalid="!!errors.titleLabel"
                />
                <small v-if="errors.titleLabel" class="field-error">{{ errors.titleLabel }}</small>
              </div>
              <div class="field">
                <label for="if-description-label">Description label</label>
                <InputText
                  id="if-description-label"
                  v-model="form.descriptionLabel"
                  maxlength="100"
                  placeholder="Description"
                  :invalid="!!errors.descriptionLabel"
                />
                <small v-if="errors.descriptionLabel" class="field-error">{{ errors.descriptionLabel }}</small>
              </div>
            </div>
            <span class="choice">
              <Checkbox v-model="form.descriptionRequired" binary input-id="if-description-required" />
              <label for="if-description-required">The description is required</label>
            </span>
            <span class="choice">
              <Checkbox v-model="form.allowFiles" binary input-id="if-files" />
              <label for="if-files">Attachments allowed</label>
            </span>
            <div class="field">
              <span class="choice">
                <ToggleSwitch v-model="form.enabled" input-id="if-enabled" />
                <label for="if-enabled">Offered for new initiatives</label>
              </span>
              <small class="field-hint"
                >Disabled, nobody can submit with it; its initiatives keep it. Enabling checks its name and fields
                again.</small
              >
            </div>
            <div class="field">
              <label id="if-status-label" for="if-status">Status of new initiatives</label>
              <Select
                v-model="form.defaultStatusId"
                input-id="if-status"
                aria-labelledby="if-status-label"
                :options="initiativeStatuses"
                option-label="name"
                option-value="id"
                placeholder="Choose a status"
                :invalid="!!errors.defaultStatusId"
              />
              <small v-if="errors.defaultStatusId" class="field-error">{{ errors.defaultStatusId }}</small>
            </div>
          </div>
        </section>
        <section class="panel" aria-labelledby="if-available-title">
          <div id="if-available-title" class="panel-header">Available to</div>
          <div class="panel-body form">
            <GroupPicker
              v-model="form.availableTo"
              multiple
              :groups="groups"
              input-id="if-available"
              aria-labelledby="if-available-title"
              :placeholder="form.availableTo.length ? 'Add group…' : 'Everyone who may submit – or add a group…'"
            />
            <small v-if="errors.availableTo" class="field-error">{{ errors.availableTo }}</small>
            <small class="field-hint">
              {{
                form.availableTo.length
                  ? 'Only members of these groups with Initiatives: Create see the form.'
                  : 'No group: everyone with Initiatives: Create may use it.'
              }}
            </small>
          </div>
        </section>
        <section class="panel" aria-labelledby="if-goes-title">
          <div id="if-goes-title" class="panel-header">Goes to</div>
          <div class="panel-body" data-testid="goes-to">
            <GroupAccessList
              v-model="form.goesTo"
              :groups="groups"
              :levels="shareLevels"
              default-level="edit"
              id-prefix="if-goes"
              empty-text="No group yet: add the one that triages."
            />
            <small v-if="errors.goesTo" class="field-error">{{ errors.goesTo }}</small>
            <small class="field-hint">
              Every initiative of the form is shared with these groups; a group with Edit or Manage triages it.
            </small>
          </div>
        </section>
      </div>
      <div class="column">
        <section class="panel" aria-labelledby="if-fields-title">
          <div id="if-fields-title" class="panel-header">Fields</div>
          <div class="panel-body form">
            <ol v-if="form.fields.length" class="rows">
              <li v-for="(entry, i) in form.fields" :key="entry.fieldId" :data-testid="`if-field-${entry.fieldId}`">
                <div class="line">
                  <span class="order">
                    <Button
                      icon="pi pi-angle-up"
                      text
                      size="small"
                      severity="secondary"
                      :disabled="i === 0"
                      :aria-label="`Move ${fieldOf(entry.fieldId)?.label ?? 'the field'} up`"
                      @click="moveField(i, -1)"
                    />
                    <Button
                      icon="pi pi-angle-down"
                      text
                      size="small"
                      severity="secondary"
                      :disabled="i === form.fields.length - 1"
                      :aria-label="`Move ${fieldOf(entry.fieldId)?.label ?? 'the field'} down`"
                      @click="moveField(i, 1)"
                    />
                  </span>
                  <span class="name">
                    <span class="ellipsis">{{ fieldOf(entry.fieldId)?.label ?? 'Unknown field' }}</span>
                    <small class="muted ellipsis">{{
                      fieldOf(entry.fieldId) ? (sectionOf(fieldOf(entry.fieldId)!)?.name ?? '') : ''
                    }}</small>
                  </span>
                  <Select
                    :model-value="entry.mode"
                    :options="[...modeOptions(fieldOf(entry.fieldId))]"
                    option-label="label"
                    option-value="value"
                    size="small"
                    class="mode"
                    :aria-label="`How the form uses ${fieldOf(entry.fieldId)?.label ?? 'the field'}`"
                    @update:model-value="(m: InitiativeFieldMode) => setMode(entry.fieldId, m)"
                  />
                  <Button
                    icon="pi pi-times"
                    text
                    size="small"
                    severity="secondary"
                    :aria-label="`Remove ${fieldOf(entry.fieldId)?.label ?? 'the field'}`"
                    @click="removeField(entry.fieldId)"
                  />
                </div>
                <div v-if="entry.mode === 'preset' && fieldOf(entry.fieldId)" class="field preset">
                  <label :id="`if-preset-${entry.fieldId}-label`" :for="`if-preset-${entry.fieldId}`">
                    Preset value of {{ fieldOf(entry.fieldId)!.label }}
                  </label>
                  <FieldValueInput
                    :model-value="entry.presetValue"
                    :field="fieldOf(entry.fieldId)!"
                    :input-id="`if-preset-${entry.fieldId}`"
                    :invalid="!!errors[`fields.${entry.fieldId}`]"
                    @update:model-value="(v: unknown) => setPreset(entry.fieldId, v)"
                  />
                  <small class="field-hint">Set without asking.</small>
                </div>
                <small v-if="unfit(entry.fieldId)" class="field-error">{{ unfit(entry.fieldId) }} Remove it.</small>
                <small v-if="errors[`fields.${entry.fieldId}`]" class="field-error">{{
                  errors[`fields.${entry.fieldId}`]
                }}</small>
              </li>
            </ol>
            <p v-else class="muted none">No fields: the form asks for the title and the description only.</p>
            <Select
              :model-value="null"
              :options="choices"
              option-group-label="label"
              option-group-children="items"
              option-label="label"
              option-value="value"
              placeholder="Add a field…"
              filter
              size="small"
              aria-label="Add a field"
              :disabled="!choices.length"
              @update:model-value="addField"
            />
            <small class="field-hint">
              Only fields every submitter may fill in: of sections that apply to initiatives, at level Normal and
              without groups; no scores.
              <template v-if="restrictedUnknown">
                This device couldn’t read which sections groups restrict: the server checks on saving.</template
              >
            </small>
            <Message
              v-if="errors.fields || serverError"
              severity="error"
              :closable="false"
              data-testid="fields-error"
              >{{ serverError ?? errors.fields }}</Message
            >
          </div>
        </section>
        <Message v-if="item && item.initiatives > 0" severity="secondary" :closable="false">
          {{ item.initiatives.toLocaleString('en') }} initiative{{ item.initiatives === 1 ? ' was' : 's were' }}
          submitted with this form: changes apply to new ones.
        </Message>
      </div>
    </form>
  </div>
</template>

<style scoped>
.center {
  display: flex;
  justify-content: center;
  padding: var(--pgpm-space-6);
}

.column {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
  min-width: 0;
}

.choice {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.preview {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  border: 1px dashed var(--pgpm-border);
  border-radius: 6px;
}

.label {
  font-size: 0.75rem;
  text-transform: uppercase;
}

.rows {
  list-style: none;
  margin: 0;
  padding: 0;
}

.rows li {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  padding: var(--pgpm-space-1) 0;
  border-bottom: 1px solid var(--pgpm-border);
}

.rows li:last-child {
  border-bottom: none;
}

.line {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.order {
  display: inline-flex;
  flex: none;
}

.name {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.mode {
  width: 9rem;
  flex: none;
}

.preset {
  padding-left: calc(2 * 2.25rem);
}

.none {
  margin: 0;
}
</style>
