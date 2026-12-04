<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import AutoComplete from 'primevue/autocomplete'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import IconField from 'primevue/iconfield'
import InputIcon from 'primevue/inputicon'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import ProgressSpinner from 'primevue/progressspinner'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import ToggleSwitch from 'primevue/toggleswitch'
import type { MenuItem } from 'primevue/menuitem'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  adminApi,
  adminKeys,
  type GroupMembersResolved,
  type GroupShareItem,
  type Rights,
  type UserItem,
} from '@/api/admin'
import { ApiError } from '@/api/client'
import { objectAccess, type ShareLevel } from '@/api/objectAccess'
import type { Area } from '@/api/rights'
import ErrorState from '@/components/ErrorState.vue'
import MoreMenu from '@/components/MoreMenu.vue'
import PageHeader from '@/components/PageHeader.vue'
import RightsTable from '@/components/RightsTable.vue'
import { useActions } from '@/composables/useActions'
import { useServerTable, type ListQuery } from '@/composables/useServerTable'
import { confidentialityLevels, levelOf, type ConfidentialityLevel } from '@/domain/confidentiality'
import { itemRoute, itemTypes } from '@/domain/itemTypes'
import { useOnline } from '@/local/lookups'
import type { ItemType } from '@/local/rows'
import { useSession } from '@/stores/session'
import DefaultShares from './DefaultShares.vue'

/**
 * A group's page (PNMTD, docs/12 §3.4): its name, description, Entra app role, *Suggest in new-item sharing* and *Clearance* –
 * the confidentiality level its members are cleared for (docs/14 §2.2; a change resets the devices of the members whose
 * own clearance changes) –, its rights
 * as one table (a level per area from the server's catalogue), and its members – searched and paged on the server
 * (`GET /users?groupId=`), added several at once by a server search or by pasting usernames or e-mail addresses (those
 * not found are named), removed one by one. Saving applies to the members from their next request; nobody is signed
 * out. With an Entra app role its members follow the role at every Microsoft sign-in and can't be edited here. *Shared
 * with* (doc 24 §7) lists the items of a type – projects first – the group is shared with, its access to each, from the
 * server (`GET /groups/{id}/items`), read-only: shares change on the item; offline it says it is available online only
 * (a page already loaded stays), a failed load says so with *Retry* (docs/28 M9).
 */
const props = defineProps<{ id: string }>()
const router = useRouter()
const session = useSession()
const queryClient = useQueryClient()
const { run, done, ask, notify } = useActions()
const online = useOnline()

const group = useQuery({
  queryKey: computed(() => [...adminKeys.groups, props.id]),
  queryFn: () => adminApi.groups.get(props.id),
})
const members = useServerTable<UserItem>({
  key: [...adminKeys.users, 'members'],
  fetch: (q) => adminApi.users.list(q as ListQuery & { groupId?: string }),
  filters: computed(() => ({ groupId: props.id })),
  defaultSort: 'username',
  pageSize: 25,
})
const pages = computed(() => Math.max(1, Math.ceil(members.total.value / members.pageSize.value)))

// --- Shared with (doc 24 §7) ----------------------------------------------------------------------------------------
const SHARE_TYPES: ItemType[] = ['project', 'initiative', 'idea', 'lead', 'note']
const shareType = ref<ItemType>('project')
const sharedOf = (type: ItemType) => group.data.value?.shared?.[type] ?? 0
const shareTypes = computed(() =>
  SHARE_TYPES.map((t) => ({ value: t, label: `${itemTypes[t].plural} (${sharedOf(t)})` })),
)
const shares = useServerTable<GroupShareItem>({
  key: [...adminKeys.groups, 'items', props.id],
  fetch: (q) => adminApi.groups.items(props.id, q as ListQuery & { type?: ItemType }),
  filters: computed(() => ({ type: shareType.value })),
  defaultSort: 'key',
  pageSize: 25,
})
const sharePages = computed(() => Math.max(1, Math.ceil(shares.total.value / shares.pageSize.value)))
/** Offline without a page loaded: vue-query pauses the request, so without this the panel stays empty. */
const sharesOffline = computed(() => !online.value && !shares.query.data.value)
const ACCESS: Record<GroupShareItem['access'], string> = {
  none: 'None',
  read: 'Read',
  report: 'Report',
  edit: 'Edit',
  manage: 'Manage',
}
/** "12 projects and 3 ideas" – what the group is shared with, for the delete dialog. */
const sharedText = computed(() => {
  const parts = SHARE_TYPES.filter((t) => sharedOf(t) > 0).map((t) => {
    const n = sharedOf(t)
    return `${n} ${(n === 1 ? itemTypes[t].label : itemTypes[t].plural).toLowerCase()}`
  })
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? '')
})

