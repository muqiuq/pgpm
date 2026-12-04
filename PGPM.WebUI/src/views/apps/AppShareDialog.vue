<script setup lang="ts">
import ShareAudience from '@/components/share/ShareAudience.vue'
import AutoComplete from 'primevue/autocomplete'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import Select from 'primevue/select'
import { computed, ref, watch } from 'vue'
import { appsApi, type AppShareRequest } from '@/api/apps'
import { personsApi, SEARCH_MIN_LENGTH } from '@/api/persons'
import type { ShareSpec } from '@/api/sync'
import ShareEditor from '@/components/share/ShareEditor.vue'
import { useActions } from '@/composables/useActions'
import { engine } from '@/local/boot'
import { localDb } from '@/local/db'
import { useGroups, useOnline, useUserPersons } from '@/local/lookups'
import type { Access, AppAccess, AppShareRow, PersonRow } from '@/local/rows'

/**
 * *Share* on an app (docs/25-apps.md §7.1, D-N3): personal by default; shared with **groups** (as maps, docs/12 §3.2) and
 * with **single users** – picked through the persons search everyone has (doc 22), persons with an account only – with *Use*,
 * *Edit* or *Manage*; and its owner. Online and with *manage*; below it read-only. The count of people with access shows
 * over-sharing. The shares come from the device (`app_shares` is synced), offline too; online the server's answer
 * replaces them, with the names of users whose person isn't on the device yet (doc 28 S2).
 */
const props = defineProps<{
  appId: string
  name: string
  ownerUserId: string
  access: AppAccess | 'none' | null | undefined
}>()
const visible = defineModel<boolean>('visible', { default: false })

const { done, notify } = useActions()
const online = useOnline()
const groups = useGroups()
const users = useUserPersons()
const manage = computed(() => props.access === 'manage')

interface UserShare {
  userId: string
  name: string
  access: AppAccess
}

const groupDraft = ref<ShareSpec[]>([])
const userDraft = ref<UserShare[]>([])
const loaded = ref('')
const reach = ref<number | null>(null)
const saving = ref(false)
const pick = ref<PersonRow | string | null>(null)
const suggestions = ref<PersonRow[]>([])
const owner = ref<string | null>(null)
const ownerPick = ref<PersonRow | string | null>(null)
const ownerSuggestions = ref<PersonRow[]>([])

const levels: { label: string; value: AppAccess }[] = [
  { label: 'Use', value: 'read' },
  { label: 'Edit', value: 'edit' },
  { label: 'Manage', value: 'manage' },
]

/** The shares as the dialog edits them; `loaded` remembers them to tell a change. */
function use(shares: { groupId?: string | null; userId?: string | null; name?: string | null; access: string }[]) {
  groupDraft.value = shares.filter((s) => s.groupId).map((s) => ({ groupId: s.groupId!, access: s.access as Access }))
  userDraft.value = shares
    .filter((s) => s.userId)
    .map((s) => ({ userId: s.userId!, name: s.name ?? users.nameOf(s.userId), access: s.access as AppAccess }))
  loaded.value = serialize()
}

watch(visible, async (open) => {
  if (!open) return
  owner.value = props.ownerUserId
  ownerPick.value = null
  reach.value = null
  const local = (
    (await localDb().synced('app_shares').where('appId').equals(props.appId).toArray()) as unknown as AppShareRow[]
  ).filter((s) => !s.deleted)
  use(local)
  if (!online.value) return
  try {
    const shares = await appsApi.shares(props.appId)
    // Not over what the user began to change meanwhile.
    if (!changed.value) use(shares)
    if (manage.value) reach.value = (await appsApi.reach(props.appId)).users
  } catch (e) {
    if (online.value) notify.error(e, 'The sharing could not be read')
  }
})

function serialize() {
  return JSON.stringify([
    [...groupDraft.value].sort((a, b) => a.groupId.localeCompare(b.groupId)),
    [...userDraft.value].map((u) => [u.userId, u.access]).sort(),
  ])
}
const changed = computed(() => serialize() !== loaded.value)
const ownerChanged = computed(() => !!owner.value && owner.value !== props.ownerUserId)

/** Active users by name or e-mail (doc 22's search, persons with an account), from two characters on. */
async function usersFor(query: string): Promise<PersonRow[]> {
  const text = query.trim()
  if (text.length < SEARCH_MIN_LENGTH) return []
  try {
    return (await personsApi.search(text, { users: true })).filter((p) => !!p.userId)
  } catch {
    return []
  }
}

async function searchPeople(event: { query: string }) {
  suggestions.value = await usersFor(event.query)
}

async function searchOwners(event: { query: string }) {
  ownerSuggestions.value = await usersFor(event.query)
}

