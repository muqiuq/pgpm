<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import type { MenuItem } from 'primevue/menuitem'
import { computed, ref, watch } from 'vue'
import { ApiError } from '@/api/client'
import { reportTypesApi, type ReportTypeInput } from '@/api/config'
import EmptyState from '@/components/EmptyState.vue'
import MoreMenu from '@/components/MoreMenu.vue'
import PageHeader from '@/components/PageHeader.vue'
import TabNav from '@/components/TabNav.vue'
import { useNotify } from '@/composables/useNotify'
import { presetColors } from '@/domain/itemTypes'
import { engine } from '@/local/boot'
import { localDb } from '@/local/db'
import { useOnline } from '@/local/lookups'
import { reportTypes } from '@/local/reports'
import type { ReportItemType, ReportTypeRow } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { iconName } from './templates/templateForm'

/**
 * *Administration → Statuses → Report types* (doc 16 §2.3, *Configuration: Manage*): the types of status reports in
 * their order – icon in its colour, name, description (the help in the type picker), the item types it applies to,
 * *Needs attention* (highlighted, counted, filterable), *Suggested for milestone reports* (doc 20 §4.3, one type at
 * most), archived, and how many reports have it (`GET /api/v1/config/report-types`, online). New, edit (with the template that fills an empty long description), move
 * up/down, archive/unarchive and delete go through the report-types endpoints (online only); a type with reports can
 * only be archived (409 `report_type_in_use`). The rows are synced read-only configuration and come back through the
 * sync.
 */
const notify = useNotify()
const online = useOnline()

const types = useLive(() => reportTypes(localDb()), [] as ReportTypeRow[])

const tabs = [
  { key: 'statuses', label: 'Statuses', to: { name: 'statuses' } },
  { key: 'roles', label: 'Assignment roles', to: { name: 'roles' } },
  { key: 'report-types', label: 'Report types', to: { name: 'report-types' } },
]

const itemTypes: { value: ReportItemType; label: string }[] = [
  { value: 'idea', label: 'Ideas' },
  { value: 'lead', label: 'Leads' },
  { value: 'project', label: 'Projects' },
]
const appliesText = (t: ReportTypeRow) =>
  itemTypes
    .filter((i) => t.appliesTo.includes(i.value))
    .map((i) => i.label)
    .join(', ') || '–'

/** How many reports each type has, as the server last said; unknown offline. */
const counts = ref<Map<string, number> | null>(null)
async function loadCounts() {
  if (!online.value) return
  try {
    counts.value = new Map((await reportTypesApi.list()).map((t) => [t.id, t.reports]))
  } catch {
    // The counts stay as they were; a delete the server refuses says why.
  }
}
watch(
  online,
  (on) => {
    if (on) void loadCounts()
  },
  { immediate: true },
)
const countOf = (t: ReportTypeRow) => counts.value?.get(t.id)
function countText(t: ReportTypeRow): string {
  const n = countOf(t)
  return n === undefined ? '' : n === 0 ? 'No reports' : `${n.toLocaleString()} report${n === 1 ? '' : 's'}`
}

const busy = ref(false)
async function call(action: () => Promise<unknown>, success: string, failure: string): Promise<boolean> {
  busy.value = true
  try {
    await action()
    notify.success(success)
    void engine.syncNow()
    void loadCounts()
    return true
  } catch (e) {
    notify.error(e, failure)
    return false
  } finally {
    busy.value = false
  }
}

/** Swaps a type with its neighbour; the order of every type (archived ones too) goes to the server. */
function move(type: ReportTypeRow, step: -1 | 1) {
  const ids = types.value.value.map((t) => t.id)
  const at = ids.indexOf(type.id)
  const other = ids[at + step]
  if (other === undefined) return
  ids[at + step] = type.id
  ids[at] = other
  void call(() => reportTypesApi.order(ids), 'Order saved', 'Order not saved')
}