const form = ref<{
  name: string
  description: string
  entraAppRole: string
  preselect: boolean
  clearance: ConfidentialityLevel
  rights: Rights
}>({
  name: '',
  description: '',
  entraAppRole: '',
  preselect: false,
  clearance: 1,
  rights: {},
})
const errors = ref<Record<string, string | undefined>>({})
watch(
  () => group.data.value,
  (g) => {
    if (g)
      form.value = {
        name: g.name,
        description: g.description ?? '',
        entraAppRole: g.entraAppRole ?? '',
        preselect: g.preselectForNewItems,
        clearance: levelOf({ level: g.clearance }),
        rights: { ...g.rights },
      }
  },
  { immediate: true },
)
// --- Default Share (doc 26 §2): a level per type, saved with the page --------------------------------------------
const defaults = useQuery({
  queryKey: computed(() => ['defaultShares', props.id]),
  queryFn: () => objectAccess.defaults(props.id),
})
const defaultLevels = ref<Partial<Record<Area, ShareLevel>>>({})
watch(
  () => defaults.data.value,
  (rows) => (defaultLevels.value = Object.fromEntries((rows ?? []).map((r) => [r.area, r.access]))),
  { immediate: true },
)
const changedDefaults = computed(() =>
  (defaults.data.value ?? []).filter((r) => (defaultLevels.value[r.area] ?? r.access) !== r.access),
)

const sorted = (r: Rights) => JSON.stringify(Object.entries(r).sort())
const groupDirty = computed(() => {
  const g = group.data.value
  return (
    !!g &&
    (g.name !== form.value.name ||
      (g.description ?? '') !== form.value.description ||
      (g.entraAppRole ?? '') !== form.value.entraAppRole.trim().toUpperCase() ||
      g.preselectForNewItems !== form.value.preselect ||
      levelOf({ level: g.clearance }) !== form.value.clearance ||
      sorted(g.rights) !== sorted(form.value.rights))
  )
})
const dirty = computed(() => groupDirty.value || changedDefaults.value.length > 0)
const managed = computed(() => !!group.data.value?.entraAppRole)

async function save() {
  errors.value = {}
  try {
    if (groupDirty.value)
      await adminApi.groups.update(props.id, {
        name: form.value.name.trim(),
        description: form.value.description.trim() || null,
        entraAppRole: form.value.entraAppRole.trim() || null,
        preselectForNewItems: form.value.preselect,
        clearance: form.value.clearance,
        rights: form.value.rights,
      })
    // All changed types in one request: one reset of the members' devices, not one per type (docs/28 M12).
    if (changedDefaults.value.length)
      await objectAccess.setDefaults(
        props.id,
        Object.fromEntries(changedDefaults.value.map((row) => [row.area, defaultLevels.value[row.area]!])),
      )
    notify.success(`${form.value.name} saved`, 'Its members have the new rights from their next request.')
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: adminKeys.groups }),
      queryClient.invalidateQueries({ queryKey: ['defaultShares', props.id] }),
      queryClient.invalidateQueries({ queryKey: ['rightsMatrix'] }),
    ])
  } catch (e) {
    if (e instanceof ApiError && (Object.keys(e.errors).length || e.code === 'duplicate_key')) {
      errors.value = {
        name:
          e.field('name') ?? (e.code === 'duplicate_key' && !e.message.includes('app role') ? e.message : undefined),
        entraAppRole:
          e.field('entraAppRole') ??
          (e.code === 'duplicate_key' && e.message.includes('app role') ? e.message : undefined),
        rights: e.field('rights'),
        clearance: e.field('clearance'),
      }
    } else {
      notify.error(e, 'Not saved')
    }
  }
}

const membersChanged = { invalidate: [adminKeys.groups, adminKeys.users] }
const removeMember = (m: UserItem) =>
  run(() => adminApi.groups.removeMember(props.id, m.id), {
    success: `${m.username} removed`,
    failure: 'Member not removed',
    ...membersChanged,
  })

