import { describe, expect, it } from 'vitest'
import { toMessage } from './api'
import { message } from './fixtures'
import { checksLine, mergeMessages, pendingQuestion, turnsOf } from './turns'

/** The chat laid out as turns (docs/25-apps.md §9.1): the user's words, the AI's text, one line per tool. */

const m = (id: string, seq: number, role: string, extra: Record<string, unknown> = {}) =>
  toMessage(message(id, seq, role, extra))

const call = (id: string, name: string, args: object = {}) => ({
  id,
  name,
  arguments: JSON.stringify(args),
  kind: 'function',
})

describe('turnsOf', () => {
  it('draws a change with its +/−, version and checks, and reads with their summaries', () => {
    const turns = turnsOf([
      m('u1', 1, 'user', { content: 'Late milestones per owner' }),
      m('a1', 2, 'assistant', {
        content: 'Adding a card that ranks owners.',
        reasoning: 'They want owners.',
        toolCalls: [call('c1', 'describe_data'), call('c2', 'edit_code'), call('c3', 'run_app')],
        createdAt: '2026-11-30T14:02:00Z',
      }),
      m('t1', 3, 'tool', {
        toolCallId: 'c1',
        toolName: 'describe_data',
        checks: { ok: true, summary: 'Read the data catalogue (milestones)' },
      }),
      m('t2', 4, 'tool', {
        toolCallId: 'c2',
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
      m('a2', 6, 'assistant', { content: 'Done.', cost: 0.02, createdAt: '2026-11-30T14:02:41Z' }),
    ])
    expect(turns).toHaveLength(1)
    const [turn] = turns
    expect(turn!.seconds).toBe(41)
    expect(turn!.cost).toBeCloseTo(0.06)
    const steps = turn!.parts
      .filter((p) => p.kind === 'step')
      .map((p) => (p.kind === 'step' ? [p.text, p.checks, p.pending] : null))
    expect(steps).toEqual([
      ['Read the data catalogue (milestones)', null, false],
      ['Changed the code +31 −4 · v15', '✓ parses · ✓ types · ✓ runs (212 ms) · 1 warn', false],
      ['Running the app…', null, true],
    ])
    expect(turn!.parts.map((p) => p.kind)).toEqual(['user', 'thinking', 'text', 'step', 'step', 'step', 'text'])
  })

  it('says why a change was refused, and a failed check', () => {
    const [turn] = turnsOf([
      m('a1', 1, 'assistant', { toolCalls: [call('c1', 'edit_code'), call('c2', 'run_app')] }),
      m('t1', 2, 'tool', {
        toolCallId: 'c1',
        toolName: 'edit_code',
        checks: { ok: false, error: 'No match for old_string.' },
      }),
      m('t2', 3, 'tool', {
        toolCallId: 'c2',
        toolName: 'run_app',
        checks: {
          ok: true,
          summary: 'Ran the app',
          check: { status: 'error', line: 12, error: 'x is not defined', types: 0 },
        },
      }),
    ])
    const steps = turn!.parts.filter((p) => p.kind === 'step')
    expect(steps[0]).toMatchObject({ ok: false, text: "Couldn't change the code: No match for old_string." })
    expect(steps[1]).toMatchObject({
      ok: false,
      text: 'Ran the app',
      checks: '✓ types · ✗ error at line 12: x is not defined',
    })
  })

  it('keeps a question pending until it is answered, and shows the answer as the user’s words', () => {
    const asked = [
      m('a1', 1, 'assistant', {
        toolCalls: [call('c1', 'ask_user', { question: 'By due date?', choices: ['Due date', 'Gate'] })],
      }),
    ]
    expect(pendingQuestion(turnsOf(asked))).toMatchObject({
      question: 'By due date?',
      choices: ['Due date', 'Gate'],
      answered: false,
    })
    const answered = turnsOf([
      ...asked,
      m('t1', 2, 'tool', {
        toolCallId: 'c1',
        toolName: 'ask_user',
        content: 'The user answered: Due date\n[round 1 of 16]',
      }),
    ])
    expect(pendingQuestion(answered)).toBeNull()
    expect(answered[0]!.parts.at(-1)).toMatchObject({ kind: 'user', text: 'Due date' })
  })

  it('merges the stored and the live messages, each once', () => {
    const a = m('a', 1, 'user')
    const b = m('b', 2, 'assistant')
    expect(mergeMessages([a], [a, b]).map((x) => x.id)).toEqual(['a', 'b'])
    expect(checksLine({ ok: true, parse: 'error' })).toBe('✗ syntax error')
  })
})
