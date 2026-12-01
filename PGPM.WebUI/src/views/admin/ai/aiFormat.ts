import type { AiOutcome, AiRole, AiRunItem, AiRunState } from '@/api/aiAdmin'

type Severity = 'success' | 'warn' | 'danger' | 'secondary' | 'info'

/** A body as indented JSON when it is JSON, else as it is (PNMTD's `pretty`). */
export function pretty(text: string | null | undefined): string {
  if (!text) return ''
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

/** USD, with up to 6 decimals for the small amounts OpenRouter reports per request (PNMTD's `usd`). */
export function usd(value: number | null | undefined): string {
  if (value === null || value === undefined) return '–'
  return `$${value < 0.01 && value > 0 ? value.toFixed(6) : value.toFixed(2)}`
}

/** A share (0–1) as a percentage, or – when there is none. */
export function percent(value: number | null | undefined): string {
  return value === null || value === undefined ? '–' : `${Math.round(value * 100)} %`
}

const outcomeLabels: Record<AiOutcome, string> = {
  ok: 'Ok',
  http_error: 'HTTP error',
  timeout: 'Timeout',
  connect_error: 'Connect error',
  invalid_output: 'Invalid output',
  blocked_by_guard: 'Blocked by guard',
  stopped: 'Stopped',
  length: 'Out of tokens',
}

export const outcomeLabel = (o: AiOutcome) => outcomeLabels[o] ?? o

/** PNMTD's severities, with PGPM's two outcomes: a Stop is the user's, a budget spent on thinking a warning. */
export const outcomeSeverity = (o: AiOutcome): Severity =>
  o === 'ok'
    ? 'success'
    : o === 'blocked_by_guard' || o === 'invalid_output' || o === 'length'
      ? 'warn'
      : o === 'stopped'
        ? 'secondary'
        : 'danger'

/** The outcomes, in the order of the filter. */
export const outcomes = Object.keys(outcomeLabels) as AiOutcome[]

const roleLabels: Record<AiRole, string> = { main: 'Main', verify: 'Verification', guard: 'Guard (Jev)' }

export const roleLabel = (r: AiRole) => roleLabels[r] ?? r

/** The purposes of the request log (docs/25 §4.3), for the filter. */
export const purposes = [
  { value: 'app.chat', label: 'app.chat – the apps’ chat' },
  { value: 'app.title', label: 'app.title – a chat’s title' },
  { value: 'app.ai', label: 'app.ai – AI inside apps' },
  { value: 'ai.test', label: 'ai.test – a model’s test' },
]

const stateLabels: Record<AiRunState, string> = {
  Queued: 'Queued',
  Running: 'Running',
  WaitingClient: 'Waiting for the browser',
  WaitingUser: 'Asked the user',
  Done: 'Done',
  Failed: 'Failed',
  Stopped: 'Stopped',
}

export const stateLabel = (s: AiRunState) => stateLabels[s] ?? s

export const stateSeverity = (s: AiRunState): Severity =>
  s === 'Done'
    ? 'success'
    : s === 'Failed'
      ? 'danger'
      : s === 'Stopped'
        ? 'secondary'
        : s === 'WaitingUser'
          ? 'warn'
          : 'info'

/** A run still going: queued, running, or waiting for the browser's tools (a question to the user ends it). */
export const isOpen = (s: AiRunState) => s === 'Queued' || s === 'Running' || s === 'WaitingClient'

/** *Stop* on the Runs tab: an open run, with *AI: Manage*. */
export const canStop = (run: Pick<AiRunItem, 'state'>, manages: boolean) => manages && isOpen(run.state)

/** The verification of a run's last version (docs/25 §9.4): clean, warnings, errors, or none without a change. */
export const checkedSeverity = (checked: string | null | undefined): Severity =>
  checked === 'clean' ? 'success' : checked === 'warnings' ? 'warn' : checked === 'errors' ? 'danger' : 'secondary'

/** How long a run took (or takes so far): "12 s", "1 min 3 s". */
export function duration(from: string | null | undefined, to: string | null | undefined, now = Date.now()): string {
  if (!from) return '–'
  const ms = (to ? new Date(to).getTime() : now) - new Date(from).getTime()
  if (!Number.isFinite(ms) || ms < 0) return '–'
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  return seconds % 60 ? `${minutes} min ${seconds % 60} s` : `${minutes} min`
}

/** Tokens, short: 1,234 → "1.2k". */
export function tokens(value: number | null | undefined): string {
  if (value === null || value === undefined) return '–'
  return value >= 1000 ? `${(value / 1000).toFixed(value >= 100_000 ? 0 : 1)}k` : String(value)
}
