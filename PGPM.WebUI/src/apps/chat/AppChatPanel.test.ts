import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppRow } from '@/local/rows'
import { mountWithUi } from '@/test/mount'
import AppChatPanel from './AppChatPanel.vue'
import { AppChatRuns, setAppChatRuns, type RunDeps } from './chatRun'
import { message } from './fixtures'

/**
 * The chat panel (docs/25-apps.md §9.1): the turns with one line per tool – a change with *Diff* and *Undo* while it is the
 * app's version –, the model's question with its choices answering into the same chat, `send()` for a new app, and the
 * note when the device is offline.
 */

const app = (version = 15): AppRow => ({
  id: 'app-1',
  seq: 1,
  rev: 1,
  deleted: false,
  deleteBatchId: null,
  createdAt: '2026-11-30T14:00:00Z',
  createdBy: null,
  updatedAt: '2026-11-30T14:00:00Z',
  updatedBy: null,
  name: 'Portfolio',
  description: null,
  icon: null,
  code: 'pgpm.ui([])',
  datasets: ['items'],
  contexts: [],
  settings: {},
  write: false,
  saveNew: false,
  delete: false,
  ai: false,
  ownerUserId: 'u1',
  version,
  codeChangedAt: null,
  codeChangedBy: null,
  codeChangedVia: 'ai',
  access: 'manage',
})

const call = (id: string, name: string, args: object = {}) => ({
  id,
  name,
  arguments: JSON.stringify(args),
  kind: 'function',
})

let stored: object[] = []
let startRun: ReturnType<typeof vi.fn>

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

beforeEach(() => {
  stored = []
  // jsdom has neither media queries (the theme, MarkdownView) nor ResizeObserver (PrimeVue's auto-resizing textarea).
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input)
      if (url.includes('/models/choices')) {
        return json([
          {
            id: 'm1',
            label: 'Claude',
            efforts: ['low', 'medium', 'high'],
            defaultEffort: 'medium',
            vision: false,
            isDefault: true,
          },
        ])
      }
      if (url.includes('/apps/app-1/chats')) {
        return json([
          {
            id: 'chat-1',
            appId: 'app-1',
            title: 'KPIs',
            modelId: 'm1',
            effort: 'high',
            createdAt: '2026-11-30T14:00:00Z',
            updatedAt: '2026-11-30T14:00:00Z',
            activeRunId: null,
          },
        ])
      }
      if (url.includes('/chats/chat-1/messages')) return json(stored)
      return json({})
    }),
  )
  startRun = vi.fn(
    async () => new Response(new ReadableStream({ start: () => {} }), { headers: { 'X-Run-Id': 'run-1' } }),
  )
  const deps: RunDeps = {
    api: {
      startRun: startRun as unknown as RunDeps['api']['startRun'],
      followRun: vi.fn(),
      pollRun: vi.fn(),
      stopRun: vi.fn(async () => {}),
      answerRun: vi.fn(async () => true),
    },
    answer: vi.fn(async () => []),
    storage: null,
    listen: false,
    silenceMs: 60_000,
    pollMs: 1000,
    retryMs: [],
  }
  setAppChatRuns(new AppChatRuns(deps))
})

afterEach(() => {
  setAppChatRuns(null)
  vi.unstubAllGlobals()
})

