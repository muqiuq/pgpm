<script setup lang="ts">
import Button from 'primevue/button'
import Select from 'primevue/select'
import Textarea from 'primevue/textarea'
import { useConfirm } from 'primevue/useconfirm'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useNotify } from '@/composables/useNotify'
import type { AppRow } from '@/local/rows'
import { chatsOf, deleteChat, messagesOf, modelChoices, restoreVersion, untilOnServer } from './api'
import { appChatRuns } from './chatRun'
import ChatTurnView from './ChatTurnView.vue'
import { EFFORT_LABELS, elapsed, usd } from './format'
import { mergeMessages, pendingQuestion, turnsOf, type StepPart } from './turns'
import type { ChatItem, ChatMessage, ModelChoice } from './types'
import VersionDiffDialog from './VersionDiffDialog.vue'

/**
 * The chat that writes an app (docs/25-apps.md §9.1): the right column of `/apps/:id`, collapsible to a strip and
 * resizable (320–720 px). Past chats of one's own for this app and *New chat*; the model and its thinking levels; the
 * turns with their steps; the model's question with its choices; Stop, the clock, the queue, a lost connection; offline,
 * the app goes on without it. The run itself lives outside the screen (chatRun.ts): leaving the page doesn't lose it.
 *
 * Emits `busy` while a run of this app is open (the code view is read-only then, §7.3), and `changed` for every version a
 * run makes. `ask(text)` fills the composer – *Fix with AI*, *Ask AI about this card*; `send(text)` starts a run at once
 * – a new app's *What should it do?* (§7.2).
 */
const props = withDefaults(
  defineProps<{
    app: AppRow
    canChat: boolean
    /** The last run of the app on this device, one line, for the model's context. */
    lastRun?: string | null
  }>(),
  { lastRun: null },
)
const collapsed = defineModel<boolean>('collapsed', { default: false })
const width = defineModel<number>('width', { default: 400 })
const emit = defineEmits<{ busy: [busy: boolean]; changed: [change: { version: number }] }>()

const runs = appChatRuns()
const run = computed(() => runs.state(props.app.id))
const busy = computed(() => runs.busy(props.app.id))
const view = computed(() => run.value?.view ?? null)

const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine)
const choices = ref<ModelChoice[]>([])
const chats = ref<ChatItem[]>([])
const chatId = ref<string | null>(null)
const stored = ref<ChatMessage[]>([])
const modelId = ref<string | null>(null)
const effort = ref<string | null>(null)
const text = ref('')
const refused = ref<string | null>(null)
const loadFailed = ref<string | null>(null)
const now = ref(Date.now())
const announced = ref('')
const composer = ref<{ $el: HTMLElement } | null>(null)
const log = ref<HTMLElement | null>(null)
const diff = ref<{ previous: number; version: number } | null>(null)
const lastSent = ref<string | null>(null)

const model = computed(() => choices.value.find((m) => m.id === modelId.value) ?? choices.value[0] ?? null)
const efforts = computed(() => (model.value?.efforts ?? []).map((e) => ({ value: e, label: EFFORT_LABELS[e] ?? e })))
const messages = computed(() =>
  mergeMessages(stored.value, view.value && view.value.chatId === chatId.value ? view.value.messages : []),
)
const turns = computed(() => turnsOf(messages.value))
const question = computed(() => {
  const end = view.value?.end
  if (end?.kind === 'ask' && view.value?.chatId === chatId.value) return { ...end.question, answered: false }
  return busy.value ? null : pendingQuestion(turns.value)
})
const seconds = computed(() => (run.value && busy.value ? Math.floor((now.value - run.value.startedAt) / 1000) : 0))
const stronger = computed(() => {
  const end = view.value?.end
  return end?.kind === 'done' && end.strongerModelId
    ? (choices.value.find((m) => m.id === end.strongerModelId) ?? null)
    : null
})
const chatOptions = computed(() =>
  chats.value.map((c) => ({ value: c.id, label: c.title ?? `Chat of ${new Date(c.createdAt).toLocaleDateString()}` })),
)

