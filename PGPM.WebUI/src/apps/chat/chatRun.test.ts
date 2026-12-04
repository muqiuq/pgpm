import { describe, expect, it, vi } from 'vitest'
import { until } from '@/test/memoryDb'
import { AppChatRuns, type RunDeps } from './chatRun'
import { message } from './fixtures'
import type { ClientAnswer, ClientCall, RunEvent } from './types'

/**
 * Following a run (docs/25-apps.md §9.2): started and read as SSE, its tools answered once in one `tool-results`, kept per
 * app so that a reload picks it up, followed again after a cut from where it got to, polled when the stream stays quiet.
 */

const sse = (events: RunEvent[]) =>
  events.map((e) => `id: ${e.seq}\nevent: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`).join('')

/** A response streaming these texts, then ending (or staying open with `open`). */
function stream(texts: string[], runId = 'run-1', open = false): Response {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const text of texts) controller.enqueue(encoder.encode(text))
      if (!open) controller.close()
    },
  })
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream', 'X-Run-Id': runId } })
}

const user = { seq: 1, type: 'message', data: { message: message('m1', 1, 'user', { content: 'Hi' }) } }
const run = { seq: 2, type: 'run', data: { id: 'run-1', chatId: 'chat-1', turn: 1 } }
const call = {
  seq: 3,
  type: 'client_call',
  data: { id: 'cc1', calls: [{ id: 'c1:check', name: 'check', arguments: { version: 2 } }] },
}
const answer = { seq: 4, type: 'message', data: { message: message('m2', 2, 'assistant', { content: 'Done.' }) } }
const done = { seq: 5, type: 'done', data: { reason: 'stop', version: 2 } }

function memoryStorage() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    map,
  }
}

function deps(overrides: Partial<RunDeps['api']> = {}, extra: Partial<RunDeps> = {}) {
  const answers: { runId: string; callId: string; results: ClientAnswer[] }[] = []
  const api: RunDeps['api'] = {
    startRun: vi.fn(async () => stream([sse([user, run, call, answer, done])])),
    followRun: vi.fn(async () => stream([sse([done])])),
    pollRun: vi.fn(async () => ({ state: 'done', finished: true, events: [] })),
    stopRun: vi.fn(async () => {}),
    answerRun: vi.fn(async (runId: string, callId: string, results: ClientAnswer[]) => {
      answers.push({ runId, callId, results })
      return true
    }),
    ...overrides,
  }
  const storage = memoryStorage()
  const value: RunDeps = {
    api,
    answer: vi.fn(async (_appId: string, calls: ClientCall[]) =>
      calls.map((c) => ({ id: c.id, ok: true, result: { status: 'ok' } })),
    ),
    storage,
    listen: false,
    silenceMs: 5000,
    pollMs: 10,
    retryMs: [5, 5, 5],
    ...extra,
  }
  return { deps: value, api, answers, storage }
}

