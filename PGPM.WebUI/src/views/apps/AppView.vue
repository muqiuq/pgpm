<script setup lang="ts">
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import MultiSelect from 'primevue/multiselect'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import type { MenuItem } from 'primevue/menuitem'
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import AppScreen from '@/apps/AppScreen.vue'
import { askAiKey } from '@/apps/render/context'
import { aiAccess } from '@/apps/aiAccess'
import { DeviceScreenCache, UserSettingsValuesStore, deviceAppStorage } from '@/apps/deviceStores'
import ProposalsPanel from '@/apps/proposals/ProposalsPanel.vue'
import { applyProposals, isUnasked, prepareProposals, undoSaved } from '@/apps/proposals/proposals'
import { leave, resume } from '@/apps/backgroundSessions'
import { useLiveUi, seenApp } from '@/apps/liveUi'
import { AppRunner } from '@/apps/runner'
import type { AppDefinition } from '@/apps/runs'
import type { DatasetName } from '@/apps/sandbox/app'
import EmptyState from '@/components/EmptyState.vue'
import MoreMenu from '@/components/MoreMenu.vue'
import PageHeader from '@/components/PageHeader.vue'
import RelativeTime from '@/components/RelativeTime.vue'
import { useActions } from '@/composables/useActions'
import { useMedia } from '@/composables/useMedia'
import { AppDatasets, datasetUserOf } from '@/local/appData'
import { localDb, type StoredRow } from '@/local/db'
import { useUserPersons } from '@/local/lookups'
import { repo } from '@/local/repo'
import type { AppRow, ItemType } from '@/local/rows'
import { usePreselectedShares } from '@/local/sharing'
import { useLive } from '@/local/useLive'
import { useSession } from '@/stores/session'
import AppShareDialog from './AppShareDialog.vue'
import { pinnedApps, setPinned } from './pinned'
import VersionsDrawer from './VersionsDrawer.vue'
import StorageDrawer from '@/apps/StorageDrawer.vue'

const AppCodeEditor = defineAsyncComponent(() => import('@/apps/code/AppCodeEditor.vue'))
const AppChatPanel = defineAsyncComponent(() => import('@/apps/chat/AppChatPanel.vue'))

/**
 * An app (docs/25-apps.md §7.2): the app – or its code, or both from 1,400 px – on the left, the chat on the right,
 * collapsible and resizable. What the AI changes shows at once on the left: each change is a version that reaches the
 * device live, the app runs again, and in *Code* the changed lines light up. An app that writes is locked for users
 * without *Apps that write: Use*; its code is changed only with *Apps that write: Create* (§8.2). What a press proposes is
 * shown below the screen, applied after confirming; *Save new without asking* saves the new ones at once, with one Undo.
 */
const route = useRoute()
const router = useRouter()
const session = useSession()
const users = useUserPersons()
const { ask, notify, done } = useActions()
const wide = useMedia('(min-width: 1400px)')
const narrow = useMedia('(max-width: 959px)')

const id = computed(() => String(route.params.id))
const live = useLive(
  async () => ((await localDb().synced('apps').get(id.value)) as unknown as AppRow | undefined) ?? null,
  null as AppRow | null,
  () => id.value,
)
const app = computed(() => (live.value.value && !live.value.value.deleted ? live.value.value : null))
const access = computed(() => app.value?.access ?? 'none')
const canManage = computed(() => access.value === 'manage')
const locked = computed(() => !!app.value?.write && !session.allows(['AppWrites', 'Use']))
/** Changing the code: edit access, and for an app that writes *Apps that write: Create* (docs/25 §8.2). */
const writeRightMissing = computed(() => !!app.value?.write && !session.allows(['AppWrites', 'Create']))
const canEdit = computed(() => (access.value === 'edit' || access.value === 'manage') && !writeRightMissing.value)
const canChat = computed(() => canEdit.value && session.allows(['Ai', 'Use']))
const me = computed(() => session.user?.id ?? null)

