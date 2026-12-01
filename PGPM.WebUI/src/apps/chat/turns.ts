import type { ChatMessage, Step, ToolCall } from './types'

/**
 * The chat as the panel lays it out (docs/25-apps.md §9.1): per turn, the user's words, then the model's – its thinking
 * (closed), its text, one line per tool – and the question it asked. Pure: the stored messages and the live run's
 * settled ones give the same lines.
 */

export interface StepPart {
  kind: 'step'
  key: string
  tool: string
  text: string
  /** The change's checks: "✓ parses · ✓ types · ✓ runs (212 ms) · 1 warn". */
  checks: string | null
  ok: boolean
  /** Not answered yet: the tool is running. */
  pending: boolean
  change: { version: number; previous: number; added: number; removed: number } | null
}

export type Part =
  | { kind: 'user'; key: string; text: string; at: string }
  | { kind: 'thinking'; key: string; text: string }
  | { kind: 'text'; key: string; text: string; stopped: boolean }
  | { kind: 'question'; key: string; callId: string; question: string; choices: string[]; answered: boolean }
  | StepPart

export interface Turn {
  turn: number
  parts: Part[]
  /** When the turn's answer began, and how long it took (s). */
  at: string
  seconds: number
  cost: number
  /** Whether the model answered at all (an AI block to show). */
  answered: boolean
}

const ROUND_NOTE = /\n\[round \d+ of \d+\]$/

function args(call: ToolCall): Record<string, unknown> {
  try {
    const value = JSON.parse(call.arguments || '{}') as unknown
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** A change's checks in one line (§9.1). */
export function checksLine(step: Step): string | null {
  const parts: string[] = []
  if (step.parse) parts.push(step.parse === 'ok' ? '✓ parses' : '✗ syntax error')
  const check = step.check
  if (check) {
    if (typeof check.types === 'number')
      parts.push(check.types ? `✗ ${check.types} type problem${check.types === 1 ? '' : 's'}` : '✓ types')
    if (check.status === 'ok') parts.push(`✓ runs${typeof check.ms === 'number' ? ` (${check.ms} ms)` : ''}`)
    else
      parts.push(
        `✗ ${check.status}${check.line ? ` at line ${check.line}` : ''}${check.error ? `: ${check.error}` : ''}`,
      )
    if (check.warnings) parts.push(`${check.warnings} warn`)
  } else if (step.version !== undefined && step.parse) {
    parts.push('not run yet')
  }
  return parts.length ? parts.join(' · ') : null
}

const CHANGES = new Set(['edit_code', 'write_code', 'apply_patch'])

/** One tool's step line, from its result (or running, without one). */
export function stepOf(call: ToolCall, result: ChatMessage | undefined): StepPart {
  const step = result?.checks ?? null
  const base = { kind: 'step' as const, key: call.id, tool: call.name, pending: !result, change: null, checks: null }
  if (!result) {
    const running: Record<string, string> = {
      view_app: 'Reading the code…',
      describe_data: 'Reading the data catalogue…',
      sample_data: 'Looking at the data…',
      edit_code: 'Changing the code…',
      write_code: 'Writing the code…',
      apply_patch: 'Changing the code…',
      run_app: 'Running the app…',
    }
    return { ...base, ok: true, text: running[call.name] ?? `${call.name}…` }
  }
  if (!step?.ok) {
    const why = step?.error ?? result.error ?? 'refused'
    const what = CHANGES.has(call.name) ? "Couldn't change the code" : call.name.replaceAll('_', ' ')
    return { ...base, ok: false, text: `${what}: ${why}` }
  }
  if (CHANGES.has(call.name)) {
    const change = {
      version: step.version ?? result.version ?? 0,
      previous: step.previous ?? 0,
      added: step.added ?? 0,
      removed: step.removed ?? 0,
    }
    return {
      ...base,
      ok: step.check ? step.check.status === 'ok' && !step.check.types : step.parse !== 'error',
      text: `Changed the code +${change.added} −${change.removed} · v${change.version}`,
      checks: checksLine(step),
      change,
    }
  }
  if (call.name === 'run_app') {
    return {
      ...base,
      ok: !step.check || step.check.status === 'ok',
      text: step.summary ?? 'Ran the app',
      checks: step.check ? checksLine({ ok: true, check: step.check }) : null,
    }
  }
  return { ...base, ok: true, text: step.summary ?? call.name.replaceAll('_', ' ') }
}

/** The stored and live messages laid out as turns. */
export function turnsOf(messages: readonly ChatMessage[]): Turn[] {
  const sorted = [...messages].sort((a, b) => a.seq - b.seq)
  const results = new Map<string, ChatMessage>()
  for (const m of sorted) if (m.role === 'tool' && m.toolCallId) results.set(m.toolCallId, m)
  const turns = new Map<number, Turn>()
  for (const m of sorted) {
    let turn = turns.get(m.turn)
    if (!turn) {
      turn = { turn: m.turn, parts: [], at: m.createdAt, seconds: 0, cost: 0, answered: false }
      turns.set(m.turn, turn)
    }
    turn.cost += m.cost
    if (m.role === 'user') {
      turn.parts.push({ kind: 'user', key: m.id, text: m.content ?? '', at: m.createdAt })
      continue
    }
    if (m.role === 'tool') {
      // The user's answer to a question goes on the turn as their words; other results are the steps' business.
      if (m.toolName === 'ask_user') {
        const text = (m.content ?? '').replace(ROUND_NOTE, '').replace(/^The user answered: /, '')
        turn.parts.push({ kind: 'user', key: m.id, text, at: m.createdAt })
      }
      continue
    }
    if (!turn.answered) turn.at = m.createdAt
    turn.answered = true
    turn.seconds = Math.max(0, Math.round((Date.parse(m.createdAt) - Date.parse(turn.at)) / 1000))
    if (m.reasoning?.trim()) turn.parts.push({ kind: 'thinking', key: `${m.id}:thinking`, text: m.reasoning })
    if (m.content?.trim() || m.stopped) {
      turn.parts.push({ kind: 'text', key: `${m.id}:text`, text: m.content ?? '', stopped: m.stopped })
    }
    for (const call of m.toolCalls ?? []) {
      if (call.name === 'ask_user') {
        const a = args(call)
        turn.parts.push({
          kind: 'question',
          key: call.id,
          callId: call.id,
          question: String(a.question ?? ''),
          choices: Array.isArray(a.choices) ? a.choices.map(String).slice(0, 4) : [],
          answered: results.has(call.id),
        })
      } else {
        turn.parts.push(stepOf(call, results.get(call.id)))
      }
    }
  }
  return [...turns.values()].sort((a, b) => a.turn - b.turn)
}

/** The question the chat waits for an answer to: the last turn's unanswered `ask_user`. */
export function pendingQuestion(turns: readonly Turn[]) {
  const last = turns[turns.length - 1]
  const part = last?.parts.findLast((p) => p.kind === 'question')
  return part && part.kind === 'question' && !part.answered ? part : null
}

/** Messages of both sources, each once (the stored ones and the live run's), in order. */
export function mergeMessages(stored: readonly ChatMessage[], live: readonly ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>()
  for (const m of [...stored, ...live]) byId.set(m.id, m)
  return [...byId.values()].sort((a, b) => a.seq - b.seq)
}
