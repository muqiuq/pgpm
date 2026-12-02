<script setup lang="ts">
import { rightLevelLabel } from '@/api/rights'
import TabNav from '@/components/TabNav.vue'
import RightsMatrix from './RightsMatrix.vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Tag from 'primevue/tag'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { adminApi, adminKeys, type GroupItem } from '@/api/admin'
import { ApiError } from '@/api/client'
import FilterBar from '@/components/FilterBar.vue'
import ListTable from '@/components/ListTable.vue'
import PageHeader from '@/components/PageHeader.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import GroupPicker from '@/components/share/GroupPicker.vue'
import { useActions } from '@/composables/useActions'
import { useServerTable } from '@/composables/useServerTable'
import { levelTag } from '@/domain/confidentiality'
import { useGroups } from '@/local/lookups'
import type { GroupRow } from '@/local/rows'
import { useSession } from '@/stores/session'

/**
 * *Administration → Groups & Rights* (PNMTD, docs/12 §3.4): the groups, searched, sorted and paged on the server (name,
 * description, Entra app role; by name, members, created, clearance), each with its members, a summary of its rights, the
 * Entra app role that manages its members, whether new items of its members are shared with it (*preselect*) and its
 * clearance (docs/14 §2.2). A new group
 * starts empty or with the rights of another, found by search. Admins only; admins have every right, whatever their
 * groups. What a user *sees* is decided by sharing, not here (docs/03 §6.2).
 */
const router = useRouter()
const route = useRoute()
const matrixTab = computed(() => route.query.tab === 'matrix')
const tabs = [
  { key: 'groups', label: 'Groups', icon: 'pi pi-users', to: { name: 'groups' } },
  { key: 'matrix', label: 'Rights matrices', icon: 'pi pi-table', to: { name: 'groups', query: { tab: 'matrix' } } },
]
const session = useSession()
const { notify } = useActions()
const table = useServerTable<GroupItem>({
  key: adminKeys.groups,
  fetch: (q) => adminApi.groups.list(q),
  defaultSort: 'name',
  syncUrl: true,
})
const synced = useGroups()
const labels = computed(() => new Map(session.catalogue.map((a) => [a.area, a.label])))

function summary(g: GroupItem) {
  const rights = g.rights as Record<string, string>
  const parts = session.catalogue
    .filter((a) => rights[a.area])
    .map((a) => `${labels.value.get(a.area)} ${rightLevelLabel(rights[a.area]!)}`)
  return parts.length === 0
    ? 'No rights'
    : parts.length <= 3
      ? parts.join(' · ')
      : `${parts.slice(0, 3).join(' · ')} · +${parts.length - 3}`
}

const creating = ref(false)
const draft = ref<{ name: string; description: string; copyOf: GroupRow | null }>({
  name: '',
  description: '',
  copyOf: null,
})
const error = ref<string | undefined>()
async function create() {
  error.value = draft.value.name.trim() ? undefined : 'A name is needed.'
  if (error.value) return
  try {
    const source = draft.value.copyOf ? await adminApi.groups.get(draft.value.copyOf.id) : null
    const group = await adminApi.groups.create({
      name: draft.value.name.trim(),
      description: draft.value.description.trim() || null,
      rights: source ? { ...source.rights } : {},
    })
    creating.value = false
    draft.value = { name: '', description: '', copyOf: null }
    await router.push({ name: 'group', params: { id: group.id } })
  } catch (e) {
    if (e instanceof ApiError && (Object.keys(e.errors).length || e.code === 'duplicate_key')) {
      error.value = e.field('name') ?? e.message
    } else {
      notify.error(e, 'Not created')
    }
  }
}
</script>

