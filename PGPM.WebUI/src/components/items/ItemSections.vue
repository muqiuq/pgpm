<script setup lang="ts">
import Button from 'primevue/button'
import Menu from 'primevue/menu'
import type { MenuItem } from 'primevue/menuitem'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { provideCommentPresence } from '@/components/fields/provideCommentPresence'
import RequestDialog from '@/components/requests/RequestDialog.vue'
import { useActions } from '@/composables/useActions'
import { useNow } from '@/composables/useNow'
import type { MarkdownFile } from '@/components/markdown/types'
import { itemRoute } from '@/domain/itemTypes'
import { sectionsForType } from '@/local/catalogue'
import { localDb } from '@/local/db'
import { addSection, removeSection, setFieldComment, setFieldValue } from '@/local/fields'
import { today as todayOf } from '@/local/items'
import { usePersons, useRoles, useStatuses, useUserPersons } from '@/local/lookups'
import { repo } from '@/local/repo'
import { cancelRequest, itemPersons, requestsOf, RequestError, submitRequest } from '@/local/requests'
import {
  allowsAccess,
  hasSections,
  type AssignmentRow,
  type FieldDefinitionRow,
  type FormRequestRow,
  type ItemRow,
  type SectionItemType,
  type SectionRow,
  type Stored,
} from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { useSyncStore } from '@/stores/sync'
import { useItemFields } from '@/views/items/useItemFields'
import SectionPanel from './SectionPanel.vue'

/**
 * The sections of an idea, project or initiative on its Overview (docs/01 §6.2, docs/03 §12.7): in `item_sections` order, each
 * collapsed or open (its `collapsedByDefault` until toggled), read-only where the user may not edit; values saved to the
 * local data at once (offline too) and scores recomputed live, the comments beside them likewise (docs/08, with *… is
 * editing* on them while online). With *edit* access: *Add section* (the sections that apply to the type and aren't
 * shown) and *Remove section* (the values stay). Form requests (doc 17): each section's requests, the dialog to ask and
 * edit, cancel and submit; `?section=<id>` opens that section and brings it into view (the *Dashboard*'s links).
 */
const props = defineProps<{ item: ItemRow; canEdit: boolean; files?: readonly MarkdownFile[] | null }>()
const { ask, notify } = useActions()
const sync = useSyncStore()
const now = useNow()
const persons = usePersons()
const statuses = useStatuses()
const { catalogue, itemSections, byKey, comments, scores, conflicted, loaded } = useItemFields(() => props.item.id)
provideCommentPresence(() => props.item.id)
const session = useSession()
const route = useRoute()
const roles = useRoles()
const users = useUserPersons()

const type = computed<SectionItemType>(() => (hasSections(props.item.type) ? props.item.type : 'idea'))
const shown = computed(() =>
  itemSections.value
    .map((row) => ({ row, section: catalogue.value.sectionById.get(row.sectionId) }))
    .filter((s): s is { row: (typeof itemSections.value)[number]; section: SectionRow } => !!s.section),
)
const addable = computed(() => {
  const present = new Set(itemSections.value.map((s) => s.sectionId))
  return sectionsForType(catalogue.value, type.value).filter((s) => !present.has(s.id))
})
const closed = computed(
  () => !!props.item.statusId && statuses.byId.value.get(props.item.statusId)?.category === 'closed',
)
const today = computed(() => todayOf(now.value))
const context = computed(() => ({ personName: (id: string) => persons.byId.value.get(id)?.displayName }))

// Collapsed state: the section's default until toggled on this page.
const toggled = reactive(new Map<string, boolean>())
const collapsed = (section: SectionRow) => toggled.get(section.id) ?? section.collapsedByDefault
const toggle = (section: SectionRow) => toggled.set(section.id, !collapsed(section))

async function save(section: SectionRow, field: FieldDefinitionRow, value: unknown) {
  await repo.transaction((tx) => setFieldValue(tx, props.item.id, field, value, { section }))
}

async function saveComment(section: SectionRow, field: FieldDefinitionRow, comment: string | null) {
  await repo.transaction((tx) => setFieldComment(tx, props.item.id, field, comment, { section }))
}

async function add(section: SectionRow) {
  try {
    await repo.transaction((tx) => addSection(tx, props.item.id, section, catalogue.value))
    toggled.set(section.id, false)
  } catch (e) {
    notify.error(e, 'Section not added')
  }
}

async function remove(row: { id: string }, section: SectionRow) {
  const yes = await ask(
    `Remove ${section.name}?`,
    'Its values are kept, hidden until the section is added again.',
    'Remove',
  )
  if (!yes) return
  try {
    await repo.transaction((tx) => removeSection(tx, row.id))
  } catch (e) {
    notify.error(e, 'Section not removed')
  }
}

// --- form requests (doc 17) -----------------------------------------------------------------------------------------

