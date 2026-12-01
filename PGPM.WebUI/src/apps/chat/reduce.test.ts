import { describe, expect, it } from 'vitest'
import { message } from './fixtures'
import { emptyRun, reduceRunEvent, type RunView } from './reduce'
import type { RunEvent } from './types'

/** A run's events into what the panel draws (docs/25-apps.md §9.2): `message` is the truth, deltas only the draft. */

const events: RunEvent[] = [
  { seq: 1, type: 'queued', data: { position: 2 } },
  { seq: 2, type: 'run', data: { id: 'run-1', chatId: 'chat-1', model: 'Claude', effort: 'medium', turn: 1 } },
  { seq: 3, type: 'message', data: { message: message('m1', 1, 'user', { content: 'Make a KPI' }) } },
  { seq: 4, type: 'round', data: { n: 1, of: 16 } },
  { seq: 5, type: 'reasoning', data: { delta: 'The user ' } },
  { seq: 6, type: 'text', data: { delta: 'I will read ' } },
  { seq: 7, type: 'text', data: { delta: 'the data.' } },
  { seq: 8, type: 'tool_started', data: { name: 'describe_data' } },
  {
    seq: 9,
    type: 'message',
    data: {
      message: message('m2', 2, 'assistant', {
        content: 'I will read the data.',
        toolCalls: [{ id: 'c1', name: 'write_code', arguments: '{}', kind: 'function' }],
      }),
    },
  },
  { seq: 10, type: 'code', data: { version: 2, previous: 1, added: 3, removed: 1, summary: 'A KPI' } },
  { seq: 11, type: 'client_call', data: { id: 'cc1', calls: [] } },
  {
    seq: 12,
    type: 'message',
    data: {
      message: message('m3', 3, 'tool', { toolCallId: 'c1', toolName: 'write_code', checks: { ok: true, version: 2 } }),
    },
  },
  { seq: 13, type: 'usage', data: { runCost: 0.02 } },
  { seq: 14, type: 'done', data: { reason: 'stop', version: 2 } },
]

const replay = (list: RunEvent[], from: RunView = emptyRun()) => list.reduce(reduceRunEvent, from)

describe('reduceRunEvent', () => {
  it('settles messages, draws the draft from deltas, keeps the code changes and the end', () => {
    const middle = replay(events.slice(0, 8))
    expect(middle.queued).toBeNull()
    expect(middle.round).toEqual({ n: 1, of: 16 })
    expect(middle.draft).toEqual({ text: 'I will read the data.', thinking: 'The user ', tools: ['describe_data'] })
    const end = replay(events)
    expect(end.runId).toBe('run-1')
    expect(end.chatId).toBe('chat-1')
    expect(end.messages.map((m) => m.id)).toEqual(['m1', 'm2', 'm3'])
    expect(end.messages[1]!.toolCalls?.[0]?.name).toBe('write_code')
    expect(end.draft.text).toBe('')
    expect(end.codes).toEqual([{ version: 2, previous: 1, added: 3, removed: 1, summary: 'A KPI' }])
    expect(end.cost).toBe(0.02)
    expect(end.end).toEqual({ kind: 'done', reason: 'stop', version: 2, strongerModelId: null })
  })

  it('gives the same from a replay after a cut as the live stream gave', () => {
    const live = replay(events)
    const cut = replay(events.slice(0, 9))
    // The server replays from `after`; what was seen already changes nothing.
    const resumed = replay(events.slice(6), cut)
    expect(resumed).toEqual(live)
    expect(replay(events, live)).toBe(live)
  })

  it('ends with the question, a failure or a stop', () => {
    const asked = reduceRunEvent(emptyRun(), {
      seq: 1,
      type: 'ask_user',
      data: { callId: 'c9', question: 'By due date?', choices: ['Due date', 'Gate'] },
    })
    expect(asked.end).toEqual({
      kind: 'ask',
      question: { callId: 'c9', question: 'By due date?', choices: ['Due date', 'Gate'] },
    })
    expect(
      reduceRunEvent(emptyRun(), { seq: 1, type: 'failed', data: { code: 'length', message: 'Raise max tokens' } }).end,
    ).toEqual({
      kind: 'failed',
      code: 'length',
      message: 'Raise max tokens',
    })
    expect(reduceRunEvent(emptyRun(), { seq: 1, type: 'stopped', data: {} }).end).toEqual({ kind: 'stopped' })
  })
})
