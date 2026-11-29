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
import type { ItemType, ReportTypeRow, StatusReportRow, Stored } from '@/local/rows'
import { formatDay } from '@/views/items/itemList'

/**
 * A status report (doc 16 §2.1), folded and expanded: the type (icon, colour, name), when it happened, its author, the
 * level tag for cleared users (docs/14), the title and short description, the number of attachments, and *edited* with
 * the last change; types that need attention are highlighted; a project's report says which milestones it completed and
 * which criteria it met (doc 20 §4.3). Expanded, the long description rendered and the attachments (preview and download
 * as an item's), with *Edit* and *Delete* where the user may.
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
}>()
const emit = defineEmits<{ toggle: []; edit: []; delete: [] }>()

const bodyId = useId()
const tag = computed(() => levelTag(props.report.level))
const attention = computed(() => props.type?.needsAttention === true)
const icon = computed(() => `pi ${props.type?.icon ?? 'pi-megaphone'}`)
// Changed after it was written (the History has every change); the server's rev, or a change not synced yet.
const edited = computed(
  () => props.report.rev > 1 || (props.report._local?.pending && props.report._local.serverRev !== null),
)
</script>

<template>
  <article
    class="report"
    :class="{ attention, open }"
    :style="{ '--report-color': type?.color ?? 'var(--pgpm-muted)' }"
    :data-testid="`report-${report.id}`"
    :aria-labelledby="`${bodyId}-title`"
  >
    <div class="line">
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
    <div v-if="open" :id="bodyId" class="body">
      <MarkdownView v-if="report.body" :source="report.body" :files="files" />
      <p v-else class="muted empty">No long description.</p>
      <AttachmentsPanel v-if="attachments" :item-id="report.itemId" :report-id="report.id" :can-edit="false" />
      <div v-if="canChange || canDelete" class="actions">
        <Button v-if="canChange" label="Edit" icon="pi pi-pencil" size="small" text @click="emit('edit')" />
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
