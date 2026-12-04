import { reactive, shallowReactive } from 'vue'
import * as api from './api'
import { answerCalls, defaultToolDeps } from './clientTools'
import { emptyRun, ENDING, reduceRunEvent, type RunView } from './reduce'
import { parseEvent, sseParser, type SseItem } from './sse'
import type { ClientAnswer, ClientCall, RunEvent, StartRequest } from './types'

/**
 * Following the apps' chat runs (docs/25-apps.md §9.2; PLM's `chatrun.js`): the part of the chat that outlives the screen.
 * A run is the server's; this device starts it, reads its events, answers its tools, and picks it up again – after a
 * reload, when the tab is shown again, when the connection is back, and on a schedule after a lost one (1, 3, 10, 30,
 * 60 s). Which run, and how far it had got, is kept per app in localStorage. When the stream goes quiet (no event, not
 * even a ping, for 20 s while the run is open: a proxy that holds SSE back) it polls instead. One run per app.
 */

export type Phase = 'starting' | 'following' | 'waiting' | 'polling' | 'ended'

/** A run of an app as the panel watches it. */
export interface RunState {
  appId: string
  phase: Phase
  view: RunView
  /** The connection broke; it is being picked up again. */
  connectionLost: boolean
  /** When this device started (or picked up) the run, for the clock. */
  startedAt: number
  /** Stop was pressed and the server hasn't ended the run yet (offline: it is sent once the connection is back). */
  stopping?: boolean
}

export interface RunDeps {
  api: Pick<typeof api, 'startRun' | 'followRun' | 'pollRun' | 'stopRun' | 'answerRun'>
  /** The browser's tools (clientTools.ts). */
  answer: (appId: string, calls: ClientCall[]) => Promise<ClientAnswer[]>
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
  /** Watches `online` and `visibilitychange` (none in tests). */
  listen: boolean
  silenceMs: number
  pollMs: number
  retryMs: readonly number[]
}

/** The waits before following a dropped run again; after the last, only a reason to try does (online, shown). */
export const RETRY_MS = [1000, 3000, 10_000, 30_000, 60_000] as const

const STORAGE_KEY = 'pgpm.appChat.runs'

interface Kept {
  runId: string
  chatId: string | null
  seq: number
}

interface Entry {
  state: RunState
  controller: AbortController | null
  silence: ReturnType<typeof setTimeout> | null
  timer: ReturnType<typeof setTimeout> | null
  silenced: boolean
  tries: number
  stopWanted: boolean
  answered: Set<string>
}

const statusOf = (e: unknown) => (e as { status?: number } | null)?.status

export class AppChatRuns {
  private readonly entries = new Map<string, Entry>()
  /** The panels' view: one reactive state per app. */
  private readonly states = shallowReactive(new Map<string, RunState>())