let ticker: ReturnType<typeof setInterval> | undefined
const setOnline = () => (online.value = navigator.onLine)

/** The models and the app's chats, once online: on opening, or when the connection comes back (doc 28 S4). */
let loadedOnce = false
async function load() {
  if (loadedOnce || !online.value || !props.canChat) return
  loadedOnce = true
  loadFailed.value = null
  try {
    await untilOnServer(props.app.id)
    const [offered, mine] = await Promise.all([modelChoices(), chatsOf(props.app.id)])
    choices.value = offered
    chats.value = mine
    if (busy.value && !run.value?.view.chatId) {
      // A run started before the chats came (send() right after mounting): its chat comes with its first event.
      useDefaultModel()
      return
    }
    const active = run.value?.view.chatId ?? mine.find((c) => c.activeRunId)?.id ?? mine[0]?.id ?? null
    await openChat(active)
  } catch (e) {
    loadedOnce = false
    loadFailed.value = e instanceof Error ? e.message : 'The chat could not be loaded.'
  }
}

onMounted(() => {
  window.addEventListener('online', setOnline)
  window.addEventListener('offline', setOnline)
  ticker = setInterval(() => (now.value = Date.now()), 1000)
  void load()
})
watch(online, (isOnline) => {
  if (isOnline) void load()
})

onBeforeUnmount(() => {
  window.removeEventListener('online', setOnline)
  window.removeEventListener('offline', setOnline)
  clearInterval(ticker)
})

function useDefaultModel() {
  if (modelId.value) return
  const chosen = choices.value.find((m) => m.isDefault) ?? choices.value[0] ?? null
  modelId.value = chosen?.id ?? null
  effort.value = chosen?.defaultEffort ?? null
}

/** A chat's messages and its model; none: a new chat with the default model. */
async function openChat(id: string | null) {
  chatId.value = id
  stored.value = []
  const chat = chats.value.find((c) => c.id === id)
  const fallback = choices.value.find((m) => m.isDefault) ?? choices.value[0] ?? null
  const chosen = choices.value.find((m) => m.id === chat?.modelId) ?? fallback
  modelId.value = chosen?.id ?? null
  effort.value = chat?.effort && chosen?.efforts.includes(chat.effort) ? chat.effort : (chosen?.defaultEffort ?? null)
  if (id) stored.value = await messagesOf(id)
  await scrollDown()
}

function newChat() {
  if (busy.value) return
  runs.forget(props.app.id)
  void openChat(null)
}

const confirm = useConfirm()
const notify = useNotify()

/** One's own chat deleted (docs/25 §9.9): its messages go, the app and its versions stay. */
function removeChat() {
  const id = chatId.value
  if (!id || busy.value) return
  confirm.require({
    header: 'Delete this chat?',
    message: 'Its messages go; the app and its versions stay.',
    icon: 'pi pi-exclamation-triangle',
    acceptProps: { label: 'Delete', severity: 'danger' },
    rejectProps: { label: 'Cancel', severity: 'secondary', text: true },
    accept: async () => {
      try {
        await deleteChat(id)
        chats.value = chats.value.filter((c) => c.id !== id)
        newChat()
      } catch (e) {
        notify.error(e, 'The chat was not deleted')
      }
    },
  })
}

watch(modelId, (id, before) => {
  if (!id || id === before) return
  const chosen = choices.value.find((m) => m.id === id)
  // The level is kept across a model change if the new model has it (PLM).
  if (chosen && !(effort.value && chosen.efforts.includes(effort.value))) effort.value = chosen.defaultEffort
})

watch(busy, (open, was) => {
  emit('busy', open)
  if (was && !open) void settled()
})

// A new chat's id comes with the run's first event.
watch(
  () => view.value?.chatId,
  (id) => {
    if (id && !chatId.value && busy.value) chatId.value = id
  },
)

watch(
  () => view.value?.codes.length ?? 0,
  (n, before) => {
    const codes = view.value?.codes ?? []
    for (const change of codes.slice(before ?? 0, n)) emit('changed', { version: change.version })
  },
)