function menu(t: ReportTypeRow): MenuItem[] {
  const disabled = !online.value || busy.value
  const items: MenuItem[] = [
    t.isArchived
      ? {
          label: 'Unarchive',
          icon: 'pi pi-replay',
          disabled,
          command: () =>
            void call(() => reportTypesApi.unarchive(t.id), `${t.name} is selectable again`, 'Not changed'),
        }
      : {
          label: 'Archive',
          icon: 'pi pi-folder',
          disabled,
          command: () => void call(() => reportTypesApi.archive(t.id), `${t.name} is archived`, 'Not archived'),
        },
  ]
  items.push({ label: 'Duplicate…', icon: 'pi pi-copy', disabled, command: () => openDialog(null, t) })
  // A type with reports can only be archived (doc 16 §2.3).
  if (!countOf(t)) items.push({ label: 'Delete…', icon: 'pi pi-trash', disabled, command: () => askRemove(t) })
  return items
}

// --- the dialog ---
const open = ref(false)
const edited = ref<ReportTypeRow | null>(null)
const name = ref('')
const description = ref('')
const icon = ref('')
const color = ref('#64748b')
const appliesTo = ref<ReportItemType[]>([])
const needsAttention = ref(false)
const forMilestones = ref(false)
const bodyTemplate = ref('')
const errors = ref<Record<string, string | undefined>>({})
const saving = ref(false)
/** The type a new one copies (doc 23 §8), if any. */
const copied = ref<ReportTypeRow | null>(null)
const title = computed(() =>
  edited.value
    ? `Edit report type ${edited.value.name}`
    : copied.value
      ? `Duplicate report type ${copied.value.name}`
      : 'New report type',
)
/** The type suggested for milestone reports now, when this one would take it over. */
const milestonesElsewhere = computed(() =>
  forMilestones.value ? types.value.value.find((t) => t.forMilestones && t.id !== edited.value?.id) : undefined,
)
const iconClass = computed(() => {
  const value = iconName(icon.value)
  return value && /^pi-[a-z0-9-]+$/.test(value) ? `pi ${value}` : null
})

/**
 * The dialog for a type (`type`), a new one, or a new one copying `copyOf` (doc 23 §8): *Copy of …* with everything but
 * *Suggested for milestone reports*, which only one type has.
 */
function openDialog(type: ReportTypeRow | null, copyOf: ReportTypeRow | null = null) {
  edited.value = type
  copied.value = type ? null : copyOf
  const from = type ?? copyOf
  name.value = type ? type.name : copyOf ? `Copy of ${copyOf.name}`.slice(0, 100) : ''
  description.value = from?.description ?? ''
  icon.value = from?.icon ?? ''
  color.value = from?.color ?? '#64748b'
  appliesTo.value = from ? [...from.appliesTo] : itemTypes.map((i) => i.value)
  needsAttention.value = from?.needsAttention ?? false
  forMilestones.value = type?.forMilestones ?? false
  bodyTemplate.value = from?.bodyTemplate ?? ''
  errors.value = {}
  open.value = true
}

const setApplies = (type: ReportItemType, on: boolean) =>
  (appliesTo.value = on ? [...new Set([...appliesTo.value, type])] : appliesTo.value.filter((t) => t !== type))

