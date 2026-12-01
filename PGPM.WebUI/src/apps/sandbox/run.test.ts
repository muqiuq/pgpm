import { afterEach, describe, expect, it, vi } from 'vitest'
import { aiAnswer, asker, type SyncRequest } from './ai'
import {
  clampLimit,
  formatRunTime,
  pausableClock,
  runningLine,
  runSandbox,
  waitingLine,
  type SandboxWorker,
} from './run'

/**
 * The page's side of the sandbox (docs/25-apps.md §5.1; PLM's run.js): a worker per run, terminated at its end; the clock
 * counts only while the engine runs; never a rejection. With a stand-in worker, so the endless loop is the stand-in's.
 */

type Listener = (event: { data?: unknown; preventDefault?: () => void }) => void

class FakeWorker implements SandboxWorker {
  listeners: Record<string, Listener[]> = {}
  posted: unknown[] = []
  terminated = false
  addEventListener(type: string, listener: Listener) {
    ;(this.listeners[type] ??= []).push(listener)
  }
  postMessage(message: unknown) {
    this.posted.push(message)
  }
  terminate() {
    this.terminated = true
  }
  say(data: unknown) {
    for (const l of this.listeners.message ?? []) l({ data })
  }
}

afterEach(() => vi.useRealTimers())

const input = { code: '', trigger: 'open' as const }

describe('runSandbox', () => {
  it('stops a run at its limit, counting from the engine’s start, and terminates the worker', async () => {
    vi.useFakeTimers()
    const worker = new FakeWorker()
    const done = runSandbox({ input }, { seconds: 1, spawn: () => worker, module: null })
    await vi.advanceTimersByTimeAsync(5000)
    // Loading isn't the run's time: nothing has started yet.
    expect(worker.terminated).toBe(false)
    worker.say({ type: 'started' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(await done).toMatchObject({ status: 'timeout' })
    expect(worker.terminated).toBe(true)
  })

  it('holds the clock while the AI is asked', async () => {
    vi.useFakeTimers()
    const worker = new FakeWorker()
    const onWait = vi.fn()
    const done = runSandbox({ input }, { seconds: 1, spawn: () => worker, module: null, onWait })
    worker.say({ type: 'started' })
    await vi.advanceTimersByTimeAsync(500)
    worker.say({ type: 'waiting', detail: { model: 'm' } })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(onWait).toHaveBeenCalledWith({ model: 'm' })
    worker.say({ type: 'resumed' })
    worker.say({ type: 'done', outcome: { status: 'ok' }, ms: 600 })
    expect(await done).toEqual({ status: 'done', outcome: { status: 'ok' }, ms: 600 })
  })

  it('stops at Stop, and says why when the worker could not load', async () => {
    const worker = new FakeWorker()
    const controller = new AbortController()
    const stopped = runSandbox({ input }, { seconds: 5, spawn: () => worker, module: null, signal: controller.signal })
    controller.abort()
    expect(await stopped).toMatchObject({ status: 'stopped' })
    expect(worker.terminated).toBe(true)

    const broken = new FakeWorker()
    const failed = runSandbox({ input }, { seconds: 5, spawn: () => broken, module: null })
    for (const l of broken.listeners.error ?? []) l({ preventDefault: () => {} })
    expect(await failed).toMatchObject({ status: 'unavailable', message: 'The app engine could not be loaded.' })
  })

  it('posts the compiled engine with the run', async () => {
    const worker = new FakeWorker()
    const done = runSandbox({ input }, { seconds: 5, spawn: () => worker, module: null })
    expect(worker.posted[0]).toMatchObject({ type: 'run', input, module: null })
    worker.say({ type: 'done', outcome: { status: 'ok' }, ms: 1 })
    await done
  })
})

describe('the words of a run', () => {
  it('as PLM writes them', () => {
    expect(clampLimit(100)).toBe(60)
    expect(clampLimit('x')).toBe(10)
    expect(runningLine(1449, 10)).toBe('Running… 1.4 s of 10 s')
    expect(waitingLine(3100, 'Claude')).toBe('Waiting for the AI (Claude)… 3 s')
    expect(formatRunTime(9)).toBe('9 ms')
    expect(formatRunTime(1400)).toBe('1.4 s')
    const clock = pausableClock(1000, () => {})
    expect(clock.elapsed()).toBe(0)
  })
})

describe('pgpm.ai() out here (docs/25 §10)', () => {
  it('maps the server’s answers to the app’s errors', () => {
    expect(aiAnswer(200, '{"text":"Hi"}')).toMatchObject({ ok: true, text: 'Hi' })
    expect(aiAnswer(0)).toMatchObject({ error: 'offline' })
    expect(aiAnswer(429, '{"code":"ai_user_budget_exhausted","detail":"Today’s limit"}')).toMatchObject({
      error: 'budget',
      message: 'Today’s limit',
    })
    expect(aiAnswer(429, '{"code":"ai_run_limit"}')).toMatchObject({ error: 'rate_limited' })
    expect(aiAnswer(503, '')).toMatchObject({ error: 'not_configured' })
    expect(aiAnswer(403, '{"code":"missing_right","detail":"You need AI: Use."}')).toMatchObject({
      error: 'denied',
      message: 'You need AI: Use.',
    })
    expect(aiAnswer(500, '{"detail":"Boom"}')).toMatchObject({ error: 'failed', message: 'Boom' })
  })

  it('asks synchronously with the CSRF token, and not at all offline', () => {
    const sent: { url?: string; headers: Record<string, string>; body?: string } = { headers: {} }
    class Request implements SyncRequest {
      timeout = 0
      status = 200
      responseText = '{"text":"ok"}'
      open(_method: string, url: string) {
        sent.url = url
      }
      setRequestHeader(name: string, value: string) {
        sent.headers[name] = value
      }
      send(body: string) {
        sent.body = body
      }
    }
    const ai = { csrf: 't0k', online: true, appId: 'a1', origin: 'https://pgpm.example' }
    const ask = asker(ai, { Request })
    expect(ask({ prompt: 'Hi', system: null, model: 'm', max_tokens: 50 })).toMatchObject({ ok: true, text: 'ok' })
    expect(sent.url).toBe('https://pgpm.example/api/v1/ai/complete')
    expect(sent.headers['X-XSRF-TOKEN']).toBe('t0k')
    expect(JSON.parse(sent.body!)).toEqual({ prompt: 'Hi', appId: 'a1', model: 'm', maxTokens: 50 })
    expect(
      asker({ ...ai, online: false }, { Request })({ prompt: 'Hi', system: null, model: null, max_tokens: null }),
    ).toMatchObject({
      error: 'offline',
    })
  })
})