// --- Add members: a search on the server, several picked as chips -----------------------------------------------
interface Candidate {
  id: string
  label: string
  /** The option's accessible name: what it shows (axe: label in name). */
  text: string
  member: string | null
}
/** PrimeVue scrolls the suggestions in a container of its own: reachable by keyboard (WCAG 2.1.1). */
const passThrough = { listContainer: { tabindex: 0 } }
const picked = ref<Candidate[]>([])
const found = ref<Candidate[]>([])
const query = ref('')
function pickUser(event: { value: unknown }) {
  const choice = event.value as Candidate
  query.value = ''
  if (choice && !choice.member && !picked.value.some((p) => p.id === choice.id))
    picked.value = [...picked.value, choice]
}
async function searchUsers(event: { query: string }) {
  try {
    const page = await adminApi.users.list({ search: event.query.trim() || undefined, pageSize: 20, sort: 'username' })
    found.value = page.items
      .filter((u) => !picked.value.some((p) => p.id === u.id))
      .map((u) => {
        const label = `${u.username} (${u.displayName})`
        const member = u.groups.some((g) => g.id === props.id) ? 'Member already' : null
        return { id: u.id, label, text: member ? `${label}, ${member}` : label, member }
      })
  } catch {
    found.value = []
  }
}
async function addPicked() {
  const ids = picked.value.map((p) => p.id)
  if (!ids.length) return
  const ok = await run(() => adminApi.groups.addMembers(props.id, ids), {
    success: ids.length === 1 ? `${picked.value[0]!.label} added` : `${ids.length} members added`,
    failure: 'Members not added',
    ...membersChanged,
  })
  if (ok) picked.value = []
}

// --- Paste a list: usernames or e-mail addresses, one per line ----------------------------------------------------
const pasting = ref(false)
const pasted = ref('')
const resolved = ref<GroupMembersResolved | null>(null)
const resolving = ref(false)
const toAdd = computed(() => (resolved.value?.users ?? []).filter((u) => !u.isMember))
function openPaste() {
  pasted.value = ''
  resolved.value = null
  pasting.value = true
}
async function resolve() {
  resolving.value = true
  try {
    resolved.value = await adminApi.groups.resolveMembers(props.id, pasted.value)
  } catch (e) {
    notify.error(e, 'The list was not read')
  } finally {
    resolving.value = false
  }
}
async function addResolved() {
  const ids = toAdd.value.map((u) => u.id)
  if (
    await run(() => adminApi.groups.addMembers(props.id, ids), {
      success: `${ids.length} member${ids.length === 1 ? '' : 's'} added`,
      failure: 'Members not added',
      ...membersChanged,
    })
  )
    pasting.value = false
}

async function remove() {
  const g = group.data.value!
  const count =
    g.members === 0
      ? 'It has no members.'
      : `Its ${g.members} member${g.members === 1 ? '' : 's'} lose what it gave them.`
  const shared = sharedText.value ? ` It is shared with ${sharedText.value}; those shares end.` : ''
  if (
    !(await ask(
      `Delete ${g.name}?`,
      `${count}${shared} Their accounts stay; items shared with it are no longer shared with them.`,
      'Delete group',
    ))
  )
    return
  if (
    await done(() => adminApi.groups.remove(props.id), {
      success: `${g.name} deleted`,
      invalidate: [adminKeys.groups, adminKeys.users],
    })
  ) {
    await router.push({ name: 'groups' })
  }
}

const more = computed<MenuItem[]>(() => [{ label: 'Delete group…', icon: 'pi pi-trash', command: remove }])
</script>

