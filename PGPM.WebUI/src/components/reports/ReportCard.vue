<script setup lang="ts">
import Button from 'primevue/button'
import Tag from 'primevue/tag'
import { computed, useId } from 'vue'
import AttachmentsPanel from '@/components/files/AttachmentsPanel.vue'
import MarkdownView from '@/components/markdown/MarkdownView.vue'
import ReportOutcome from '@/components/reports/ReportOutcome.vue'
import type { MarkdownFile } from '@/components/markdown/types'
import { levelTag } from '@/domain/confidentiality'
import { formatAbsolute } from '@/format'
import { reviewStateOf } from '@/local/reports'
import type { ItemType, ReportTypeRow, StatusReportRow, Stored } from '@/local/rows'
import { formatDay } from '@/views/items/itemList'

/**
 * A status report (doc 16 §2.1), folded and expanded: the type (icon, colour, name), when it happened, its author, the
 * level tag for cleared users (docs/14), the title and short description, the number of attachments, and *edited* with
 * the last change; types that need attention are highlighted; a project's report says which milestones it completed and
 * which criteria it met (doc 20 §4.3). Expanded, the long description rendered and the attachments (preview and download
 * as an item's), with *Edit* and *Delete* where the user may.
 *
 * Its review (doc 21 §4.3): to review – the tag *To review* (an eye and the word), a tinted background, *Review* for
 * reviewers (`canReview`, the panel in the slot `review`), *Waiting for review* for the others; reviewed – *✓ Reviewed by …,
 * date*, the reviewer's note when expanded, *Reopen review* for managers (`canReopen`).
 */
const props = defineProps<{
  report: Stored<StatusReportRow>
  type: ReportTypeRow | undefined
  author: string
  attachments: number
  files: readonly MarkdownFile[]
  open: boolean
  canChange: boolean
  canDelete: boolean
  /** The item's type: a project's report shows its milestones. */
  itemType?: ItemType
  /** The user reviews the item's reports (edit access) – the *Review* button. */
  canReview?: boolean
  /** A manager reopens a review. */
  canReopen?: boolean
  /** Who reviewed it (a name), once reviewed. */
  reviewer?: string | null
  /** The review panel is open (the slot `review`). */
  reviewing?: boolean
}>()
const emit = defineEmits<{ toggle: []; edit: []; delete: []; review: []; reopen: [] }>()

const bodyId = useId()
const tag = computed(() => levelTag(props.report.level))
const attention = computed(() => props.type?.needsAttention === true)
const icon = computed(() => `pi ${props.type?.icon ?? 'pi-megaphone'}`)
// Changed after it was written (the History has every change) – not by its review; the server's rev, or a change not
// synced yet.
const toReview = computed(() => reviewStateOf(props.report) === 'pending')
const reviews = computed(() => (props.report.reviewState === 'reviewed' && props.report.reviewedAt ? 1 : 0))
const edited = computed(
  () =>
    props.report.rev > 1 + reviews.value ||
    (!!props.report._local?.pending && props.report._local.serverRev !== null && toReview.value),
)
</script>

