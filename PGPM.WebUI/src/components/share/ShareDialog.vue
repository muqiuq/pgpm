<script setup lang="ts">
import ShareAudience from './ShareAudience.vue'
import type { Area } from '@/api/rights'
import AutoComplete from 'primevue/autocomplete'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import { computed, ref, watch } from 'vue'
import { personsApi, SEARCH_MIN_LENGTH } from '@/api/persons'
import { sharingApi, type ShareSpec } from '@/api/sync'
import { useActions } from '@/composables/useActions'
import { engine } from '@/local/boot'
import { localDb } from '@/local/db'
import { assignmentsOf } from '@/local/items'
import { useGroups, useOnline, usePersons, useRoles, useUserPersons } from '@/local/lookups'
import { assignmentGrants } from '@/local/roles'
import type { Access, AssignmentRow, ItemShareRow, PersonRow, Stored } from '@/local/rows'
import { rememberRecentGroups } from '@/local/sharing'
import { useLive } from '@/local/useLive'
import ShareEditor from './ShareEditor.vue'

/**
 * *Share* on an item – or, with `mapId`, a map (docs/01 §4.2, §12.1, docs/03 §6.3, §12.6): the groups with *read* /
 * *edit* / *manage* (only those with access, *Add group…* searches the others: docs/12 §3.2), and the owner – any active
 * user, found by the server's search (docs/18 §3.2: the device holds only the persons one works with).
 * Changing them needs *manage* and a connection (`PUT …/shares`, `POST …/owner`); the server re-stamps the item, so
 * everyone's devices get the change (and lose the item, where access is gone). With less than *manage*, the sharing is
 * shown read-only. With *manage* and online, it says how many people have access now (a server count, `GET
 * …/shares/reach`): over-sharing shows. *People with access* (ShareAudience) lists everyone with their sources, roles on
 * the item among them (doc 26 §3) – for managers, online. Where it isn't shown (below *manage*, or offline), an item's
 * *Access through roles* (doc 15 §2.2) lists the persons whose role gives them access, from the device's data, read-only
 * here – the persons panel changes it (docs/28 M10).
 */
const props = defineProps<{
  area?: Area
  itemId?: string
  mapId?: string
  title: string
  ownerUserId: string
  access: Access | null | undefined
}>()
const visible = defineModel<boolean>('visible', { default: false })

const { done, notify } = useActions()
const online = useOnline()
const groups = useGroups()
const users = useUserPersons()
const target = computed(() =>
  props.mapId
    ? { table: 'map_shares', key: 'mapId', id: props.mapId }
    : { table: 'item_shares', key: 'itemId', id: props.itemId ?? '' },
)
const current = useLive(
  async () =>
    (
      (await localDb()
        .synced(target.value.table)
        .where(target.value.key)
        .equals(target.value.id)
        .toArray()) as unknown as ItemShareRow[]
    )
      .filter((s) => !s.deleted)
      .map((s) => ({ groupId: s.groupId, access: s.access })),
  [] as ShareSpec[],
  () => target.value.id,
)

const persons = usePersons()
const roles = useRoles()
const assignments = useLive(
  () => (props.itemId && !props.mapId ? assignmentsOf(localDb(), props.itemId) : Promise.resolve([])),
  [] as Stored<AssignmentRow>[],
  () => (props.mapId ? '' : (props.itemId ?? '')),
)
/** The persons with access through their role on the item, with the role and its level. */
const throughRoles = computed(() =>
  assignments.value.value.flatMap((a) => {
    const grants = assignmentGrants(a, roles.byId.value)
    if (grants === 'none') return []
    const person = persons.byId.value.get(a.personId)
    return [
      {
        id: a.id,
        name: person?.displayName ?? 'Unknown person',
        role: a.role ?? roles.byId.value.get(a.roleId!)?.name ?? '',
        level: grants,
        noAccount: !!person && !person.userId,
      },
    ]
  }),
)

