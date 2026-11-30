<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import ToggleSwitch from 'primevue/toggleswitch'
import type { MenuItem } from 'primevue/menuitem'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ApiError } from '@/api/client'
import { initiativeFormsApi } from '@/api/config'
import EmptyState from '@/components/EmptyState.vue'
import MoreMenu from '@/components/MoreMenu.vue'
import PageHeader from '@/components/PageHeader.vue'
import { useNotify } from '@/composables/useNotify'
import { engine } from '@/local/boot'
import { useInitiativeForms, type InitiativeForm } from '@/local/initiatives'
import { useGroups, useOnline } from '@/local/lookups'
import { useLive } from '@/local/useLive'
import { localDb } from '@/local/db'
import type { InitiativeFormFieldRow } from '@/local/rows'
import { fieldsSummary } from './forms/initiativeForm'

/**
 * *Administration → Initiative forms* (doc 20 §6.4, *Configuration: Manage*): the forms a submitter fills in, in their order
 * – what each asks (its fields, how many required or preset), where its initiatives go, who may use it, how many initiatives
 * were submitted with it (`GET /api/v1/config/initiative-forms`, online) – every form, a disabled one dimmed and tagged.
 * Each row's *Enabled* switch offers it for new initiatives or not (doc 23 §5: stored as archived; enabling checks the form
 * again, and a refusal puts the switch back). Move up/down, *Duplicate* (the server copies it, disabled, and the copy's
 * editor opens) and delete (only a form no initiative was submitted with: 409 `initiative_form_in_use` otherwise) go
 * through the forms' endpoints (online only); *New form* and a click open the editor page. The rows are synced read-only
 * configuration and come back through the sync.
 */
const router = useRouter()
const notify = useNotify()
const online = useOnline()
const groups = useGroups()
const { forms, loaded } = useInitiativeForms()
// Every field row of the forms – also those the device no longer shows on a form (their section changed): the counts are the
// stored ones.
const fieldRows = useLive(
  async () => (await localDb().synced('initiative_form_fields').toArray()) as unknown as InitiativeFormFieldRow[],
  [] as InitiativeFormFieldRow[],
)

const all = computed(() => [...forms.value.byId.values()])

const groupName = (id: string) => groups.value.find((g) => g.id === id)?.name ?? 'Unknown group'

function summary(f: InitiativeForm): string {
  const fields = fieldRows.value.value.filter((r) => r.formId === f.form.id && !r.deleted)
  const goesTo = [...f.shares]
    .map((s) => `${groupName(s.groupId)} (${s.access})`)
    .sort((a, b) => a.localeCompare(b))
    .join(', ')
  const who = f.groupIds.length
    ? `for ${f.groupIds
        .map(groupName)
        .sort((a, b) => a.localeCompare(b))
        .join(', ')}`
    : 'for everyone who may submit'
  return [fieldsSummary(fields), goesTo ? `goes to ${goesTo}` : 'goes nowhere', who].join(' · ')
}

