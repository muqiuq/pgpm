import { fetchApi, fetchJson } from '@/api/client'
import type {
  ChatItem,
  ChatMessage,
  ClientAnswer,
  ModelChoice,
  RunEvent,
  StartRequest,
  Step,
  ToolCall,
  VersionDetail,
} from './types'

/**
 * The apps' chat endpoints (docs/25-apps.md §9.2; PGPM/Api/V1/AiRunsController.cs), with the rules of `fetchApi`: same
 * origin, the CSRF header on unsafe calls, an ApiError for an error answer (status 0: not reached).
 */

/** Starts a run; the response is its SSE stream from event 0 (`X-Run-Id` names the run). */
export function startRun(appId: string, request: StartRequest, signal?: AbortSignal): Promise<Response> {
  return fetchApi('/api/v1/ai/runs', {
    method: 'POST',
    body: { ...request, appId },
    signal,
    headers: { Accept: 'text/event-stream' },
  })
}

/** A run's events after `after`, as SSE until it ends. */
export function followRun(runId: string, after: number, signal?: AbortSignal): Promise<Response> {
  return fetchApi(`/api/v1/ai/runs/${runId}/events?after=${after}`, {
    signal,
    headers: { Accept: 'text/event-stream' },
  })
}

/** A run's events after `after` as they are now (the polling fallback). */
export function pollRun(
  runId: string,
  after: number,
  signal?: AbortSignal,
): Promise<{ state: string; finished: boolean; events: RunEvent[] }> {
  return fetchJson(`/api/v1/ai/runs/${runId}/events?after=${after}&follow=false`, { signal })
}

export async function stopRun(runId: string): Promise<void> {
  await fetchApi(`/api/v1/ai/runs/${runId}/stop`, { method: 'POST', body: {} })
}

/** The browser's answers to a `client_call`; false when the run wasn't waiting for them any more (409). */
export async function answerRun(runId: string, callId: string, results: ClientAnswer[]): Promise<boolean> {
  try {
    await fetchApi(`/api/v1/ai/runs/${runId}/tool-results`, { method: 'POST', body: { callId, results } })
    return true
  } catch (e) {
    if ((e as { status?: number }).status === 409) return false
    throw e
  }
}

export function chatsOf(appId: string): Promise<ChatItem[]> {
  return fetchJson<ChatItem[]>(`/api/v1/ai/apps/${appId}/chats`)
}

/** A chat's messages; the JSON members the server leaves open are read here. */
export async function messagesOf(chatId: string): Promise<ChatMessage[]> {
  const list = await fetchJson<Record<string, unknown>[]>(`/api/v1/ai/chats/${chatId}/messages`)
  return list.map(toMessage)
}

export async function deleteChat(chatId: string): Promise<void> {
  await fetchApi(`/api/v1/ai/chats/${chatId}`, { method: 'DELETE' })
}

export function modelChoices(): Promise<ModelChoice[]> {
  return fetchJson<ModelChoice[]>('/api/v1/ai/models/choices?use=app.chat')
}

export function appVersion(appId: string, n: number): Promise<VersionDetail> {
  return fetchJson<VersionDetail>(`/api/v1/apps/${appId}/versions/${n}`)
}

export async function restoreVersion(appId: string, n: number): Promise<void> {
  await fetchApi(`/api/v1/apps/${appId}/versions/${n}/restore`, { method: 'POST', body: {} })
}

const text = (value: unknown) => (typeof value === 'string' ? value : null)
const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

/** A message as the server sends it (camelCase, JsonNode members as JSON), typed. */
export function toMessage(raw: Record<string, unknown>): ChatMessage {
  const calls = Array.isArray(raw.toolCalls)
    ? (raw.toolCalls as Record<string, unknown>[]).map((c): ToolCall => ({
        id: String(c.id ?? ''),
        name: String(c.name ?? ''),
        arguments: typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments ?? {}),
        kind: text(c.kind) ?? undefined,
      }))
    : null
  const role = raw.role === 'assistant' || raw.role === 'tool' ? raw.role : 'user'
  return {
    id: String(raw.id ?? ''),
    seq: count(raw.seq),
    turn: count(raw.turn),
    role,
    content: text(raw.content),
    reasoning: text(raw.reasoning),
    toolCalls: calls,
    toolCallId: text(raw.toolCallId),
    toolName: text(raw.toolName),
    version: typeof raw.version === 'number' ? raw.version : null,
    checks: raw.checks && typeof raw.checks === 'object' ? (raw.checks as Step) : null,
    stopped: raw.stopped === true,
    error: text(raw.error),
    tokensIn: count(raw.tokensIn),
    tokensOut: count(raw.tokensOut),
    cost: count(raw.cost),
    createdAt: text(raw.createdAt) ?? new Date(0).toISOString(),
  }
}

/**
 * Until the app is on the server: a new app lives only on this device until the sync has pushed its insert, and the
 * chat's endpoints would answer *App not found* meanwhile. Waits while the outbox holds the app's insert (at most
 * `ms`); true when it left.
 */
export async function untilOnServer(appId: string, ms = 15_000): Promise<boolean> {
  const { localDb } = await import('@/local/db')
  // Without the device's database (it failed to open) there is nothing to wait for.
  const pending = async () => {
    try {
      return await localDb()
        .outbox.where('[table+id]')
        .equals(['apps', appId])
        .filter((m) => m.op === 'insert')
        .count()
    } catch {
      return 0
    }
  }
  for (let waited = 0; ; waited += 200) {
    if (!(await pending())) return true
    if (waited >= ms) return false
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}