describe('AppChatRuns', () => {
  it('starts a run, follows it to its end, and answers its tools once', async () => {
    const { deps: d, answers, storage } = deps()
    const runs = new AppChatRuns(d)
    await runs.start('app-1', { text: 'Hi' })
    expect(runs.busy('app-1') || runs.state('app-1')?.phase === 'ended').toBe(true)
    await until(() => runs.state('app-1')?.phase === 'ended', 'the run to end')
    const state = runs.state('app-1')!
    expect(state.view.messages.map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(state.view.end).toMatchObject({ kind: 'done', reason: 'stop' })
    await until(() => answers.length === 1, 'the answer')
    expect(answers[0]).toMatchObject({ runId: 'run-1', callId: 'cc1', results: [{ id: 'c1:check', ok: true }] })
    expect(d.answer).toHaveBeenCalledTimes(1)
    expect(storage.map.size).toBe(0)
    expect(runs.busy('app-1')).toBe(false)
  })

  it('follows a run again from where it got to after the stream was cut', async () => {
    const { deps: d, api } = deps({
      startRun: vi.fn(async () => stream([sse([user, run])])),
      followRun: vi.fn(async () => stream([sse([user, run, answer, done])])),
    })
    const runs = new AppChatRuns(d)
    await runs.start('app-1', { text: 'Hi' })
    await until(() => runs.state('app-1')?.phase === 'ended', 'the run to end after the cut')
    expect(api.followRun).toHaveBeenCalledWith('run-1', 2, expect.anything())
    expect(runs.state('app-1')!.view.messages.map((m) => m.id)).toEqual(['m1', 'm2'])
  })

  it('picks a kept run up after a reload, and says when the server forgot it', async () => {
    const storage = memoryStorage()
    storage.setItem('pgpm.appChat.runs', JSON.stringify({ 'app-1': { runId: 'run-1', chatId: 'chat-1', seq: 3 } }))
    const { deps: d, api } = deps({}, { storage })
    const runs = new AppChatRuns(d)
    await until(() => runs.state('app-1')?.phase === 'ended', 'the kept run to end')
    expect(api.followRun).toHaveBeenCalledWith('run-1', 3, expect.anything())

    const gone = deps(
      { followRun: vi.fn(async () => Promise.reject(Object.assign(new Error('Run not found.'), { status: 404 }))) },
      { storage },
    )
    storage.setItem('pgpm.appChat.runs', JSON.stringify({ 'app-2': { runId: 'run-2', chatId: null, seq: 0 } }))
    const forgotten = new AppChatRuns(gone.deps)
    await until(() => forgotten.state('app-2')?.phase === 'ended', 'the forgotten run')
    expect(forgotten.state('app-2')!.view.end).toEqual({ kind: 'gone' })
  })

  it('stops a run the server hasn’t answered for yet, once it has', async () => {
    let release!: (r: Response) => void
    const { deps: d, api } = deps({
      startRun: vi.fn(() => new Promise<Response>((resolve) => (release = resolve))),
    })
    const runs = new AppChatRuns(d)
    const started = runs.start('app-1', { text: 'Hi' })
    await runs.stop('app-1')
    expect(api.stopRun).not.toHaveBeenCalled()
    release(stream([sse([user, run, { seq: 3, type: 'stopped', data: {} }])]))
    await started
    expect(api.stopRun).toHaveBeenCalledWith('run-1')
    await until(() => runs.state('app-1')?.phase === 'ended', 'the stop')
    expect(runs.state('app-1')!.view.end).toEqual({ kind: 'stopped' })
  })

  it('polls when the stream stays quiet', async () => {
    const { deps: d, api } = deps(
      {
        startRun: vi.fn(async () => stream([sse([user, run])], 'run-1', true)),
        pollRun: vi.fn(async (_runId: string, after: number) =>
          after < 5
            ? { state: 'running', finished: false, events: [answer, done] }
            : { state: 'done', finished: true, events: [] },
        ),
      },
      { silenceMs: 30 },
    )
    const runs = new AppChatRuns(d)
    await runs.start('app-1', { text: 'Hi' })
    await until(() => runs.state('app-1')?.phase === 'ended', 'the polled end')
    expect(api.pollRun).toHaveBeenCalledWith('run-1', 2)
    expect(runs.state('app-1')!.view.messages.map((m) => m.id)).toEqual(['m1', 'm2'])
  })

  it('refuses a second run of the same app, and throws a refused start', async () => {
    const { deps: d } = deps({ startRun: vi.fn(async () => stream([sse([user, run])], 'run-1', true)) })
    const runs = new AppChatRuns(d)
    await runs.start('app-1', { text: 'Hi' })
    await expect(runs.start('app-1', { text: 'Again' })).rejects.toThrow('already working')
    const refused = deps({ startRun: vi.fn(async () => Promise.reject(new Error('You need AI: Use.'))) })
    const other = new AppChatRuns(refused.deps)
    await expect(other.start('app-9', { text: 'Hi' })).rejects.toThrow('You need AI: Use.')
    expect(other.state('app-9')).toBeUndefined()
  })
  it('keeps trying past its retries, and sends a Stop that failed offline once the run answers again (doc 28)', async () => {
    let offline = false
    const lost = () => Promise.reject(new TypeError('Failed to fetch'))
    const { deps: d, api } = deps({
      startRun: vi.fn(async () => stream([sse([user, run])])),
      followRun: vi.fn(() => (offline ? lost() : Promise.resolve(stream([sse([user, run])], 'run-1', true)))),
      stopRun: vi.fn(() => (offline ? lost() : Promise.resolve())),
    })
    offline = true
    const runs = new AppChatRuns(d)
    await runs.start('app-1', { text: 'Hi' })
    await runs.stop('app-1')
    expect(runs.state('app-1')!.stopping).toBe(true)
    // More attempts than retryMs has entries: it doesn't give up (the server down while the browser says online).
    await until(() => vi.mocked(api.followRun).mock.calls.length >= 6, 'more follows than retries')
    expect(api.stopRun).toHaveBeenCalledTimes(1)
    offline = false
    await until(() => vi.mocked(api.stopRun).mock.calls.length === 2, 'the stop sent again')
    expect(api.stopRun).toHaveBeenLastCalledWith('run-1')
  })
})