/** How many initiatives each form has, as the server last said; unknown offline. */
const counts = ref<Map<string, number> | null>(null)
async function loadCounts() {
  if (!online.value) return
  try {
    counts.value = new Map((await initiativeFormsApi.list()).map((f) => [f.id, f.initiatives]))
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
const countOf = (f: InitiativeForm) => counts.value?.get(f.form.id)
function countText(f: InitiativeForm): string {
  const n = countOf(f)
  return n === undefined ? '' : n === 0 ? 'No initiatives' : `${n.toLocaleString()} initiative${n === 1 ? '' : 's'}`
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

/** Swaps a form with its neighbour; the order of every form goes to the server. */
function move(f: InitiativeForm, step: -1 | 1) {
  const at = all.value.findIndex((x) => x.form.id === f.form.id)
  const other = all.value[at + step]
  if (!other) return
  const ids = all.value.map((x) => x.form.id)
  const a = ids.indexOf(f.form.id)
  const b = ids.indexOf(other.form.id)
  ids[a] = other.form.id
  ids[b] = f.form.id
  void call(() => initiativeFormsApi.order(ids), 'Order saved', 'Order not saved')
}

/** Bumped when the server refuses a switch: the switches are drawn again with the forms' state. */
const resets = ref(0)
async function setEnabled(f: InitiativeForm, enabled: boolean) {
  const { id, name } = f.form
  const ok = await call(
    () => (enabled ? initiativeFormsApi.unarchive(id) : initiativeFormsApi.archive(id)),
    enabled ? `${name} is offered again` : `${name} is no longer offered for new initiatives`,
    'Not changed',
  )
  if (!ok) resets.value++
}

async function duplicate(f: InitiativeForm) {
  busy.value = true
  try {
    const copy = await initiativeFormsApi.duplicate(f.form.id)
    notify.success(`${copy.name} created`, 'Disabled until you enable it.')
    await engine.syncNow()
    await router.push({ name: 'initiative-form', params: { id: copy.id } })
  } catch (e) {
    notify.error(e, 'Not duplicated')
  } finally {
    busy.value = false
  }
}

function menu(f: InitiativeForm): MenuItem[] {
  const disabled = !online.value || busy.value
  const items: MenuItem[] = [{ label: 'Duplicate', icon: 'pi pi-copy', disabled, command: () => void duplicate(f) }]
  // A form initiatives were submitted with can only be disabled (doc 20 §6.4).
  if (countOf(f) === 0) items.push({ label: 'Delete…', icon: 'pi pi-trash', disabled, command: () => askRemove(f) })
  return items
}

const open = (f: InitiativeForm) => router.push({ name: 'initiative-form', params: { id: f.form.id } })

// --- delete ---
const removing = ref<InitiativeForm | null>(null)
const removeOpen = ref(false)
/** The server refused: initiatives were submitted with it meanwhile. */
const inUse = ref(false)
const removeBusy = ref(false)
function askRemove(f: InitiativeForm) {
  removing.value = f
  inUse.value = false
  removeOpen.value = true
}

async function remove() {
  const f = removing.value
  if (!f) return
  removeBusy.value = true
  try {
    await initiativeFormsApi.remove(f.form.id)
    notify.success(`${f.form.name} deleted`)
    removeOpen.value = false
    void engine.syncNow()
    void loadCounts()
  } catch (e) {
    if (e instanceof ApiError && e.code === 'initiative_form_in_use') {
      inUse.value = true
      void loadCounts()
    } else {
      notify.error(e, 'Not deleted')
    }
  } finally {
    removeBusy.value = false
  }
}

async function disableInstead() {
  const f = removing.value
  if (
    f &&
    (await call(
      () => initiativeFormsApi.archive(f.form.id),
      `${f.form.name} is no longer offered for new initiatives`,
      'Not disabled',
    ))
  )
    removeOpen.value = false
}
</script>

<template>
  <div class="page">
    <PageHeader title="Initiative forms" :crumbs="[{ label: 'Administration' }]">
      <template #actions>
        <Button
          label="New form"
          icon="pi pi-plus"
          size="small"
          :disabled="!online"
          @click="router.push({ name: 'initiative-form-new' })"
        />
      </template>
    </PageHeader>
    <Message v-if="!online" severity="secondary" :closable="false" data-testid="offline-hint">
      Available online only: initiative forms can be changed with a connection.
    </Message>
    <section class="panel" aria-label="Initiative forms">
      <EmptyState
        v-if="loaded && !all.length"
        icon="pi pi-clipboard"
        title="No initiative forms yet."
        text="A form says what a submitter fills in, and where the initiative goes."
      />
      <ol v-else class="rows">
        <li
          v-for="(f, i) in all"
          :key="f.form.id"
          :class="{ disabled: f.form.isArchived }"
          :data-testid="`initiative-form-${f.form.id}`"
        >
          <span class="order">
            <Button
              icon="pi pi-angle-up"
              text
              size="small"
              severity="secondary"
              :disabled="!online || busy || i === 0"
              :aria-label="`Move ${f.form.name} up`"
              @click="move(f, -1)"
            />
            <Button
              icon="pi pi-angle-down"
              text
              size="small"
              severity="secondary"
              :disabled="!online || busy || i === all.length - 1"
              :aria-label="`Move ${f.form.name} down`"
              @click="move(f, 1)"
            />
          </span>
          <!-- named by its content: what it shows is part of its name (WCAG 2.5.3) -->
          <button type="button" class="pick" @click="open(f)">
            <span class="sr-only">Open </span>
            <span class="name strong ellipsis">{{ f.form.name }}</span>
            <small class="muted ellipsis" data-testid="form-summary">{{ summary(f) }}</small>
          </button>
          <Tag v-if="f.form.isArchived" value="Disabled" severity="secondary" />
          <span class="count muted" data-testid="initiative-count">{{ countText(f) }}</span>
          <ToggleSwitch
            :key="`${f.form.isArchived}-${resets}`"
            :model-value="!f.form.isArchived"
            :disabled="!online || busy"
            :aria-label="`Enabled: ${f.form.name}`"
            :data-testid="`enabled-${f.form.id}`"
            @update:model-value="(on: boolean) => void setEnabled(f, on)"
          />
          <span class="actions">
            <MoreMenu :items="menu(f)" :label="`More actions for ${f.form.name}`" />
          </span>
        </li>
      </ol>
    </section>
    <Dialog
      v-model:visible="removeOpen"
      :header="`Delete ${removing?.form.name ?? 'the form'}?`"
      modal
      :style="{ width: 'min(30rem, 100vw)' }"
    >
      <p v-if="!inUse">No initiative was submitted with it: it is gone for good.</p>
      <Message v-else severity="warn" :closable="false" data-testid="form-in-use">
        Initiatives were submitted with it meanwhile: disable it instead – they keep it, new ones can’t use it.
      </Message>
      <template #footer>
        <Button label="Cancel" severity="secondary" text @click="removeOpen = false" />
        <Button v-if="inUse" label="Disable" :loading="busy" :disabled="!online" @click="disableInstead" />
        <Button
          v-else
          label="Delete"
          severity="danger"
          :loading="removeBusy"
          :disabled="!online"
          data-testid="confirm-delete"
          @click="remove"
        />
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
  min-height: 52px;
  padding: var(--pgpm-space-1) var(--pgpm-space-3) var(--pgpm-space-1) var(--pgpm-space-1);
  border-bottom: 1px solid var(--pgpm-border);
}

.rows li:last-child {
  border-bottom: none;
}

.rows li.disabled .pick {
  opacity: 0.6;
}

.order {
  display: inline-flex;
  flex: none;
}

.pick {
  all: unset;
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
  cursor: pointer;
}

.pick:focus-visible {
  outline: 1px solid var(--p-primary-color);
}

.count {
  flex: none;
  font-size: 0.875rem;
}

.actions {
  margin-left: auto;
  display: inline-flex;
}
</style>
