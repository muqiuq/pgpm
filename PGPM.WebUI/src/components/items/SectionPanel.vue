<script setup lang="ts">
import Tag from 'primevue/tag'
import type { MenuItem } from 'primevue/menuitem'
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import FieldComment from '@/components/fields/FieldComment.vue'
import FieldEditor from '@/components/fields/FieldEditor.vue'
import ScoreBadge from '@/components/fields/ScoreBadge.vue'
import type { MarkdownFile } from '@/components/markdown/types'
import MoreMenu from '@/components/MoreMenu.vue'
import RequestBanner from '@/components/requests/RequestBanner.vue'
import { levelTag } from '@/domain/confidentiality'
import { commentPlacement, subheadingOf } from '@/domain/fields/fieldWidget'
import { formatDate, timeboxPassed, type RenderContext } from '@/domain/fields/renderValue'
import { scoreMax } from '@/domain/score'
import type { Catalogue } from '@/local/catalogue'
import { allowsComment, fieldReadOnly, fieldValue } from '@/local/fields'
import { isOverdue, mayChange, openRequest, progress, recentlySubmitted } from '@/local/requests'
import {
  allowsAccess,
  hasSections,
  type FieldDefinitionRow,
  type FormRequestRow,
  type ItemRow,
  type SectionRow,
} from '@/local/rows'

/**
 * One section of an idea or project (docs/01 §6.1–§6.2): its fields in order (archived ones hidden, sub-headings where a
 * field starts one), each edited where it is shown; its scores also in the header, so a collapsed section still shows
 * them. `section.canEdit = false` (a group restriction) or *read* on the item make it read-only; *Remove section* keeps
 * the values (hidden until the section is back). A field with comments on has its comment beside a compact value and
 * below a wide one (docs/08 §2.2). A section above *Normal* says so in its header (docs/14 §2.1): only users cleared for
 * it have it on their device, so the tag tells them what they see and nobody else anything.
 *
 * Form requests (doc 17): the header says the section's state to everyone who sees it (*Requested from Clara Roth · due
 * 5 Dec · open*, then *Revision 2 submitted by Clara Roth on 2 Dec · History* for 14 days); the ⋯ menu asks (*Request from
 * project owner…* where a role on the item receives requests, else *Request from…*), edits and cancels a request, and asks
 * again after a submission; for the person asked, the banner with *Submit*, and the fields editable while it is open.
 */
const props = defineProps<{
  item: ItemRow
  section: SectionRow
  catalogue: Catalogue
  values: Record<string, unknown>
  scores: ReadonlyMap<string, number | null>
  canEdit: boolean
  collapsed: boolean
  closed: boolean
  today: string
  context: RenderContext
  conflicted: ReadonlySet<string>
  files?: readonly MarkdownFile[] | null
  save: (field: FieldDefinitionRow, value: unknown) => Promise<unknown>
  /** The comments by field key (docs/08), and how one is saved (none: read-only). */
  comments?: Readonly<Record<string, string>>
  saveComment?: (field: FieldDefinitionRow, comment: string | null) => Promise<unknown>
  /** The section's form requests (doc 17), the user's person and user, and whether they may ask for it. */
  requests?: readonly FormRequestRow[]
  myPersonId?: string | null
  userId?: string | null
  canRequest?: boolean
  /** The role that receives requests on the item, lower case (*project owner*): *Request from project owner…*. */
  receives?: string | null
  personName?: (id: string) => string
  userName?: (id: string | null) => string
  /** The History of the item's requests (with *History: View*). */
  historyLink?: RouteLocationRaw | null
  submitting?: boolean
}>()
const emit = defineEmits<{
  toggle: []
  remove: []
  conflict: []
  request: [personId: string | null]
  editRequest: [request: FormRequestRow]
  cancelRequest: [request: FormRequestRow]
  submitRequest: [request: FormRequestRow]
}>()

const fields = computed(() =>
  (props.catalogue.fieldsBySection.get(props.section.id) ?? []).filter((f) => !f.isArchived),
)

/**
 * The sub-headings shown: where a field's differs from the one before it. The package names the area on every field of
 * it (the four feasibility areas), so a heading is shown once per area, not above each statement.
 */
const headings = computed(() => {
  const shown = new Map<string, string>()
  let previous: string | null = null
  for (const f of fields.value) {
    const heading = subheadingOf(f)
    if (heading && heading !== previous) shown.set(f.id, heading)
    previous = heading
  }
  return shown
})

const scoreFields = computed(() => fields.value.filter((f) => f.type === 'score'))
const bodyId = computed(() => `section-${props.item.id}-${props.section.id}`)
const level = computed(() => levelTag(props.section.level))

// --- form requests (doc 17) -----------------------------------------------------------------------------------------

