<script setup lang="ts">
import Button from 'primevue/button'
import Popover from 'primevue/popover'
import Select from 'primevue/select'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ApiError } from '@/api/client'
import EmptyState from '@/components/EmptyState.vue'
import AttachmentsPanel from '@/components/files/AttachmentsPanel.vue'
import CoverImage from '@/components/files/CoverImage.vue'
import InlineField from '@/components/InlineField.vue'
import InheritedShares from '@/components/share/InheritedShares.vue'
import AssignmentsPanel from '@/components/items/AssignmentsPanel.vue'
import ColorPicker from '@/components/items/ColorPicker.vue'
import ItemSections from '@/components/items/ItemSections.vue'
import StatusBadge from '@/components/items/StatusBadge.vue'
import StatusLineBox from '@/components/items/StatusLineBox.vue'
import LatestReportLine from '@/components/reports/LatestReportLine.vue'
import MarkdownView from '@/components/markdown/MarkdownView.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { useNotify } from '@/composables/useNotify'
import { useNow } from '@/composables/useNow'
import { itemRoute, itemTypes } from '@/domain/itemTypes'
import { useTemplates } from '@/local/catalogue'
import { localDb } from '@/local/db'
import { useMarkdownFiles } from '@/local/files'
import { assignmentsOf, daysInStatus, overdueReason, selectableStatuses } from '@/local/items'
import { useGroups, useRoles, useStatuses, useUserPersons } from '@/local/lookups'
import { mayWriteReports, reportOnRoute } from '@/local/reports'
import { repo } from '@/local/repo'
import { assignmentGrants } from '@/local/roles'
import { inheritedShares, unexplainedAccess } from '@/local/sharing'
import {
  accessRank,
  allowsAccess,
  itemKey,
  type Access,
  type AssignmentRow,
  type ItemRow,
  type ItemShareRow,
  type ProjectTemplateRow,
  type Stored,
} from '@/local/rows'
import { allowedStatuses } from '@/local/templates'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import { formatDay, formatValue } from './itemList'

/**
 * An item's *Overview* tab (docs/01 §4.4, §7–§10): a project's status line above it all (doc 10), the latest status
 * report in a line (doc 16 §2.1) beside *Report on this …* for whoever may report (doc 20 §4.1: the primary button with
 * *report* access only, a text button for editors; a project's status line box offers it instead while it has no
 * line), the description
 * rendered with *Edit* to its editing page, the
 * sections of ideas and projects (`ItemSections`, the `#sections` slot's default), the attachments; beside it the fixed
 * fields of the type edited inline (title, status – a project's among those its template allows –, colour, pinned, the
 * lead's and the project's fields), the cover image, the assigned persons and the
 * facts – the origin with its own (doc 20 §6.7: *idea I-43 …, from initiative IN-12 …*), what it was converted to, an
 * initiative's owner and creation as *Submitted by* and *Submitted on* (doc 20 §6.2), its status changed only
 * with *Initiatives: Triage* (§6.5). Every change is a patch of the local data (offline too); with *read* access it is
 * all read-only. *Shared with* names the group shares and Default Shares; where the user's access goes beyond what those,
 * ownership and their roles give, it says where it comes from – Manage All or a direct share (docs/28 M11).
 */
const props = defineProps<{
  item: Stored<ItemRow>
  canEdit: boolean
  shares: readonly ItemShareRow[]
  /** What it was converted into (ideas, leads, initiatives). */
  converted?: Stored<ItemRow> | null
  /**
   * What it was converted from, nearest first – an idea's initiative, a project's idea and that idea's initiative (doc
   * 20 §6.7); null: not on this device, the chain ends there.
   */
  origins?: readonly (Stored<ItemRow> | null)[]
}>()
const route = useRoute()
const router = useRouter()
const notify = useNotify()
const now = useNow()
const statuses = useStatuses()
const groups = useGroups()
const people = useUserPersons()
const files = useMarkdownFiles(() => props.item.id)
const { templates } = useTemplates()
const session = useSession()
const info = computed(() => itemTypes[props.item.type])
/** *Report on this …* (doc 20 §4.1): everyone who may report; the primary button for those who may only report. */
const mayReport = computed(() => mayWriteReports(props.item) && !props.item.deleted)
const reportOnly = computed(() => mayReport.value && !allowsAccess(props.item.access, 'edit'))
const boxOffersReport = computed(() => props.item.type === 'project' && reportOnly.value && !props.item.statusLine)
const reportOn = () => router.push(reportOnRoute(props.item, route.fullPath))
// An initiative's status needs Initiatives: Triage besides edit (doc 20 §6.5): its submitter sees it read-only.
const canChangeStatus = computed(
  () => props.canEdit && (!info.value.statusRight || session.allows(info.value.statusRight)),
)
// doc 20 §6.2: who submitted an initiative when – its owner and its creation.
const submitted = computed(() => props.item.type === 'initiative')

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
  type?: 'text' | 'number' | 'date' | 'bool'
  save: (value: Value) => Promise<unknown>
  format?: (value: Value) => string
  mono?: boolean
  warn?: boolean
}

