<script setup lang="ts">
import Button from 'primevue/button'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ApiError } from '@/api/client'
import InlineField from '@/components/InlineField.vue'
import { useNow } from '@/composables/useNow'
import { formatAbsolute, formatDayTime, formatRelative } from '@/format'
import { useOnline, useUserPersons } from '@/local/lookups'
import { announceEditing, useEditors } from '@/local/presence'
import { repo } from '@/local/repo'
import type { ItemRow, Stored } from '@/local/rows'
import { useSession } from '@/stores/session'

/**
 * A project's status line (doc 10 §2): one line of free text on where it stands – not its status, the lifecycle state –,
 * in a box above the description (the project's page, a map's side panel). Below the text who wrote it and when, as the
 * server recorded it; a change not synced yet says so instead. Edited inline (`InlineField`, 200 characters) with *edit*
 * access, offline too (a patch of the local data); while the editor is open the others see *… is editing* (the target
 * `status_line`), and this box shows who else is. Without a line, editors see *No status line yet* with *Add*; a user who
 * may only report sees it with *Report on this project* (`canReport`, doc 20 §4.1: a report sets the line); readers see
 * nothing.
 */
const props = defineProps<{ item: Stored<ItemRow>; canEdit: boolean; canReport?: boolean }>()
const emit = defineEmits<{ report: [] }>()

const MAX_STATUS_LINE = 200

const session = useSession()
const online = useOnline()
const people = useUserPersons()
const now = useNow()
const editors = useEditors(() => props.item.id, {
  target: 'status_line',
  me: () => (session.user ? { id: session.user.id, name: session.user.displayName } : null),
})

const field = ref<InstanceType<typeof InlineField> | null>(null)
const open = ref(false)
const line = computed(() => props.item.statusLine ?? null)
const author = computed(() => people.nameOf(props.item.statusLineChangedBy, 'Someone'))
const at = computed(() => props.item.statusLineChangedAt ?? null)
/** Changed on this device and not accepted yet: who and when are the server's, so they wait for it. */
const unsynced = computed(() => {
  const local = props.item._local
  return !!local?.pending && (!local.base || local.base.statusLine !== props.item.statusLine)
})

function invalid(message: string): never {
  throw new ApiError(400, { code: 'validation_failed', errors: { statusLine: [message] } })
}

/** As the server checks it: one line of 1 to 200 characters; an empty text removes the line. */
async function save(value: unknown) {
  const next = typeof value === 'string' ? value.trim() : ''
  if (next.length > MAX_STATUS_LINE) invalid(`At most ${MAX_STATUS_LINE} characters.`)
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(next)) invalid('One line, without line breaks.')
  await repo.patch('items', props.item.id, { statusLine: next || null })
}

let stopAnnouncing: (() => void) | null = null
watch([open, online], ([isOpen, isOnline]) => {
  if (isOpen && isOnline && !stopAnnouncing) stopAnnouncing = announceEditing(props.item.id, 'status_line')
  if ((!isOpen || !isOnline) && stopAnnouncing) {
    stopAnnouncing()
    stopAnnouncing = null
  }
})
onBeforeUnmount(() => stopAnnouncing?.())
</script>

<template>
  <div
    v-if="line || canEdit || canReport"
    class="status-line-box"
    :class="{ empty: !line }"
    role="group"
    aria-label="Status line"
    data-testid="status-line"
  >
    <span class="dot" aria-hidden="true" />
    <div class="body">
      <InlineField
        ref="field"
        :value="line"
        :save="save"
        field="statusLine"
        label="Status line"
        placeholder="No status line yet"
        :readonly="!canEdit"
        :maxlength="MAX_STATUS_LINE"
        @editing="(v: boolean) => (open = v)"
      />
      <small v-if="!line && !canEdit" class="muted">
        Where the project stands, in one line: a status report can set it.
      </small>
      <small v-else-if="open || !line" class="muted">
        Where the project stands, in one line. Its status is the lifecycle state.
      </small>
      <small v-else-if="unsynced" class="muted">
        <i class="pi pi-cloud-upload" aria-hidden="true" /> Not synced yet
      </small>
      <small v-else-if="at" class="muted">
        {{ author }} ·
        <time :datetime="at" :title="`${formatRelative(at, now)} · ${formatAbsolute(at)}`">{{
          formatDayTime(at)
        }}</time>
      </small>
      <small v-for="e in editors" :key="e.userId ?? e.userName" class="muted editing">
        <i class="pi pi-pencil" aria-hidden="true" /> {{ e.userName }} is editing
      </small>
    </div>
    <Button
      v-if="canEdit && !line && !open"
      label="Add"
      icon="pi pi-plus"
      size="small"
      text
      aria-label="Add status line"
      @click="field?.begin()"
    />
    <Button
      v-else-if="canReport && !canEdit && !line"
      label="Report on this project"
      icon="pi pi-megaphone"
      size="small"
      data-testid="report-on"
      @click="emit('report')"
    />
  </div>
</template>

<style scoped>
.status-line-box {
  display: flex;
  align-items: flex-start;
  gap: var(--pgpm-space-2);
  padding: var(--pgpm-space-2) var(--pgpm-space-3);
  background: var(--pgpm-panel);
  border: 1px solid var(--pgpm-border);
  border-left: 3px solid var(--p-primary-color);
  border-radius: var(--p-border-radius-md);
}

.status-line-box.empty {
  border-left-color: var(--pgpm-border);
}

.dot {
  flex: none;
  width: 0.5rem;
  height: 0.5rem;
  margin-top: 0.6rem;
  border-radius: 50%;
  background: var(--p-primary-color);
}

.empty .dot {
  background: var(--pgpm-none);
}

.body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

/* The whole line, wrapped where it is narrow: it is what a reader came for. */
.body :deep(.shown .text) {
  white-space: normal;
  overflow-wrap: anywhere;
}

.body :deep(.shown:not(.empty) .text) {
  font-weight: 600;
}

.editing .pi {
  font-size: 0.75rem;
}
</style>
