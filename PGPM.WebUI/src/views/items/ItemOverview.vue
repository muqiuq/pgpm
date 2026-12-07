<script setup lang="ts">
import Button from 'primevue/button'
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import EmptyState from '@/components/EmptyState.vue'
import AttachmentsPanel from '@/components/files/AttachmentsPanel.vue'
import AssignmentsPanel from '@/components/items/AssignmentsPanel.vue'
import CommentsPanel from '@/components/comments/CommentsPanel.vue'
import CoverImagePanel from '@/components/items/CoverImagePanel.vue'
import ItemDetailsPanel from '@/components/items/ItemDetailsPanel.vue'
import ItemSections from '@/components/items/ItemSections.vue'
import StatusLineBox from '@/components/items/StatusLineBox.vue'
import LatestReportLine from '@/components/reports/LatestReportLine.vue'
import MarkdownView from '@/components/markdown/MarkdownView.vue'
import SubtaskList from '@/components/tasks/SubtaskList.vue'
import { itemTypes } from '@/domain/itemTypes'
import { localDb } from '@/local/db'
import { ancestorsOf } from '@/local/tasks'
import { useLive } from '@/local/useLive'
import { useMarkdownFiles } from '@/local/files'
import { mayWriteReports, reportOnRoute } from '@/local/reports'
import { allowsAccess, type ItemRow, type ItemShareRow, type Stored } from '@/local/rows'

/**
 * An item's *Overview* tab (docs/01 §4.4, §7–§10): a project's status line above it all (doc 10), the latest status
 * report in a line (doc 16 §2.1) beside *Report on this …* for whoever may report (doc 20 §4.1: the primary button with
 * *report* access only, a text button for editors; a project's status line box offers it instead while it has no
 * line), the description rendered with *Edit* to its editing page, the sections of ideas and projects (`ItemSections`,
 * the `#sections` slot's default), the attachments; beside it the right column's panels (doc 32 §3.3): the details
 * (`ItemDetailsPanel`), the latest comments (`CommentsPanel`, doc 32 §4.1), the cover image and the assigned persons.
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
const files = useMarkdownFiles(() => props.item.id)
const info = computed(() => itemTypes[props.item.type])
/** *Report on this …* (doc 20 §4.1): everyone who may report; the primary button for those who may only report. */
const mayReport = computed(() => mayWriteReports(props.item) && !props.item.deleted)
const reportOnly = computed(() => mayReport.value && !allowsAccess(props.item.access, 'edit'))
const boxOffersReport = computed(() => props.item.type === 'project' && reportOnly.value && !props.item.statusLine)
const reportOn = () => router.push(reportOnRoute(props.item, route.fullPath))
const ancestors = useLive(
  () => ancestorsOf(localDb(), props.item),
  [] as Stored<ItemRow>[],
  () => props.item.parentItemId ?? '',
)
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
      <!-- doc 32 §7.1: a task's subtasks, as deep as decision #13 allows. -->
      <SubtaskList v-if="item.type === 'task'" :task="item" :depth="ancestors.value.value.length" />
      <AttachmentsPanel :item-id="item.id" :can-edit="canEdit" />
    </div>
    <div class="column">
      <ItemDetailsPanel :item="item" :can-edit="canEdit" :shares="shares" :converted="converted" :origins="origins" />
      <CommentsPanel :item="item" />
      <CoverImagePanel :item-id="item.id" :image-file-id="item.imageFileId" :can-edit="canEdit" />
      <!-- doc 32 §9.1: a meeting note's persons are its attendees. -->
      <AssignmentsPanel
        :item-id="item.id"
        :can-edit="canEdit"
        :title="item.type === 'meeting' ? 'Attendees' : undefined"
      />
    </div>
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
</style>