const day = (v: Value) => formatDay(String(v))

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
    default:
      return []
  }
})
</script>

<template>
  <div class="two-columns overview">
    <div class="column">
      <StatusLineBox
        v-if="item.type === 'project'"
        :key="item.id"
        :item="item"
        :can-edit="canEdit"
        :can-report="reportOnly"
        @report="reportOn"
      />
      <div v-if="item.type !== 'note'" class="report-row">
        <LatestReportLine class="latest" :item="item" />
        <Button
          v-if="mayReport && !boxOffersReport"
          :label="`Report on this ${info.label}`"
          icon="pi pi-megaphone"
          size="small"
          :text="!reportOnly"
          :severity="reportOnly ? undefined : 'secondary'"
          class="report-on"
          data-testid="report-on"
          @click="reportOn"
        />
      </div>
      <section class="panel description" aria-labelledby="description-title">
        <div class="panel-header with-action">
          <span id="description-title">{{ info.descriptionLabel }}</span>
          <Button
            v-if="canEdit"
            label="Edit"
            icon="pi pi-pencil"
            size="small"
            text
            :aria-label="`Edit ${info.descriptionLabel.toLowerCase()}`"
            @click="router.push({ name: info.edit, params: { id: item.id } })"
          />
        </div>
        <div class="panel-body">
          <MarkdownView v-if="item.description" :source="item.description" :files="files" />
          <EmptyState v-else icon="pi pi-align-left" :title="`No ${info.descriptionLabel.toLowerCase()} yet.`" />
        </div>
      </section>
      <slot name="sections" :item="item" :can-edit="canEdit">
        <ItemSections v-if="info.hasSections" :item="item" :can-edit="canEdit" :files="files" />
      </slot>
      <AttachmentsPanel :item-id="item.id" :can-edit="canEdit" />
    </div>
    <div class="column">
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
                  :value="(item[f.key] ?? null) as Value"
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
            <dt>Shared with</dt>
            <dd>
              <InheritedShares :area="info.create[0]" :groups="groups" :shares="shares" inline />
              <span v-if="!shareList.length && !inherited.length" class="muted">No group shares</span>
              <span v-for="s in shareList" :key="s.name" class="share"
                >{{ s.name }} <small class="muted">{{ s.access }}</small></span
              >
              <small v-if="accessSource" class="muted access-source" data-testid="access-source">{{
                accessSource
              }}</small>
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
      <section class="panel" aria-labelledby="cover-title">
        <div id="cover-title" class="panel-header">Cover image</div>
        <div class="panel-body">
          <CoverImage :item-id="item.id" :image-file-id="item.imageFileId" :can-edit="canEdit" />
        </div>
      </section>
      <AssignmentsPanel :item-id="item.id" :can-edit="canEdit" />
    </div>
    <Popover ref="colorPanel">
      <ColorPicker :model-value="item.color" id-prefix="item-color" @change="setColor" />
    </Popover>
  </div>
</template>

<style scoped>
.overview {
  align-items: start;
}

.column {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-4);
  min-width: 0;
}

.with-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.report-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--pgpm-space-2) var(--pgpm-space-3);
}

/* Nothing in it (no report yet, nobody may write one): no gap either. */
.report-row:empty {
  display: none;
}

.report-row > .latest {
  flex: 1 1 16rem;
}

.report-row > .report-on {
  margin-left: auto;
}

.description .panel-body {
  min-height: 8rem;
}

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

.access-source {
  display: block;
}
</style>
