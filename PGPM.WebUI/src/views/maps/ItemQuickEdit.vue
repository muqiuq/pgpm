<script setup lang="ts">
import Button from 'primevue/button'
import InputNumber from 'primevue/inputnumber'
import Select from 'primevue/select'
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FieldComment from '@/components/fields/FieldComment.vue'
import { provideCommentPresence } from '@/components/fields/provideCommentPresence'
import CoverImage from '@/components/files/CoverImage.vue'
import InlineField from '@/components/InlineField.vue'
import AssignmentsPanel from '@/components/items/AssignmentsPanel.vue'
import ColorPicker from '@/components/items/ColorPicker.vue'
import StatusBadge from '@/components/items/StatusBadge.vue'
import HealthBadge from '@/components/items/HealthBadge.vue'
import StatusLineBox from '@/components/items/StatusLineBox.vue'
import { showsHealth } from '@/local/health'
import { useAppSettings } from '@/local/settings'
import { useNotify } from '@/composables/useNotify'
import { ApiError } from '@/api/client'
import { DEFAULT_RATING_MAX } from '@/domain/score'
import { itemTypes } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { selectableStatuses } from '@/local/items'
import { useStatuses } from '@/local/lookups'
import { repo } from '@/local/repo'
import { useTemplates } from '@/local/catalogue'
import { allowsComment, setFieldComment, setFieldValue } from '@/local/fields'
import { mayWriteReports, reportOnRoute } from '@/local/reports'
import { allowsAccess, type FieldDefinitionRow, type ItemRow, type SectionRow, type Stored } from '@/local/rows'
import { allowedStatuses } from '@/local/templates'
import { useLive } from '@/local/useLive'
import { badgeText, type FieldDefinition } from '@/maps/cards'
import { useSession } from '@/stores/session'
import { keyFields, type FieldDefinitionRecord } from './mapList'

/**
 * The item card's quick edit in the map's side panel (doc 01 §12.5, the canvas' `#item-panel` slot): title, colour,
 * a project's status line (doc 10, above the summary's description), cover image, status, persons, and the key fields
 * – the card badges and a matrix' axes, scores with the ratings and numbers they come from – each saved at once on the
 * device (a matrix card moves as its values change), with its comment underneath where the field takes one (docs/08
 * §2.4). The item's own access decides, not the map's; a section that is
 * read-only for the user keeps its fields read-only. The item's sections (phase 4's `ItemSections`) go into the
 * `#sections` slot. With `placePerson` (a map the user may edit) every assigned person has *Place on map* (doc 13
 * §2.1). *Report on this …* as on the Overview (doc 20 §4.1), back to the map.
 */
const props = defineProps<{
  itemId: string
  fieldKeys: readonly string[]
  placePerson?: ((personId: string) => void) | null
}>()
const notify = useNotify()
const route = useRoute()
const router = useRouter()
const statuses = useStatuses()
provideCommentPresence(() => props.itemId)

interface FieldValueRecord {
  id: string
  itemId: string
  fieldId: string
  value: unknown
  comment?: string | null
  deleted?: boolean
}

const item = useLive(
  async () => (await localDb().synced('items').get(props.itemId)) as unknown as Stored<ItemRow> | undefined,
  undefined as Stored<ItemRow> | undefined,
  () => props.itemId,
)
const definitions = useLive(
  async () =>
    ((await localDb().synced('field_definitions').toArray()) as unknown as FieldDefinitionRecord[]).filter(
      (d) => !d.deleted,
    ),
  [] as FieldDefinitionRecord[],
)
const readOnlySections = useLive(
  async () =>
    new Set(
      (await localDb().synced('sections').toArray())
        .filter((s) => s.deleted !== true && s.canEdit === false)
        .map((s) => s.id),
    ),
  new Set<string>(),
)
const values = useLive(
  async () =>
    (
      (await localDb()
        .synced('field_values')
        .where('itemId')
        .equals(props.itemId)
        .toArray()) as unknown as FieldValueRecord[]
    ).filter((v) => !v.deleted),
  [] as FieldValueRecord[],
  () => props.itemId,
)