function addUser(value: unknown) {
  if (!value || typeof value !== 'object') {
    pick.value = (value as string | null) ?? null
    return
  }
  const person = value as PersonRow
  if (
    person.userId &&
    !userDraft.value.some((u) => u.userId === person.userId) &&
    person.userId !== props.ownerUserId
  ) {
    userDraft.value = [...userDraft.value, { userId: person.userId, name: person.displayName, access: 'read' }]
  }
  pick.value = null
}

function pickOwner(value: unknown) {
  ownerPick.value = (value as PersonRow | string | null) ?? null
  owner.value = value && typeof value === 'object' ? (value as PersonRow).userId : props.ownerUserId
}

const summary = computed(() => {
  const g = groupDraft.value.length
  const u = userDraft.value.length
  if (!g && !u) return 'No shares.'
  return `Shared with ${[g ? `${g} group${g === 1 ? '' : 's'}` : null, u ? `${u} ${u === 1 ? 'person' : 'people'}` : null].filter(Boolean).join(' and ')}.`
})

async function save() {
  saving.value = true
  try {
    if (changed.value) {
      const body: AppShareRequest[] = [
        ...groupDraft.value.map((s) => ({ groupId: s.groupId, access: s.access as AppAccess })),
        ...userDraft.value.map((u) => ({ userId: u.userId, access: u.access })),
      ] as AppShareRequest[]
      const ok = await done(() => appsApi.setShares(props.appId, body), {
        success: 'Sharing saved',
        failure: 'Sharing not saved',
      })
      if (!ok) return
    }
    if (ownerChanged.value) {
      const ok = await done(() => appsApi.owner(props.appId, owner.value!), {
        success: 'Owner changed',
        failure: 'Owner not changed',
      })
      if (!ok) return
    }
    if (!engine.isLive) void engine.syncNow()
    visible.value = false
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog
    v-model:visible="visible"
    :header="`Share ${name}`"
    modal
    :style="{ width: 'min(34rem, 100vw)' }"
    data-testid="app-share-dialog"
  >
    <div class="form">
      <Message v-if="manage && !online" severity="warn" size="small" :closable="false"
        >Changing the sharing needs a connection.</Message
      >
      <Message v-else-if="!manage" severity="secondary" size="small" :closable="false">
        Only someone with <em>manage</em> access can change the sharing.
      </Message>
      <div class="field">
        <span class="label">Groups</span>
        <ShareEditor
          v-model="groupDraft"
          area="Apps"
          :groups="groups"
          :disabled="!manage || !online"
          map
          read-label="Use"
          id-prefix="app-share"
        />
      </div>
      <ShareAudience v-if="visible && manage && online" :id="appId" kind="apps" />
      <small v-else-if="manage && !online" class="field-hint">Everyone with access is listed online.</small>
      <div class="field">
        <span id="app-share-users" class="label">People</span>
        <ul v-if="userDraft.length" class="people" aria-labelledby="app-share-users">
          <li v-for="u in userDraft" :key="u.userId">
            <span class="ellipsis">{{ u.name }}</span>
            <Select
              v-model="u.access"
              :options="levels"
              option-label="label"
              option-value="value"
              size="small"
              :disabled="!manage || !online"
            />
            <Button
              icon="pi pi-times"
              text
              rounded
              size="small"
              severity="secondary"
              :aria-label="`Remove ${u.name}`"
              :disabled="!manage || !online"
              @click="userDraft = userDraft.filter((x) => x.userId !== u.userId)"
            />
          </li>
        </ul>
        <AutoComplete
          :model-value="pick"
          :suggestions="suggestions"
          option-label="displayName"
          input-id="app-share-person"
          aria-label="Add a person"
          placeholder="Add a person…"
          :disabled="!manage || !online"
          :min-length="SEARCH_MIN_LENGTH"
          empty-search-message="No active user found."
          fluid
          @complete="searchPeople"
          @update:model-value="addUser"
        />
        <small class="field-hint">{{ summary }} Each sees the app with their own data, never yours.</small>
        <small v-if="reach !== null" class="field-hint"
          ><i class="pi pi-users" aria-hidden="true" /> {{ reach }} people have access now.</small
        >
      </div>
      <div class="field">
        <label id="app-owner-label" for="app-owner">Owner</label>
        <AutoComplete
          :model-value="ownerPick"
          :suggestions="ownerSuggestions"
          option-label="displayName"
          input-id="app-owner"
          aria-labelledby="app-owner-label"
          :disabled="!manage || !online"
          :min-length="SEARCH_MIN_LENGTH"
          :placeholder="users.nameOf(ownerUserId, 'Unknown')"
          empty-search-message="No active user found."
          force-selection
          fluid
          @complete="searchOwners"
          @update:model-value="pickOwner"
        />
      </div>
    </div>
    <template #footer>
      <Button label="Cancel" severity="secondary" text @click="visible = false" />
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
.form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.people {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.people li {
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  gap: 0.5rem;
}
</style>