<template>
  <div class="page">
    <ErrorState v-if="group.isError.value" :error="group.error.value" what="the group" @retry="group.refetch()" />
    <div v-else-if="!group.data.value" class="center"><ProgressSpinner style="width: 32px; height: 32px" /></div>
    <template v-else>
      <PageHeader
        :title="group.data.value.name"
        :crumbs="[{ label: 'Administration' }, { label: 'Groups & Rights', to: { name: 'groups' } }]"
      >
        <template #actions>
          <MoreMenu :items="more" label="More group actions" />
          <Button label="Save" icon="pi pi-check" size="small" :disabled="!dirty" @click="save" />
        </template>
      </PageHeader>
      <div class="columns">
        <div class="main">
          <section class="panel" aria-labelledby="rights-title">
            <div id="rights-title" class="panel-header">Rights</div>
            <div class="panel-body">
              <small v-if="errors.rights" class="field-error">{{ errors.rights }}</small>
              <RightsTable v-model="form.rights" :catalog="session.catalogue" />
            </div>
          </section>
          <section class="panel" aria-labelledby="default-share-title">
            <div id="default-share-title" class="panel-header">Default Share</div>
            <div class="panel-body defaults-body">
              <p class="muted intro">
                What the members get on every object of a type, existing and new, whoever created it. A manager can add
                a stronger share on one object; only this setting lowers it.
              </p>
              <ErrorState
                v-if="defaults.isError.value"
                :error="defaults.error.value"
                what="the default sharing"
                @retry="defaults.refetch()"
              />
              <DefaultShares v-else-if="defaults.data.value" v-model="defaultLevels" :settings="defaults.data.value" />
            </div>
          </section>
        </div>
        <div class="side">
          <section class="panel" aria-labelledby="group-title">
            <div id="group-title" class="panel-header">Group</div>
            <form class="panel-body form" novalidate @submit.prevent="save">
              <div class="field">
                <label for="g-name">Name</label>
                <InputText id="g-name" v-model="form.name" :invalid="!!errors.name" />
                <small v-if="errors.name" class="field-error">{{ errors.name }}</small>
              </div>
              <div class="field">
                <label for="g-description">Description</label>
                <InputText id="g-description" v-model="form.description" />
              </div>
              <div class="field">
                <label for="g-role">Entra app role</label>
                <InputText
                  id="g-role"
                  v-model="form.entraAppRole"
                  class="mono"
                  placeholder="none"
                  :invalid="!!errors.entraAppRole"
                />
                <small v-if="errors.entraAppRole" class="field-error">{{ errors.entraAppRole }}</small>
                <small v-else class="field-hint"
                  >With an app role's value (e.g. PGPM.MEMBERS), the members are whoever holds the role at their
                  Microsoft sign-in.</small
                >
              </div>
              <div class="field">
                <span class="switch-row">
                  <ToggleSwitch v-model="form.preselect" input-id="g-preselect" />
                  <label for="g-preselect">Suggest this group when members create items</label>
                </span>
                <small class="field-hint"
                  >A member's new items are shared with this group at Edit, unless the member set a default sharing of
                  their own (Account) or a template says otherwise.</small
                >
              </div>
              <div class="field">
                <label for="g-clearance">Clearance</label>
                <Select
                  v-model="form.clearance"
                  input-id="g-clearance"
                  :options="confidentialityLevels"
                  option-label="label"
                  option-value="value"
                  :invalid="!!errors.clearance"
                  data-testid="group-clearance"
                />
                <small v-if="errors.clearance" class="field-error">{{ errors.clearance }}</small>
                <small v-else class="field-hint"
                  >Its members see sections up to this level (a member's highest group counts). Their devices start over
                  when it changes what they see.</small
                >
              </div>
            </form>
          </section>
          <section class="panel" aria-labelledby="members-title">
            <div id="members-title" class="panel-header">Members ({{ group.data.value.members }})</div>
            <div class="panel-body members-body">
              <Message v-if="managed" severity="info" :closable="false"
                >Set by the Entra app role {{ group.data.value.entraAppRole }} at each Microsoft sign-in.</Message
              >
              <div v-if="!managed" class="add" data-testid="add-members">
                <ul v-if="picked.length" class="chips" aria-label="Users to add">
                  <li v-for="p in picked" :key="p.id" class="chip">
                    <span class="ellipsis">{{ p.label }}</span>
                    <Button
                      icon="pi pi-times"
                      text
                      rounded
                      size="small"
                      severity="secondary"
                      class="remove"
                      :aria-label="`Don't add ${p.label}`"
                      @click="picked = picked.filter((x) => x.id !== p.id)"
                    />
                  </li>
                </ul>
                <AutoComplete
                  :model-value="query"
                  :suggestions="found"
                  option-label="text"
                  option-disabled="member"
                  data-key="id"
                  :pt="passThrough"
                  input-id="g-add-members"
                  aria-label="Add members (search)"
                  placeholder="Add members…"
                  :delay="250"
                  size="small"
                  fluid
                  @complete="searchUsers"
                  @update:model-value="(v: unknown) => (query = typeof v === 'string' ? v : '')"
                  @option-select="pickUser"
                >
                  <template #option="{ option }">
                    <span class="candidate"
                      ><span class="ellipsis">{{ option.label }}</span
                      >{{ ' ' }}<small v-if="option.member" class="muted">{{ option.member }}</small></span
                    >
                  </template>
                </AutoComplete>
                <div class="add-actions">
                  <Button
                    :label="picked.length > 1 ? `Add ${picked.length}` : 'Add'"
                    size="small"
                    :disabled="!picked.length"
                    @click="addPicked"
                  />
                  <Button
                    label="Paste a list…"
                    icon="pi pi-clipboard"
                    size="small"
                    severity="secondary"
                    text
                    @click="openPaste"
                  />
                </div>
              </div>
              <IconField v-if="group.data.value.members > 5 || members.search.value" class="search">
                <InputIcon class="pi pi-search" />
                <InputText
                  v-model="members.search.value"
                  size="small"
                  placeholder="Search the members"
                  aria-label="Search the members"
                  fluid
                />
              </IconField>
              <ul class="members">
                <li v-for="m in members.items.value" :key="m.id" :class="{ 'row-muted': !m.isActive }">
                  <span class="ellipsis"
                    ><span class="mono">{{ m.username }}</span> <span class="muted">{{ m.displayName }}</span></span
                  >
                  <Button
                    v-if="!managed"
                    icon="pi pi-times"
                    text
                    rounded
                    size="small"
                    severity="secondary"
                    :aria-label="`Remove ${m.username}`"
                    @click="removeMember(m)"
                  />
                </li>
                <li v-if="members.query.data.value && !members.items.value.length" class="muted">
                  {{ members.search.value ? 'No member found.' : 'No members yet.' }}
                </li>
              </ul>
              <div v-if="pages > 1" class="pager">
                <Button
                  icon="pi pi-angle-left"
                  text
                  size="small"
                  :disabled="members.page.value <= 1"
                  aria-label="Previous members"
                  @click="members.goTo(members.page.value - 1)"
                />
                <span class="muted">{{ members.page.value }} / {{ pages }} · {{ members.total.value }}</span>
                <Button
                  icon="pi pi-angle-right"
                  text
                  size="small"
                  :disabled="members.page.value >= pages"
                  aria-label="Next members"
                  @click="members.goTo(members.page.value + 1)"
                />
              </div>
            </div>
          </section>
          <section class="panel" aria-labelledby="shares-title" data-testid="group-shares">
            <div id="shares-title" class="panel-header">Shared with</div>
            <div class="panel-body members-body">
              <Select
                v-model="shareType"
                :options="shareTypes"
                option-label="label"
                option-value="value"
                size="small"
                aria-label="Shared items of type"
                data-testid="share-type"
              />
              <Message v-if="!online" severity="secondary" size="small" :closable="false" data-testid="shares-offline">
                Available online only: what the group is shared with is listed with a connection.
              </Message>
              <ErrorState
                v-else-if="shares.query.isError.value"
                :error="shares.query.error.value"
                what="the shared items"
                @retry="shares.query.refetch()"
              />
              <IconField v-if="!sharesOffline && (sharedOf(shareType) > 5 || shares.search.value)" class="search">
                <InputIcon class="pi pi-search" />
                <InputText
                  v-model="shares.search.value"
                  size="small"
                  :placeholder="`Search the ${itemTypes[shareType].plural.toLowerCase()} (key or title)`"
                  :aria-label="`Search the shared ${itemTypes[shareType].plural.toLowerCase()}`"
                  fluid
                />
              </IconField>
              <ul v-if="!sharesOffline" class="members shares">
                <li v-for="item in shares.items.value" :key="item.itemId" :data-testid="`share-${item.itemId}`">
                  <RouterLink :to="itemRoute({ type: item.type, id: item.itemId })" class="ellipsis share-link"
                    ><span class="mono">{{ item.key }}</span> {{ item.title }}</RouterLink
                  >
                  <span v-if="item.status" class="muted share-status ellipsis">{{ item.status }}</span>
                  <Tag :value="ACCESS[item.access]" severity="secondary" />
                </li>
                <li v-if="shares.query.data.value && !shares.items.value.length" class="muted">
                  {{
                    shares.search.value
                      ? `No ${itemTypes[shareType].label} found.`
                      : `Not shared with any ${itemTypes[shareType].label}.`
                  }}
                </li>
              </ul>
              <div v-if="sharePages > 1" class="pager">
                <Button
                  icon="pi pi-angle-left"
                  text
                  size="small"
                  :disabled="shares.page.value <= 1"
                  aria-label="Previous shared items"
                  @click="shares.goTo(shares.page.value - 1)"
                />
                <span class="muted">{{ shares.page.value }} / {{ sharePages }} · {{ shares.total.value }}</span>
                <Button
                  icon="pi pi-angle-right"
                  text
                  size="small"
                  :disabled="shares.page.value >= sharePages"
                  aria-label="Next shared items"
                  @click="shares.goTo(shares.page.value + 1)"
                />
              </div>
            </div>
          </section>
        </div>
      </div>
    </template>

    <Dialog
      v-model:visible="pasting"
      :header="`Add members to ${group.data.value?.name ?? 'the group'}`"
      modal
      :style="{ width: 'min(32rem, 100vw)' }"
      data-testid="paste-members"
    >
      <form id="paste-members" class="form" novalidate @submit.prevent="resolved ? addResolved() : resolve()">
        <div class="field">
          <label for="pm-list">Usernames or e-mail addresses, one per line</label>
          <Textarea
            id="pm-list"
            v-model="pasted"
            rows="6"
            autofocus
            class="mono"
            @update:model-value="resolved = null"
          />
          <small class="field-hint">A list copied from Outlook (Name &lt;address&gt;; …) works too.</small>
        </div>
        <template v-if="resolved">
          <p class="text" data-testid="paste-found">
            {{ resolved.users.length }} found<template v-if="resolved.users.length > toAdd.length">
              ({{ resolved.users.length - toAdd.length }} member{{
                resolved.users.length - toAdd.length === 1 ? '' : 's'
              }}
              already)</template
            >: {{ resolved.users.map((u) => u.username).join(', ') || 'nobody' }}.
          </p>
          <Message v-if="resolved.notFound.length" severity="warn" size="small" :closable="false">
            Not found: {{ resolved.notFound.join(', ') }}
          </Message>
        </template>
      </form>
      <template #footer>
        <Button label="Cancel" severity="secondary" text @click="pasting = false" />
        <Button
          v-if="!resolved"
          type="submit"
          form="paste-members"
          label="Find"
          :loading="resolving"
          :disabled="!pasted.trim()"
        />
        <Button
          v-else
          type="submit"
          form="paste-members"
          :label="`Add ${toAdd.length} member${toAdd.length === 1 ? '' : 's'}`"
          :disabled="!toAdd.length"
        />
      </template>
    </Dialog>
  </div>
</template>

<style scoped>
.share-link {
  flex: 1;
  min-width: 0;
  color: var(--pgpm-text);
}

.share-status {
  max-width: 9rem;
  font-size: 0.857rem;
}

.columns {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(16rem, 1fr);
  gap: var(--pgpm-space-4);
  align-items: start;
}

.main,
.side {
  display: grid;
  gap: var(--pgpm-space-4);
}

.defaults-body .intro {
  margin: 0 0 var(--pgpm-space-2);
}

.switch-row {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.members-body {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
}

.members {
  list-style: none;
  margin: 0;
  padding: 0;
}

.members li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--pgpm-space-2);
  min-height: 2rem;
}

.add {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.chips {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-1);
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-1);
  max-width: 100%;
  min-height: 1.75rem;
  padding: 0 var(--pgpm-space-1) 0 var(--pgpm-space-2);
  border: 1px solid var(--pgpm-border);
  border-radius: 999px;
  font-size: 0.857rem;
}

.chip .remove {
  width: 1.5rem;
  height: 1.5rem;
}

.add-actions {
  display: flex;
  gap: var(--pgpm-space-2);
}

.candidate {
  display: flex;
  justify-content: space-between;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--pgpm-space-2);
}

.text {
  margin: 0;
}

.center {
  display: flex;
  justify-content: center;
  padding: var(--pgpm-space-6);
}

@media (max-width: 899px) {
  .columns {
    grid-template-columns: 1fr;
  }
}
</style>