const current = computed(() => (item.value.value && !item.value.value.deleted ? item.value.value : undefined))
const appSettings = useAppSettings()
const canEdit = computed(() => !!current.value && allowsAccess(current.value.access, 'edit'))
/** *Report on this …* (doc 20 §4.1): the primary button for those who may only report. */
const mayReport = computed(() => mayWriteReports(current.value))
const reportOn = () => current.value && router.push(reportOnRoute(current.value, route.fullPath))
const info = computed(() => (current.value ? itemTypes[current.value.type] : null))
// An initiative's status needs Initiatives: Triage besides edit (doc 20 §6.5), as on its page.
const session = useSession()
const canChangeStatus = computed(
  () => canEdit.value && (!info.value?.statusRight || session.allows(info.value.statusRight)),
)
const status = computed(() => (current.value?.statusId ? statuses.byId.value.get(current.value.statusId) : undefined))
const { templates } = useTemplates()
/** A project's statuses are its template's (as on its page). */
const statusOptions = computed(() => {
  const it = current.value
  if (!it) return []
  if (it.type !== 'project') return selectableStatuses(statuses.all.value, it.type, it.statusId)
  const template = it.projectTemplateId ? templates.value.byId.get(it.projectTemplateId) : null
  return allowedStatuses(statuses.all.value, template, it.statusId)
})

const defsByKey = computed(() => {
  const out: Record<string, FieldDefinition & { sectionId?: string | null }> = {}
  for (const d of definitions.value.value) {
    out[d.key] = {
      id: d.id,
      key: d.key,
      label: d.label,
      type: d.type,
      config: d.config,
      isArchived: d.isArchived,
      sectionId: d.sectionId,
    }
  }
  return out
})
const rowsByField = computed(() => new Map(values.value.value.map((v) => [v.fieldId, v])))
const valuesByKey = computed(() => {
  const out: Record<string, unknown> = {}
  for (const d of definitions.value.value) {
    const row = rowsByField.value.get(d.id)
    if (row) out[d.key] = row.value
  }
  return out
})
/** The comments of the fields that take one now, by key (docs/08). */
const commentsByKey = computed(() => {
  const out: Record<string, string> = {}
  for (const d of definitions.value.value) {
    const comment = rowsByField.value.get(d.id)?.comment
    if (typeof comment === 'string' && comment && allowsComment(d)) out[d.key] = comment
  }
  return out
})
const fields = computed(() => keyFields(props.fieldKeys, defsByKey.value).filter((d) => !d.isArchived))
const fieldEditable = (def: FieldDefinition & { sectionId?: string | null }) =>
  canEdit.value && !(def.sectionId && readOnlySections.value.value.has(def.sectionId))

function invalid(field: string, message: string): never {
  throw new ApiError(400, { code: 'validation_failed', errors: { [field]: [message] } })
}

async function saveTitle(value: unknown) {
  const title = String(value ?? '').trim()
  if (!title || title.length > 300) invalid('title', title ? 'At most 300 characters.' : 'A title is needed.')
  await repo.patch('items', props.itemId, { title })
}

async function save(values: Record<string, unknown>, failure: string) {
  try {
    await repo.patch('items', props.itemId, values)
  } catch (e) {
    notify.error(e, failure)
  }
}

/**
 * A field's value, on the device (offline too), as the item page sets it (local/fields.ts): one row per field, inserted
 * once, then patched – null clears it; checked as the server checks it.
 */
async function setValue(def: FieldDefinition, value: unknown) {
  try {
    await repo.transaction(async (tx) => {
      const field = (await tx.db.synced('field_definitions').get(def.id)) as unknown as FieldDefinitionRow | undefined
      if (!field) throw new Error('The field is not on this device (any more).')
      const section = (await tx.db.synced('sections').get(field.sectionId)) as unknown as SectionRow | undefined
      await setFieldValue(tx, props.itemId, field, value ?? null, { section })
    })
  } catch (e) {
    notify.error(e, `${def.label} not saved`)
  }
}

