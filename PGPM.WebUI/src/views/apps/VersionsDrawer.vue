<script setup lang="ts">
import Button from 'primevue/button'
import Drawer from 'primevue/drawer'
import Message from 'primevue/message'
import { useQuery } from '@tanstack/vue-query'
import { computed, defineAsyncComponent, ref } from 'vue'
import { appKeys, appsApi, type AppVersionItem } from '@/api/apps'
import ErrorState from '@/components/ErrorState.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { useActions } from '@/composables/useActions'
import { engine } from '@/local/boot'
import { useOnline } from '@/local/lookups'

const MonacoDiff = defineAsyncComponent(() => import('@/components/markdown/MonacoDiff.vue'))

/**
 * An app's versions (docs/25-apps.md §7.5), online: number, when, who, how (*You*, *AI*, *Restored*, *Package*), the one-line
 * summary. A version opens against the current code in Monaco's diff; *Restore* writes it back as a new version.
 * Offline it says so instead of an empty list (doc 28 S1); a failed load shows its error with *Retry*.
 */
const props = defineProps<{ appId: string; current: string; canEdit: boolean }>()
const visible = defineModel<boolean>('visible', { default: false })

const { done } = useActions()
const online = useOnline()
const versions = useQuery({
  queryKey: computed(() => appKeys.versions(props.appId)),
  queryFn: () => appsApi.versions(props.appId),
  enabled: visible,
})
const open = ref<AppVersionItem | null>(null)
const code = ref<string | null>(null)
const codeError = ref<unknown>(null)

// As the API spells them (AppChangeVia).
const sourceLabel: Record<string, string> = {
  ui: 'Saved',
  ai: 'AI',
  restore: 'Restored',
  package: 'Package',
  mcp: 'Assistant (MCP)',
}

async function show(v: AppVersionItem) {
  open.value = v
  code.value = null
  codeError.value = null
  try {
    const answer = await appsApi.version(props.appId, v.n)
    if (open.value === v) code.value = answer.code
  } catch (e) {
    if (open.value === v) codeError.value = e
  }
}

async function restore(v: AppVersionItem) {
  const ok = await done(() => appsApi.restore(props.appId, v.n), {
    success: `v${v.n} restored as a new version`,
    failure: 'Not restored',
    invalidate: [appKeys.versions(props.appId)],
  })
  if (ok && !engine.isLive) void engine.syncNow()
}
</script>

<template>
  <Drawer
    v-model:visible="visible"
    position="right"
    header="Versions"
    :style="{ width: 'min(64rem, 100vw)' }"
    data-testid="app-versions"
  >
    <Message v-if="!online" severity="secondary" :closable="false" data-testid="offline-hint">
      Available online only: an app's versions are kept on the server.
    </Message>
    <ErrorState
      v-else-if="versions.isError.value"
      :error="versions.error.value"
      what="the versions"
      @retry="versions.refetch()"
    />
    <p v-else-if="versions.isPending.value" class="muted">Loading…</p>
    <div v-else class="versions">
      <ul class="list">
        <li v-for="v in versions.data.value ?? []" :key="v.n" :class="{ active: open?.n === v.n }">
          <button type="button" class="pick" @click="show(v)">
            <strong>v{{ v.n }}</strong>
            <span class="tag">{{ sourceLabel[v.source] ?? v.source }}</span>
            <span class="muted ellipsis">{{ v.summary }}</span>
            <small class="muted"
              >{{ v.userName ?? 'Someone' }} · <RelativeTime :value="v.createdAt" /> · {{ v.lines }} lines</small
            >
          </button>
          <Button v-if="canEdit" label="Restore" size="small" text :disabled="!online" @click="restore(v)" />
        </li>
      </ul>
      <div class="diff">
        <p v-if="!open" class="muted">Choose a version to see it against the current code.</p>
        <ErrorState v-else-if="codeError" :error="codeError" :what="`v${open.n}`" @retry="show(open)" />
        <p v-else-if="code === null" class="muted">Loading…</p>
        <MonacoDiff v-else :original="code" :modified="current" :original-label="`v${open.n}`" modified-label="Now" />
      </div>
    </div>
  </Drawer>
</template>

<style scoped>
.versions {
  display: grid;
  grid-template-columns: minmax(14rem, 18rem) 1fr;
  gap: 1rem;
  height: 100%;
}

.list {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow-y: auto;
}

.list li {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  border-bottom: 1px solid var(--pgpm-border);
}

.list li.active {
  background: var(--p-highlight-background);
}

.pick {
  all: unset;
  cursor: pointer;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  padding: 0.5rem;
  min-width: 0;
}

.pick:focus-visible {
  outline: 2px solid var(--p-primary-color);
}

.tag {
  font-size: 0.75rem;
  color: var(--pgpm-muted);
}

.diff {
  min-height: 24rem;
}
</style>