<template>
  <div class="page">
    <PageHeader title="Groups & Rights" :crumbs="[{ label: 'Administration' }]">
      <template v-if="!matrixTab" #actions>
        <Button label="New group" icon="pi pi-plus" size="small" @click="creating = true" />
      </template>
    </PageHeader>
    <TabNav :items="tabs" :active="matrixTab ? 'matrix' : 'groups'" label="Groups and rights" />
    <RightsMatrix v-if="matrixTab" />
    <template v-else>
      <p class="muted intro">
        A group gives its members a level in each area – what they may <em>do</em>; a member of several has the highest
        of them. What they may <em>see</em> is decided by sharing – with a group, its Default Share, or one person – and
        by assignments. Admins have every right.
      </p>
      <FilterBar v-model:search="table.search.value" placeholder="Search name, description or app role" />
      <ListTable
        :table="table"
        what="groups"
        selectable
        empty-text="No groups found."
        @select="(g) => router.push({ name: 'group', params: { id: g.id } })"
      >
        <Column field="name" header="Group" sortable>
          <template #body="{ data }">
            <RouterLink :to="{ name: 'group', params: { id: data.id } }" class="strong">{{ data.name }}</RouterLink>
            <div v-if="data.description" class="muted small ellipsis">{{ data.description }}</div>
          </template>
        </Column>
        <Column field="members" header="Members" sortable style="width: 8rem">
          <template #body="{ data }">{{ data.members }}</template>
        </Column>
        <Column header="Rights">
          <template #body="{ data }"
            ><span class="muted">{{ summary(data) }}</span></template
          >
        </Column>
        <Column header="Microsoft app role" style="width: 14rem">
          <template #body="{ data }">
            <Tag v-if="data.entraAppRole" :value="data.entraAppRole" severity="secondary" class="mono" />
            <span v-else class="muted">–</span>
          </template>
        </Column>
        <Column header="Preselect" style="width: 8rem">
          <template #body="{ data }">
            <Tag v-if="data.preselectForNewItems" value="New items" severity="info" />
            <span v-else class="muted">–</span>
          </template>
        </Column>
        <Column field="clearance" header="Clearance" sortable style="width: 11rem">
          <template #body="{ data }">
            <Tag
              v-if="levelTag(data.clearance)"
              :value="levelTag(data.clearance)!.label"
              :severity="levelTag(data.clearance)!.severity"
              icon="pi pi-shield"
            />
            <span v-else class="muted">Normal</span>
          </template>
        </Column>
        <Column field="created" header="Created" sortable style="width: 9rem">
          <template #body="{ data }"><RelativeTime :value="data.createdAt" /></template>
        </Column>
        <template #mobile="{ item }">
          <div class="mobile-line">
            <span class="strong ellipsis">{{ item.name }}</span>
            <Tag v-if="item.preselectForNewItems" value="New items" severity="info" />
            <Tag
              v-if="levelTag(item.clearance)"
              :value="levelTag(item.clearance)!.label"
              :severity="levelTag(item.clearance)!.severity"
            />
            <span class="muted right">{{ item.members }} members</span>
          </div>
        </template>
      </ListTable>
    </template>

    <Dialog v-model:visible="creating" header="New group" modal :style="{ width: 'min(28rem, 100vw)' }">
      <form id="new-group" class="form" novalidate @submit.prevent="create">
        <div class="field">
          <label for="ng-name">Name</label>
          <InputText id="ng-name" v-model="draft.name" autofocus :invalid="!!error" />
          <small v-if="error" class="field-error">{{ error }}</small>
        </div>
        <div class="field">
          <label for="ng-description">Description</label>
          <InputText id="ng-description" v-model="draft.description" />
        </div>
        <div class="field">
          <label id="ng-copy-label" for="ng-copy">Rights</label>
          <div v-if="draft.copyOf" class="copy">
            <span>As {{ draft.copyOf.name }}</span>
            <Button
              icon="pi pi-times"
              text
              rounded
              size="small"
              severity="secondary"
              :aria-label="`Not as ${draft.copyOf.name}`"
              @click="draft.copyOf = null"
            />
          </div>
          <GroupPicker
            v-else
            :groups="synced"
            input-id="ng-copy"
            aria-labelledby="ng-copy-label"
            placeholder="None: set them on the next page"
            @pick="(g) => (draft.copyOf = g)"
          />
          <small class="field-hint">Copy another group's rights, or start with none.</small>
        </div>
      </form>
      <template #footer>
        <Button label="Cancel" severity="secondary" text @click="creating = false" />
        <Button type="submit" form="new-group" label="Create group" />
      </template>
    </Dialog>
  </div>
</template>

<style scoped>
.intro {
  margin: 0 0 var(--pgpm-space-3);
  max-width: 60rem;
}

.strong {
  font-weight: 600;
}

.small {
  font-size: 0.857rem;
}

.mobile-line {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.right {
  margin-left: auto;
  white-space: nowrap;
}

.copy {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}
</style>
