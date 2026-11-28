<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import Dialog from 'primevue/dialog'
import { computed } from 'vue'
import { historyApi, type HistoryChange, type RevisionField } from '@/api/sync'
import DiffView from '@/components/DiffView.vue'
import ErrorState from '@/components/ErrorState.vue'
import { lineDiff } from '@/components/markdown/lineDiff'
import { formatDate } from '@/domain/fields/renderValue'
import { jsonEqual } from '@/local/outbox'
import { formatValue, type Refs } from '@/views/items/historyText'

/**
 * A submitted revision of a section (doc 17 §2.4, decision #11), online from the History: *Show revision* – the whole
 * section as submitted –, or *Compare with …* – what changed since the revision before it, of any person: old → new per
 * field, long texts as the History's diff.
 */
const props = defineProps<{ requestId: string | null; mode: 'show' | 'compare' }>()
const visible = defineModel<boolean>('visible', { default: false })

const query = useQuery({
  queryKey: computed(() => ['history-revision', props.requestId]),
  queryFn: () => historyApi.revision(props.requestId!),
  enabled: computed(() => visible.value && !!props.requestId),
})
const data = computed(() => query.data.value ?? null)
const refs = computed<Refs>(() => data.value?.refs ?? {})

/** A field as a History change, so that its values read as everywhere in the History. */
const asChange = (f: RevisionField): HistoryChange =>
  ({ field: 'value', label: f.label, type: f.type, config: f.config ?? {}, old: null, new: null }) as HistoryChange

const long = (f: RevisionField, ...values: unknown[]) =>
  f.type === 'markdown' ||
  f.type === 'textarea' ||
  values.some((v) => typeof v === 'string' && (v.length > 80 || v.includes('\n')))
const text = (value: unknown) =>
  typeof value === 'string' ? value : value === null || value === undefined ? '' : JSON.stringify(value)
const label = (f: RevisionField) =>
  f.deleted ? `${f.label} (deleted)` : f.archived ? `${f.label} (archived)` : f.label

const shown = computed(() =>
  (data.value?.fields ?? []).map((f) => {
    const value = data.value?.revision.values[f.id] ?? null
    return { field: f, value, long: long(f, value), text: formatValue(asChange(f), value, refs.value) }
  }),
)
const changed = computed(() => {
  const d = data.value
  if (!d?.previous) return []
  return d.fields.flatMap((f) => {
    const before = d.previous!.values[f.id] ?? null
    const after = d.revision.values[f.id] ?? null
    if (jsonEqual(before, after)) return []
    const isLong = long(f, before, after)
    return [
      {
        field: f,
        from: formatValue(asChange(f), before, refs.value),
        to: formatValue(asChange(f), after, refs.value),
        diff: isLong ? lineDiff(text(before), text(after)) : null,
      },
    ]
  })
})

const header = computed(() => {
  const d = data.value
  if (!d) return props.mode === 'show' ? 'Revision' : 'Compare revisions'
  return props.mode === 'show'
    ? `${d.section} · revision ${d.revision.revision}`
    : `${d.section} · revision ${d.revision.revision} compared with ${d.previous?.revision ?? d.revision.revision - 1}`
})
const byline = (r: { person: string; requester: string; submittedAt: string; revision: number }) =>
  `Revision ${r.revision}: submitted by ${r.person} on ${formatDate(r.submittedAt.slice(0, 10))} for ${r.requester}'s request`
</script>

<template>
  <Dialog v-model:visible="visible" :header="header" modal :style="{ width: 'min(44rem, 100vw)' }">
    <ErrorState v-if="query.isError.value" :error="query.error.value" what="revision" @retry="query.refetch()" />
    <p v-else-if="!data" class="muted">Loading the revision…</p>
    <div v-else class="revision" data-testid="revision-view">
      <p class="muted">{{ byline(data.revision) }}</p>
      <p v-if="mode === 'compare' && data.previous" class="muted">{{ byline(data.previous) }}</p>
      <dl v-if="mode === 'show'" class="facts">
        <template v-for="row in shown" :key="row.field.id">
          <dt>{{ label(row.field) }}</dt>
          <dd :class="{ long: row.long }">{{ row.long ? text(row.value) || '–' : row.text }}</dd>
        </template>
      </dl>
      <template v-else>
        <p v-if="!data.previous" class="muted">The first revision: there is nothing before it to compare with.</p>
        <p v-else-if="!changed.length" class="muted">No value changed.</p>
        <ul v-else class="changes">
          <li v-for="row in changed" :key="row.field.id">
            <span class="strong">{{ label(row.field) }}</span>
            <template v-if="row.diff">
              <span class="muted"> changed</span>
              <DiffView :diff="row.diff" class="diff" />
            </template>
            <span v-else> {{ row.from }} → {{ row.to }}</span>
          </li>
        </ul>
      </template>
    </div>
  </Dialog>
</template>

<style scoped>
.revision {
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.revision p {
  margin: 0;
}

.long {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.changes {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--pgpm-space-2);
}

.diff {
  margin-top: var(--pgpm-space-1);
}
</style>
