<script setup lang="ts">
import Button from 'primevue/button'
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import AppScreen from '@/apps/AppScreen.vue'
import { aiAccess } from '@/apps/aiAccess'
import { DeviceScreenCache, UserSettingsValuesStore, deviceAppStorage } from '@/apps/deviceStores'
import { useLiveUi } from '@/apps/liveUi'
import { AppRunner } from '@/apps/runner'
import type { DatasetName } from '@/apps/sandbox/app'
import EmptyState from '@/components/EmptyState.vue'
import { AppDatasets, datasetUserOf } from '@/local/appData'
import { localDb } from '@/local/db'
import type { AppRow } from '@/local/rows'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'

/**
 * An app's screen on its own (docs/25-apps.md §6.5): a pinned app's tab on the *Dashboard*. It runs as on its page – the last
 * screen at once, then live –; proposals and the code are its page's (*Open*).
 */
const props = defineProps<{ appId: string }>()
const session = useSession()
const live = useLive(
  async () => ((await localDb().synced('apps').get(props.appId)) as unknown as AppRow | undefined) ?? null,
  null as AppRow | null,
  () => props.appId,
)
const app = computed(() => (live.value.value && !live.value.value.deleted ? live.value.value : null))
const locked = computed(() => !!app.value?.write && !session.allows(['AppWrites', 'Use']))
const datasets = new AppDatasets(localDb(), () => datasetUserOf(session.user))
const runner = shallowRef<AppRunner | null>(null)
const liveUi = useLiveUi(() => app.value?.name ?? 'App')

/** The Dashboard's tab is shown or hidden with the page: a live app's timers pause with it (docs/30 §6.7). */
function onVisibility() {
  runner.value?.setVisible(document.visibilityState === 'visible')
}
onMounted(() => document.addEventListener('visibilitychange', onVisibility))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibility))

watch(
  [app, locked],
  ([row, isLocked]) => {
    if (!row || isLocked) return
    const definition = {
      id: row.id,
      code: row.code,
      datasets: row.datasets as DatasetName[],
      flags: { write: row.write, saveNew: row.saveNew, delete: row.delete, ai: row.ai },
      timeLimit: typeof row.settings?.timeLimit === 'number' ? row.settings.timeLimit : 10,
      mode: row.mode === 'live' ? ('live' as const) : ('run' as const),
      background: row.settings?.background === true,
    }
    if (!runner.value) {
      runner.value = new AppRunner(definition, {
        data: (names, onBuild) => datasets.textsOf(names, onBuild, { lenient: true }),
        watch: (names, onChange) => datasets.watch(names, onChange),
        screens: new DeviceScreenCache(localDb),
        values: new UserSettingsValuesStore(localDb),
        storage: deviceAppStorage(localDb, session),
        // The user's right only: whether the app has the AI flag the runner reads from its own definition, which
        // follows the app's changes (a flag switched on after the page opened).
        ai: () => (session.allows(['Ai', 'Use']) ? aiAccess(row.id) : null),
        confirm: liveUi.confirm,
        notify: liveUi.notify,
      })
      void runner.value.open()
    } else void runner.value.update(definition)
  },
  { immediate: true },
)
onBeforeUnmount(() => runner.value?.dispose())
</script>

<template>
  <EmptyState v-if="live.loaded.value && !app" icon="pi pi-objects-column" title="This app isn’t here any more" />
  <EmptyState
    v-else-if="locked"
    icon="pi pi-lock"
    title="This app changes data"
    text="Using it needs Apps that write: Use."
  />
  <div v-else-if="app && runner" class="app-embed">
    <div class="bar">
      <RouterLink :to="{ name: 'app', params: { id: app.id } }">
        <Button label="Open" icon="pi pi-external-link" text size="small" />
      </RouterLink>
    </div>
    <AppScreen :runner="runner" />
  </div>
</template>

<style scoped>
.bar {
  display: flex;
  justify-content: flex-end;
}
</style>
