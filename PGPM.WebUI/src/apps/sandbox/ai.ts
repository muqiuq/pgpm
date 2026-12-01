import type { Answer, Ask, Question } from './engine'

/**
 * `pgpm.ai()` out here: the worker's side of an app's question to the AI (docs/25-apps.md §10; PLM's `js/script/ai.js`).
 *
 * The engine cannot wait for a promise, so it waits in a read instead: the driver writes the question as a marked line,
 * the host hands it to `ask` (engine.ts), and the `ask` made here sends it to `POST /api/v1/ai/complete` as a synchronous
 * request, which a worker may make and a page may not, and answers what came back. Every way the server can answer is
 * turned into `pgpm.ai()`'s errors here, in one place. No DOM: it runs in the worker, and in the tests with a stand-in.
 *
 * What it is handed (`AiAccess`) comes from the page only with the app's AI flag and the user's *AI: Use*: the CSRF token
 * the page read from its cookie (a worker reads none), and whether the page believes it is online. Nothing of it reaches
 * the engine.
 */

/** How long one question may take; the server gives up on the model first. */
export const QUESTION_MS = 120_000

/** Where questions go (the backend's P36 endpoint). */
export const AI_COMPLETE_PATH = '/api/v1/ai/complete'

/** What the worker needs to ask, handed in by the page with the run. */
export interface AiAccess {
  /** The XSRF-TOKEN cookie's value, sent as X-XSRF-TOKEN (api/client.ts). */
  csrf: string
  online: boolean
  appId: string | null
  /** Where the API is: the page's origin (a worker's own location is its script's). */
  origin: string
}

const answered = (text: string): Answer => ({ ok: true, text, error: null, message: '' })
const refused = (error: string, message: string): Answer => ({ ok: false, text: null, error, message })
const failed = (message: string) => refused('failed', message)

export const timedOut = () => failed(`No answer in time: the AI took longer than ${QUESTION_MS / 1000} s.`)

const BUDGET = ['ai_budget_exhausted', 'ai_user_budget_exhausted', 'budget_exhausted']
const RATE = ['ai_run_limit', 'rate_limited']
const NOT_CONFIGURED = ['ai_not_configured', 'not_configured', 'ai_model_unknown']

/**
 * `pgpm.ai()`'s answer to what the server answered: 200 `{ text }` is ok; 0 (no answer at all) offline; a ProblemDetails'
 * `code` (or an `error`) decides the rest – budget, rate_limited, not_configured; a missing right is `denied`; 401
 * signed out; anything else failed, in the server's words.
 */
export function aiAnswer(status: number, body = ''): Answer {
  if (status === 0) return refused('offline', 'No connection to the server.')
  let data: Record<string, unknown> | null = null
  try {
    data = JSON.parse(body) as Record<string, unknown>
  } catch {
    // Not JSON: a proxy's page.
  }
  const code = typeof data?.code === 'string' ? data.code : typeof data?.error === 'string' ? data.error : ''
  const said =
    typeof data?.detail === 'string' && data.detail
      ? data.detail
      : typeof data?.message === 'string' && data.message
        ? data.message
        : `The server answered ${status}.`
  if (status === 200) {
    return typeof data?.text === 'string' ? answered(data.text) : failed('The server’s answer could not be read.')
  }
  if (BUDGET.includes(code)) return refused('budget', said)
  if (RATE.includes(code)) return refused('rate_limited', said)
  if (NOT_CONFIGURED.includes(code) || status === 503) return refused('not_configured', said)
  if (status === 403) return refused('denied', said)
  if (status === 401) return failed('Signed out: sign in again, then press again.')
  return failed(said)
}

/** The part of XMLHttpRequest a question uses: the browser's, or a stand-in. */
export interface SyncRequest {
  open(method: string, url: string, async: boolean): void
  setRequestHeader(name: string, value: string): void
  send(body: string): void
  timeout: number
  status: number
  responseText: string
}

/**
 * The worker's `ask`: a question as the driver wrote it, to `pgpm.ai()`'s answer, asked there and then. Offline, as the
 * page said, it answers at once and asks nothing. Otherwise `onWait({ model })` before the request and `onResume()` after
 * it, however it ended: the page holds the run's clock in between.
 */
export function asker(
  ai: AiAccess,
  {
    onWait,
    onResume,
    Request = (globalThis as unknown as { XMLHttpRequest: new () => SyncRequest }).XMLHttpRequest,
  }: { onWait?: (detail: { model?: string }) => void; onResume?: () => void; Request?: new () => SyncRequest } = {},
): Ask {
  return (question: Question) => {
    if (!ai?.online) return refused('offline', 'The app is offline.')
    const body: Record<string, unknown> = { prompt: String(question?.prompt ?? ''), appId: ai.appId }
    if (typeof question?.system === 'string') body.system = question.system
    if (typeof question?.model === 'string') body.model = question.model
    if (Number.isInteger(question?.max_tokens)) body.maxTokens = question.max_tokens
    onWait?.({ model: typeof question?.model === 'string' ? question.model : undefined })
    try {
      return request(Request, ai, body)
    } finally {
      onResume?.()
    }
  }
}

function request(Request: new () => SyncRequest, ai: AiAccess, body: Record<string, unknown>): Answer {
  const xhr = new Request()
  try {
    xhr.open('POST', `${ai.origin}${AI_COMPLETE_PATH}`, false)
    xhr.timeout = QUESTION_MS
    xhr.setRequestHeader('Content-Type', 'application/json')
    xhr.setRequestHeader('X-XSRF-TOKEN', String(ai.csrf ?? ''))
    xhr.send(JSON.stringify(body))
  } catch (err) {
    // A synchronous request throws for what an asynchronous one would call an error event.
    return (err as Error)?.name === 'TimeoutError' ? timedOut() : aiAnswer(0)
  }
  return aiAnswer(xhr.status, xhr.responseText)
}
