<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Select from 'primevue/select'
import { useConfirm } from 'primevue/useconfirm'
import { computed, ref, watch } from 'vue'
import { useNotify } from '@/composables/useNotify'
import { itemTypes } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { bulkAssign, bulkPatch, bulkRemove, selectableStatuses, type BulkResult } from '@/local/items'
import { addCardsToMap, type MapRecord } from '@/local/maps'
import { useStatuses } from '@/local/lookups'
import { repo } from '@/local/repo'
import type { ItemType } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import ColorPicker from './ColorPicker.vue'
import PersonPicker from './PersonPicker.vue'
import { mayAddToMap } from '@/views/maps/mapList'
import MapPickerDialog from '@/views/maps/MapPickerDialog.vue'
import RoleInput from './RoleInput.vue'
import { healthStates } from '@/domain/health'
import { healthOnFor } from '@/local/health'
import { useAppSettings } from '@/local/settings'
import type { Health } from '@/local/rows'

/**
 * The bulk actions of a list (docs/01 §4.3) on the picked items: assign a person (with a role), change the status (an
 * initiative's with *Initiatives: Triage*, doc 20 §6.5), change the colour, add to a canvas map (a card each, in a grid
 * around the map's centre; with *Maps: Create* or a canvas the user may edit, doc 20 §5.2), delete (to the Trash). Each
 * is one outbox batch, offline too; items the user may not change are skipped and counted.
 */
const props = defineProps<{ type: ItemType; ids: readonly string[] }>()
const emit = defineEmits<{ done: [] }>()
const notify = useNotify()
const confirm = useConfirm()
const statuses = useStatuses()
const session = useSession()
const info = computed(() => itemTypes[props.type])
const maps = useLive(
  async () => (await localDb().synced('maps').toArray()) as unknown as MapRecord[],
  [] as MapRecord[],
)
const canPlace = computed(() => mayAddToMap(maps.value.value, session.allows(['Maps', 'Create'])))
const canChangeStatus = computed(
  () => info.value.hasStatus && (!info.value.statusRight || session.allows(info.value.statusRight)),
)

const open = ref<'person' | 'status' | 'color' | 'health' | null>(null)
// doc 32 §5.1: the traffic light of the picked items, where their type has one.
const appSettings = useAppSettings()
const canSetHealth = computed(() => healthOnFor(props.type, appSettings.settings.value))
const health = ref<Health | null>(null)
const healthChoices = [
  ...healthStates.map((s) => ({ value: s.value, label: `${s.label} – ${s.meaning}` })),
  { value: null, label: 'Not set' },
]
const personId = ref<string | null>(null)
const role = ref<string | null>(null)
/** The configured role picked; undefined until then: the one named like the typed role. */
const roleId = ref<string | null | undefined>(undefined)
const statusId = ref<string | null>(null)
const color = ref<string | null>(null)
const busy = ref(false)
const placing = ref(false)
const statusOptions = computed(() => selectableStatuses(statuses.all.value, props.type))
const what = computed(() =>
  props.ids.length === 1 ? `1 ${info.value.label}` : `${props.ids.length} ${info.value.plural.toLowerCase()}`,
)

watch(open, () => {
  personId.value = null
  role.value = null
  roleId.value = undefined
  statusId.value = null
  color.value = null
  health.value = null
})

function report(result: BulkResult, done: string) {
  const why =
    open.value === 'status' && props.type === 'project'
      ? 'no access, or the project’s template doesn’t allow the status'
      : 'no access, or nothing to change'
  if (result.changed)
    notify.saved(`${done}: ${result.changed}`, result.skipped ? `${result.skipped} not changed (${why}).` : undefined)
  else notify.info('Nothing changed', `${result.skipped} not changed (${why}).`)
}

async function run(action: () => Promise<BulkResult>, done: string) {
  busy.value = true
  try {
    report(await action(), done)
    open.value = null
    emit('done')
  } catch (e) {
    notify.error(e, 'Not changed')
  } finally {
    busy.value = false
  }
}

const apply = () => {
  if (open.value === 'person' && personId.value) {
    void run(() => bulkAssign(repo, props.ids, personId.value!, role.value, roleId.value), 'Assigned')
  } else if (open.value === 'status' && statusId.value) {
    void run(() => bulkPatch(repo, props.ids, { statusId: statusId.value }), 'Status changed')
  } else if (open.value === 'color') {
    void run(() => bulkPatch(repo, props.ids, { color: color.value }), 'Colour changed')
  } else if (open.value === 'health') {
    void run(() => bulkPatch(repo, props.ids, { health: health.value }), 'Traffic light set')
  }
}

