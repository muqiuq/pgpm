import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppRunner } from './runner'
import type { AppDefinition } from './runs'
import type { AiAccess } from './sandbox/ai'
import type { AppRunInput, SessionStep } from './sandbox/app'
import { startSessionHost } from './sandbox/sessionHost'
import { MemoryScreenCache, MemoryValuesStore } from './stores'
import { engineModuleFromDisk, nodeSessionMode } from './testing/nodeSandbox'

/**
 * The AI without reloading the page: the runner asks with the app's flags as they are now (a flag switched on after the
 * page opened), and a live session asks with the access the page gave last, not the one it started with.
 */

const ACCESS: AiAccess = { csrf: 'token-2', online: true, appId: 'a', origin: 'http://pgpm.test' }

afterEach(() => vi.unstubAllGlobals())

describe('the AI’s access', () => {
  it('a press gets it once the AI flag is switched on, without opening the app again', async () => {
    const seen: (AiAccess | null | undefined)[] = []
    const app: AppDefinition = {
      id: 'a',
      code: `pgpm.ui([pgpm.button('ask', 'Ask')]); pgpm.on('ask', () => {})`,
      datasets: [],
      flags: { write: false, saveNew: false, delete: false, ai: false },
      timeLimit: 10,
    }
    const runner = new AppRunner(app, {
      data: async () => ({}),
      screens: new MemoryScreenCache(),
      values: new MemoryValuesStore(),
      ai: () => ACCESS,
      sandbox: async (request: { input: AppRunInput; ai?: AiAccess | null }) => {
        seen.push(request.ai)
        return {
          status: 'done',
          ms: 1,
          outcome: { status: 'ok', ui: [], output: [], proposals: [], files: [], error: null, questions: 0 },
        }
      },
    })
    await runner.open()
    await runner.press('ask')
    await runner.update({ ...app, flags: { ...app.flags, ai: true } })
    await runner.press('ask')
    expect(seen).toEqual([null, null, null, ACCESS])
    runner.dispose()
  })

  it('a live session asks with the access given last', async () => {
    const asked: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        asked.push(String((init.headers as Record<string, string>)['X-XSRF-TOKEN']))
        return new Response(JSON.stringify({ text: 'hi' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }),
    )
    const mode = nodeSessionMode()
    const steps: SessionStep[] = []
    let next: (() => void) | null = null
    const host = startSessionHost(
      {
        module: await engineModuleFromDisk(mode === 'asyncify' ? 'asyncify' : 'pinned'),
        mode,
        // Started offline, with the token of then.
        ai: { ...ACCESS, csrf: 'token-1', online: false },
        input: {
          code: `let said = ''
pgpm.render(() => [pgpm.text(said)])
pgpm.on('ask', async (ev) => { const a = await ev.ai.ask('Hi'); said = a.ok ? a.text : a.error })`,
          mode: 'live',
          engine: mode,
          trigger: 'open',
          permissions: { ai: true },
        },
      },
      {
        started: () => {},
        busy: () => {},
        step: (s) => {
          steps.push(s)
          next?.()
        },
        waiting: () => {},
        file: () => {},
        ended: () => next?.(),
      },
    )
    const said = async () => {
      while (!steps.some((s) => s.event === 'reply')) await new Promise<void>((r) => (next = r))
      const reply = steps.filter((s) => s.event === 'reply').at(-1)!
      steps.length = 0
      return (reply.ui as { text: string }[])[0]!.text
    }
    host.send({ type: 'press', press: 1, button: 'ask' })
    expect(await said()).toBe('offline')
    host.setAccess(ACCESS)
    host.send({ type: 'press', press: 2, button: 'ask' })
    expect(await said()).toBe('hi')
    expect(asked).toEqual(['token-2'])
    host.close()
  })
})
