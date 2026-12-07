<script setup lang="ts">
import { sharedGroupLabel } from '@/local/sharing'
import Button from 'primevue/button'
import Message from 'primevue/message'
import ProgressSpinner from 'primevue/progressspinner'
import Tag from 'primevue/tag'
import type { MenuItem } from 'primevue/menuitem'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useRouter } from 'vue-router'
import EmptyState from '@/components/EmptyState.vue'
import ConvertDialog from '@/components/items/ConvertDialog.vue'
import DuplicateItemDialog from '@/components/items/DuplicateItemDialog.vue'
import HealthBadge from '@/components/items/HealthBadge.vue'
import StatusBadge from '@/components/items/StatusBadge.vue'
import MoreMenu from '@/components/MoreMenu.vue'
import PageHeader from '@/components/PageHeader.vue'
import ShareDialog from '@/components/share/ShareDialog.vue'
import TabNav from '@/components/TabNav.vue'
import { useActions } from '@/composables/useActions'
import { useNow } from '@/composables/useNow'
import { itemRoute, itemTabs, itemTypes, type ItemTab } from '@/domain/itemTypes'
import { timeboxReason } from '@/domain/fields/renderValue'
import { duplicable, overdueReason, today } from '@/local/items'
import { useGroups, useStatuses } from '@/local/lookups'
import { useEditors } from '@/local/presence'
import { repo } from '@/local/repo'
import { mayReview, reportsOf, reviewStateOf } from '@/local/reports'
import { localDb } from '@/local/db'
import { useLive } from '@/local/useLive'
import { itemKey, type AppRow, type InitiativeFormRow, type ItemRow, type ItemType, type Stored } from '@/local/rows'
import { useSession } from '@/stores/session'
import { useSyncStore } from '@/stores/sync'
import { submittedBanner } from '@/views/initiatives/submit'
import ItemMapsTab from '@/views/maps/ItemMapsTab.vue'
import { commentCount } from '@/local/comments'
import { ancestorsOf } from '@/local/tasks'
import { healthOnFor, setHealthOff, showsHealth } from '@/local/health'
import { useAppSettings } from '@/local/settings'
import ItemComments from './ItemComments.vue'
import ItemMeetings from './ItemMeetings.vue'
import ItemTasks from './ItemTasks.vue'
import ItemHistory from './ItemHistory.vue'
import ItemLinks from './ItemLinks.vue'
import ItemOverview from './ItemOverview.vue'
import ItemReports from './ItemReports.vue'
import ItemMilestones from './milestones/ItemMilestones.vue'
import { useItem } from './useItem'
import { useItemFields } from './useItemFields'

/**
 * An item's page (docs/01 §4.4): the header line with type icon, key, title, status (with *overdue*), *Share* (with
 * manage, doc 20 §5.2) and the ⋯ menu (delete); the tabs Overview · Reports (ideas, leads, projects: ItemReports, with their number; doc 16) ·
 * Milestones (projects: ItemMilestones) · Links · Maps · History (with *History: View*), each with its own route
 * (`/<list>/:id/<tab>`; a report's `…/reports/<id>`). The ⋯ menu has *Duplicate…* (doc 23 §6: notes, ideas, leads and
 * projects, with *edit* and the type's *Create*) and *Delete*. Ideas and leads offer *Convert to project*, initiatives
 * *Convert…* into an idea, a project or a note (doc 20 §6.7: with *Initiatives: Triage*, into a type the user may
 * create); once converted, the header says *Converted to I-43*. An initiative's header names the form it was submitted
 * with (doc 20 §6.2); just submitted, it says who will look at it (§6.3) until that is dismissed or the page left.
 * Everything is written to the local data and synced; with *read*
 * access the page is read-only, with *report* too (doc 15 §2.1: the header says the user may read it and report on it).
 */
const props = defineProps<{ type: ItemType; id: string; tab?: string; reportId?: string }>()
const router = useRouter()
const session = useSession()
const sync = useSyncStore()
const now = useNow()
const { ask, notify } = useActions()
const { item, loaded, shares, conflicts, converted, origins, canEdit, canManage } = useItem(
  () => props.type,
  () => props.id,
)
const groups = useGroups()
const statuses = useStatuses()
const editors = useEditors(() => props.id, {
  me: () => (session.user ? { id: session.user.id, name: session.user.displayName } : null),
})
const info = computed(() => itemTypes[props.type])
// The traffic light's types (doc 32 §5.1).
const appSettings = useAppSettings()

