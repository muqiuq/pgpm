import { AI_COMPLETE_PATH, aiAnswer, type AiAccess } from './ai'
import { appDriver, eventLine, readFiles, readStep, type AppLimits, type AppOutcome, type AppRunInput } from './app'
import type { SessionCall, SessionEvent, SessionStep } from './app'
import { runSession } from './engine'
import type { WaitMode } from './wasi'

/**
 * A live app's session where its engine runs (docs/30-live-apps.md §6): in the worker (worker.ts), or in this thread for
 * the tests, the eval runner and the AI's checks. It hands the engine its events one at a time, reads each step back
 * (app.ts readStep), answers the step's questions to the AI itself – the CSRF token stays here, as for `pgpm.ai` (doc
 * 25 §10) – and tells the page the rest: the step, the engine's time in it, its memory, the files.
 *
 * No DOM: the worker and Node run it alike.
 */

/** What a session tells the page. */
export interface SessionSink {
  /** The engine has read its input; the app's code is about to run. */
  started(): void
  /** The engine runs again (an event arrived): the page's step clock runs. */
  busy(): void
  /** A step ended: the engine waits for the next event. `ms`: the engine's time in it. */
  step(step: SessionStep, ms: number, memoryBytes: number): void
  /** A question to the AI is waiting for its answer (`model` as asked), or has its answer. */
  waiting(call: number, waiting: boolean, model?: string): void
  file(file: ReturnType<typeof readFiles>[number]): void
  /** The session is over: the driver's last answer, or why it died. */
  ended(outcome: AppOutcome): void
}

/** Asks the AI one call's question: parts as they come (a stream), then the end. Never throws. */
export type SessionAsk = (
  call: Extract<SessionCall, { kind: 'ai' }>,
  reply: (event: Extract<SessionEvent, { type: 'reply' }>) => void,
  signal: AbortSignal,
) => Promise<void>

export interface SessionHostOptions {
  module: WebAssembly.Module
  mode: WaitMode
  input: AppRunInput
  limits?: Partial<AppLimits> | null
  /** How questions to the AI are asked; without, {@link fetchAsk} with `ai`, or every question denied without that. */
  ask?: SessionAsk | null
  ai?: AiAccess | null
  /** The AI's own checks (docs/30 §8.5, L9): every question answered with {@link STUB_ANSWER}, in three parts, free. */
  stubAi?: boolean
}

/** What the AI's checks of a live app answer its questions to the AI with. */
export const STUB_ANSWER = '[An AI answer would appear here]'

/** The checks' AI: the stub answer, streamed in three parts. */
export const stubAsk: SessionAsk = async (call, reply) => {
  if (call.stream) {
    const third = Math.ceil(STUB_ANSWER.length / 3)
    for (let at = 0; at < STUB_ANSWER.length; at += third) {
      reply({ type: 'reply', id: call.id, part: STUB_ANSWER.slice(at, at + third) })
    }
  }
  reply({ type: 'reply', id: call.id, done: true, ok: true, text: STUB_ANSWER })
}

export interface SessionHost {
  send(event: SessionEvent): void
  /**
   * The page's AI access now (the CSRF token, online or not): a question asks with what the page last gave, never with
   * what it had when the session started – a session outlives a lost connection and a new token.
   */
  setAccess(ai: AiAccess | null): void
  /** Ends standard input: the engine's next read is its end. */
  close(): void
}

/** The answer a question gets when nothing out here may ask. */
const denied = (id: number): Extract<SessionEvent, { type: 'reply' }> => ({
  type: 'reply',
  id,
  done: true,
  ok: false,
  text: null,
  error: 'denied',
  message: 'Nothing out here may ask the AI.',
})

