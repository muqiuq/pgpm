import { toMessage } from './api'
import type { ChatMessage, RunEvent } from './types'

/** A change of the app's code a run made (the `code` event): the new version, what it replaced, its +/−. */
export interface CodeChange {
  version: number
  previous: number
  added: number
  removed: number
  summary: string | null
}

/** The model's question (`ask_user`): the run ended; the answer starts the next one. */
export interface Question {
  callId: string
  question: string
  choices: string[]
}

/** How a run ended. */
export type RunEnd =
  | { kind: 'done'; reason: string; version: number | null; strongerModelId: string | null }
  | { kind: 'failed'; code: string; message: string }
  | { kind: 'stopped' }
  | { kind: 'ask'; question: Question }
  /** The server forgot the run before this device saw its end (a restart, or more than 10 minutes). */
  | { kind: 'gone' }

/** What is being written now: the round's text and thinking as they stream, and the tools begun. */
export interface Draft {
  text: string
  thinking: string
  tools: string[]
}

/**
 * A run as the panel draws it (docs/25-apps.md §9.2): settled messages (`message` events are the truth), the draft the
 * deltas draw, the code changes, the queue and round, the cost so far, and how it ended.
 */
export interface RunView {
  runId: string | null
  chatId: string | null
  seq: number
  turn: number | null
  model: string | null
  effort: string | null
  queued: number | null
  round: { n: number; of: number } | null
  draft: Draft
  messages: ChatMessage[]
  codes: CodeChange[]
  escalated: string | null
  cost: number
  end: RunEnd | null
}

export const NO_DRAFT: Draft = Object.freeze({ text: '', thinking: '', tools: [] }) as Draft

export function emptyRun(runId: string | null = null, chatId: string | null = null): RunView {
  return {
    runId,
    chatId,
    seq: 0,
    turn: null,
    model: null,
    effort: null,
    queued: null,
    round: null,
    draft: NO_DRAFT,
    messages: [],
    codes: [],
    escalated: null,
    cost: 0,
    end: null,
  }
}

const str = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback)
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/**
 * One event of a run, applied (PLM's `reduceRunEvent`). Pure: an event already dealt with – its number at or below the
 * last one – changes nothing, so following a run again from where it was left is safe, and a replay draws the same as
 * the live stream did. Deltas only draw the draft; `message` events settle it.
 */
export function reduceRunEvent(state: RunView, event: RunEvent): RunView {
  const { seq, type, data } = event
  if (seq && seq <= state.seq) return state
  const next: RunView = { ...state, seq: Math.max(state.seq, seq) }
  const draft = (patch: Partial<Draft>): RunView => ({ ...next, draft: { ...next.draft, ...patch } })
  switch (type) {
    case 'run':
      return {
        ...next,
        runId: str(data.id, next.runId ?? '') || next.runId,
        chatId: str(data.chatId) || next.chatId,
        model: str(data.model) || next.model,
        effort: str(data.effort) || null,
        turn: num(data.turn),
      }
    case 'queued':
      return { ...next, queued: num(data.position) }
    case 'round':
      return { ...next, queued: null, round: { n: num(data.n) ?? 1, of: num(data.of) ?? 0 }, draft: NO_DRAFT }
    case 'text':
      return draft({ text: next.draft.text + str(data.delta) })
    case 'reasoning':
      return draft({ thinking: next.draft.thinking + str(data.delta) })
    case 'tool_started':
      return draft({ tools: [...next.draft.tools, str(data.name)] })
    case 'message': {
      const raw = data.message
      if (!raw || typeof raw !== 'object') return next
      const message = toMessage(raw as Record<string, unknown>)
      if (!message.id || next.messages.some((m) => m.id === message.id)) return next
      return {
        ...next,
        messages: [...next.messages, message],
        // The model's message replaces its draft; a tool's result leaves the next round's draft alone.
        draft: message.role === 'assistant' ? NO_DRAFT : next.draft,
      }
    }
    case 'code':
      return {
        ...next,
        codes: [
          ...next.codes,
          {
            version: num(data.version) ?? 0,
            previous: num(data.previous) ?? 0,
            added: num(data.added) ?? 0,
            removed: num(data.removed) ?? 0,
            summary: str(data.summary) || null,
          },
        ],
      }
    case 'usage':
      return { ...next, cost: num(data.runCost) ?? next.cost }
    case 'escalated':
      return { ...next, escalated: str(data.effort) || null }
    case 'ask_user':
      return {
        ...next,
        draft: NO_DRAFT,
        end: {
          kind: 'ask',
          question: {
            callId: str(data.callId),
            question: str(data.question),
            choices: Array.isArray(data.choices) ? data.choices.map((c) => String(c)) : [],
          },
        },
      }
    case 'done':
      return {
        ...next,
        draft: NO_DRAFT,
        end: {
          kind: 'done',
          reason: str(data.reason, 'stop'),
          version: num(data.version),
          strongerModelId: str(data.strongerModelId) || null,
        },
      }
    case 'failed':
      return {
        ...next,
        draft: NO_DRAFT,
        end: { kind: 'failed', code: str(data.code, 'error'), message: str(data.message, 'The run failed.') },
      }
    case 'stopped':
      return { ...next, draft: NO_DRAFT, end: { kind: 'stopped' } }
    default:
      // ping, tool_result, client_call (the client tools answer it), and what a later server adds.
      return next
  }
}

/** The events that end a run. */
export const ENDING = new Set(['done', 'failed', 'stopped', 'ask_user'])