const sharing = ref(false)
const converting = ref(false)
const duplicating = ref(false)
const tabLabels: Record<ItemTab, string> = {
  overview: 'Overview',
  tasks: 'Tasks',
  meetings: 'Meetings',
  comments: 'Comments',
  reports: 'Reports',
  milestones: 'Milestones',
  links: 'Links',
  maps: 'Maps',
  history: 'History',
}
// The History only with its right (docs/11 §2.5): without it, /…/history shows the overview. The tabs by the user's
// access to the item (doc 15 §2.3).
const tabOptions = computed(() => ({
  history: session.allows(['History', 'View']),
  access: item.value?.access,
  item: item.value ?? null,
}))
const activeTab = computed<ItemTab>(() => {
  const tabs = itemTabs(props.type, tabOptions.value)
  return tabs.includes(props.tab as ItemTab) ? (props.tab as ItemTab) : 'overview'
})
// The Reports tab shows how many there are (doc 16 §2.1).
const reportCount = useLive(
  async () => {
    if (!itemTypes[props.type].hasReports) return { all: 0, toReview: 0 }
    const reports = await reportsOf(localDb(), props.id)
    return { all: reports.length, toReview: reports.filter((r) => reviewStateOf(r) === 'pending').length }
  },
  { all: 0, toReview: 0 },
  () => props.id,
)
// The Comments tab counts what the device holds: the comments the user is cleared for (doc 32 §4.2 #2), by the index.
const commentTotal = useLive(
  () => commentCount(localDb(), props.id),
  0,
  () => props.id,
)
// An initiative's form (doc 20 §6.2): its name as a tag on the header.
const formRow = useLive(
  async () => {
    const id = item.value?.initiativeFormId
    const row = id ? ((await localDb().synced('initiative_forms').get(id)) as InitiativeFormRow | undefined) : undefined
    return row && !row.deleted ? row : null
  },
  null as InitiativeFormRow | null,
  () => item.value?.initiativeFormId ?? '',
)
const form = computed(() => formRow.value.value)
// *Submitted. Innovation team will look at it.* (doc 20 §6.3): once, after the submission page.
const submitted = computed(() => (submittedBanner.value?.itemId === props.id ? submittedBanner.value.text : null))
const dismissSubmitted = () => (submittedBanner.value = null)
onBeforeUnmount(() => {
  if (submitted.value) dismissSubmitted()
})
const tabs = computed(() =>
  itemTabs(props.type, tabOptions.value).map((key) => ({
    key,
    label:
      key === 'reports' && reportCount.value.value.all
        ? `${tabLabels[key]} (${reportCount.value.value.all})`
        : key === 'comments' && commentTotal.value.value
          ? `${tabLabels[key]} (${commentTotal.value.value})`
          : tabLabels[key],
    // doc 21 §4.3: the reports to review, for those who review them.
    badge: key === 'reports' && mayReview(item.value) ? reportCount.value.value.toReview || null : null,
    to: itemRoute({ type: props.type, id: props.id }, key === 'overview' ? undefined : key),
  })),
)

const key = computed(() => (item.value ? itemKey(item.value) : ''))
const status = computed(() => (item.value?.statusId ? statuses.byId.value.get(item.value.statusId) : undefined))
// Status aging, a lead's next action – and a passed timebox date field of an item with sections (docs/01 §6.1).
const fields = useItemFields(() => props.id)
const overdue = computed(() => {
  if (!item.value) return null
  const aging = overdueReason(item.value, status.value, now.value)
  if (aging || !info.value.hasSections) return aging
  const timeboxes = fields.catalogue.value.fields.filter((f) => f.config?.timebox === true)
  return timeboxReason(timeboxes, fields.byKey.value, today(now.value), status.value?.category === 'closed')
})
const shareText = computed(() => sharedGroupLabel(groups.value, shares.value, info.value.create[0]))
// doc 32 §6.3: an item below others has their path – *P-0042 Invoice capture › T-12 Contract draft* – before its own.
const ancestors = useLive(
  async () => (item.value?.parentItemId ? ancestorsOf(localDb(), item.value) : []),
  [] as Stored<ItemRow>[],
  () => item.value?.parentItemId ?? '',
)
const crumbs = computed(() => [
  { label: info.value.plural, to: { name: info.value.list } },
  ...ancestors.value.value.map((a) => ({ label: `${itemKey(a)} ${a.title}`, to: itemRoute(a) })),
])
// What the user may convert it into: the types it becomes that they may create – an initiative only with Initiatives:
// Manage, as its status (doc 20 §6.5).
const targets = computed(() =>
  info.value.statusRight && !session.allows(info.value.statusRight)
    ? []
    : info.value.convertsTo.filter((t) => session.allows(itemTypes[t].create)),
)
const canConvert = computed(() => targets.value.length > 0 && canEdit.value && !converted.value && !item.value?.deleted)
// One target: *Convert to project*; several: *Convert…*, the dialog asks.
const convertLabel = computed(() =>
  info.value.convertsTo.length === 1 ? `Convert to ${itemTypes[info.value.convertsTo[0]!].label}` : 'Convert…',
)