const requests = useLive(
  () => requestsOf(localDb(), props.item.id),
  [] as Stored<FormRequestRow>[],
  () => props.item.id,
)
const assignments = useLive(
  async () =>
    (await localDb().synced('assignments').where('itemId').equals(props.item.id).toArray()) as unknown as Stored<
      AssignmentRow[]
    >,
  [] as Stored<AssignmentRow>[],
  () => props.item.id,
)
/** *Request from project owner…*: the first role on the item that receives requests, in the menu's words. */
const receives = computed(() => {
  const name = roles.byId.value.size
    ? itemPersons(assignments.value.value, persons.byId.value, roles.byId.value).find((p) => p.receives)?.role
    : null
  return name ? (/^.[a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name) : null
})
const personName = (id: string) => persons.byId.value.get(id)?.displayName ?? 'a person'
const userName = (id: string | null) => users.nameOf(id)
const historyLink = computed(() =>
  session.allows(['History', 'View']) ? { ...itemRoute(props.item, 'history'), query: { what: 'requests' } } : null,
)
const mayRequest = (section: SectionRow) => props.canEdit && section.canEdit && allowsAccess(props.item.access, 'edit')

const dialog = reactive({
  open: false,
  section: null as SectionRow | null,
  request: null as FormRequestRow | null,
  personId: null as string | null,
})
function openDialog(section: SectionRow, personId: string | null, request: FormRequestRow | null = null) {
  Object.assign(dialog, { open: true, section, request, personId })
}

async function cancel(request: FormRequestRow) {
  const yes = await ask(
    'Cancel the request?',
    `${personName(request.personId)} can no longer fill out the section for it.`,
    'Cancel request',
  )
  if (!yes) return
  try {
    await repo.transaction((tx) => cancelRequest(tx, request.id))
    notify.saved('Request cancelled')
  } catch (e) {
    notify.error(e, 'Not cancelled')
  }
}

const submitting = ref<string | null>(null)
async function submit(section: SectionRow, request: FormRequestRow) {
  submitting.value = request.id
  try {
    await repo.transaction((tx) =>
      submitRequest(tx, request.id, { personId: session.personId, catalogue: catalogue.value, values: byKey.value }),
    )
    notify.saved(`${section.name} submitted`, 'The section is read-only for you again.')
  } catch (e) {
    notify.error(e, e instanceof RequestError ? 'Not submitted yet' : 'Not submitted')
  } finally {
    submitting.value = null
  }
}

// the *Dashboard* links open the item at a section: open and in view once it is there.
const focused = ref<string | null>(null)
watch(
  () => [loaded.value, route?.query.section] as const,
  async ([ready, section]) => {
    if (!ready || typeof section !== 'string' || focused.value === section) return
    if (!shown.value.some((s) => s.section.id === section)) return
    focused.value = section
    toggled.set(section, false)
    await nextTick()
    document.querySelector(`[data-testid="section-${section}"]`)?.scrollIntoView?.({ block: 'start' })
  },
  { immediate: true },
)

const addMenu = ref<InstanceType<typeof Menu> | null>(null)
const addItems = computed<MenuItem[]>(() => addable.value.map((s) => ({ label: s.name, command: () => void add(s) })))
</script>

<template>
  <div v-if="loaded" class="item-sections">
    <SectionPanel
      v-for="{ row, section } in shown"
      :key="row.id"
      :item="item"
      :section="section"
      :catalogue="catalogue"
      :values="byKey"
      :scores="scores"
      :can-edit="canEdit"
      :collapsed="collapsed(section)"
      :closed="closed"
      :today="today"
      :context="context"
      :conflicted="conflicted"
      :files="files"
      :save="(field: FieldDefinitionRow, value: unknown) => save(section, field, value)"
      :comments="comments"
      :save-comment="(field: FieldDefinitionRow, comment: string | null) => saveComment(section, field, comment)"
      :requests="requests.value.value"
      :my-person-id="session.personId"
      :user-id="session.user?.id ?? null"
      :can-request="mayRequest(section)"
      :receives="receives"
      :person-name="personName"
      :user-name="userName"
      :history-link="historyLink"
      :submitting="!!submitting && requests.value.value.some((r) => r.id === submitting && r.sectionId === section.id)"
      @toggle="toggle(section)"
      @remove="remove(row, section)"
      @conflict="sync.openDialog('conflicts')"
      @request="(personId: string | null) => openDialog(section, personId)"
      @edit-request="(request: FormRequestRow) => openDialog(section, request.personId, request)"
      @cancel-request="cancel"
      @submit-request="(request: FormRequestRow) => submit(section, request)"
    />
    <RequestDialog
      v-if="dialog.section"
      v-model:visible="dialog.open"
      :item="item"
      :section="dialog.section"
      :request="dialog.request"
      :preselect="dialog.personId"
    />
    <div v-if="canEdit && addable.length" class="add">
      <Button
        label="Add section"
        icon="pi pi-plus"
        size="small"
        text
        aria-haspopup="true"
        aria-controls="add-section-menu"
        @click="(e: Event) => addMenu?.toggle(e)"
      />
      <Menu id="add-section-menu" ref="addMenu" :model="addItems" popup />
    </div>
  </div>
</template>

<style scoped>
.item-sections {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-4);
}

.add {
  margin-top: calc(-1 * var(--pgpm-space-2));
}
</style>