  constructor(private readonly deps: RunDeps) {
    for (const [appId, kept] of Object.entries(this.read())) {
      const entry = this.entry(appId, emptyRun(kept.runId, kept.chatId), 'waiting')
      entry.state.view = { ...entry.state.view, seq: kept.seq }
      void this.follow(entry)
    }
    if (deps.listen && typeof window !== 'undefined') {
      const again = () => {
        for (const entry of this.entries.values()) {
          if (entry.state.phase === 'waiting') void this.follow(entry)
        }
      }
      window.addEventListener('online', again)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') again()
      })
    }
  }

  /** The run of an app (the last one, ended or not), or undefined. */
  state(appId: string): RunState | undefined {
    return this.states.get(appId)
  }

  /** Whether a run of this app is open: the code view is read-only meanwhile (§7.3). */
  busy(appId: string): boolean {
    const phase = this.states.get(appId)?.phase
    return phase !== undefined && phase !== 'ended'
  }

  /** Forgets an ended run (a new chat, another chat opened). */
  forget(appId: string): void {
    const entry = this.entries.get(appId)
    if (entry && entry.state.phase !== 'ended') return
    this.entries.delete(appId)
    this.states.delete(appId)
  }

  /**
   * Starts a run of the app: resolves once the server took it (its id known), and follows it in the background. A refusal
   * (no right, the budget, the app busy) is thrown as the ApiError it is.
   */
  async start(appId: string, request: StartRequest): Promise<void> {
    if (this.busy(appId)) throw new Error('The AI is already working on this app.')
    this.entries.delete(appId)
    const entry = this.entry(appId, emptyRun(null, request.chatId ?? null), 'starting')
    const controller = new AbortController()
    entry.controller = controller
    let response: Response
    try {
      response = await this.deps.api.startRun(appId, request, controller.signal)
    } catch (e) {
      this.entries.delete(appId)
      this.states.delete(appId)
      throw e
    }
    const runId = response.headers.get('X-Run-Id')
    entry.state.view = { ...entry.state.view, runId }
    this.keep(entry)
    if (entry.stopWanted && runId) void this.deps.api.stopRun(runId).catch(() => {})
    entry.state.phase = 'following'
    void this.read$(entry, response)
  }

  /** Stop: also before the server took the run (it is stopped once it is). */
  async stop(appId: string): Promise<void> {
    const entry = this.entries.get(appId)
    if (!entry || entry.state.phase === 'ended') return
    entry.state.stopping = true
    const runId = entry.state.view.runId
    if (!runId) {
      entry.stopWanted = true
      return
    }
    try {
      await this.deps.api.stopRun(runId)
      entry.stopWanted = false
    } catch (e) {
      if (statusOf(e) === 404) this.end(entry, { kind: 'gone' })
      // Offline or the server unreachable: asked again as soon as the run is reached again (doc 28 M1).
      else entry.stopWanted = true
    }
  }

  /** A stop that couldn't be sent, sent now that the run answers again. */
  private stopIfWanted(entry: Entry): void {
    const runId = entry.state.view.runId
    if (!entry.stopWanted || !runId) return
    void this.deps.api.stopRun(runId).then(
      () => (entry.stopWanted = false),
      () => {},
    )
  }

  // --- following ---------------------------------------------------------------------------------------------------

  private entry(appId: string, view: RunView, phase: Phase): Entry {
    const state = reactive<RunState>({ appId, phase, view, connectionLost: false, startedAt: Date.now() }) as RunState
    const entry: Entry = {
      state,
      controller: null,
      silence: null,
      timer: null,
      silenced: false,
      tries: 0,
      stopWanted: false,
      answered: new Set(),
    }
    this.entries.set(appId, entry)
    this.states.set(appId, state)
    return entry
  }

  /**
   * Reads a response's stream to its end. A stream that ends without the run's end is followed again; one cut for its
   * silence is polled.
   */
  private async read$(entry: Entry, response: Response): Promise<void> {
    try {
      await this.consume(entry, response)
    } catch (e) {
      this.failedToFollow(entry, e)
      return
    }
    if (entry.state.phase === 'ended') return
    if (entry.silenced) void this.poll(entry)
    else this.retry(entry)
  }

  private async follow(entry: Entry): Promise<void> {
    if (entry.state.phase === 'ended') return
    const runId = entry.state.view.runId
    if (!runId) return
    clearTimeout(entry.timer ?? undefined)
    entry.timer = null
    entry.silenced = false
    entry.state.phase = 'following'
    const controller = new AbortController()
    entry.controller = controller
    let response: Response
    try {
      response = await this.deps.api.followRun(runId, entry.state.view.seq, controller.signal)
    } catch (e) {
      this.failedToFollow(entry, e)
      return
    }
    entry.tries = 0
    entry.state.connectionLost = false
    this.stopIfWanted(entry)
    await this.read$(entry, response)
  }

  private failedToFollow(entry: Entry, error: unknown): void {
    if (entry.state.phase === 'ended') return
    this.disarm(entry)
    if (entry.silenced) {
      void this.poll(entry)
      return
    }
    const status = statusOf(error)
    if (status === 404) {
      this.end(entry, { kind: 'gone' })
      return
    }
    if (status === 401 || status === 403) {
      this.end(entry, { kind: 'failed', code: 'signed_out', message: 'Your session ended: sign in again.' })
      return
    }
    this.retry(entry)
  }

  /**
   * After a lost connection: again after 1, 3, 10, 30 s, then every 60 s – and at once when there is a reason (online,
   * shown). A server that is down while the browser says online never sends `online` (doc 28 M2).
   */
  private retry(entry: Entry): void {
    if (entry.state.phase === 'ended') return
    entry.state.connectionLost = true
    entry.state.phase = 'waiting'
    const wait = this.deps.retryMs[Math.min(entry.tries++, this.deps.retryMs.length - 1)]
    if (wait === undefined) return
    clearTimeout(entry.timer ?? undefined)
    entry.timer = setTimeout(() => void this.follow(entry), wait)
  }

  /** The polling fallback (`?follow=false`): while SSE stays quiet. */
  private async poll(entry: Entry): Promise<void> {
    const runId = entry.state.view.runId
    if (!runId || entry.state.phase === 'ended') return
    entry.state.phase = 'polling'
    try {
      const page = await this.deps.api.pollRun(runId, entry.state.view.seq)
      entry.tries = 0
      entry.state.connectionLost = false
      this.stopIfWanted(entry)
      for (const event of page.events) this.apply(entry, event)
      // `apply` may have ended it.
      if ((entry.state.phase as Phase) === 'ended') return
      if (page.finished && !page.events.length) {
        this.end(entry, entry.state.view.end ?? { kind: 'gone' })
        return
      }
      entry.timer = setTimeout(() => void this.poll(entry), this.deps.pollMs)
    } catch (e) {
      if (statusOf(e) === 404) {
        this.end(entry, { kind: 'gone' })
        return
      }
      entry.state.connectionLost = true
      const wait = this.deps.retryMs[Math.min(entry.tries++, this.deps.retryMs.length - 1)] ?? this.deps.pollMs
      entry.timer = setTimeout(() => void this.poll(entry), wait)
    }
  }

  private async consume(entry: Entry, response: Response): Promise<void> {
    const reader = response.body?.getReader()
    if (!reader) throw new Error('The run sent no stream.')
    // Cut (silence, the run's end): the stream goes too, whoever made it.
    const signal = entry.controller?.signal
    const cancel = () => void reader.cancel().catch(() => {})
    signal?.addEventListener('abort', cancel, { once: true })
    const decoder = new TextDecoder()
    const items: SseItem[] = []
    const parser = sseParser((item) => items.push(item))
    this.arm(entry)
    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) return
        this.arm(entry)
        parser.push(decoder.decode(chunk.value, { stream: true }))
        for (const item of items.splice(0)) {
          const event = parseEvent(item)
          if (event) this.apply(entry, event)
        }
        if (entry.state.phase === 'ended') return
      }
    } finally {
      this.disarm(entry)
      signal?.removeEventListener('abort', cancel)
    }
  }

  /** Silence: no byte for `silenceMs` while the run is open – the stream is cut and polling takes over. */
  private arm(entry: Entry): void {
    clearTimeout(entry.silence ?? undefined)
    entry.silence = setTimeout(() => {
      if (entry.state.phase === 'ended') return
      entry.silenced = true
      entry.controller?.abort()
    }, this.deps.silenceMs)
  }

  private disarm(entry: Entry): void {
    clearTimeout(entry.silence ?? undefined)
    entry.silence = null
  }

  private apply(entry: Entry, event: RunEvent): void {
    const before = entry.state.view
    const after = reduceRunEvent(before, event)
    if (after === before) return
    entry.state.view = after
    this.keep(entry)
    if (event.type === 'client_call') void this.answer(entry, event.data)
    if (ENDING.has(event.type)) this.end(entry, after.end)
  }

  /** The run's tools, answered from this device in one `tool-results`; once per call, a replay included. */
  private async answer(entry: Entry, data: Record<string, unknown>): Promise<void> {
    const callId = String(data.id ?? '')
    const runId = entry.state.view.runId
    if (!callId || !runId || entry.answered.has(callId)) return
    entry.answered.add(callId)
    const calls = (Array.isArray(data.calls) ? data.calls : []).map((c): ClientCall => ({
      id: String((c as Record<string, unknown>).id ?? ''),
      name: String((c as Record<string, unknown>).name ?? ''),
      arguments: ((c as Record<string, unknown>).arguments as Record<string, unknown> | undefined) ?? {},
    }))
    let answers: ClientAnswer[]
    try {
      answers = await this.deps.answer(entry.state.appId, calls)
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      answers = calls.map((c) => ({ id: c.id, ok: false, error }))
    }
    try {
      await this.deps.api.answerRun(runId, callId, answers)
    } catch {
      // The run goes on without them: its tools time out and say so.
    }
  }

  private end(entry: Entry, end: RunView['end']): void {
    this.disarm(entry)
    clearTimeout(entry.timer ?? undefined)
    entry.timer = null
    entry.state.view = {
      ...entry.state.view,
      end: end ?? entry.state.view.end,
      draft: { text: '', thinking: '', tools: [] },
    }
    entry.state.phase = 'ended'
    entry.state.connectionLost = false
    entry.controller?.abort()
    entry.controller = null
    const kept = this.read()
    delete kept[entry.state.appId]
    this.write(kept)
  }

  // --- what is kept --------------------------------------------------------------------------------------------------

  private keep(entry: Entry): void {
    const { runId, chatId, seq } = entry.state.view
    if (!runId || entry.state.phase === 'ended') return
    const kept = this.read()
    kept[entry.state.appId] = { runId, chatId, seq }
    this.write(kept)
  }

  private read(): Record<string, Kept> {
    try {
      const text = this.deps.storage?.getItem(STORAGE_KEY)
      const value = text ? (JSON.parse(text) as unknown) : null
      return value && typeof value === 'object' ? (value as Record<string, Kept>) : {}
    } catch {
      return {}
    }
  }

  private write(kept: Record<string, Kept>): void {
    try {
      if (Object.keys(kept).length) this.deps.storage?.setItem(STORAGE_KEY, JSON.stringify(kept))
      else this.deps.storage?.removeItem(STORAGE_KEY)
    } catch {
      // A full or blocked storage: a reload then doesn't pick the run up; its messages are on the server anyway.
    }
  }
}

let instance: AppChatRuns | null = null

/** Another run client for the page (tests). */
export function setAppChatRuns(runs: AppChatRuns | null): void {
  instance = runs
}

/** The device's run client (one for the page). */
export function appChatRuns(): AppChatRuns {
  instance ??= new AppChatRuns({
    api,
    answer: async (appId, calls) => answerCalls(appId, calls, await defaultToolDeps()),
    storage: typeof localStorage === 'undefined' ? null : localStorage,
    listen: true,
    silenceMs: 20_000,
    pollMs: 1000,
    retryMs: RETRY_MS,
  })
  return instance
}
