<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Drawer from 'primevue/drawer'
import InputText from 'primevue/inputtext'
import ProgressBar from 'primevue/progressbar'
import SelectButton from 'primevue/selectbutton'
import { computed, ref, watch } from 'vue'
import EmptyState from '@/components/EmptyState.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { useActions } from '@/composables/useActions'
import { localDb } from '@/local/db'
import { useUserPersons } from '@/local/lookups'
import { repo } from '@/local/repo'
import { useLive } from '@/local/useLive'
import { STORAGE, type StorageScope } from './sandbox/app'
import type { StorageRow } from './storage'

/**
 * An app's storage (docs/29-app-storage.md §7.1): *Shared* and *Mine*, each with its usage, its collections and their
 * entries – key, value (shortened; the whole one formatted on a click), and for shared entries who wrote it when.
 * Anyone who uses the app reads the shared entries; *Manage* deletes and clears them (S6). One's own entries are one's
 * own to delete. It reads the device, so it works offline; deletions go through the outbox.
 */
const props = defineProps<{ appId: string; appName: string; canManage: boolean; userId: string | null }>()
const visible = defineModel<boolean>('visible', { default: false })

const PAGE = 100
const { ask, done } = useActions()
const users = useUserPersons()

const rows = useLive(
  async () =>
    ((await localDb().synced('app_records').where('appId').equals(props.appId).toArray()) as unknown as StorageRow[])
      .filter((r) => !r.deleted && (r.userId === null || r.userId === props.userId))
      .sort((a, b) =>
        a.collection === b.collection ? a.key.localeCompare(b.key) : a.collection.localeCompare(b.collection),
      ),
  [] as StorageRow[],
  () => props.appId,
)

const scope = ref<StorageScope>('shared')
const scopes = [
  { label: 'Shared', value: 'shared' },
  { label: 'Mine', value: 'mine' },
]
const inScope = computed(() => rows.value.value.filter((r) => (r.userId === null) === (scope.value === 'shared')))
const usage = computed(() => {
  const room = STORAGE[scope.value]
  const bytes = inScope.value.reduce((sum, r) => sum + JSON.stringify(r.value ?? null).length, 0)
  return { entries: inScope.value.length, bytes, maxEntries: room.entries, maxBytes: room.bytes }
})
const percent = computed(() =>
  Math.min(
    100,
    Math.round(Math.max(usage.value.entries / usage.value.maxEntries, usage.value.bytes / usage.value.maxBytes) * 100),
  ),
)
const collections = computed(() => {
  const counts = new Map<string, number>()
  for (const r of inScope.value) counts.set(r.collection, (counts.get(r.collection) ?? 0) + 1)
  return [...counts].map(([name, count]) => ({ name, count }))
})
const chosen = ref<string | null>(null)
watch([collections, scope], () => {
  if (!collections.value.some((c) => c.name === chosen.value)) chosen.value = collections.value[0]?.name ?? null
})
const search = ref('')
const page = ref(0)
watch([chosen, search, scope], () => (page.value = 0))
const entries = computed(() => {
  const q = search.value.trim().toLowerCase()
  return inScope.value.filter(
    (r) =>
      r.collection === chosen.value &&
      (!q ||
        r.key.toLowerCase().includes(q) ||
        JSON.stringify(r.value ?? null)
          .toLowerCase()
          .includes(q)),
  )
})
const shown = computed(() => entries.value.slice(page.value * PAGE, (page.value + 1) * PAGE))
const pages = computed(() => Math.max(1, Math.ceil(entries.value.length / PAGE)))

/** Deleting here: one's own entries always, shared ones with *Manage*. */
const mayDelete = computed(() => scope.value === 'mine' || props.canManage)