async function togglePin() {
  if (!item.value) return
  try {
    await repo.patch('items', props.id, { pinned: !item.value.pinned })
  } catch (e) {
    notify.error(e, 'Not changed')
  }
}

async function remove() {
  if (!item.value) return
  if (!(await ask(`Delete ${item.value.title}?`, 'It goes to the Trash, from where it can be restored.', 'Delete')))
    return
  try {
    await repo.remove('items', props.id)
    notify.saved(`${info.value.title} deleted`, 'It is in the Trash.')
    await router.push({ name: info.value.list })
  } catch (e) {
    notify.error(e, 'Not deleted')
  }
}

const canDuplicate = computed(
  () => duplicable.includes(props.type) && canEdit.value && session.allows(info.value.create) && !item.value?.deleted,
)
// docs/25-apps.md §6.5: the apps that open with this type of item – ⋯ → Apps, the item as pgpm.context.
const openWith = useLive(
  async () =>
    ((await localDb().synced('apps').toArray()) as unknown as AppRow[])
      .filter((a) => !a.deleted && a.contexts?.includes(props.type))
      .sort((a, b) => a.name.localeCompare(b.name)),
  [] as AppRow[],
  () => props.type,
)
const more = computed<MenuItem[]>(() => [
  ...(openWith.value.value.length && item.value
    ? [
        {
          label: 'Apps',
          icon: 'pi pi-objects-column',
          items: openWith.value.value.map((a) => ({
            label: a.name,
            icon: `pi pi-${a.icon ?? 'objects-column'}`,
            command: () => router.push({ name: 'app', params: { id: a.id }, query: { item: item.value!.id } }),
          })),
        },
      ]
    : []),
  ...(canDuplicate.value
    ? [{ label: 'Duplicate…', icon: 'pi pi-copy', command: () => (duplicating.value = true) }]
    : []),
  // doc 32 §5.1: a traffic light switched off comes back from here, as *Not set*.
  ...(item.value && canEdit.value && item.value.healthOff && healthOnFor(item.value.type, appSettings.settings.value)
    ? [
        {
          label: 'Switch traffic light on',
          icon: 'pi pi-circle',
          command: () => void setHealthOff(repo, item.value!, false),
        },
      ]
    : []),
  ...(canManage.value && !item.value?.deleted
    ? [{ label: `Delete ${info.value.label}…`, icon: 'pi pi-trash', command: remove }]
    : []),
])
</script>