watch(
  () => [messages.value.length, view.value?.draft.text.length ?? 0] as const,
  () => void scrollDown(),
)

/** The run ended: what it said is on the server; the chats' list has its title. */
async function settled() {
  const end = view.value?.end
  announced.value =
    end?.kind === 'failed'
      ? `The AI failed: ${end.message}`
      : end?.kind === 'stopped'
        ? 'Stopped.'
        : end?.kind === 'ask'
          ? `The AI asks: ${end.question.question}`
          : 'The AI answered.'
  try {
    chats.value = await chatsOf(props.app.id)
    if (chatId.value) stored.value = await messagesOf(chatId.value)
  } catch {
    // Offline meanwhile: the live messages stay shown.
  }
}

async function scrollDown() {
  await nextTick()
  if (log.value) log.value.scrollTop = log.value.scrollHeight
}

async function send(words = text.value, answer = false) {
  const said = words.trim()
  if (!said || busy.value || !online.value) return
  refused.value = null
  try {
    await untilOnServer(props.app.id)
    await runs.start(props.app.id, {
      chatId: chatId.value,
      text: said,
      modelId: modelId.value,
      effort: efforts.value.length ? effort.value : null,
      answer,
      lastRun: props.lastRun,
    })
    lastSent.value = said
    if (!answer || words === text.value) text.value = ''
  } catch (e) {
    refused.value = e instanceof Error ? e.message : 'The AI could not start.'
  }
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    void send()
  }
}

function stop() {
  void runs.stop(props.app.id)
}

function retry() {
  if (lastSent.value) void send(lastSent.value)
}

function tryStronger() {
  if (!stronger.value) return
  modelId.value = stronger.value.id
  void send(lastSent.value ?? 'Try again.')
}

async function undo(change: NonNullable<StepPart['change']>) {
  try {
    await restoreVersion(props.app.id, change.previous)
  } catch (e) {
    refused.value = e instanceof Error ? e.message : 'The version could not be restored.'
  }
}

/** Fills the composer (*Fix with AI*, *Ask AI about this card*) and opens the panel. */
async function ask(words: string) {
  collapsed.value = false
  text.value = words
  await nextTick()
  composer.value?.$el?.focus?.()
}

/** Starts a run with these words right away, as if typed and sent (a new app's *What should it do?*, §7.2). */
async function sendNow(words: string) {
  collapsed.value = false
  // Offline the words wait in the composer, not lost (doc 28 S5): Send works once the connection is back.
  if (!online.value) return ask(words)
  await send(words)
}

defineExpose({ ask, send: sendNow })

// --- the resize handle -------------------------------------------------------------------------------------------------