const short = (value: unknown) => {
  const text = JSON.stringify(value ?? null)
  return text.length > 120 ? `${text.slice(0, 119)}…` : text
}
const size = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : bytes >= 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${bytes} B`

const opened = ref<StorageRow | null>(null)

async function removeAll(list: readonly StorageRow[], what: string, sure: string | null) {
  if (!list.length) return
  if (sure && !(await ask(sure, 'The app’s users lose these entries; this can’t be undone.'))) return
  await done(
    () =>
      repo.transaction(async (tx) => {
        for (const r of list) await tx.remove('app_records', r.id)
      }),
    { success: what },
  )
}

const removeOne = (r: StorageRow) => removeAll([r], 'Entry deleted', null)
const clearCollection = () =>
  removeAll(
    inScope.value.filter((r) => r.collection === chosen.value),
    'Collection cleared',
    `Clear the collection “${chosen.value}” (${collections.value.find((c) => c.name === chosen.value)?.count ?? 0} entries)?`,
  )
const clearAll = () =>
  removeAll(
    inScope.value,
    'Storage cleared',
    scope.value === 'shared'
      ? `Clear all of ${props.appName}’s shared storage (${inScope.value.length} entries)?`
      : `Clear all your entries in ${props.appName} (${inScope.value.length})?`,
  )

/** *Export JSON*: the scope's collections as `{ collection: { key: value } }`. */
function exportJson() {
  const out: Record<string, Record<string, unknown>> = {}
  for (const r of inScope.value) (out[r.collection] ??= {})[r.key] = r.value
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${props.appName.replace(/[^\w-]+/g, '-')}-${scope.value}-storage.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
const mayExport = computed(() => scope.value === 'mine' || props.canManage)
</script>

<template>
  <Drawer
    v-model:visible="visible"
    position="right"
    header="Storage"
    :style="{ width: 'min(56rem, 100vw)' }"
    data-testid="app-storage"
  >
    <div class="storage">
      <SelectButton v-model="scope" :options="scopes" option-label="label" option-value="value" :allow-empty="false" />
      <div class="usage" data-test="storage-usage">
        <ProgressBar :value="percent" :show-value="false" style="height: 0.4rem" :aria-label="`${percent}% used`" />
        <span class="muted">
          {{ usage.entries.toLocaleString() }} of {{ usage.maxEntries.toLocaleString() }} entries ·
          {{ size(usage.bytes) }} of {{ size(usage.maxBytes) }}
        </span>
      </div>
      <p class="muted hint">
        {{
          scope === 'shared'
            ? 'What every user of this app sees and writes.'
            : 'What only you have in this app; nobody else sees it.'
        }}
      </p>

      <EmptyState
        v-if="!collections.length"
        icon="pi pi-database"
        :title="scope === 'shared' ? 'No shared entries yet' : 'You have no entries here yet'"
        text="The app writes them with pgpm.shared() and pgpm.mine()."
      />
      <div v-else class="body">
        <nav class="collections" aria-label="Collections">
          <button
            v-for="c in collections"
            :key="c.name"
            type="button"
            class="collection"
            :class="{ active: c.name === chosen }"
            :aria-current="c.name === chosen ? 'true' : undefined"
            @click="chosen = c.name"
          >
            <span>{{ c.name }}</span>
            <span class="muted">{{ c.count }}</span>
          </button>
        </nav>
        <section class="entries">
          <div class="tools">
            <InputText v-model="search" placeholder="Search keys and values" size="small" aria-label="Search" />
            <Button
              v-if="mayDelete"
              label="Clear collection"
              icon="pi pi-eraser"
              size="small"
              text
              severity="danger"
              data-button="clear-collection"
              @click="clearCollection"
            />
          </div>
          <table class="list">
            <thead>
              <tr>
                <th scope="col">Key</th>
                <th scope="col">Value</th>
                <th v-if="scope === 'shared'" scope="col">By</th>
                <th v-if="mayDelete" scope="col"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in shown" :key="r.id">
                <td class="key">{{ r.key }}</td>
                <td>
                  <button type="button" class="value" :title="'Show the whole value'" @click="opened = r">
                    <code>{{ short(r.value) }}</code>
                  </button>
                </td>
                <td v-if="scope === 'shared'" class="by">
                  {{ users.nameOf(r.updatedBy ?? r.createdBy) }}
                  <RelativeTime v-if="r.updatedAt" :value="r.updatedAt" class="muted" />
                </td>
                <td v-if="mayDelete">
                  <Button
                    icon="pi pi-trash"
                    size="small"
                    text
                    rounded
                    severity="danger"
                    :aria-label="`Delete ${r.key}`"
                    @click="removeOne(r)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="!entries.length" class="muted">Nothing matches.</p>
          <div v-if="pages > 1" class="pager">
            <Button
              icon="pi pi-chevron-left"
              text
              size="small"
              aria-label="Previous page"
              :disabled="page === 0"
              @click="page--"
            />
            <span class="muted">{{ page + 1 }} / {{ pages }}</span>
            <Button
              icon="pi pi-chevron-right"
              text
              size="small"
              aria-label="Next page"
              :disabled="page >= pages - 1"
              @click="page++"
            />
          </div>
        </section>
      </div>

      <div v-if="collections.length" class="footer">
        <Button v-if="mayExport" label="Export JSON" icon="pi pi-download" size="small" outlined @click="exportJson" />
        <Button
          v-if="mayDelete"
          label="Clear all"
          icon="pi pi-trash"
          size="small"
          outlined
          severity="danger"
          data-button="clear-all"
          @click="clearAll"
        />
      </div>
    </div>

    <Dialog
      :visible="opened !== null"
      modal
      :header="opened ? `${opened.collection} · ${opened.key}` : ''"
      :style="{ width: 'min(40rem, 95vw)' }"
      @update:visible="(v: boolean) => !v && (opened = null)"
    >
      <pre class="json">{{ opened ? JSON.stringify(opened.value, null, 2) : '' }}</pre>
    </Dialog>
  </Drawer>
</template>

<style scoped>
.storage {
  display: grid;
  gap: var(--pgpm-space-3);
}

.usage {
  display: grid;
  gap: var(--pgpm-space-1);
}

.hint {
  margin: 0;
}

.body {
  display: grid;
  grid-template-columns: minmax(9rem, 14rem) 1fr;
  gap: var(--pgpm-space-3);
}

@media (max-width: 40rem) {
  .body {
    grid-template-columns: 1fr;
  }
}

.collections {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.collection {
  display: flex;
  justify-content: space-between;
  gap: var(--pgpm-space-2);
  padding: var(--pgpm-space-1) var(--pgpm-space-2);
  border: 0;
  border-radius: var(--p-border-radius-sm);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.collection:hover,
.collection.active {
  background: var(--p-highlight-background);
}

.entries {
  display: grid;
  gap: var(--pgpm-space-2);
  min-width: 0;
}

.tools,
.pager,
.footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--pgpm-space-2);
}

.list {
  width: 100%;
  border-collapse: collapse;
}

.list th,
.list td {
  padding: var(--pgpm-space-1) var(--pgpm-space-2);
  border-bottom: 1px solid var(--p-content-border-color);
  text-align: left;
  vertical-align: top;
}

.key {
  overflow-wrap: anywhere;
}

.value {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.value code {
  overflow-wrap: anywhere;
}

.by {
  display: grid;
  white-space: nowrap;
}

.json {
  margin: 0;
  overflow: auto;
  max-height: 60vh;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