const manage = computed(() => props.access === 'manage')
/** *People with access* (online, managers) lists the roles among everyone's sources; else the device's list does. */
const audience = computed(() => manage.value && online.value)
const draft = ref<ShareSpec[]>([])
const owner = ref<string | null>(null)
/** The owner field: the picked user's person, or what is typed. */
const ownerPick = ref<PersonRow | string | null>(null)
const ownerSuggestions = ref<PersonRow[]>([])
const saving = ref(false)
const reach = ref<number | null>(null)

watch(visible, (open) => {
  if (open) {
    draft.value = current.value.value.map((s) => ({ ...s }))
    owner.value = props.ownerUserId
    ownerPick.value = null
    void readReach()
  }
})

/** The server's count, read when the dialog opens; nothing offline or below *manage*. */
async function readReach() {
  reach.value = null
  if (!manage.value || !online.value) return
  const id = target.value.id
  try {
    const answer = await (props.mapId ? sharingApi.mapReach(id) : sharingApi.reach(id))
    if (visible.value && id === target.value.id) reach.value = answer.users
  } catch {
    // The count is a hint: without it, the dialog works as before.
  }
}

/** "About 140 people have access": exact up to 20, then two significant digits. */
function reachText(users: number): string {
  if (users === 1) return 'Only 1 person has access now.'
  if (users <= 20) return `${users} people have access now.`
  const digits = Math.max(0, Math.floor(Math.log10(users)) - 1)
  const rounded = Math.round(users / 10 ** digits) * 10 ** digits
  return `About ${rounded.toLocaleString('en-US')} people have access now.`
}

const sorted = (list: ShareSpec[]) =>
  JSON.stringify([...list].sort((a, b) => (a.groupId < b.groupId ? -1 : 1)).map((s) => [s.groupId, s.access]))
const changed = computed(() => sorted(draft.value) !== sorted(current.value.value))
const ownerChanged = computed(() => !!owner.value && owner.value !== props.ownerUserId)
/**
 * The active users whose name or e-mail has the words: every user's search (doc 22), online (the transfer is online only),
 * from two characters on.
 */
async function searchOwners(event: { query: string }) {
  const text = event.query.trim()
  if (text.length < SEARCH_MIN_LENGTH) {
    ownerSuggestions.value = []
    return
  }
  try {
    const found = await personsApi.search(text, { users: true })
    ownerSuggestions.value = found.filter((p) => !!p.userId)
  } catch {
    ownerSuggestions.value = []
  }
}

function pickOwner(value: unknown) {
  ownerPick.value = (value as PersonRow | string | null) ?? null
  owner.value = value && typeof value === 'object' ? (value as PersonRow).userId : props.ownerUserId
}
const summary = computed(() =>
  draft.value.length === 0
    ? 'No group shares.'
    : `Shared with ${draft.value.length} group${draft.value.length === 1 ? '' : 's'}.`,
)

async function save() {
  saving.value = true
  try {
    if (changed.value) {
      const id = target.value.id
      const shares = draft.value
      const added = shares
        .filter((s) => !current.value.value.some((c) => c.groupId === s.groupId))
        .map((s) => s.groupId)
      const ok = await done(
        () => (props.mapId ? sharingApi.setMapShares(id, shares) : sharingApi.setShares(id, shares)),
        {
          success: 'Sharing saved',
          failure: 'Sharing not saved',
        },
      )
      if (!ok) return
      void rememberRecentGroups(added)
    }
    if (ownerChanged.value) {
      const name =
        ownerPick.value && typeof ownerPick.value === 'object'
          ? ownerPick.value.displayName
          : users.nameOf(owner.value, 'the new owner')
      const id = target.value.id
      const user = owner.value!
      const ok = await done(
        () => (props.mapId ? sharingApi.transferMapOwner(id, user) : sharingApi.transferOwner(id, user)),
        {
          success: `${name} is the owner now`,
          failure: 'Owner not changed',
        },
      )
      if (!ok) return
    }
    // The re-stamped rows come over the live channel; without it, with this sync.
    if (!engine.isLive) void engine.syncNow()
    visible.value = false
  } finally {
    saving.value = false
  }
}

