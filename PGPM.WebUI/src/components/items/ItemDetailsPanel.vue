<script setup lang="ts">
import Button from 'primevue/button'
import Popover from 'primevue/popover'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import { computed, ref } from 'vue'
import { ApiError } from '@/api/client'
import InlineField from '@/components/InlineField.vue'
import InheritedShares from '@/components/share/InheritedShares.vue'
import ColorPicker from '@/components/items/ColorPicker.vue'
import StatusBadge from '@/components/items/StatusBadge.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { useActions } from '@/composables/useActions'
import { useNotify } from '@/composables/useNotify'
import { hasTasks } from '@/domain/itemTypeFacts'
import { useNow } from '@/composables/useNow'
import { formatDayTime } from '@/format'
import { itemRoute, itemTypes } from '@/domain/itemTypes'
import { useTemplates } from '@/local/catalogue'
import { localDb } from '@/local/db'
import { assignmentsOf, daysInStatus, overdueReason, selectableStatuses } from '@/local/items'
import { useGroups, useRoles, useStatuses, useUserPersons } from '@/local/lookups'
import { repo } from '@/local/repo'
import { assignmentGrants } from '@/local/roles'
import { inheritedShares, unexplainedAccess } from '@/local/sharing'
import {
  accessRank,
  itemKey,
  type Access,
  type AssignmentRow,
  type ItemRow,
  type ItemShareRow,
  type ProjectTemplateRow,
  type Stored,
} from '@/local/rows'
import { allowedStatuses } from '@/local/templates'
import { childrenOf } from '@/local/tasks'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { formatDay, formatValue } from '@/views/items/itemList'

/**
 * The *Details* panel of an item's Overview (docs/01 §7–§10; doc 32 §3.3: its own component, the first of the right
 * column's panels): the fixed fields of the type edited inline (title, status – a project's among those its template
 * allows –, colour, pinned, the lead's and the project's fields) and the facts – the origin with its own (doc 20 §6.7:
 * *idea I-43 …, from initiative IN-12 …*), what it was converted to, an initiative's owner and creation as *Submitted
 * by* and *Submitted on* (doc 20 §6.2), its status changed only with *Initiatives: Triage* (§6.5). Every change is a
 * patch of the local data (offline too); with *read* access it is all read-only. *Shared with* names the group shares
 * and Default Shares; where the user's access goes beyond what those, ownership and their roles give, it says where it
 * comes from – Manage All or a direct share (docs/28 M11).
 */
const props = defineProps<{
  item: Stored<ItemRow>
  canEdit: boolean
  shares: readonly ItemShareRow[]
  /** What it was converted into (ideas, leads, initiatives). */
  converted?: Stored<ItemRow> | null
  /** What it was converted from, nearest first; null: not on this device, the chain ends there. */
  origins?: readonly (Stored<ItemRow> | null)[]
}>()
const notify = useNotify()
const now = useNow()
const statuses = useStatuses()
const groups = useGroups()
const people = useUserPersons()
const { templates } = useTemplates()
const session = useSession()
const info = computed(() => itemTypes[props.item.type])
// An initiative's status needs Initiatives: Triage besides edit (doc 20 §6.5): its submitter sees it read-only.
const canChangeStatus = computed(
  () => props.canEdit && (!info.value.statusRight || session.allows(info.value.statusRight)),
)
// doc 20 §6.2: who submitted an initiative when – its owner and its creation.
const submitted = computed(() => props.item.type === 'initiative')
const confirm = useActions()
// doc 32 §6.1: an item below another reads with its root's access, which it names.
const rootRow = useLive(
  async () =>
    props.item.rootItemId
      ? ((await localDb().synced('items').get(props.item.rootItemId)) as unknown as Stored<ItemRow> | undefined)
      : undefined,
  undefined as Stored<ItemRow> | undefined,
  () => props.item.rootItemId ?? '',
)
const root = computed(() => rootRow.value.value)