const requests = computed(() => (props.requests ?? []).filter((r) => r.sectionId === props.section.id))
// Answered with *report* access or more: an item that is only read any more refuses it until the server cancels the
// request (doc 17 §2.5) – no banner to submit, no fields to fill (doc 20 §5.2).
const forMe = computed(() =>
  allowsAccess(props.item.access, 'report')
    ? openRequest(requests.value, props.section.id, props.myPersonId)
    : undefined,
)
const open = computed(() => requests.value.filter((r) => r.state === 'open'))
const lastSubmitted = computed(
  () =>
    [...requests.value]
      .filter((r) => r.state === 'submitted')
      .sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''))[0],
)
const nameOf = (id: string) => props.personName?.(id) ?? 'a person'
const shortDate = (day: string) => formatDate(day)
/** The header's state: the open requests, else the last revision for 14 days. */
const state = computed(() => {
  if (open.value.length)
    return open.value
      .map(
        (r) =>
          `Requested from ${nameOf(r.personId)}${r.dueOn ? ` · due ${shortDate(r.dueOn)}` : ''} · ${isOverdue(r, props.today) ? 'overdue' : 'open'}`,
      )
      .join('; ')
  const last = lastSubmitted.value
  if (!last || !recentlySubmitted(last)) return null
  const on = last.submittedAt ? shortDate(last.submittedAt.slice(0, 10)) : ''
  return `${last.revision ? `Revision ${last.revision} submitted` : 'Submitted'} by ${nameOf(last.personId)} on ${on}`
})
const progressOf = computed(() => progress(props.catalogue, props.section.id, props.values))
const requester = computed(() => (forMe.value ? (props.userName?.(forMe.value.createdBy) ?? 'Someone') : ''))

const readOnlySection = computed(() => !props.section.canEdit && !forMe.value)

const valueOf = (field: FieldDefinitionRow) =>
  field.type === 'score' ? (props.scores.get(field.id) ?? null) : fieldValue(props.catalogue, field, props.values)

function overdue(field: FieldDefinitionRow): string | null {
  const value = props.values[field.key]
  if (!timeboxPassed(field, value, props.today, props.closed)) return null
  return `${field.label} passed (${field.type === 'date' ? formatDate(String(value)) : String(value)})`
}

const readOnly = (field: FieldDefinitionRow) =>
  forMe.value
    ? fieldReadOnly(props.item, props.section, field, true)
    : props.canEdit
      ? fieldReadOnly(props.item, props.section, field)
      : 'You can read this item, not change it.'

const commentOf = (field: FieldDefinitionRow) => props.comments?.[field.key] ?? null
const commented = (field: FieldDefinitionRow) => allowsComment(field) && (!!commentOf(field) || !readOnly(field))
const saveCommentOf = (field: FieldDefinitionRow) =>
  props.saveComment && !readOnly(field) ? (comment: string | null) => props.saveComment!(field, comment) : null

const decimals = (field: FieldDefinitionRow) =>
  Number.isInteger(field.config?.decimals) ? (field.config!.decimals as number) : 0

const menu = computed<MenuItem[]>(() => {
  const items: MenuItem[] = []
  if (props.canRequest) {
    const several = open.value.length > 1
    for (const r of open.value.filter((x) => mayChange(x, props.item, props.userId))) {
      const of = several ? ` (${nameOf(r.personId)})` : ''
      items.push(
        { label: `Edit request${of}…`, icon: 'pi pi-pencil', command: () => emit('editRequest', r) },
        { label: `Cancel request${of}`, icon: 'pi pi-times', command: () => emit('cancelRequest', r) },
      )
    }
    const again = lastSubmitted.value
    if (again && !open.value.some((r) => r.personId === again.personId))
      items.push({ label: 'Request again…', icon: 'pi pi-replay', command: () => emit('request', again.personId) })
    items.push({
      label: props.receives ? `Request from ${props.receives}…` : 'Request from…',
      icon: 'pi pi-envelope',
      command: () => emit('request', null),
    })
  }
  // Only what one may change can be taken off (doc 20 §9): not a section restricted to other groups.
  if (props.canEdit && props.section.canEdit)
    items.push({ label: `Remove ${props.section.name}…`, icon: 'pi pi-minus-circle', command: () => emit('remove') })
  return items
})
</script>