/** One card per picked item on the map, in a grid near its centre; one batch. */
async function addToMap(map: MapRecord) {
  busy.value = true
  try {
    const ids = await repo.transaction((tx) => addCardsToMap(tx, map.id, props.ids))
    placing.value = false
    notify.saved(`Added to ${map.name}`, ids.length === 1 ? '1 card' : `${ids.length} cards, side by side.`)
    emit('done')
  } catch (e) {
    notify.error(e, 'Not added')
  } finally {
    busy.value = false
  }
}

function remove() {
  confirm.require({
    header: `Delete ${what.value}?`,
    message: 'They go to the Trash, from where they can be restored. Items you may not manage stay.',
    icon: 'pi pi-exclamation-triangle',
    acceptProps: { label: 'Delete', severity: 'danger' },
    rejectProps: { label: 'Cancel', severity: 'secondary', text: true },
    accept: () => void run(() => bulkRemove(repo, props.ids), 'Deleted'),
  })
}

const headers = {
  person: 'Assign a person',
  status: 'Change the status',
  color: 'Change the colour',
  health: 'Set the traffic light',
}
</script>

<template>
  <div class="bulk-actions" role="toolbar" :aria-label="`Actions on ${what}`" data-testid="bulk-actions">
    <span class="count">{{ what }} selected</span>
    <Button label="Assign person…" icon="pi pi-user-plus" size="small" text @click="open = 'person'" />
    <Button v-if="canChangeStatus" label="Status…" icon="pi pi-tag" size="small" text @click="open = 'status'" />
    <Button label="Colour…" icon="pi pi-palette" size="small" text @click="open = 'color'" />
    <Button
      v-if="canSetHealth"
      label="Traffic light…"
      icon="pi pi-circle-fill"
      size="small"
      text
      data-testid="bulk-health"
      @click="open = 'health'"
    />
    <Button v-if="canPlace" label="Add to map…" icon="pi pi-map" size="small" text @click="placing = true" />
    <Button label="Delete…" icon="pi pi-trash" size="small" text severity="danger" @click="remove" />
    <Button label="Clear selection" icon="pi pi-times" size="small" text severity="secondary" @click="emit('done')" />
  </div>
  <Dialog
    :visible="open !== null"
    :header="open ? `${headers[open]} – ${what}` : ''"
    modal
    :style="{ width: 'min(26rem, 100vw)' }"
    @update:visible="(v: boolean) => !v && (open = null)"
  >
    <div class="form">
      <template v-if="open === 'person'">
        <div class="field">
          <label for="bulk-person">Person</label>
          <PersonPicker v-model="personId" input-id="bulk-person" />
        </div>
        <div class="field">
          <label for="bulk-role">Role</label>
          <RoleInput v-model="role" v-model:role-id="roleId" input-id="bulk-role" />
        </div>
      </template>
      <div v-else-if="open === 'status'" class="field">
        <label id="bulk-status-label" for="bulk-status">Status</label>
        <Select
          v-model="statusId"
          input-id="bulk-status"
          aria-labelledby="bulk-status-label"
          :options="statusOptions"
          option-label="name"
          option-value="id"
          placeholder="Status"
        />
      </div>
      <ColorPicker v-else-if="open === 'color'" v-model="color" id-prefix="bulk-color" />
      <div v-else-if="open === 'health'" class="field">
        <label id="bulk-health-label" for="bulk-health">Traffic light</label>
        <Select
          v-model="health"
          input-id="bulk-health"
          aria-labelledby="bulk-health-label"
          :options="healthChoices"
          option-label="label"
          option-value="value"
        />
      </div>
    </div>
    <template #footer>
      <Button label="Cancel" severity="secondary" text @click="open = null" />
      <Button
        label="Apply"
        :loading="busy"
        :disabled="(open === 'person' && !personId) || (open === 'status' && !statusId)"
        @click="apply"
      />
    </template>
  </Dialog>
  <MapPickerDialog
    v-model:visible="placing"
    :header="`Add ${what} to a map`"
    hint="A card of each goes on the map, side by side around its middle."
    @pick="addToMap"
  />
</template>

<style scoped>
.bulk-actions {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-1);
  flex-wrap: wrap;
  padding: var(--pgpm-space-1) var(--pgpm-space-2);
  border: 1px solid var(--pgpm-border);
  border-radius: var(--p-border-radius-md);
  background: var(--p-highlight-background);
}

.count {
  font-weight: 600;
  margin-right: var(--pgpm-space-2);
}
</style>
