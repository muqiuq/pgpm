/** A stored message as the server sends it, for the chat's tests. */
export function message(id: string, seq: number, role: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    seq,
    turn: 1,
    role,
    content: null,
    reasoning: null,
    toolCalls: null,
    toolCallId: null,
    toolName: null,
    version: null,
    checks: null,
    stopped: false,
    error: null,
    tokensIn: 0,
    tokensOut: 0,
    cost: 0.01,
    createdAt: '2026-11-30T14:02:00Z',
    ...extra,
  }
}