// --- the runner ------------------------------------------------------------------------------------------------------

const datasets = new AppDatasets(localDb(), () => datasetUserOf(session.user))
const definition = (row: AppRow): AppDefinition => ({
  id: row.id,
  code: row.code,
  datasets: row.datasets as DatasetName[],
  flags: { write: row.write, saveNew: row.saveNew, delete: row.delete, ai: row.ai },
  timeLimit: typeof row.settings?.timeLimit === 'number' ? row.settings.timeLimit : 10,
  mode: row.mode === 'live' ? 'live' : 'run',
  background: row.settings?.background === true,
})
const liveUi = useLiveUi(() => app.value?.name ?? 'App')
const contextItem = computed(() => (typeof route.query.item === 'string' ? route.query.item : null))
const runner = shallowRef<AppRunner | null>(null)

watch(
  [app, locked],
  ([row, isLocked]) => {
    if (!row || isLocked) return
    if (!runner.value) {
      // A live app that runs in the background: its session again, as it was left (docs/30 §6.10).
      const kept = resume(row.id)
      if (kept) {
        runner.value = kept
        seenApp(row.id)
        void kept.update(definition(row)).catch(() => undefined)
        return
      }
      runner.value = new AppRunner(definition(row), {
        data: (names, onBuild) => datasets.textsOf(names, onBuild, { lenient: true }),
        watch: (names, onChange) => datasets.watch(names, onChange),
        screens: new DeviceScreenCache(localDb),
        values: new UserSettingsValuesStore(localDb),
        storage: deviceAppStorage(localDb, session),
        // The user's right only: whether the app has the AI flag the runner reads from its own definition, which
        // follows the app's changes (a flag switched on after the page opened).
        ai: () => (session.allows(['Ai', 'Use']) ? aiAccess(row.id) : null),
        context: contextItem.value ? { type: 'item', id: contextItem.value } : null,
        confirm: liveUi.confirm,
        notify: liveUi.notify,
      })
      seenApp(row.id)
      void runner.value.open()
    } else {
      void runner.value.update(definition(row))
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  if (runner.value) leave(id.value, runner.value)
})

function onVisibility() {
  runner.value?.setVisible(document.visibilityState === 'visible')
}
onMounted(() => document.addEventListener('visibilitychange', onVisibility))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibility))

// --- App | Code | Split ------------------------------------------------------------------------------------------------

type Mode = 'app' | 'code' | 'split'
const modeKey = computed(() => `pgpm.app.${id.value}.mode`)
const storedMode = ref<Mode>((localStorage.getItem(modeKey.value) as Mode | null) ?? 'app')
const mode = computed<Mode>({
  get: () => (storedMode.value === 'split' && !wide.value ? 'app' : storedMode.value),
  set: (value) => {
    storedMode.value = value
    localStorage.setItem(modeKey.value, value)
  },
})
const modes = computed(() => [
  { label: 'App', value: 'app', icon: 'pi pi-objects-column' },
  { label: 'Code', value: 'code', icon: 'pi pi-code' },
  ...(wide.value ? [{ label: 'Split', value: 'split', icon: 'pi pi-pause' }] : []),
])

// --- the code view ---------------------------------------------------------------------------------------------------

const draft = ref('')
const dirty = computed(() => !!app.value && draft.value !== app.value.code)
const highlight = ref<{ from: number; to: number } | null>(null)
const editor = ref<{ goTo: (line: number, column?: number) => void } | null>(null)
const aiBusy = ref(false)
watch(
  () => app.value?.code,
  (code, before) => {
    if (code === undefined) return
    // The device's text follows the stored one unless the user has unsaved changes of their own: a draft other than the
    // text stored before. (Against the new text every draft differs – the first load's empty one too.)
    if (before === undefined || draft.value === before) draft.value = code
    // A change of the AI: the lines it touched light up in *Code* for a moment (docs/25 §7.2).
    if (before !== undefined && before !== code && app.value?.codeChangedVia === 'ai')
      highlight.value = changedLines(before, code)
  },
  { immediate: true },
)