<template>
  <section class="panel section-panel" :aria-labelledby="`${bodyId}-title`" :data-testid="`section-${section.id}`">
    <div class="panel-header header">
      <button type="button" class="toggle" :aria-expanded="!collapsed" :aria-controls="bodyId" @click="emit('toggle')">
        <i :class="['pi', collapsed ? 'pi-chevron-right' : 'pi-chevron-down']" aria-hidden="true" />
        <span :id="`${bodyId}-title`">{{ section.name }}</span>
      </button>
      <i
        v-if="readOnlySection"
        v-tooltip.top="'Only some groups may edit this section'"
        role="img"
        class="pi pi-lock muted lock"
        aria-label="Read-only for you"
        tabindex="0"
      />
      <Tag
        v-if="level"
        :value="level.label"
        :severity="level.severity"
        icon="pi pi-shield"
        class="level"
        data-testid="section-level"
      />
      <Tag v-if="section.isArchived" value="Archived" severity="secondary" />
      <span class="aside">
        <span v-if="state" class="request-state" data-testid="request-state"
          >{{ state
          }}<template v-if="!open.length && historyLink">
            · <RouterLink :to="historyLink">History</RouterLink></template
          ></span
        >
        <span class="scores">
          <ScoreBadge
            v-for="f in scoreFields"
            :key="f.id"
            v-tooltip.top="f.label"
            :value="scores.get(f.id) ?? null"
            :max="scoreMax(f)"
            :decimals="decimals(f)"
            :label="f.label"
          />
        </span>
      </span>
      <MoreMenu v-if="menu.length" :items="menu" :label="`More actions for ${section.name}`" />
    </div>
    <div v-show="!collapsed" :id="bodyId" class="panel-body">
      <RequestBanner
        v-if="forMe"
        :request="forMe"
        :requester="requester"
        :progress="progressOf"
        :overdue="isOverdue(forMe, today)"
        :submitting="submitting"
        @submit="emit('submitRequest', forMe)"
      />
      <p v-if="section.description" class="muted description">{{ section.description }}</p>
      <p v-if="!fields.length" class="muted">This section has no fields yet.</p>
      <dl v-else class="facts">
        <template v-for="f in fields" :key="f.id">
          <dt v-if="headings.has(f.id)" class="subheading">{{ headings.get(f.id) }}</dt>
          <dt :class="{ required: f.required }">
            <span>{{ f.label }}</span>
            <i
              v-if="f.helpText"
              v-tooltip.top="f.helpText"
              role="img"
              class="pi pi-question-circle muted help"
              :aria-label="f.helpText"
              tabindex="0"
            />
            <i
              v-if="conflicted.has(f.id)"
              v-tooltip.top="'Sync conflict – open it'"
              class="pi pi-exclamation-triangle conflict"
              role="button"
              aria-label="Sync conflict"
              tabindex="0"
              @click="emit('conflict')"
              @keydown.enter="emit('conflict')"
            />
          </dt>
          <dd
            :data-field="f.key"
            :class="commented(f) ? ['with-comment', `comment-${commentPlacement(f)}`] : undefined"
          >
            <FieldEditor
              :field="f"
              :value="valueOf(f)"
              :save="(v: unknown) => save(f, v)"
              :readonly="readOnly(f)"
              :context="context"
              :overdue="overdue(f)"
              :item-type="hasSections(item.type) ? item.type : undefined"
              :item-id="item.id"
              :files="files"
            />
            <FieldComment v-if="commented(f)" :field="f" :comment="commentOf(f)" :save="saveCommentOf(f)" />
          </dd>
        </template>
      </dl>
    </div>
  </section>
</template>

<style scoped>
.header {
  display: flex;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.toggle {
  all: unset;
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-2);
  cursor: pointer;
  font-weight: 600;
  border-radius: var(--p-border-radius-sm);
}

.toggle:focus-visible {
  outline: 1px solid var(--p-primary-color);
}

.toggle i {
  font-size: 0.75rem;
  color: var(--pgpm-muted);
}

.aside {
  margin-left: auto;
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.request-state {
  font-size: 0.857rem;
  font-weight: 400;
  color: var(--pgpm-muted);
  overflow-wrap: anywhere;
}

.scores {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--pgpm-space-1);
  font-weight: 400;
}

.lock {
  font-size: 0.8rem;
}

.description {
  margin: 0 0 var(--pgpm-space-3);
}

.subheading {
  grid-column: 1 / -1;
  margin-top: var(--pgpm-space-2);
  font-size: 0.786rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--pgpm-muted);
}

.help {
  margin-left: var(--pgpm-space-1);
  font-size: 0.75rem;
}

.conflict {
  margin-left: var(--pgpm-space-1);
  color: var(--pgpm-warn);
  cursor: pointer;
}

/* A comment beside a compact value (it wraps below when the row is too narrow), below a wide one (docs/08 §2.2). */
.facts > dd.with-comment {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: var(--pgpm-space-3);
  row-gap: var(--pgpm-space-1);
  min-width: 0;
}

.facts > dd.comment-beside > .field-editor {
  flex: 0 1 auto;
  max-width: 100%;
}

.facts > dd.comment-beside > .field-comment {
  flex: 1 1 8rem;
}

.facts > dd.comment-below {
  flex-direction: column;
  align-items: stretch;
}

dt.required span::after {
  content: ' *';
  color: var(--pgpm-muted);
}

/* The section's own width decides, not the screen's: the map's side panel is narrow on any screen. */
.panel-body {
  container-type: inline-size;
}

/*
 * Narrow (the side panel): the labels take 40 % and wrap, so the values – rating buttons, selects – keep their room,
 * in line from section to section. Otherwise the longest label set the column and squeezed every value.
 */
@container (max-width: 36rem) {
  .facts {
    grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  }
}

/* Phones: the label above its value. */
@media (max-width: 599px) {
  .facts {
    grid-template-columns: minmax(0, 1fr);
    row-gap: var(--pgpm-space-1);
  }

  .facts > dd {
    margin-bottom: var(--pgpm-space-2);
  }

  .facts > dd.with-comment {
    flex-direction: column;
    align-items: stretch;
  }
}
</style>