/** Tasks off on an item that has some asks first (decision #28): they stay, on the Tasks page and the Dashboard. */
async function switchTasks(on: boolean) {
  if (!on) {
    const open = (await childrenOf(localDb(), props.item.id)).filter((t) => !t.taskDone).length
    if (
      open &&
      !(await confirm.ask(
        'Switch tasks off',
        `${open === 1 ? '1 open task stays' : `${open} open tasks stay`} on the Tasks page and the Dashboard; the tab goes.`,
        'Switch off',
        { danger: false },
      ))
    )
      return
  }
  await save({ tasksEnabled: on })
}

const template = useLive(
  async () =>
    props.item.projectTemplateId
      ? ((await localDb().synced('project_templates').get(props.item.projectTemplateId)) as unknown as
          ProjectTemplateRow | undefined)
      : undefined,
  undefined as ProjectTemplateRow | undefined,
  () => props.item.projectTemplateId,
)

const status = computed(() => (props.item.statusId ? statuses.byId.value.get(props.item.statusId) : undefined))
// Where it came from (the fact shows with an origin): empty only until the device has looked.
const originList = computed(() => props.origins ?? [])
// A project's statuses: those its template allows (docs/01 §5; the server refuses others).
const options = computed(() =>
  props.item.type === 'project' && props.item.projectTemplateId
    ? allowedStatuses(statuses.all.value, templates.value.byId.get(props.item.projectTemplateId), props.item.statusId)
    : selectableStatuses(statuses.all.value, props.item.type, props.item.statusId),
)
const overdue = computed(() => overdueReason(props.item, status.value, now.value))
const days = computed(() => daysInStatus(props.item, now.value))
const inherited = computed(() => inheritedShares(groups.value, info.value.create[0], props.shares))
// A group with a Default Share is listed once, with its effective level (InheritedShares).
const shareList = computed(() =>
  props.shares
    .filter((s) => !inherited.value.some((g) => g.groupId === s.groupId))
    .map((s) => ({
      name: groups.value.find((g) => g.id === s.groupId)?.name ?? 'Unknown group',
      access: s.access,
    })),
)
const roles = useRoles()
const assignments = useLive(
  () => assignmentsOf(localDb(), props.item.id),
  [] as Stored<AssignmentRow>[],
  () => props.item.id,
)
/** The highest level the user's own roles on the item give (doc 15 §2.2). */
const roleLevel = computed(() =>
  assignments.value.value
    .filter((a) => !!session.personId && a.personId === session.personId)
    .map((a) => assignmentGrants(a, roles.byId.value))
    .reduce<Access | null>((best, g) => (g !== 'none' && (!best || accessRank[g] > accessRank[best]) ? g : best), null),
)
const accessSource = computed(() => {
  const area = info.value.create[0]
  const source = unexplainedAccess({
    access: props.item.access,
    area,
    owner: !!session.user && props.item.ownerUserId === session.user.id,
    admin: session.isAdmin,
    manageAll: session.can(area, 'ManageAll'),
    groupIds: session.groupIds,
    groups: groups.value,
    shares: props.shares,
    roleLevel: roleLevel.value,
  })
  if (source === 'manageAll') return `You manage every ${info.value.label.toLowerCase()} (Manage All).`
  return source === 'direct' ? `You have ${props.item.access} access through a direct share.` : null
})

function invalid(field: string, message: string): never {
  throw new ApiError(400, { code: 'validation_failed', errors: { [field]: [message] } })
}

async function save(values: Record<string, unknown>) {
  await repo.patch('items', props.item.id, values)
}

async function saveTitle(value: unknown) {
  const title = String(value ?? '').trim()
  if (!title || title.length > 300) invalid('title', title ? 'At most 300 characters.' : 'A title is needed.')
  await save({ title })
}

const text =
  (field: keyof ItemRow, max = 300) =>
  async (value: unknown) => {
    const next = typeof value === 'string' && value.trim() ? value.trim() : null
    if (next && next.length > max) invalid(field, `At most ${max} characters.`)
    await save({ [field]: next })
  }