<template>
  <article
    class="report"
    :class="{ attention, open, 'to-review': toReview }"
    :style="{ '--report-color': type?.color ?? 'var(--pgpm-muted)' }"
    :data-testid="`report-${report.id}`"
    :aria-labelledby="`${bodyId}-title`"
  >
    <div class="line">
      <Tag
        v-if="toReview"
        icon="pi pi-eye"
        value="To review"
        severity="info"
        class="review-tag"
        data-testid="report-to-review"
      />
      <span v-else-if="report.reviewState" class="reviewed muted" data-testid="report-reviewed"
        ><i class="pi pi-check-circle" aria-hidden="true" /> Reviewed{{ reviewer ? ` by ${reviewer}` : ''
        }}{{ report.reviewedAt ? `, ${formatDay(report.reviewedAt.slice(0, 10))}` : '' }}</span
      >
      <span class="type">
        <i :class="icon" aria-hidden="true" />
        <span>{{ type?.name ?? 'Report' }}</span>
        <span v-if="attention" class="sr-only">(needs attention)</span>
      </span>
      <span class="muted">· {{ formatDay(report.occurredOn) }} · {{ author }}</span>
      <span v-if="edited" v-tooltip.bottom="`Edited ${formatAbsolute(report.updatedAt)}`" class="muted edited"
        >· edited</span
      >
      <span class="spacer" />
      <Button
        v-if="toReview && canReview && !reviewing"
        label="Review"
        icon="pi pi-eye"
        size="small"
        data-testid="report-review-button"
        @click="emit('review')"
      />
      <small v-else-if="toReview && !canReview" class="muted waiting">Waiting for review</small>
      <Tag v-if="report._local?.pending" icon="pi pi-cloud-upload" value="Not synced yet" severity="secondary" />
      <Tag v-if="tag" :value="tag.label" :severity="tag.severity" />
    </div>
    <h3 :id="`${bodyId}-title`" class="title">{{ report.title }}</h3>
    <div class="summary-line">
      <p class="summary">{{ report.summary }}</p>
      <span
        v-if="attachments"
        class="muted count"
        :aria-label="`${attachments} attachment${attachments === 1 ? '' : 's'}`"
      >
        <i class="pi pi-paperclip" aria-hidden="true" /> {{ attachments }}
      </span>
      <Button
        :icon="open ? 'pi pi-angle-up' : 'pi pi-angle-down'"
        text
        rounded
        size="small"
        severity="secondary"
        :aria-expanded="open"
        :aria-controls="bodyId"
        :aria-label="open ? `Fold ${report.title}` : `Show all of ${report.title}`"
        @click="emit('toggle')"
      />
    </div>
    <ReportOutcome v-if="itemType === 'project'" :report="report" :item-type="itemType" />
    <slot v-if="reviewing" name="review" />
    <div v-if="open" :id="bodyId" class="body">
      <MarkdownView v-if="report.body" :source="report.body" :files="files" />
      <p v-else class="muted empty">No long description.</p>
      <blockquote v-if="!toReview && report.reviewNote" class="review-note" data-testid="report-review-note">
        <span class="muted">Review note{{ reviewer ? ` by ${reviewer}` : '' }}:</span> {{ report.reviewNote }}
      </blockquote>
      <AttachmentsPanel v-if="attachments" :item-id="report.itemId" :report-id="report.id" :can-edit="false" />
      <div v-if="canChange || canDelete || (canReopen && !toReview && report.reviewState)" class="actions">
        <Button v-if="canChange" label="Edit" icon="pi pi-pencil" size="small" text @click="emit('edit')" />
        <Button
          v-if="canReopen && !toReview && report.reviewState"
          label="Reopen review"
          icon="pi pi-replay"
          size="small"
          text
          severity="secondary"
          data-testid="report-reopen"
          @click="emit('reopen')"
        />
        <Button
          v-if="canDelete"
          label="Delete"
          icon="pi pi-trash"
          size="small"
          text
          severity="danger"
          @click="emit('delete')"
        />
      </div>
    </div>
  </article>
</template>

<style scoped>
.report {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-1);
  padding: var(--pgpm-space-3) var(--pgpm-space-4);
  border-left: 3px solid transparent;
}

.report.attention {
  border-left-color: var(--pgpm-warn);
}

/* To review (doc 21 §4.3): tinted, the title bold – with the tag, never colour alone. */
.report.to-review {
  background: color-mix(in srgb, var(--p-primary-color) 6%, var(--pgpm-panel));
}

.reviewed {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-1);
}

.reviewed .pi {
  color: var(--pgpm-ok);
}

.waiting {
  font-style: italic;
}

.review-note {
  margin: 0;
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  border-left: 3px solid var(--pgpm-ok);
  background: var(--pgpm-ok-soft);
  white-space: pre-line;
}

.line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--pgpm-space-1) var(--pgpm-space-2);
  font-size: 0.9286rem;
}

.type {
  display: inline-flex;
  align-items: center;
  gap: var(--pgpm-space-1);
  font-weight: 600;
}

.type .pi {
  color: var(--report-color);
}

.attention .type {
  color: var(--pgpm-warn);
}

.spacer {
  flex: 1;
}

.title {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
}

.summary-line {
  display: flex;
  align-items: flex-start;
  gap: var(--pgpm-space-2);
}

.summary {
  flex: 1;
  margin: 0;
  white-space: pre-line;
}

.count {
  white-space: nowrap;
  padding-top: 0.25rem;
}

.body {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-3);
  padding-top: var(--pgpm-space-2);
}

.empty {
  margin: 0;
}

.actions {
  display: flex;
  gap: var(--pgpm-space-2);
}
</style>
