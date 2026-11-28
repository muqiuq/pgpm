<script setup lang="ts">
import Tag from 'primevue/tag'
import type { MenuItem } from 'primevue/menuitem'
import { computed } from 'vue'
import FieldComment from '@/components/fields/FieldComment.vue'
import FieldEditor from '@/components/fields/FieldEditor.vue'
import ScoreBadge from '@/components/fields/ScoreBadge.vue'
import type { MarkdownFile } from '@/components/markdown/types'
import MoreMenu from '@/components/MoreMenu.vue'
import { levelTag } from '@/domain/confidentiality'
import { commentPlacement, subheadingOf } from '@/domain/fields/fieldWidget'
import { formatDate, timeboxPassed, type RenderContext } from '@/domain/fields/renderValue'
import { scoreMax } from '@/domain/score'
import type { Catalogue } from '@/local/catalogue'
import { allowsComment, fieldReadOnly, fieldValue } from '@/local/fields'
import type { FieldDefinitionRow, ItemRow, SectionRow } from '@/local/rows'

/**
 * One section of an idea or project (docs/01 §6.1–§6.2): its fields in order (archived ones hidden, sub-headings where a
 * field starts one), each edited where it is shown; its scores also in the header, so a collapsed section still shows
 * them. `section.canEdit = false` (a group restriction) or *read* on the item make it read-only; *Remove section* keeps
 * the values (hidden until the section is back). A field with comments on has its comment beside a compact value and
 * below a wide one (docs/08 §2.2). A section above *Normal* says so in its header (docs/14 §2.1): only users cleared for
 * it have it on their device, so the tag tells them what they see and nobody else anything.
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
}>()
const emit = defineEmits<{ toggle: []; remove: []; conflict: [] }>()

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
const readOnlySection = computed(() => !props.section.canEdit)

const valueOf = (field: FieldDefinitionRow) =>
  field.type === 'score' ? (props.scores.get(field.id) ?? null) : fieldValue(props.catalogue, field, props.values)

function overdue(field: FieldDefinitionRow): string | null {
  const value = props.values[field.key]
  if (!timeboxPassed(field, value, props.today, props.closed)) return null
  return `${field.label} passed (${field.type === 'date' ? formatDate(String(value)) : String(value)})`
}

const readOnly = (field: FieldDefinitionRow) =>
  props.canEdit ? fieldReadOnly(props.item, props.section, field) : 'You can read this item, not change it.'

const commentOf = (field: FieldDefinitionRow) => props.comments?.[field.key] ?? null
const commented = (field: FieldDefinitionRow) => allowsComment(field) && (!!commentOf(field) || !readOnly(field))
const saveCommentOf = (field: FieldDefinitionRow) =>
  props.saveComment && !readOnly(field) ? (comment: string | null) => props.saveComment!(field, comment) : null

const decimals = (field: FieldDefinitionRow) =>
  Number.isInteger(field.config?.decimals) ? (field.config!.decimals as number) : 0

const menu = computed<MenuItem[]>(() =>
  props.canEdit
    ? [{ label: `Remove ${props.section.name}…`, icon: 'pi pi-minus-circle', command: () => emit('remove') }]
    : [],
)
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
      <MoreMenu v-if="menu.length" :items="menu" :label="`More actions for ${section.name}`" />
    </div>
    <div v-show="!collapsed" :id="bodyId" class="panel-body">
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
              :item-type="item.type === 'idea' || item.type === 'project' ? item.type : undefined"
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

.scores {
  margin-left: auto;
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