function startResize(event: PointerEvent) {
  const startX = event.clientX
  const startWidth = width.value
  const move = (e: PointerEvent) => {
    width.value = Math.min(720, Math.max(320, startWidth + (startX - e.clientX)))
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function resizeByKey(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft') width.value = Math.min(720, width.value + 20)
  else if (event.key === 'ArrowRight') width.value = Math.max(320, width.value - 20)
}
</script>

<template>
  <aside v-if="collapsed" class="chat-strip" aria-label="AI chat">
    <Button
      icon="pi pi-sparkles"
      text
      rounded
      aria-label="Open the AI chat"
      :badge="busy ? '•' : undefined"
      @click="collapsed = false"
    />
  </aside>
  <aside v-else class="chat-panel" :style="{ width: `${width}px` }" aria-label="AI chat">
    <div
      class="resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the AI chat"
      :aria-valuenow="width"
      aria-valuemin="320"
      aria-valuemax="720"
      tabindex="0"
      @pointerdown.prevent="startResize"
      @keydown="resizeByKey"
    />
    <header class="head">
      <div class="row">
        <span class="title"><i class="pi pi-sparkles" aria-hidden="true" /> AI</span>
        <Select
          v-if="chatOptions.length"
          :model-value="chatId"
          :options="chatOptions"
          option-label="label"
          option-value="value"
          placeholder="Past chats"
          size="small"
          class="chats"
          aria-label="Past chats"
          :disabled="busy"
          @update:model-value="openChat"
        />
        <Button label="New" icon="pi pi-plus" text size="small" :disabled="busy" @click="newChat" />
        <Button
          v-if="chatId"
          icon="pi pi-trash"
          text
          size="small"
          severity="secondary"
          aria-label="Delete this chat"
          :disabled="busy"
          @click="removeChat"
        />
        <Button
          icon="pi pi-angle-double-right"
          text
          size="small"
          aria-label="Collapse the AI chat"
          @click="collapsed = true"
        />
      </div>
      <div v-if="choices.length" class="row">
        <label class="pick">
          <span>Model</span>
          <Select
            v-model="modelId"
            :options="choices"
            option-label="label"
            option-value="id"
            size="small"
            aria-label="Model"
            :disabled="busy"
          />
        </label>
        <label v-if="efforts.length" class="pick">
          <span>Thinking</span>
          <Select
            v-model="effort"
            :options="efforts"
            option-label="label"
            option-value="value"
            size="small"
            aria-label="Thinking"
            :disabled="busy"
          />
        </label>
      </div>
    </header>

    <div ref="log" class="log" role="log" aria-label="The chat">
      <p v-if="!canChat" class="note">Chatting with the AI needs <em>AI: Use</em> and edit access to this app.</p>
      <p v-else-if="!online" class="note">The AI needs a connection. The app works as usual.</p>
      <p v-else-if="loadFailed" class="note failed">{{ loadFailed }}</p>
      <p v-else-if="!turns.length && !busy" class="note">
        Ask for what the app should show or do; the AI writes the code, runs it in your browser, and you see each change
        at once.
      </p>
      <ChatTurnView
        v-for="turn in turns"
        :key="turn.turn"
        :turn="turn"
        :current-version="app.version"
        :can-undo="!busy && online"
        @diff="(c) => (diff = { previous: c.previous, version: c.version })"
        @undo="undo"
      />
      <div v-if="busy && view" class="live" :data-phase="run?.phase">
        <p v-if="view.queued" class="muted">In the queue: {{ view.queued }}</p>
        <p v-if="run?.connectionLost" class="muted">Connection lost: picking the answer up again…</p>
        <p v-if="view.escalated" class="muted">
          Thinking harder now ({{ EFFORT_LABELS[view.escalated] ?? view.escalated }}): the same problem came back.
        </p>
        <details v-if="view.draft.thinking" class="thinking" open>
          <summary>Thinking</summary>
          <pre>{{ view.draft.thinking }}</pre>
        </details>
        <p v-if="view.draft.text" class="draft">{{ view.draft.text }}</p>
        <p v-for="(tool, i) in view.draft.tools" :key="`${tool}-${i}`" class="muted step-live">
          · {{ tool.replaceAll('_', ' ') }}…
        </p>
        <p class="muted working">
          <i class="pi pi-spin pi-spinner" aria-hidden="true" />
          <span v-if="seconds >= 5"> {{ elapsed(seconds) }}</span>
          <span v-if="view.round"> · round {{ view.round.n }} of {{ view.round.of }}</span>
          <span v-if="view.cost"> · {{ usd(view.cost) }}</span>
        </p>
      </div>
      <div v-if="!busy && view?.end && view.chatId === chatId" class="ended">
        <p v-if="view.end.kind === 'failed'" class="failed" role="alert">
          {{ view.end.message }}
          <Button v-if="lastSent" label="Retry" text size="small" @click="retry" />
        </p>
        <p v-else-if="view.end.kind === 'gone'" class="muted">The run ended while this device was away.</p>
        <p v-else-if="view.end.kind === 'done' && view.end.reason === 'max_rounds'" class="muted">
          Stopped at the round limit: ask to go on.
        </p>
        <p v-else-if="view.end.kind === 'done' && view.end.reason === 'cost_cap'" class="muted">
          Stopped at this run's cost limit: ask to go on.
        </p>
        <p v-else-if="view.end.kind === 'done' && view.end.reason === 'repair_cap'" class="failed">
          The same problem came back three times.
          <Button v-if="stronger" :label="`Try with ${stronger.label}`" text size="small" @click="tryStronger" />
        </p>
      </div>
      <div v-if="question" class="question" role="group" :aria-label="question.question">
        <p>{{ question.question }}</p>
        <div class="choices">
          <Button
            v-for="choice in question.choices"
            :key="choice"
            :label="choice"
            size="small"
            outlined
            :disabled="!online"
            @click="send(choice, true)"
          />
        </div>
        <small class="muted">Or write your own answer below.</small>
      </div>
    </div>

    <footer class="compose">
      <p v-if="refused" class="failed" role="alert">{{ refused }}</p>
      <Textarea
        ref="composer"
        v-model="text"
        auto-resize
        rows="2"
        :placeholder="question ? 'Your answer…' : 'Ask for a change…'"
        aria-label="Message to the AI"
        :disabled="!canChat || !online"
        @keydown="onKey"
      />
      <Button
        v-if="busy"
        :label="run?.stopping ? 'Stopping…' : 'Stop'"
        icon="pi pi-stop-circle"
        severity="danger"
        size="small"
        :disabled="run?.stopping"
        :title="run?.stopping && !online ? 'Stops once the connection is back' : undefined"
        @click="stop"
      />
      <Button
        v-else
        :label="question ? 'Answer' : 'Send'"
        icon="pi pi-send"
        size="small"
        :disabled="!text.trim() || !canChat || !online"
        @click="send(text, !!question)"
      />
    </footer>
    <p class="sr-only" aria-live="polite">{{ announced }}</p>
    <VersionDiffDialog
      v-if="diff"
      :visible="!!diff"
      :app-id="app.id"
      :previous="diff.previous"
      :version="diff.version"
      @update:visible="(open: boolean) => !open && (diff = null)"
    />
  </aside>
</template>

<style scoped>
.chat-strip {
  width: 40px;
  border-left: 1px solid var(--pgpm-border);
  background: var(--pgpm-panel);
  display: flex;
  justify-content: center;
  padding-top: 0.5rem;
}
.chat-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 320px;
  max-width: 720px;
  height: 100%;
  border-left: 1px solid var(--pgpm-border);
  background: var(--pgpm-panel);
}
.resize {
  position: absolute;
  left: -3px;
  top: 0;
  bottom: 0;
  width: 6px;
  cursor: col-resize;
  z-index: 1;
}
.resize:focus-visible {
  outline: 2px solid var(--p-primary-color);
}
.head {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--pgpm-border);
}
.row {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  flex-wrap: wrap;
}
.title {
  font-weight: 600;
  margin-right: auto;
}
.chats {
  max-width: 12rem;
}
.pick {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.8rem;
  color: var(--pgpm-muted);
}
.log {
  flex: 1;
  overflow-y: auto;
  padding: 0.5rem 0.75rem;
}
.note {
  color: var(--pgpm-muted);
  font-size: 0.9rem;
}
.muted {
  color: var(--pgpm-muted);
  font-size: 0.85rem;
  margin: 0.2rem 0;
}
.failed {
  color: var(--pgpm-fail);
  font-size: 0.9rem;
}
.draft {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.thinking summary {
  cursor: pointer;
  font-size: 0.8rem;
  color: var(--pgpm-muted);
}
.thinking pre {
  white-space: pre-wrap;
  font-size: 0.78rem;
  max-height: 12rem;
  overflow: auto;
  color: var(--pgpm-muted);
}
.question {
  border: 1px solid var(--pgpm-border);
  border-radius: 0.5rem;
  padding: 0.5rem 0.6rem;
  margin: 0.5rem 0;
}
.question p {
  margin: 0 0 0.4rem;
  font-weight: 600;
}
.choices {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-bottom: 0.35rem;
}
.compose {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  padding: 0.5rem 0.75rem;
  border-top: 1px solid var(--pgpm-border);
}
.compose :deep(textarea) {
  width: 100%;
  max-height: 12rem;
}
.compose > :deep(.p-button) {
  align-self: flex-end;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