function validate(): boolean {
  const next: Record<string, string | undefined> = {}
  const text = name.value.trim()
  if (!text) next.name = 'A name is needed.'
  else if (text.length > 100) next.name = 'At most 100 characters.'
  if (description.value.trim().length > 500) next.description = 'At most 500 characters.'
  if (!/^#[0-9a-fA-F]{6}$/.test(color.value.trim())) next.color = 'A colour #rrggbb.'
  const value = iconName(icon.value)
  if (value && !/^pi-[a-z0-9-]+$/.test(value)) next.icon = 'A PrimeIcons name such as pi-clock.'
  if (!appliesTo.value.length) next.appliesTo = 'Ideas, leads or projects – at least one.'
  if (forMilestones.value && !appliesTo.value.includes('project'))
    next.forMilestones = 'Only a type for projects: milestones are theirs.'
  if (bodyTemplate.value.length > 10_000) next.bodyTemplate = 'At most 10,000 characters.'
  errors.value = next
  return !Object.values(next).some(Boolean)
}

async function save() {
  if (!online.value || !validate()) return
  saving.value = true
  const body: ReportTypeInput = {
    name: name.value.trim(),
    description: description.value.trim() || null,
    icon: iconName(icon.value),
    color: color.value.trim().toLowerCase(),
    appliesTo: itemTypes.map((i) => i.value).filter((t) => appliesTo.value.includes(t)),
    needsAttention: needsAttention.value,
    bodyTemplate: bodyTemplate.value.trim() ? bodyTemplate.value : null,
    forMilestones: forMilestones.value,
  }
  try {
    if (edited.value) await reportTypesApi.update(edited.value.id, body)
    else await reportTypesApi.create(body)
    notify.success(edited.value ? 'Report type saved' : 'Report type created')
    open.value = false
    void engine.syncNow()
    void loadCounts()
  } catch (e) {
    if (e instanceof ApiError && e.code === 'duplicate_name') {
      errors.value = { name: e.field('name') ?? e.message }
    } else if (e instanceof ApiError && Object.keys(e.errors).length) {
      errors.value = Object.fromEntries(
        ['name', 'description', 'icon', 'color', 'appliesTo', 'bodyTemplate', 'forMilestones'].map((f) => [
          f,
          e.field(f),
        ]),
      )
      if (!Object.values(errors.value).some(Boolean)) notify.error(e, 'Not saved')
    } else {
      notify.error(e, 'Not saved')
    }
  } finally {
    saving.value = false
  }
}

// --- delete ---
const removing = ref<ReportTypeRow | null>(null)
const removeOpen = ref(false)
/** The server refused: the type has reports (written meanwhile). */
const inUse = ref(false)
function askRemove(type: ReportTypeRow) {
  removing.value = type
  inUse.value = false
  removeOpen.value = true
}

async function remove() {
  const type = removing.value
  if (!type) return
  saving.value = true
  try {
    await reportTypesApi.remove(type.id)
    notify.success(`${type.name} deleted`)
    removeOpen.value = false
    void engine.syncNow()
    void loadCounts()
  } catch (e) {
    if (e instanceof ApiError && e.code === 'report_type_in_use') {
      inUse.value = true
      void loadCounts()
    } else {
      notify.error(e, 'Not deleted')
    }
  } finally {
    saving.value = false
  }
}

async function archiveInstead() {
  const type = removing.value
  if (type && (await call(() => reportTypesApi.archive(type.id), `${type.name} is archived`, 'Not archived')))
    removeOpen.value = false
}
</script>

<template>
  <div class="page">
    <PageHeader title="Report types" :crumbs="[{ label: 'Administration' }]">
      <template #actions>
        <Button label="New type" icon="pi pi-plus" size="small" :disabled="!online" @click="openDialog(null)" />
      </template>
    </PageHeader>
    <TabNav :items="tabs" active="report-types" label="Statuses, roles and report types" />
    <Message v-if="!online" severity="secondary" :closable="false" data-testid="offline-hint">
      Available online only: report types can be changed with a connection.
    </Message>
    <section class="panel" aria-label="Report types">
      <EmptyState
        v-if="types.loaded.value && !types.value.value.length"
        icon="pi pi-megaphone"
        title="No report types yet."
        text="Status reports need at least one: Progress update, Delay, Risk identified, …"
      />
      <ol v-else class="rows">
        <li
          v-for="(t, i) in types.value.value"
          :key="t.id"
          :class="{ archived: t.isArchived }"
          :data-testid="`report-type-${t.id}`"
        >
          <span class="order">
            <Button
              icon="pi pi-angle-up"
              text
              size="small"
              severity="secondary"
              :disabled="!online || busy || i === 0"
              :aria-label="`Move ${t.name} up`"
              @click="move(t, -1)"
            />
            <Button
              icon="pi pi-angle-down"
              text
              size="small"
              severity="secondary"
              :disabled="!online || busy || i === types.value.value.length - 1"
              :aria-label="`Move ${t.name} down`"
              @click="move(t, 1)"
            />
          </span>
          <i :class="`pi ${t.icon ?? 'pi-megaphone'}`" class="icon" :style="{ color: t.color }" aria-hidden="true" />
          <span class="name">
            <span class="strong ellipsis">{{ t.name }}</span>
            <small v-if="t.description" class="muted ellipsis">{{ t.description }}</small>
          </span>
          <span class="applies muted" data-testid="applies-to">{{ appliesText(t) }}</span>
          <Tag v-if="t.needsAttention" icon="pi pi-exclamation-triangle" value="Needs attention" severity="warn" />
          <Tag v-if="t.forMilestones" icon="pi pi-flag" value="For milestone reports" severity="success" />
          <Tag v-if="t.isArchived" value="Archived" severity="secondary" />
          <span class="count muted" data-testid="report-count">{{ countText(t) }}</span>
          <span class="actions">
            <Button
              icon="pi pi-pencil"
              text
              size="small"
              severity="secondary"
              :disabled="!online"
              :aria-label="`Edit ${t.name}`"
              @click="openDialog(t)"
            />
            <MoreMenu :items="menu(t)" :label="`More actions for ${t.name}`" />
          </span>
        </li>
      </ol>
    </section>
    <Dialog v-model:visible="open" :header="title" modal :style="{ width: 'min(36rem, 100vw)' }">
      <form id="report-type-form" class="form" novalidate @submit.prevent="save">
        <div class="field">
          <label for="rt-name">Name</label>
          <InputText id="rt-name" v-model="name" maxlength="100" autofocus :invalid="!!errors.name" />
          <small v-if="errors.name" class="field-error">{{ errors.name }}</small>
        </div>
        <div class="field">
          <label for="rt-description">Description</label>
          <Textarea id="rt-description" v-model="description" rows="2" auto-resize maxlength="500" />
          <small v-if="errors.description" class="field-error">{{ errors.description }}</small>
          <small v-else class="field-hint">The help in the type picker: when to use it.</small>
        </div>
        <div class="field">
          <label for="rt-color">Colour</label>
          <div class="swatches" role="group" aria-label="Preset colours">
            <button
              v-for="c in presetColors"
              :key="c.value"
              type="button"
              class="swatch"
              :class="{ picked: color.toLowerCase() === c.value }"
              :style="{ background: c.value }"
              :aria-label="c.name"
              :aria-pressed="color.toLowerCase() === c.value"
              @click="color = c.value"
            />
          </div>
          <div class="with-preview">
            <span class="dot" :style="{ background: color }" aria-hidden="true" />
            <InputText id="rt-color" v-model="color" class="mono" maxlength="7" :invalid="!!errors.color" />
          </div>
          <small v-if="errors.color" class="field-error">{{ errors.color }}</small>
        </div>
        <div class="field">
          <label for="rt-icon">Icon</label>
          <div class="with-preview">
            <i :class="iconClass ?? 'pi pi-megaphone'" class="icon-preview" :style="{ color }" aria-hidden="true" />
            <InputText id="rt-icon" v-model="icon" class="mono" placeholder="pi-clock" :invalid="!!errors.icon" />
          </div>
          <small v-if="errors.icon" class="field-error">{{ errors.icon }}</small>
          <small v-else class="field-hint">Optional: a PrimeIcons name.</small>
        </div>
        <fieldset class="choices">
          <legend>Applies to</legend>
          <span v-for="t in itemTypes" :key="t.value" class="choice">
            <Checkbox
              :model-value="appliesTo.includes(t.value)"
              binary
              :input-id="`rt-applies-${t.value}`"
              @update:model-value="(on: boolean) => setApplies(t.value, on)"
            />
            <label :for="`rt-applies-${t.value}`">{{ t.label }}</label>
          </span>
          <small v-if="errors.appliesTo" class="field-error">{{ errors.appliesTo }}</small>
        </fieldset>
        <div class="field">
          <span class="choice">
            <Checkbox v-model="needsAttention" binary input-id="rt-attention" />
            <label for="rt-attention">Needs attention</label>
          </span>
          <small class="field-hint">Highlighted, counted and filterable: delays, risks, blockers.</small>
        </div>
        <div class="field">
          <span class="choice">
            <Checkbox v-model="forMilestones" binary input-id="rt-milestones" />
            <label for="rt-milestones">Suggested for milestone reports</label>
          </span>
          <small v-if="errors.forMilestones" class="field-error">{{ errors.forMilestones }}</small>
          <small v-else-if="milestonesElsewhere" class="field-hint">
            {{ milestonesElsewhere.name }} is suggested now; this type takes it over.
          </small>
          <small v-else class="field-hint">
            A new report on a project gets this type when a milestone is ticked. One type at most.
          </small>
        </div>
        <div class="field">
          <label for="rt-template">Template for the long description</label>
          <Textarea
            id="rt-template"
            v-model="bodyTemplate"
            class="mono"
            rows="6"
            maxlength="10000"
            :invalid="!!errors.bodyTemplate"
          />
          <small v-if="errors.bodyTemplate" class="field-error">{{ errors.bodyTemplate }}</small>
          <small v-else class="field-hint">
            Markdown, such as the headings to answer: fills an empty long description when the type is picked.
          </small>
        </div>
      </form>
      <template #footer>
        <Button label="Cancel" severity="secondary" text @click="open = false" />
        <Button
          type="submit"
          form="report-type-form"
          :label="edited ? 'Save' : 'Create type'"
          :loading="saving"
          :disabled="!online"
        />
      </template>
    </Dialog>
    <Dialog
      v-model:visible="removeOpen"
      :header="removing ? `Delete ${removing.name}?` : 'Delete report type'"
      modal
      :style="{ width: 'min(28rem, 100vw)' }"
    >
      <Message v-if="inUse" severity="warn" :closable="false" data-testid="type-in-use">
        {{ removing?.name }} has reports, so it can only be archived: its reports keep it, new ones can't pick it.
      </Message>
      <p v-else>It is no longer offered for new reports.</p>
      <template #footer>
        <Button label="Cancel" severity="secondary" text @click="removeOpen = false" />
        <Button
          v-if="inUse"
          label="Archive"
          :loading="busy"
          :disabled="!online || removing?.isArchived"
          @click="archiveInstead"
        />
        <Button v-else label="Delete" severity="danger" :loading="saving" :disabled="!online" @click="remove" />
      </template>
    </Dialog>
  </div>
</template>

<style scoped>
.rows {
  list-style: none;
  margin: 0;
  padding: 0;
}

.rows li {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-height: 44px;
  padding: 0 var(--pgpm-space-3) 0 var(--pgpm-space-1);
  border-bottom: 1px solid var(--pgpm-border);
}

.rows li:last-child {
  border-bottom: none;
}

.rows li.archived {
  opacity: 0.6;
}

.order,
.actions {
  display: inline-flex;
  align-items: center;
}

.icon {
  width: 16px;
  text-align: center;
  flex: none;
}

.name {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.applies,
.count {
  white-space: nowrap;
  font-size: 0.857rem;
}

.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-1);
}

.swatch {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
}

.swatch.picked {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 1px;
}

.with-preview {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.dot {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  flex: none;
  border: 1px solid var(--pgpm-border);
}

.icon-preview {
  width: 16px;
  text-align: center;
}

.choices {
  border: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  min-width: 0;
}

.choices legend {
  font-weight: 500;
  padding: 0;
  margin-bottom: var(--pgpm-space-1);
}

.choice {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}
</style>