export function startSessionHost(options: SessionHostOptions, sink: SessionSink): SessionHost {
  const queue: string[] = []
  let wake: ((line: string | null) => void) | null = null
  let closed = false
  let resumedAt = 0
  const asking = new Map<number, AbortController>()
  let access = options.ai ?? null
  const ask: SessionAsk | null = options.stubAi
    ? stubAsk
    : (options.ask ??
      (async (call, reply, signal) => {
        if (access) await fetchAsk(access)(call, reply, signal)
        else reply(denied(call.id))
      }))

  const push = (line: string | null) => {
    if (closed) return
    if (line === null) closed = true
    if (wake) {
      const w = wake
      wake = null
      w(line)
    } else if (line !== null) queue.push(line)
  }
  const send = (event: SessionEvent) => push(eventLine(event))

  const answer = (call: Extract<SessionCall, { kind: 'ai' }>) => {
    if (!ask) {
      send(denied(call.id))
      return
    }
    const controller = new AbortController()
    asking.set(call.id, controller)
    const model = typeof call.question.model === 'string' ? call.question.model : undefined
    sink.waiting(call.id, true, model)
    let over = false
    const reply = (event: Extract<SessionEvent, { type: 'reply' }>) => {
      if (over || controller.signal.aborted) return
      if (event.done) {
        over = true
        asking.delete(call.id)
        sink.waiting(call.id, false)
      }
      send(event)
    }
    void ask(call, reply, controller.signal)
      .catch(() => undefined)
      .finally(() => {
        if (!over && !controller.signal.aborted) {
          reply({ type: 'reply', id: call.id, done: true, ok: false, error: 'failed', message: 'No answer came.' })
        }
      })
  }

  void (async () => {
    const outcome = await runSession(options.module, appDriver, options.input, options.limits ?? null, {
      mode: options.mode,
      next: () => {
        const line = queue.shift()
        if (line !== undefined) return Promise.resolve(line).then((l) => (sink.busy(), (resumedAt = now()), l))
        if (closed) return Promise.resolve(null)
        return new Promise<string | null>((resolve) => {
          wake = (l) => {
            if (l !== null) {
              sink.busy()
              resumedAt = now()
            }
            resolve(l)
          }
        })
      },
      onStarted: () => {
        resumedAt = now()
        sink.started()
      },
      onStep: (json, memoryBytes) => {
        const step = readStep(json, { ...appDriver.LIMITS, ...options.limits })
        if (!step) return
        for (const id of step.cancel) {
          asking.get(id)?.abort()
          asking.delete(id)
          sink.waiting(id, false)
        }
        for (const call of step.calls) if (call.kind === 'ai') answer(call)
        sink.step(step, Math.max(0, Math.round(now() - resumedAt)), memoryBytes)
      },
      onFile: (json) => {
        const [file] = readFiles([json], { ...appDriver.LIMITS, ...options.limits })
        if (file) sink.file(file)
      },
    })
    closed = true
    for (const controller of asking.values()) controller.abort()
    sink.ended(outcome)
  })()

  return {
    send,
    setAccess: (ai) => {
      access = ai
    },
    close: () => push(null),
  }
}

const now = () => performance.now()

/**
 * The browser's way to ask: `POST /api/v1/ai/complete`, streamed as server-sent events for `ev.ai.stream()` (docs/30
 * §7.1), answered whole for `ev.ai.ask()`. Every way it can fail is a reply with one of `pgpm.ai()`'s errors (ai.ts).
 */
export function fetchAsk(ai: AiAccess, fetcher: typeof fetch = fetch): SessionAsk {
  return async (call, reply, signal) => {
    const end = (status: number, body = '') => {
      const answered = aiAnswer(status, body)
      reply({
        type: 'reply',
        id: call.id,
        done: true,
        ok: answered.ok,
        text: answered.text,
        error: answered.error,
        message: answered.message,
      })
    }
    if (!ai.online) return end(0)
    const q = call.question
    const body: Record<string, unknown> = { appId: ai.appId, stream: call.stream }
    if (Array.isArray(q.messages)) body.messages = q.messages
    else body.prompt = String(q.prompt ?? '')
    if (typeof q.system === 'string') body.system = q.system
    if (typeof q.model === 'string') body.model = q.model
    if (Number.isInteger(q.max_tokens)) body.maxTokens = q.max_tokens
    let response: Response
    try {
      response = await fetcher(`${ai.origin}${AI_COMPLETE_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': String(ai.csrf ?? '') },
        body: JSON.stringify(body),
        credentials: 'same-origin',
        signal,
      })
    } catch {
      if (!signal.aborted) end(0)
      return
    }
    const streamed = call.stream && response.ok && (response.headers.get('content-type') ?? '').includes('event-stream')
    if (!streamed) return end(response.status, await response.text().catch(() => ''))
    let whole = ''
    let finished = false
    try {
      for await (const data of serverEvents(response.body!)) {
        let said: Record<string, unknown>
        try {
          said = JSON.parse(data) as Record<string, unknown>
        } catch {
          continue
        }
        if (typeof said.delta === 'string') {
          whole += said.delta
          reply({ type: 'reply', id: call.id, part: said.delta })
        } else if (said.done === true) {
          finished = true
          reply({
            type: 'reply',
            id: call.id,
            done: true,
            ok: true,
            text: typeof said.text === 'string' ? said.text : whole,
          })
          return
        } else if (typeof said.error === 'string') {
          finished = true
          const answered = aiAnswer(500, JSON.stringify({ code: said.error, detail: said.message }))
          reply({ type: 'reply', id: call.id, done: true, ok: false, error: answered.error, message: answered.message })
          return
        }
      }
    } catch {
      // The connection broke: said below.
    }
    if (!finished && !signal.aborted) {
      reply({ type: 'reply', id: call.id, done: true, ok: false, error: 'failed', message: 'The answer broke off.' })
    }
  }
}

/** The `data:` payloads of a server-sent event stream, one per event. */
export async function* serverEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let at: number
    while ((at = buffer.search(/\r?\n\r?\n/)) !== -1) {
      const block = buffer.slice(0, at)
      buffer = buffer.slice(buffer[at] === '\r' ? at + 4 : at + 2)
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, ''))
        .join('\n')
      if (data) yield data
    }
  }
}