/** The lines between the first and the last that differ (from the top and from the bottom). */
function changedLines(before: string, after: string): { from: number; to: number } | null {
  const a = before.split('\n')
  const b = after.split('\n')
  let top = 0
  while (top < a.length && top < b.length && a[top] === b[top]) top++
  let end = 0
  while (end < a.length - top && end < b.length - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const to = b.length - end
  return to > top ? { from: top + 1, to } : null
}
const readonlyMessage = computed(() =>
  aiBusy.value
    ? 'The AI is changing the code…'
    : writeRightMissing.value
      ? 'This app writes: changing its code needs Apps that write: Create.'
      : 'You can use this app, not change it.',
)

async function save() {
  if (!app.value || !dirty.value || !canEdit.value) return
  await done(() => repo.patch('apps', app.value!.id, { code: draft.value }), { failure: 'Not saved' })
}

function run() {
  void runner.value?.runCode(draft.value)
  if (mode.value === 'code' && !wide.value) mode.value = 'app'
}

const datasetOptions = [
  ...['items', 'milestones', 'reports', 'requests', 'assignments', 'links', 'maps', 'persons'].map((d) => ({
    label: d,
    value: d,
  })),
  // docs/25 P37: online only, each with its page's right.
  ...['history', 'audit', 'mcpLog', 'aiUsage', 'directory', 'system'].map((d) => ({
    label: `${d} (online)`,
    value: d,
  })),
]
async function setDatasets(list: string[]) {
  if (!app.value) return
  await done(() => repo.patch('apps', app.value!.id, { datasets: list }), { failure: 'Not changed' })
}

const problem = computed(() => {
  const f = runner.value?.failure.value
  return f && f.line ? { line: f.line, column: f.column ?? 1, message: f.message } : null
})

function showLine(line: number, column: number | null = 1) {
  if (mode.value === 'app') mode.value = wide.value ? 'split' : 'code'
  void nextTick(() => setTimeout(() => editor.value?.goTo(line, column ?? 1), 200))
}

/** A change of the AI: the code arrives by sync, and its watch lights the lines up; the app runs again by itself. */
function onAiChanged(change: { version: number }) {
  void change
}

/**
 * The last run on this device, one line, for the chat's context (docs/25 §9.6); a live app's session instead (docs/30
 * §8.2): its steps, timers, last error, memory and engine.
 */
const lastRunLine = computed(() => {
  const r = runner.value
  const f = r?.failure.value
  const live = r?.live.value?.status.value
  if (live) {
    const memory = `${(live.memoryBytes / 1048576).toFixed(0)} MiB`
    const state = live.state === 'ended' ? `ended${live.ended ? `: ${live.ended}` : ''}` : live.state
    const error = f ? `; last error${f.line ? ` at line ${f.line}` : ''}: ${f.message}` : ''
    return `live session ${state}, ${live.steps} steps, ${live.timers} timers, ${memory}, engine ${live.engine ?? '?'}${error}`
  }
  if (f) return `${f.status}${f.line ? ` at line ${f.line}` : ''}: ${f.message}`
  const last = r?.lastRun.value
  return last ? `${last.status}, ${last.ms ?? '?'} ms, ${r?.screen.value.length ?? 0} elements` : null
})

// --- the chat --------------------------------------------------------------------------------------------------------

const chatCollapsed = ref(localStorage.getItem('pgpm.app.chat.collapsed') === '1')
const chatWidth = ref(Number(localStorage.getItem('pgpm.app.chat.width')) || 420)
watch(chatCollapsed, (v) => localStorage.setItem('pgpm.app.chat.collapsed', v ? '1' : '0'))
watch(chatWidth, (v) => localStorage.setItem('pgpm.app.chat.width', String(v)))
const chat = ref<{ ask: (text: string) => void; send?: (text: string) => void } | null>(null)
let askedFromQuery = false
watch(
  [chat, app],
  ([panel, row]) => {
    const text = typeof route.query.ask === 'string' ? route.query.ask : ''
    if (!panel || !row || !text || askedFromQuery) return
    askedFromQuery = true
    if (panel.send) panel.send(text)
    else panel.ask(text)
    void router.replace({ query: { ...route.query, ask: undefined } })
  },
  { immediate: true },
)

/** Fills the chat's composer and opens it: a card's ⋯ → *Ask AI about this card*, refused proposals' *Fix with AI*. */
function askAi(text: string) {
  chatCollapsed.value = false
  chat.value?.ask(text)
}
provide(askAiKey, { enabled: canChat, ask: askAi })

function fixWithAi(error: { message: string; line: number | null; column: number | null }) {
  chatCollapsed.value = false
  chat.value?.ask(`The app fails${error.line ? ` at line ${error.line}` : ''}: ${error.message}\nPlease fix it.`)
}

// --- proposals and Save new without asking ------------------------------------------------------------------------

const preselected = usePreselectedShares()
const shares = computed(() => preselected.value.shares)
const unasked = ref<{ count: number; saved: { table: string; id: string; rev: number }[] } | null>(null)

watch(
  () => runner.value?.proposals.value,
  async (proposals) => {
    const row = app.value
    if (!row?.saveNew || !proposals?.length || runner.value?.lastRun.value?.trigger !== 'press') return
    // PLM's unasked saves (docs/25 §8.3): creates, changes of new rows, links to them – at once; the rest stays a proposal.
    const created = new Set(proposals.flatMap((p) => (p.kind === 'create' ? [p.temp_id] : [])))
    const now = proposals.filter((p) => isUnasked(p, created))
    if (!now.length) return
    const prepared = (await prepareProposals(localDb(), now)).map((p) => ({ ...p, ticked: !p.refusal }))
    const result = await applyProposals(localDb(), prepared, { id: row.id, version: row.version }, shares.value)
    const saved = await Promise.all(
      [...result.created.values()].map(async (c) => ({
        ...c,
        rev: ((await localDb().synced(c.table).get(c.id))?.rev as number) ?? 0,
      })),
    )
    unasked.value = { count: saved.length, saved }
    for (const r of result.refused) notify.error(new Error(r.reason), `Not saved: ${r.label}`)
    runner.value!.proposals.value = proposals.filter((p) => !isUnasked(p, created))
  },
)

async function undo() {
  if (!unasked.value) return
  const sure = await ask(
    `Move the ${unasked.value.count} new object${unasked.value.count === 1 ? '' : 's'} to the Trash?`,
    'Each can be brought back from the Trash. Those changed since are kept.',
    'Move to the Trash',
  )
  if (!sure) return
  const result = await undoSaved(localDb(), unasked.value.saved)
  notify.success(
    `Moved ${result.removed} to the Trash${result.kept.length ? `; kept ${result.kept.length} changed since` : ''}.`,
  )
  unasked.value = null
}

/** The code view's chip (docs/29 §7.2): *Storage 340 entries · 1.2 MB*, the entries this user sees; none, none. */
const storageRows = useLive(
  async () =>
    (await localDb().synced('app_records').where('appId').equals(id.value).toArray()).filter(
      (r) => r.deleted !== true && (r.userId === null || r.userId === session.user?.id),
    ),
  [] as StoredRow[],
  () => id.value,
)
const storageUsage = computed(() => {
  const list = storageRows.value.value
  if (!list.length) return ''
  const bytes = list.reduce((sum, r) => sum + JSON.stringify(r.value ?? null).length, 0)
  const size =
    bytes >= 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
      : bytes >= 1024
        ? `${Math.round(bytes / 1024)} KB`
        : `${bytes} B`
  return `Storage ${list.length.toLocaleString()} ${list.length === 1 ? 'entry' : 'entries'} · ${size}`
})

// --- header actions ----------------------------------------------------------------------------------------------

const sharing = ref(false)
const versions = ref(false)
const storageOpen = ref(false)
const settingsOpen = ref(false)
const pinned = pinnedApps()
const isPinned = computed(() => pinned.value.includes(id.value))

const menu = computed<MenuItem[]>(() => [
  { label: 'Versions', icon: 'pi pi-history', command: () => (versions.value = true) },
  { label: 'Storage', icon: 'pi pi-database', command: () => (storageOpen.value = true) },
  ...(canManage.value ? [{ label: 'Settings', icon: 'pi pi-cog', command: () => openSettings() }] : []),
  {
    label: 'Duplicate',
    icon: 'pi pi-clone',
    disabled: !session.allows(['Apps', 'Create']),
    command: () => void duplicate(),
  },
  {
    label: isPinned.value ? 'Remove from my Dashboard' : 'Show on my Dashboard',
    icon: 'pi pi-home',
    command: () => void setPinned(id.value, !isPinned.value),
  },
  ...(canManage.value
    ? [{ separator: true }, { label: 'Delete', icon: 'pi pi-trash', class: 'danger', command: () => void remove() }]
    : []),
])

async function duplicate() {
  const row = app.value
  if (!row) return
  // The flags only for a user who could set them (docs/25 §8.1).
  const writes = session.allows(['AppWrites', 'Create'])
  const copy = await repo.create<AppRow>('apps', {
    name: `Copy of ${row.name}`.slice(0, 120),
    description: row.description,
    icon: row.icon,
    code: row.code,
    datasets: row.datasets,
    contexts: row.contexts,
    settings: row.settings,
    write: writes && row.write,
    saveNew: writes && row.saveNew,
    delete: writes && row.delete,
    ai: row.ai,
  } as Partial<AppRow>)
  await router.push({ name: 'app', params: { id: copy.id } })
}

async function remove() {
  if (!app.value) return
  if (
    !(await ask(
      `Delete ${app.value.name}?`,
      'It goes to the Trash, for everyone it is shared with. Its versions stay with it.',
    ))
  )
    return
  await done(() => repo.remove('apps', app.value!.id), { success: 'Moved to the Trash' })
  await router.push({ name: 'apps' })
}

// --- settings: description, icon, Open with, time limit, flags (manage; the writing ones with their right) ------

const form = ref({
  name: '',
  description: '',
  contexts: [] as ItemType[],
  timeLimit: 10,
  mode: 'run' as 'run' | 'live',
  background: false,
  write: false,
  saveNew: false,
  delete: false,
  ai: false,
})
const itemTypes: { label: string; value: ItemType }[] = [
  { label: 'Projects', value: 'project' },
  { label: 'Ideas', value: 'idea' },
  { label: 'Leads', value: 'lead' },
  { label: 'Notes', value: 'note' },
  { label: 'Initiatives', value: 'initiative' },
]
const mayWrite = computed(() => session.allows(['AppWrites', 'Create']))
const runModes = [
  { label: 'Run', value: 'run' },
  { label: 'Live', value: 'live' },
]

function openSettings() {
  const row = app.value
  if (!row) return
  form.value = {
    name: row.name,
    description: row.description ?? '',
    contexts: [...row.contexts],
    timeLimit: typeof row.settings?.timeLimit === 'number' ? row.settings.timeLimit : 10,
    mode: row.mode === 'live' ? 'live' : 'run',
    background: row.settings?.background === true,
    write: row.write,
    saveNew: row.saveNew,
    delete: row.delete,
    ai: row.ai,
  }
  settingsOpen.value = true
}

async function saveSettings() {
  const row = app.value
  if (!row) return
  const f = form.value
  const values: Record<string, unknown> = {
    name: f.name.trim(),
    description: f.description.trim() || null,
    contexts: f.contexts,
    mode: f.mode,
    settings: { ...row.settings, timeLimit: f.timeLimit, background: f.mode === 'live' && f.background },
    ai: f.ai,
  }
  if (mayWrite.value) {
    values.write = f.write
    values.saveNew = f.write && f.saveNew
    values.delete = f.write && f.delete
  }
  if (await done(() => repo.patch('apps', row.id, values), { success: 'Settings saved', failure: 'Not saved' }))
    settingsOpen.value = false
}

// --- leaving -----------------------------------------------------------------------------------------------------

onBeforeRouteLeave(async () => {
  if (dirty.value && canEdit.value) {
    return await ask('Leave without saving?', 'Your changes to the code are not saved.', 'Leave')
  }
  if (runner.value?.unfinished.value) {
    return await ask('Leave the app?', 'Proposed changes not applied and files not downloaded are dropped.', 'Leave')
  }
  return true
})
</script>

<template>
  <div class="page app-page" :class="{ 'with-chat': canChat && !chatCollapsed && !narrow, fitted: !narrow }">
    <PageHeader :title="app?.name ?? 'App'" :crumbs="[{ label: 'Apps', to: { name: 'apps' } }]">
      <template #status>
        <template v-if="app">
          <Tag v-if="app.write" value="Writes" severity="warn" />
          <span class="muted owner">
            {{ app.ownerUserId === me ? 'Yours' : users.nameOf(app.ownerUserId, 'Someone') + '’s' }}
            <template v-if="app.codeChangedAt">
              · v{{ app.version }}, <RelativeTime :value="app.codeChangedAt" />
              <template v-if="app.codeChangedVia === 'ai'"> by the AI</template>
              <template v-if="app.codeChangedBy && app.codeChangedBy !== me">
                ({{ users.nameOf(app.codeChangedBy, 'someone') }})</template
              >
            </template>
          </span>
        </template>
      </template>
      <template #actions>
        <template v-if="app && !locked">
          <SelectButton
            v-model="mode"
            :options="modes"
            option-label="label"
            option-value="value"
            :allow-empty="false"
            size="small"
          >
            <template #option="{ option }"><i :class="option.icon" aria-hidden="true" /> {{ option.label }}</template>
          </SelectButton>
          <Button
            label="Share"
            icon="pi pi-share-alt"
            severity="secondary"
            outlined
            size="small"
            @click="sharing = true"
          />
          <MoreMenu :items="menu" label="More for this app" />
        </template>
      </template>
    </PageHeader>

    <EmptyState
      v-if="live.loaded.value && !app"
      icon="pi pi-objects-column"
      title="This app isn’t here"
      text="It was deleted, or it isn’t shared with you."
    />
    <EmptyState
      v-else-if="app && locked"
      icon="pi pi-lock"
      title="This app changes data"
      text="Using an app that writes needs Apps that write: Use. Ask an administrator."
    />
    <div v-else-if="app" class="app-body">
      <div class="left" :class="mode">
        <section v-if="mode !== 'app'" class="code-pane" aria-label="Code">
          <div class="code-bar">
            <MultiSelect
              :model-value="app.datasets"
              :options="datasetOptions"
              option-label="label"
              option-value="value"
              display="chip"
              placeholder="Datasets"
              :disabled="!canEdit"
              size="small"
              aria-label="Datasets the app reads"
              @update:model-value="setDatasets"
            />
            <Button
              v-if="storageUsage"
              :label="storageUsage"
              icon="pi pi-database"
              size="small"
              text
              data-button="storage-chip"
              title="The app’s storage"
              @click="storageOpen = true"
            />
            <span class="spacer" />
            <span v-if="dirty" class="muted">Not saved</span>
            <Button label="Run" icon="pi pi-play" size="small" severity="secondary" title="Ctrl/⌘ Enter" @click="run" />
            <Button
              v-if="canEdit"
              label="Save"
              icon="pi pi-check"
              size="small"
              :disabled="!dirty || aiBusy"
              title="Ctrl/⌘ S"
              @click="save"
            />
          </div>
          <AppCodeEditor
            ref="editor"
            v-model="draft"
            :app-id="app.id"
            :readonly="!canEdit || aiBusy"
            :readonly-message="readonlyMessage"
            :problem="problem"
            :highlight="highlight"
            :mode="app.mode === 'live' ? 'live' : 'run'"
            @save="save"
            @run="run"
          />
        </section>
        <section v-if="mode !== 'code' && runner" class="app-pane" aria-label="App">
          <Message v-if="unasked" severity="success" :closable="false" class="unasked">
            Saved {{ unasked.count }} new object{{ unasked.count === 1 ? '' : 's' }} without asking.
            <Button label="Undo" text size="small" @click="undo" />
            <Button label="Close" text size="small" severity="secondary" @click="unasked = null" />
          </Message>
          <AppScreen :runner="runner" :can-fix="canChat" @show-line="showLine" @fix="fixWithAi">
            <template #proposals="{ proposals }">
              <ProposalsPanel
                :proposals="proposals"
                :app="{ id: app.id, version: app.version, name: app.name }"
                :shares="shares"
                :can-fix="canChat"
                @dismiss="runner?.dismissProposals()"
                @line="(line) => showLine(line)"
                @fix="askAi"
              />
            </template>
          </AppScreen>
        </section>
      </div>
      <aside
        v-if="canChat"
        class="chat"
        :class="{ collapsed: chatCollapsed, drawer: narrow }"
        :style="!chatCollapsed && !narrow ? { width: `${chatWidth}px` } : {}"
      >
        <AppChatPanel
          ref="chat"
          v-model:collapsed="chatCollapsed"
          v-model:width="chatWidth"
          :app="app"
          :can-chat="canChat"
          :last-run="lastRunLine"
          @busy="(busy: boolean) => (aiBusy = busy)"
          @changed="onAiChanged"
        />
      </aside>
    </div>

    <AppShareDialog
      v-if="app"
      v-model:visible="sharing"
      :app-id="app.id"
      :name="app.name"
      :owner-user-id="app.ownerUserId"
      :access="access"
    />
    <VersionsDrawer v-if="app" v-model:visible="versions" :app-id="app.id" :current="app.code" :can-edit="canEdit" />
    <StorageDrawer
      v-if="app"
      v-model:visible="storageOpen"
      :app-id="app.id"
      :app-name="app.name"
      :can-manage="canManage"
      :user-id="session.user?.id ?? null"
    />

    <Dialog v-model:visible="settingsOpen" header="App settings" modal :style="{ width: 'min(34rem, 100vw)' }">
      <div class="form">
        <div class="field">
          <label for="app-name">Name</label>
          <InputText id="app-name" v-model="form.name" maxlength="120" fluid />
        </div>
        <div class="field">
          <label for="app-description">Description</label>
          <Textarea id="app-description" v-model="form.description" rows="2" auto-resize fluid maxlength="2000" />
        </div>
        <div class="field">
          <label for="app-contexts">Open with</label>
          <MultiSelect
            v-model="form.contexts"
            input-id="app-contexts"
            :options="itemTypes"
            option-label="label"
            option-value="value"
            placeholder="No item types"
            display="chip"
            fluid
          />
          <small class="field-hint"
            >The app appears in these items’ ⋯ → Apps, and opens with the item (pgpm.context).</small
          >
        </div>
        <div class="field">
          <label id="app-mode-label">How it runs</label>
          <SelectButton
            v-model="form.mode"
            :options="runModes"
            option-label="label"
            option-value="value"
            :allow-empty="false"
            aria-labelledby="app-mode-label"
          />
          <small class="field-hint">{{
            form.mode === 'live'
              ? 'Live: stays open while shown – timers, streamed AI answers, confirmations; it changes by itself.'
              : 'Run: runs again on every change and press; the simplest, on every browser at full speed.'
          }}</small>
        </div>
        <div v-if="form.mode === 'live'" class="flag">
          <Checkbox v-model="form.background" binary input-id="app-background" />
          <label for="app-background">Keep running in the background while PGPM is open in this tab</label>
        </div>
        <div class="field">
          <label for="app-time">{{
            form.mode === 'live' ? 'Time limit per step (seconds)' : 'Time limit (seconds)'
          }}</label>
          <InputNumber v-model="form.timeLimit" input-id="app-time" :min="3" :max="60" show-buttons />
        </div>
        <fieldset class="flags">
          <legend>What it may do</legend>
          <div class="flag">
            <Checkbox v-model="form.write" binary input-id="app-write" :disabled="!mayWrite" />
            <label for="app-write">Write: propose changes, applied after confirming</label>
          </div>
          <div class="flag indent">
            <Checkbox v-model="form.saveNew" binary input-id="app-save-new" :disabled="!mayWrite || !form.write" />
            <label for="app-save-new">Save new objects without asking (one Undo)</label>
          </div>
          <div class="flag indent">
            <Checkbox v-model="form.delete" binary input-id="app-delete" :disabled="!mayWrite || !form.write" />
            <label for="app-delete">Delete: propose deletions, to the Trash</label>
          </div>
          <small v-if="!mayWrite" class="field-hint">Apps that write need Apps that write: Create.</small>
          <div class="flag">
            <Checkbox v-model="form.ai" binary input-id="app-ai" />
            <label for="app-ai">AI: the app may ask the AI when a button is pressed (users with AI: Use)</label>
          </div>
        </fieldset>
      </div>
      <template #footer>
        <Button label="Cancel" severity="secondary" text @click="settingsOpen = false" />
        <Button label="Save" icon="pi pi-check" :disabled="!form.name.trim()" @click="saveSettings" />
      </template>
    </Dialog>
  </div>
</template>

<style scoped>
.app-page {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.owner {
  margin-left: 0.5rem;
  font-size: 0.8125rem;
}

.app-body {
  display: flex;
  gap: 1rem;
  align-items: stretch;
  min-height: calc(100vh - 10rem);
}

/* Wide screens: the page fits the window, like an editor – the app (or code) and the chat each scroll on their own. */
.app-page.fitted {
  height: calc(100dvh - 6rem);
}

.fitted .app-body {
  flex: 1;
  min-height: 0;
}

.fitted .left {
  overflow: auto;
}

.fitted .chat {
  position: static;
  max-height: none;
}

.fitted .code-pane {
  flex: 1;
  min-height: 20rem;
}

.fitted .code-pane :deep(.app-code-editor) {
  flex: 1;
  min-height: 0;
}

.left {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.left.split {
  flex-direction: row;
}

.left.split > section {
  flex: 1;
  min-width: 0;
}

.code-pane {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-height: 32rem;
}

.code-pane :deep(.app-code-editor) {
  flex: 1;
}

.code-bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.spacer {
  flex: 1;
}

.chat {
  flex: none;
  position: sticky;
  top: 0;
  max-height: calc(100vh - 6rem);
  display: flex;
}

.chat.collapsed {
  width: 40px;
}

.chat.drawer {
  position: fixed;
  right: 0;
  top: 0;
  bottom: 0;
  z-index: 20;
  max-height: none;
}

.unasked {
  margin-bottom: 0.5rem;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.flags {
  border: 1px solid var(--pgpm-border);
  border-radius: 6px;
  padding: 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.flag {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.flag.indent {
  margin-left: 1.5rem;
}
</style>