<template>
  <div class="page">
    <div v-if="!loaded" class="center"><ProgressSpinner style="width: 32px; height: 32px" /></div>
    <template v-else-if="!item">
      <PageHeader :title="info.title" :crumbs="crumbs" />
      <EmptyState
        icon="pi pi-eye-slash"
        :title="`This ${info.label} is not on this device.`"
        text="It was deleted, is no longer shared with you, or has not arrived yet."
      >
        <Button
          :label="`All ${info.plural.toLowerCase()}`"
          size="small"
          severity="secondary"
          outlined
          @click="router.push({ name: info.list })"
        />
      </EmptyState>
    </template>
    <template v-else>
      <PageHeader :title="item.title" :crumbs="crumbs">
        <template #status>
          <i :class="info.icon" class="muted" aria-hidden="true" />
          <span class="mono muted">{{ key }}</span>
          <StatusBadge v-if="info.hasStatus" :status="status" :overdue="overdue" />
          <HealthBadge v-if="showsHealth(item, appSettings.settings.value)" :item="item" :can-edit="canEdit" />
          <Tag
            v-if="form"
            v-tooltip.bottom="'Submitted with this form'"
            :value="form.name"
            severity="info"
            data-testid="initiative-form"
          />
          <Tag v-if="item.pinned" icon="pi pi-thumbtack" value="Pinned" severity="secondary" />
          <RouterLink v-if="converted" :to="itemRoute(converted)" class="converted">
            <Tag icon="pi pi-arrow-right" :value="`Converted to ${itemKey(converted)}`" severity="success" />
          </RouterLink>
          <Tag v-if="item.access === 'read'" value="Read only" severity="secondary" />
          <Tag
            v-else-if="item.access === 'report'"
            v-tooltip.bottom="'You can read this item and report on it.'"
            value="Read and report"
            severity="secondary"
            data-testid="report-access"
          />
          <Button
            v-if="conflicts.length"
            v-tooltip.bottom="'Open the conflict'"
            icon="pi pi-exclamation-triangle"
            label="Conflict"
            severity="warn"
            size="small"
            outlined
            class="conflict-button"
            @click="sync.openDialog('conflicts')"
          />
          <Tag v-else-if="item._local?.pending" icon="pi pi-cloud-upload" value="Not synced yet" severity="secondary" />
          <span v-for="e in editors" :key="`${e.userName}-${e.target}`" class="muted editing">
            <i class="pi pi-pencil" aria-hidden="true" /> {{ e.userName }} is editing
          </span>
        </template>
        <template #actions>
          <Button
            v-if="type === 'note' && canEdit"
            v-tooltip.bottom="item.pinned ? 'Unpin' : 'Pin to the top of the list'"
            icon="pi pi-thumbtack"
            :severity="item.pinned ? 'primary' : 'secondary'"
            :outlined="!item.pinned"
            size="small"
            :aria-label="item.pinned ? 'Unpin' : 'Pin'"
            :aria-pressed="item.pinned"
            @click="togglePin"
          />
          <Button
            v-if="canConvert"
            :label="convertLabel"
            icon="pi pi-arrow-right"
            size="small"
            severity="secondary"
            outlined
            @click="converting = true"
          />
          <!-- Sharing needs manage (doc 20 decision #6): below, the Overview's *Shared with* says who has access. -->
          <Button
            v-if="canManage && !item.rootItemId"
            :label="`Share · ${shareText}`"
            icon="pi pi-users"
            size="small"
            severity="secondary"
            outlined
            :disabled="item.deleted"
            @click="sharing = true"
          />
          <MoreMenu v-if="more.length" :items="more" :label="`More ${info.label} actions`" />
        </template>
      </PageHeader>
      <Message v-if="submitted" severity="success" closable data-testid="submitted-banner" @close="dismissSubmitted">
        {{ submitted }}
      </Message>
      <Message v-if="item.deleted" severity="warn" :closable="false">
        This {{ info.label }} was deleted.
        <RouterLink v-if="canManage" :to="{ name: 'trash' }">Open the Trash</RouterLink>
      </Message>
      <TabNav :items="tabs" :active="activeTab" :label="info.title" />
      <ItemOverview
        v-if="activeTab === 'overview'"
        :item="item"
        :can-edit="canEdit"
        :shares="shares"
        :converted="converted"
        :origins="origins"
      />
      <ItemTasks v-else-if="activeTab === 'tasks'" :item="item" />
      <ItemMeetings v-else-if="activeTab === 'meetings'" :item="item" />
      <ItemComments v-else-if="activeTab === 'comments'" :item="item" />
      <ItemReports v-else-if="activeTab === 'reports'" :item="item" :report-id="reportId" />
      <ItemLinks v-else-if="activeTab === 'links'" :item="item" :can-edit="canEdit" />
      <ItemMilestones v-else-if="activeTab === 'milestones'" :item="item" :can-edit="canEdit" />
      <ItemMapsTab v-else-if="activeTab === 'maps'" :item="item" />
      <ItemHistory v-else-if="activeTab === 'history'" :item-id="id" :type="type" />
      <ShareDialog
        v-model:visible="sharing"
        :item-id="id"
        :area="info.create[0]"
        :title="item.title"
        :owner-user-id="item.ownerUserId"
        :access="item.access"
      />
      <ConvertDialog v-if="info.convertsTo.length" v-model:visible="converting" :source="item" :targets="targets" />
      <DuplicateItemDialog v-if="canDuplicate" v-model:visible="duplicating" :source="item" :original-shares="shares" />
    </template>
  </div>
</template>

<style scoped>
.center {
  display: flex;
  justify-content: center;
  padding: var(--pgpm-space-6);
}

.conflict-button {
  padding-block: 0;
}

@media print {
  .page {
    padding: 0;
  }
}

.editing {
  font-size: 0.857rem;
}

.converted {
  text-decoration: none;
}
</style>