const date = (field: keyof ItemRow) => async (value: unknown) => {
  const next = typeof value === 'string' && value ? value : null
  if (next && !/^\d{4}-\d{2}-\d{2}$/.test(next)) invalid(field, 'A date.')
  if (field === 'projectEndDate' && next && props.item.projectStartDate && next < props.item.projectStartDate)
    invalid(field, 'Not before the start.')
  await save({ [field]: next })
}

async function saveValue(value: unknown) {
  if (value !== null && (typeof value !== 'number' || value < 0)) invalid('leadValue', 'An amount, 0 or more.')
  await save({ leadValue: value === null ? null : Math.round((value as number) * 100) / 100 })
}

async function saveCurrency(value: unknown) {
  const code = typeof value === 'string' && value.trim() ? value.trim().toUpperCase() : null
  if (code && !/^[A-Z]{3}$/.test(code)) invalid('leadCurrency', 'An ISO 4217 code (CHF).')
  await save({ leadCurrency: code })
}

async function saveProbability(value: unknown) {
  if (value !== null && (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100))
    invalid('leadProbability', 'A whole number from 0 to 100.')
  await save({ leadProbability: value })
}

async function setStatus(id: string | null) {
  if (!id || id === props.item.statusId) return
  try {
    await save({ statusId: id })
  } catch (e) {
    notify.error(e, 'Status not changed')
  }
}

const colorPanel = ref<InstanceType<typeof Popover> | null>(null)
async function setColor(color: string | null) {
  try {
    await save({ color })
    colorPanel.value?.hide()
  } catch (e) {
    notify.error(e, 'Colour not changed')
  }
}

const due = computed(
  () =>
    props.item.type === 'lead' &&
    !!props.item.leadNextActionDue &&
    status.value?.category !== 'closed' &&
    !!overdue.value?.startsWith('Next action'),
)

type Value = string | number | boolean | null
interface Fixed {
  key: keyof ItemRow
  label: string
  type?: 'text' | 'number' | 'date' | 'datetime' | 'bool'
  save: (value: Value) => Promise<unknown>
  format?: (value: Value) => string
  mono?: boolean
  warn?: boolean
}

const day = (v: Value) => formatDay(String(v))
const dayTime = (v: Value) => formatDayTime(String(v))