function close() {
  if ((changed.value || ownerChanged.value) && manage.value) notify.info('Sharing not changed')
  visible.value = false
}
</script>

<template>
  <Dialog
    v-model:visible="visible"
    :header="`Share ${title}`"
    modal
    :style="{ width: 'min(32rem, 100vw)' }"
    data-testid="share-dialog"
  >
    <div class="form">
      <Message v-if="manage && !online" severity="warn" size="small" :closable="false">
        Changing the sharing needs a connection.
      </Message>
      <Message v-else-if="!manage" severity="secondary" size="small" :closable="false">
        Only someone with <em>manage</em> access can change the sharing.
      </Message>
      <div class="field">
        <span class="label">Groups</span>
        <ShareEditor
          v-model="draft"
          :area="mapId ? 'Maps' : area"
          :groups="groups"
          :disabled="!manage || !online"
          :map="!!mapId"
          id-prefix="share-dialog"
        />
        <small class="field-hint">
          {{ summary }} The owner and admins always manage it; a member of several groups gets the highest access.
        </small>
        <small v-if="reach !== null" class="field-hint reach" data-testid="share-reach">
          <i class="pi pi-users" aria-hidden="true" /> {{ reachText(reach) }}
        </small>
      </div>
      <ShareAudience v-if="visible && audience" :id="target.id" :kind="mapId ? 'maps' : 'items'" @changed="readReach" />
      <template v-else>
        <small v-if="manage" class="field-hint">Everyone with access is listed online.</small>
        <div v-if="throughRoles.length" class="field" data-testid="access-through-roles">
          <span id="share-roles-label" class="label">Access through roles</span>
          <ul class="roles" aria-labelledby="share-roles-label">
            <li v-for="r in throughRoles" :key="r.id">
              <span class="ellipsis">{{ r.name }}</span>
              <span class="muted ellipsis">{{ r.role }}</span>
              <span class="level">{{ r.level }}</span>
              <small v-if="r.noAccount" class="muted no-account">No account yet: access at first sign-in</small>
            </li>
          </ul>
          <small class="field-hint"
            >Assigned with a role that grants access. Change it under Persons on the item.</small
          >
        </div>
      </template>
      <div class="field">
        <label id="share-owner-label" for="share-owner">Owner</label>
        <AutoComplete
          :model-value="ownerPick"
          :suggestions="ownerSuggestions"
          option-label="displayName"
          input-id="share-owner"
          aria-labelledby="share-owner-label"
          :disabled="!manage || !online"
          :min-length="SEARCH_MIN_LENGTH"
          :placeholder="users.nameOf(ownerUserId, 'Unknown')"
          empty-search-message="No active user found."
          force-selection
          fluid
          @complete="searchOwners"
          @update:model-value="pickOwner"
        >
          <template #option="{ option }">
            <div class="owner-option">
              <span>{{ option.displayName }}</span>
              <small v-if="option.email || option.department" class="muted">
                {{ [option.email, option.department].filter(Boolean).join(' · ') }}
              </small>
            </div>
          </template>
        </AutoComplete>
        <small class="field-hint">The owner has <em>manage</em> access, whatever the sharing.</small>
      </div>
    </div>
    <template #footer>
      <Button label="Cancel" severity="secondary" text @click="close" />
      <Button
        label="Save"
        icon="pi pi-check"
        :loading="saving"
        :disabled="!manage || !online || (!changed && !ownerChanged)"
        @click="save"
      />
    </template>
  </Dialog>
</template>

<style scoped>
.label {
  font-weight: 600;
}

.owner-option {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}

.reach {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-1);
}

.roles {
  list-style: none;
  margin: 0;
  padding: 0;
}

.roles li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
  gap: var(--pgpm-space-2);
  align-items: center;
  min-height: 32px;
  border-bottom: 1px solid var(--pgpm-border);
}

.roles li:last-child {
  border-bottom: none;
}

.no-account {
  grid-column: 1 / -1;
}
</style>