/** A field's comment, as the item page sets it (local/fields.ts `setFieldComment`). */
async function setComment(def: FieldDefinition, comment: string | null) {
  await repo.transaction(async (tx) => {
    const field = (await tx.db.synced('field_definitions').get(def.id)) as unknown as FieldDefinitionRow | undefined
    if (!field) throw new Error('The field is not on this device (any more).')
    const section = (await tx.db.synced('sections').get(field.sectionId)) as unknown as SectionRow | undefined
    await setFieldComment(tx, props.itemId, field, comment, { section })
  })
}
const commented = (def: FieldDefinition & { sectionId?: string | null }) =>
  allowsComment(def) && (!!commentsByKey.value[def.key] || fieldEditable(def))

const ratingSteps = (def: FieldDefinition) => {
  const max = typeof def.config?.max === 'number' ? def.config.max : DEFAULT_RATING_MAX
  return Array.from({ length: Math.max(0, Math.floor(max)) + 1 }, (_, i) => i)
}
const optionsOf = (def: FieldDefinition) =>
  (def.config?.options ?? [])
    .filter((o) => !o.archived || o.id === valuesByKey.value[def.key])
    .map((o) => ({
      value: o.id,
      label: o.points !== null && o.points !== undefined ? `${o.label ?? o.id} (${o.points})` : (o.label ?? o.id),
    }))
</script>