describe('AppChatPanel', () => {
  it('shows a turn with its change, Diff, Undo and checks', async () => {
    stored = [
      message('u1', 1, 'user', { content: 'Late milestones per owner' }),
      message('a1', 2, 'assistant', { content: 'Adding a card.', toolCalls: [call('c1', 'edit_code')] }),
      message('t1', 3, 'tool', {
        toolCallId: 'c1',
        toolName: 'edit_code',
        checks: {
          ok: true,
          version: 15,
          previous: 14,
          added: 31,
          removed: 4,
          parse: 'ok',
          check: { status: 'ok', ms: 212, types: 0, warnings: 1 },
        },
      }),
      message('a2', 4, 'assistant', { content: 'Done.' }),
    ]
    const wrapper = mountWithUi(AppChatPanel, { props: { app: app(15), canChat: true } })
    await flushPromises()
    const text = wrapper.text()
    expect(text).toContain('Late milestones per owner')
    expect(text).toContain('Changed the code +31 −4 · v15')
    expect(text).toContain('✓ parses · ✓ types · ✓ runs (212 ms) · 1 warn')
    expect(wrapper.find('[aria-label="Undo: back to v14"]').exists()).toBe(true)
    await wrapper.setProps({ app: app(16) })
    expect(wrapper.find('[aria-label="Undo: back to v14"]').exists()).toBe(false)
  })

  it('answers the model’s question into the same chat', async () => {
    stored = [
      message('u1', 1, 'user', { content: 'Show late ones' }),
      message('a1', 2, 'assistant', {
        toolCalls: [call('c1', 'ask_user', { question: 'By due date or gate?', choices: ['Due date', 'Gate'] })],
      }),
    ]
    const wrapper = mountWithUi(AppChatPanel, { props: { app: app(), canChat: true, lastRun: 'ok' } })
    await flushPromises()
    expect(wrapper.text()).toContain('By due date or gate?')
    const gate = wrapper.findAll('button').find((b) => b.text() === 'Gate')!
    await gate.trigger('click')
    await flushPromises()
    expect(startRun).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({
        chatId: 'chat-1',
        text: 'Gate',
        answer: true,
        modelId: 'm1',
        effort: 'high',
        lastRun: 'ok',
      }),
      expect.anything(),
    )
  })

  it('starts a run right away for a new app', async () => {
    const wrapper = mountWithUi(AppChatPanel, { props: { app: app(), canChat: true } })
    await (wrapper.vm as unknown as { send: (text: string) => Promise<void> }).send('Show the projects by phase')
    await flushPromises()
    expect(startRun).toHaveBeenCalledWith(
      'app-1',
      expect.objectContaining({ text: 'Show the projects by phase' }),
      expect.anything(),
    )
    expect(wrapper.find('button[aria-label="Stop"], button').exists()).toBe(true)
    expect(wrapper.emitted('busy')?.[0]).toEqual([true])
  })

  it('says that the AI needs a connection when offline', async () => {
    vi.stubGlobal('navigator', { ...navigator, onLine: false })
    const wrapper = mountWithUi(AppChatPanel, { props: { app: app(), canChat: true } })
    await flushPromises()
    expect(wrapper.text()).toContain('The AI needs a connection. The app works as usual.')
  })
  it('offline, a new app’s words wait in the composer instead of being lost (doc 28)', async () => {
    vi.stubGlobal('navigator', { ...navigator, onLine: false })
    const wrapper = mountWithUi(AppChatPanel, { props: { app: app(), canChat: true } })
    await (wrapper.vm as unknown as { send: (text: string) => Promise<void> }).send('Show the projects by phase')
    await flushPromises()
    expect(startRun).not.toHaveBeenCalled()
    expect((wrapper.find('textarea').element as HTMLTextAreaElement).value).toBe('Show the projects by phase')
  })

  it('loads the models and chats once the connection comes back (doc 28)', async () => {
    vi.stubGlobal('navigator', { ...navigator, onLine: false })
    const wrapper = mountWithUi(AppChatPanel, { props: { app: app(), canChat: true } })
    await flushPromises()
    const chatsAsked = () =>
      vi
        .mocked(fetch)
        .mock.calls.filter(([input]) => String(input instanceof Request ? input.url : input).includes('/chats')).length
    expect(chatsAsked()).toBe(0)
    vi.stubGlobal('navigator', { ...navigator, onLine: true })
    window.dispatchEvent(new Event('online'))
    await flushPromises()
    await vi.waitFor(() => expect(chatsAsked()).toBeGreaterThan(0))
    expect(wrapper.text()).not.toContain('The AI needs a connection')
  })
})