/** An ISO time as a `datetime-local` input's value, in the browser's zone. */
function localInput(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** A meeting's time (doc 32 §9.2): edited as the browser's local time, stored as UTC. */
const when = (field: 'meetingStart' | 'meetingEnd', required: boolean) => async (value: unknown) => {
  const local = typeof value === 'string' && value ? value : null
  if (!local && required) invalid(field, 'When the meeting began.')
  const at = local ? new Date(local) : null
  if (at && Number.isNaN(at.getTime())) invalid(field, 'A date and time.')
  const iso = at?.toISOString() ?? null
  const start = field === 'meetingEnd' ? props.item.meetingStart : iso
  const end = field === 'meetingEnd' ? iso : props.item.meetingEnd
  if (start && end && end < start) invalid(field, 'Not before it began.')
  await save({ [field]: iso })
}

/** The type's fixed fields (docs/01 §7, §9, §10.1), each edited inline. */
const fixed = computed<Fixed[]>(() => {
  switch (props.item.type) {
    case 'note':
      return [{ key: 'pinned', label: 'Pinned', type: 'bool', save: (v) => save({ pinned: v === true }) }]
    case 'lead':
      return [
        { key: 'leadOrganisation', label: 'Organisation', save: text('leadOrganisation') },
        {
          key: 'leadValue',
          label: 'Estimated value',
          type: 'number',
          save: saveValue,
          format: (v) => formatValue(v as number, props.item.leadCurrency),
        },
        { key: 'leadCurrency', label: 'Currency', save: saveCurrency, mono: true },
        {
          key: 'leadProbability',
          label: 'Probability',
          type: 'number',
          save: saveProbability,
          format: (v) => `${v} %`,
        },
        {
          key: 'leadDecisionDate',
          label: 'Expected decision date',
          type: 'date',
          save: date('leadDecisionDate'),
          format: day,
        },
        { key: 'leadNextAction', label: 'Next action', save: text('leadNextAction', 500) },
        {
          key: 'leadNextActionDue',
          label: 'Next action due',
          type: 'date',
          save: date('leadNextActionDue'),
          format: day,
          warn: due.value,
        },
        { key: 'leadSource', label: 'Source', save: text('leadSource') },
      ]
    case 'project':
      return [
        { key: 'projectStartDate', label: 'Start date', type: 'date', save: date('projectStartDate'), format: day },
        { key: 'projectEndDate', label: 'End date', type: 'date', save: date('projectEndDate'), format: day },
      ]
    // doc 32 §9.2: a meeting note's when and where, in the browser's zone.
    case 'meeting':
      return [
        { key: 'meetingStart', label: 'Began', type: 'datetime', save: when('meetingStart', true), format: dayTime },
        { key: 'meetingEnd', label: 'Ended', type: 'datetime', save: when('meetingEnd', false), format: dayTime },
        { key: 'meetingPlace', label: 'Place', save: text('meetingPlace', 200) },
      ]
    // doc 32 §7.1: a task's tick (the server moves it on its board) and its due date.
    case 'task':
      return [
        { key: 'taskDone', label: 'Done', type: 'bool', save: (v) => save({ taskDone: v === true }) },
        { key: 'taskDue', label: 'Due', type: 'date', save: date('taskDue'), format: day },
      ]
    default:
      return []
  }
})
</script>

<template>
  <section class="panel" aria-labelledby="details-title">
    <div id="details-title" class="panel-header">Details</div>
    <div class="panel-body">
      <dl class="facts">
        <dt>Title</dt>
        <dd>
          <InlineField :value="item.title" :save="saveTitle" field="title" label="Title" :readonly="!canEdit" />
        </dd>
        <template v-if="info.hasStatus">
          <dt>Status</dt>
          <dd class="status-row">
            <Select
              v-if="canChangeStatus"
              :model-value="item.statusId"
              :options="options"
              option-label="name"
              option-value="id"
              size="small"
              aria-label="Status"
              placeholder="No status"
              class="status-select"
              @update:model-value="setStatus"
            >
              <template #value>
                <StatusBadge :status="status" />
              </template>
              <template #option="{ option }">
                <StatusBadge :status="option" />
              </template>
            </Select>
            <StatusBadge v-else :status="status" />
            <StatusBadge v-if="overdue" :overdue="overdue" />
            <small v-if="days !== null" class="muted">{{ days === 1 ? '1 day' : `${days} days` }} in status</small>
          </dd>
        </template>
        <dt>Colour</dt>
        <dd class="color-line">
          <span class="swatch" :style="{ background: item.color ?? 'transparent' }" aria-hidden="true" />
          <span>{{ item.color ?? 'Default' }}</span>
          <Button
            v-if="canEdit"
            label="Change"
            size="small"
            text
            aria-label="Change colour"
            @click="(e: Event) => colorPanel?.toggle(e)"
          />
        </dd>
        <template v-for="f in fixed" :key="f.key">
          <dt>{{ f.label }}</dt>
          <dd :class="{ due: f.warn }">
            <InlineField
              :value="
                f.type === 'datetime' ? localInput(item[f.key] as string | null) : ((item[f.key] ?? null) as Value)
              "
              :save="f.save"
              :type="f.type ?? 'text'"
              :field="f.key"
              :label="f.label"
              :format="f.format ?? null"
              :mono="f.mono"
              :readonly="!canEdit"
            />
          </dd>
        </template>
        <template v-if="item.type === 'project'">
          <dt>Template</dt>
          <dd>
            {{ template.value.value?.name ?? (item.projectTemplateId ? 'Unknown template' : 'None (blank)') }}
          </dd>
        </template>
        <!-- doc 20 §6.7: the chain, nearest first – idea I-43 …, from initiative IN-12 …. -->
        <template v-if="item.originItemId">
          <dt>Origin</dt>
          <dd data-testid="origin">
            <template v-for="(o, i) in originList" :key="o?.id ?? `restricted-${i}`"
              ><template v-if="i">, from </template
              ><template v-if="o"
                >{{ itemTypes[o.type].label }}
                <RouterLink :to="itemRoute(o)">{{ itemKey(o) }} {{ o.title }}</RouterLink></template
              ><span v-else class="muted"><i class="pi pi-lock" aria-hidden="true" /> Restricted</span></template
            >
          </dd>
        </template>
        <template v-if="converted">
          <dt>Converted to</dt>
          <dd>
            <RouterLink :to="itemRoute(converted)">{{ itemKey(converted) }} {{ converted.title }}</RouterLink>
          </dd>
        </template>
        <dt>Key</dt>
        <dd class="mono">{{ item.number === null ? 'Assigned at the first sync' : itemKey(item) }}</dd>
        <dt>{{ submitted ? 'Submitted by' : 'Owner' }}</dt>
        <dd>{{ people.nameOf(item.ownerUserId, '–') }}</dd>
        <!-- doc 32 §7.1: tasks switched on for the item (off by default); off keeps them. -->
        <template v-if="hasTasks(item.type)">
          <dt>Tasks</dt>
          <dd class="tasks-switch">
            <ToggleSwitch
              :model-value="!!item.tasksEnabled"
              :disabled="!canEdit"
              input-id="item-tasks"
              aria-label="Tasks"
              data-testid="tasks-switch"
              @update:model-value="switchTasks"
            />
            <span class="muted">{{ item.tasksEnabled ? 'On' : 'Off' }}</span>
          </dd>
        </template>
        <dt>Shared with</dt>
        <dd v-if="item.rootItemId" data-testid="access-from-root">
          <span class="muted">Access comes from </span>
          <RouterLink v-if="root" :to="itemRoute(root)">{{ itemKey(root) }} {{ root.title }}</RouterLink>
          <span v-else class="muted">the item at the top</span>
        </dd>
        <dd v-else>
          <InheritedShares :area="info.create[0]" :groups="groups" :shares="shares" inline />
          <span v-if="!shareList.length && !inherited.length" class="muted">No group shares</span>
          <span v-for="s in shareList" :key="s.name" class="share"
            >{{ s.name }} <small class="muted">{{ s.access }}</small></span
          >
          <small v-if="accessSource" class="muted access-source" data-testid="access-source">{{ accessSource }}</small>
        </dd>
        <template v-if="submitted">
          <dt>Submitted on</dt>
          <dd><RelativeTime :value="item.createdAt" /></dd>
        </template>
        <template v-else>
          <dt>Created</dt>
          <dd><RelativeTime :value="item.createdAt" /> · {{ people.nameOf(item.createdBy, '–') }}</dd>
        </template>
        <dt>Modified</dt>
        <dd><RelativeTime :value="item.updatedAt" /> · {{ people.nameOf(item.updatedBy, '–') }}</dd>
      </dl>
    </div>
  </section>
  <Popover ref="colorPanel">
    <ColorPicker :model-value="item.color" id-prefix="item-color" @change="setColor" />
  </Popover>
</template>

<style scoped>
.status-row,
.color-line {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  flex-wrap: wrap;
}

.status-select {
  min-width: 10rem;
}

.swatch {
  width: 1rem;
  height: 1rem;
  border-radius: 50%;
  border: 1px solid var(--pgpm-border);
}

.due :deep(.shown .text) {
  color: var(--pgpm-warn);
  font-weight: 600;
}

.share {
  display: inline-block;
  margin-right: var(--pgpm-space-3);
}

.tasks-switch {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.access-source {
  display: block;
}
</style>