<template>
  <div v-if="current && info" class="quick-edit" data-testid="item-quick-edit">
    <section class="form">
      <h3>Quick edit</h3>
      <div class="row">
        <span class="label">Title</span>
        <InlineField :value="current.title" :save="saveTitle" field="title" label="Title" :readonly="!canEdit" />
      </div>
      <div v-if="info.hasStatus" class="row">
        <span class="label">Status</span>
        <Select
          v-if="canChangeStatus"
          :model-value="current.statusId"
          :options="statusOptions"
          option-label="name"
          option-value="id"
          size="small"
          aria-label="Status"
          @update:model-value="
            (id: string | null) => id && id !== current!.statusId && save({ statusId: id }, 'Status not changed')
          "
        >
          <template #value><StatusBadge :status="status" /></template>
          <template #option="{ option }"><StatusBadge :status="option" /></template>
        </Select>
        <StatusBadge v-else :status="status" />
      </div>
      <!-- doc 32 §5.1: the traffic light, set from the map too. -->
      <div v-if="showsHealth(current, appSettings.settings.value)" class="row">
        <span class="label">Traffic light</span>
        <HealthBadge :item="current" :can-edit="canEdit" />
      </div>
      <div class="row column">
        <span class="label">Colour</span>
        <ColorPicker
          :model-value="current.color"
          :disabled="!canEdit"
          id-prefix="quick-color"
          @change="(c: string | null) => save({ color: c }, 'Colour not changed')"
        />
      </div>
    </section>
    <StatusLineBox v-if="current.type === 'project'" :key="current.id" :item="current" :can-edit="canEdit" />
    <Button
      v-if="mayReport"
      :label="`Report on this ${info.label}`"
      icon="pi pi-megaphone"
      size="small"
      :text="canEdit"
      :severity="canEdit ? 'secondary' : undefined"
      class="report-on"
      data-testid="report-on"
      @click="reportOn"
    />
    <section v-if="fields.length" class="form" aria-label="Key fields">
      <h3>Values</h3>
      <div
        v-for="def in fields"
        :key="def.id"
        class="row"
        :class="{ 'with-comment': commented(def) }"
        :data-field="def.key"
      >
        <span class="label">{{ def.label }}</span>
        <span v-if="def.type === 'score'" class="score">{{ badgeText(def, defsByKey, valuesByKey) }}</span>
        <span v-else-if="def.type === 'rating'" class="rating" role="group" :aria-label="def.label">
          <button
            v-for="n in ratingSteps(def)"
            :key="n"
            type="button"
            class="step"
            :class="{ on: valuesByKey[def.key] === n }"
            :aria-pressed="valuesByKey[def.key] === n"
            :disabled="!fieldEditable(def)"
            @click="setValue(def, valuesByKey[def.key] === n ? null : n)"
          >
            {{ n }}
          </button>
          <button
            type="button"
            class="step na"
            :class="{ on: valuesByKey[def.key] === 'na' }"
            :aria-pressed="valuesByKey[def.key] === 'na'"
            :disabled="!fieldEditable(def)"
            @click="setValue(def, valuesByKey[def.key] === 'na' ? null : 'na')"
          >
            n/a
          </button>
        </span>
        <InputNumber
          v-else-if="def.type === 'number'"
          :model-value="typeof valuesByKey[def.key] === 'number' ? (valuesByKey[def.key] as number) : null"
          :min="typeof def.config?.min === 'number' ? def.config.min : undefined"
          :max="typeof def.config?.max === 'number' ? def.config.max : undefined"
          :max-fraction-digits="4"
          size="small"
          :disabled="!fieldEditable(def)"
          :input-props="{ 'aria-label': def.label }"
          input-class="number"
          @update:model-value="(v: number | null) => setValue(def, v)"
        />
        <Select
          v-else-if="def.type === 'select'"
          :model-value="valuesByKey[def.key] ?? null"
          :options="optionsOf(def)"
          option-label="label"
          option-value="value"
          show-clear
          size="small"
          :disabled="!fieldEditable(def)"
          :aria-label="def.label"
          @update:model-value="(v: string | null) => setValue(def, v)"
        />
        <span v-else class="score">{{ badgeText(def, defsByKey, valuesByKey) }}</span>
        <FieldComment
          v-if="commented(def)"
          class="quick-comment"
          :field="def"
          :comment="commentsByKey[def.key] ?? null"
          :save="fieldEditable(def) ? (comment: string | null) => setComment(def, comment) : null"
        />
      </div>
    </section>
    <slot name="sections" :item-id="itemId" :can-edit="canEdit" />
    <section class="form">
      <h3>Image</h3>
      <CoverImage :item-id="itemId" :image-file-id="current.imageFileId ?? null" :can-edit="canEdit" />
    </section>
    <section class="form">
      <AssignmentsPanel
        :item-id="itemId"
        :can-edit="canEdit"
        :placeable="!!placePerson"
        @place="(personId: string) => placePerson?.(personId)"
      />
    </section>
    <p v-if="!canEdit" class="muted small">
      <i class="pi pi-lock" aria-hidden="true" /> You can read this {{ info.label }}, not change it.
    </p>
  </div>
  <p v-else-if="item.loaded.value" class="muted small">This item isn’t on this device.</p>
  <Button v-else text loading size="small" aria-label="Loading" />
</template>

<style scoped>
.quick-edit {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-4);
}

.report-on {
  align-self: flex-start;
}

h3 {
  margin: 0;
  font-size: 0.786rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--pgpm-muted);
}

.form {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--pgpm-space-2);
}

.row.column {
  flex-direction: column;
  align-items: stretch;
}

/* The comment on a line of its own under the field's value (docs/08 §2.4). */
.row.with-comment {
  flex-wrap: wrap;
  row-gap: 0;
}

.quick-comment {
  flex: 1 0 100%;
}

.label {
  font-size: 0.857rem;
  color: var(--pgpm-muted);
  min-width: 6rem;
}

.score {
  font-feature-settings: 'tnum';
}

.rating {
  display: inline-flex;
  gap: 2px;
}

.step {
  min-width: 1.75rem;
  height: 1.75rem;
  padding: 0 4px;
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-sm);
  background: var(--pgpm-panel);
  color: var(--pgpm-text);
  font: inherit;
  font-size: 0.857rem;
  cursor: pointer;
}

.step.on {
  background: var(--p-primary-color);
  border-color: var(--p-primary-color);
  color: var(--p-primary-contrast-color);
}

.step:disabled {
  cursor: default;
  opacity: 0.6;
}

.quick-edit :deep(.number) {
  width: 6rem;
}

.small {
  font-size: 0.857rem;
}
</style>
